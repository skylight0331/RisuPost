//! Read-only import source capabilities. The page never supplies a path, even
//! for reads. Discovery stats only known marker files in this OS account.
use super::*;
use std::fs::{self, File, Metadata};
use std::io::{Read, Seek, SeekFrom};
use std::time::SystemTime;

const DATABASE: &str = "database/database.bin";
const HEX_DB: &str = "64617461626173652f64617461626173652e62696e";
const SQLITE: &[&str] = &[
    "risuai.db",
    "risu.db",
    "persistent/persistent.sqlite",
    "persistent.sqlite",
    "risuai-local.sqlite3",
    "database/risuai-local.sqlite3",
];
const TTL: i64 = 3_600_000;
const MAX_FILES: usize = 300_000;
const LIMIT: u64 = 4 * 1024 * 1024;

#[derive(Default)]
pub(super) struct Sources {
    roots: HashMap<String, Source>,
}

struct Source {
    root: PathBuf,
    expires: i64,
    files: Vec<Entry>,
}

struct Entry {
    key: String,
    size: u64,
    modified: SystemTime,
    used: bool,
}

type ResultOf<T> = Result<T, &'static str>;

fn clean(md: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if md.file_attributes() & 0x400 != 0 {
            return false; // includes junctions
        }
    }
    !md.is_symlink()
}

fn dir(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| m.is_dir() && clean(&m))
}

fn regular(root: &Path, key: &str) -> Option<Metadata> {
    let mut path = root.to_path_buf();
    if !dir(&path) {
        return None;
    }
    let mut components = Path::new(key).components().peekable();
    while let Some(Component::Normal(c)) = components.next() {
        path.push(c);
        let md = fs::symlink_metadata(&path).ok()?;
        if !clean(&md) {
            return None;
        }
        if components.peek().is_none() {
            return md.is_file().then_some(md);
        }
        if !md.is_dir() {
            return None;
        }
    }
    None
}

fn marker(root: &Path) -> Option<SystemTime> {
    [
        "store2-commit",
        "index/sidebar.json",
        "index/character-directories.json",
        DATABASE,
        HEX_DB,
        "database.bin",
    ]
    .into_iter()
    .chain(SQLITE.iter().copied())
    .filter_map(|s| regular(root, s)?.modified().ok())
    .max()
}

fn known_roots() -> Vec<(PathBuf, &'static str)> {
    let env = |s| {
        std::env::var_os(s)
            .map(PathBuf::from)
            .filter(|d| d.is_absolute())
    };
    let home = env("HOME");
    let (standard, local) = if cfg!(windows) {
        (env("APPDATA"), env("LOCALAPPDATA"))
    } else if cfg!(target_os = "macos") {
        let data = home.map(|p| p.join("Library/Application Support"));
        (data.clone(), data)
    } else {
        let data = env("XDG_DATA_HOME").or_else(|| home.map(|p| p.join(".local/share")));
        (data.clone(), data)
    };
    let mut out = Vec::new();
    // Both file-native forks honor the same optional data root. Portable
    // installs with no explicit root can still be picked at the parent of save/.
    if let Some(d) = env("RISUBARD_DATA_ROOT") {
        out.push((d, "RisuBard / RisuVault"));
    }
    if let Some(d) = standard {
        for (leaf, label) in [
            ("co.aiclient.risu", "RisuAI / Haejeok"),
            ("com.github.nevaeh5379.haejeokrisuai", "Haejeok"),
            ("io.github.yor42.risutanium", "RisuTanium"),
        ] {
            out.push((d.join(leaf), label));
        }
    }
    if let Some(d) = local {
        let (leaf, profiles) = if cfg!(windows) {
            ("RisuNestData", "RisuNestProfiles")
        } else if cfg!(target_os = "macos") {
            ("RisuNest", "RisuNestProfiles")
        } else {
            ("risunest", "risunest-profiles")
        };
        out.push((d.join(leaf), "RisuNest"));
        let base = d.join(profiles);
        if dir(&base) {
            if let Ok(items) = fs::read_dir(base) {
                for item in items.flatten().take(128) {
                    if dir(&item.path()) {
                        out.push((item.path().join("data"), "RisuNest"));
                    }
                }
            }
        }
    }
    out
}

fn allowed(key: &str) -> bool {
    if key == DATABASE || key == "database.bin" || key == "store2-commit" || SQLITE.contains(&key) {
        return true;
    }
    if !key.contains('/') && key.len() <= 510 && key.len() % 2 == 0 {
        if let Some(bytes) = hex::decode(key).ok().filter(|b| !b.is_empty()) {
            let decoded = String::from_utf8_lossy(&bytes);
            return decoded == DATABASE
                || decoded.starts_with("assets/")
                || decoded.starts_with("inlay/")
                || decoded.starts_with("remotes/");
        }
    }
    let parts: Vec<_> = key.split('/').collect();
    match parts.as_slice() {
        ["index", "sidebar.json" | "character-directories.json"] => true,
        ["characters", _, "metadata.json" | "package.json"] => true,
        ["characters", _, "chats", _, "metadata.json" | "messages.jsonl"] => true,
        ["personas" | "presets" | "lorebooks" | "modules", name] => name.ends_with(".json"),
        ["remotes", name] => name.ends_with(".local.bin"),
        ["assets" | "inlays" | "inlay" | "asset-store", ..] => true,
        _ => false,
    }
}

fn descend(key: &str) -> bool {
    match key {
        "database" | "persistent" | "index" | "characters" | "remotes" | "presets" | "personas"
        | "modules" | "lorebooks" | "asset-store" | "assets" | "inlay" | "inlays" => true,
        _ => match key.split('/').collect::<Vec<_>>().as_slice() {
            ["characters", _] | ["characters", _, "chats"] | ["characters", _, "chats", _] => true,
            ["assets" | "asset-store", _, ..] => key.matches('/').count() < 5,
            _ => false,
        },
    }
}

fn check_idle(root: &Path) -> ResultOf<()> {
    for db in SQLITE {
        for suffix in ["-wal", "-journal"] {
            if regular(root, &format!("{db}{suffix}")).is_some_and(|m| m.len() > 0) {
                return Err("busy");
            }
        }
    }
    let journal = root.join(".journal");
    if dir(&journal)
        && fs::read_dir(journal)
            .map_err(|_| "access")?
            .next()
            .is_some()
    {
        return Err("busy");
    }
    Ok(())
}

fn collect(root: &Path, prefix: &str, files: &mut Vec<Entry>) -> ResultOf<()> {
    let path = root.join(prefix);
    if !dir(&path) {
        return Err("changed");
    }
    for item in fs::read_dir(&path).map_err(|_| "access")? {
        let item = item.map_err(|_| "access")?;
        let Ok(name) = item.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') || name.contains(['/', '\\', ':']) {
            continue;
        }
        let key = if prefix.is_empty() {
            name
        } else {
            format!("{prefix}/{name}")
        };
        // ReadDir already has the no-follow attributes on Windows. Avoid
        // re-statting every parent of every image just to build the index.
        // Entry::read still walks the path and checks the opened file.
        let Ok(md) = item.metadata() else { continue };
        if !clean(&md) {
            continue;
        }
        if md.is_dir() && descend(&key) {
            collect(root, &key, files)?;
        } else if md.is_file() && allowed(&key) {
            if files.len() >= MAX_FILES {
                return Err("limit");
            }
            files.push(Entry {
                key,
                size: md.len(),
                modified: md.modified().map_err(|_| "access")?,
                used: false,
            });
        }
    }
    Ok(())
}

fn ms(t: SystemTime) -> u128 {
    t.duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}

impl Entry {
    fn check(&self, md: &Metadata) -> ResultOf<()> {
        if self.size != md.len() || md.modified().ok() != Some(self.modified) || !md.is_file() {
            return Err("changed");
        }
        Ok(())
    }

    fn read(&self, root: &Path, offset: u64, count: u64) -> ResultOf<Vec<u8>> {
        let mut data = Vec::new();
        self.append_to(root, offset, count, &mut data)?;
        Ok(data)
    }

    fn append_to(&self, root: &Path, offset: u64, count: u64, data: &mut Vec<u8>) -> ResultOf<()> {
        if count > LIMIT || offset > self.size || count > self.size - offset {
            return Err("range");
        }
        self.check(&regular(root, &self.key).ok_or("changed")?)?;
        let path = root.join(&self.key);
        if !path
            .canonicalize()
            .map_err(|_| "changed")?
            .starts_with(root)
        {
            return Err("changed");
        }
        let mut file = File::open(path).map_err(|_| "access")?;
        self.check(&file.metadata().map_err(|_| "changed")?)?;
        let from = data.len();
        data.resize(from + count as usize, 0);
        if offset != 0 {
            file.seek(SeekFrom::Start(offset)).map_err(|_| "changed")?;
        }
        file.read_exact(&mut data[from..]).map_err(|_| "changed")?;
        self.check(&file.metadata().map_err(|_| "changed")?)
    }
}

impl Sources {
    fn register(&mut self, candidates: Vec<(PathBuf, &str)>, current: &Path) -> J {
        let mut locations = Vec::new();
        let mut denied = false;
        let mut seen = std::collections::HashSet::new();
        let here = current.canonicalize().ok();
        self.roots.clear();
        for (path, label) in candidates {
            if matches!(fs::symlink_metadata(&path), Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied)
            {
                denied = true;
                continue;
            }
            // A manually selected portable Bard/Vault installation normally
            // keeps its canonical files one level down in save/.
            let path = if label.is_empty() && dir(&path) && marker(&path).is_none() {
                path.join("save")
            } else {
                path
            };
            let Some(modified) = marker(&path) else {
                continue;
            };
            let Ok(root) = path.canonicalize() else {
                denied = true;
                continue;
            };
            if !seen.insert(root.clone()) || here.as_ref().is_some_and(|p| root.starts_with(p)) {
                continue;
            }
            let token = crate::auth::random_hex(16);
            locations.push(
                json!({ "token":token, "label":label, "path":path, "modified":ms(modified) }),
            );
            self.roots.insert(
                token,
                Source {
                    root,
                    files: vec![],
                    expires: crate::auth::now_ms() + TTL,
                },
            );
        }
        json!({"locations":locations,"denied":denied})
    }

    fn request(&mut self, op: &str, body: &J) -> ResultOf<Resp> {
        let now = crate::auth::now_ms();
        self.roots.retain(|_, s| s.expires >= now);
        let token = body["token"].as_str().ok_or("invalid")?;
        if op == "forget" {
            self.roots.remove(token);
            return Ok(express::ok_json(json!({})));
        }
        let src = self.roots.get_mut(token).ok_or("expired")?;
        src.expires = now + TTL;
        match op {
            "list" => {
                check_idle(&src.root)?;
                let mut files = vec![];
                collect(&src.root, "", &mut files)?;
                let entries = files
                    .iter()
                    .map(|s| json!([s.key, s.size, ms(s.modified)]))
                    .collect::<Vec<_>>();
                src.files = files;
                Ok(express::ok_json(
                    json!({"entries":entries, "readMany":true}),
                ))
            }
            "read" => {
                let number = |k: &str| body[k].as_u64().ok_or("invalid");
                let f = src
                    .files
                    .get_mut(usize::try_from(number("index")?).map_err(|_| "invalid")?)
                    .ok_or("invalid")?;
                let data = f.read(&src.root, number("offset")?, number("count")?)?;
                f.used = true;
                Ok(express::bytes(200, "application/octet-stream", data))
            }
            "readMany" => {
                // Only numeric ranges into this token's frozen allowlist.
                // The whole request has the same size budget as one read.
                let ranges = body["ranges"].as_array().ok_or("invalid")?;
                if ranges.is_empty() || ranges.len() > 64 {
                    return Err("invalid");
                }
                let mut jobs = Vec::with_capacity(ranges.len());
                let mut total = 0;
                for range in ranges {
                    let fields = range.as_array().filter(|r| r.len() == 3).ok_or("invalid")?;
                    let i = fields[0]
                        .as_u64()
                        .and_then(|v| usize::try_from(v).ok())
                        .ok_or("invalid")?;
                    let offset = fields[1].as_u64().ok_or("invalid")?;
                    let count = fields[2].as_u64().ok_or("invalid")?;
                    if count > LIMIT - total {
                        return Err("range");
                    }
                    let file = src.files.get(i).ok_or("invalid")?;
                    if offset > file.size || count > file.size - offset {
                        return Err("range");
                    }
                    total += count;
                    jobs.push((i, offset, count));
                }
                // Validate the entire batch before any IO. Joining in request
                // order also handles two different slices of the same file.
                let parts = crate::transfer_io::file_chunks(
                    &jobs,
                    || "access",
                    |part| {
                        let mut out =
                            Vec::with_capacity(part.iter().map(|job| job.2 as usize).sum());
                        for &(i, offset, count) in part {
                            src.files[i].append_to(&src.root, offset, count, &mut out)?;
                        }
                        Ok(out)
                    },
                )?;
                let mut parts = parts.into_iter();
                let mut data = parts.next().ok_or("invalid")?;
                data.reserve(total as usize - data.len());
                for bytes in parts {
                    data.extend_from_slice(&bytes);
                }
                for (i, _, _) in jobs {
                    src.files[i].used = true;
                }
                Ok(express::bytes(200, "application/octet-stream", data))
            }
            "verify" => {
                check_idle(&src.root)?;
                let used: Vec<_> = src.files.iter().filter(|f| f.used).collect();
                crate::transfer_io::file_chunks(
                    &used,
                    || "access",
                    |part| {
                        for f in part {
                            f.check(&regular(&src.root, &f.key).ok_or("changed")?)?;
                        }
                        Ok(())
                    },
                )?;
                Ok(express::ok_json(json!({})))
            }
            _ => Err("invalid"),
        }
    }
}

pub(super) async fn handle(
    State(s): State<AppState>,
    axum::Extension(c): Ext,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    req: Request,
) -> Resp {
    if let Err(resp) = desktop_guard(&s, addr, &req) {
        return resp;
    }
    if !matches!(c.platform.as_str(), "windows" | "linux" | "macos") {
        return update_unsupported();
    }
    let Some(hooks) = c.bridge.hooks() else {
        return update_unsupported();
    };
    let Ok(bytes) = axum::body::to_bytes(req.into_body(), 4096).await else {
        return express::send_empty(400);
    };
    let Ok(body) = serde_json::from_slice::<J>(&bytes) else {
        return express::send_empty(400);
    };
    let job = tokio::task::spawn_blocking(move || {
        let op = body["op"].as_str().unwrap_or("");
        if matches!(op, "discover" | "pick") {
            let candidates = if op == "discover" {
                known_roots()
            } else {
                let Some(path) = hooks.pick_folder("RisuAI / RisuPost", Path::new("")) else {
                    return Ok(express::ok_json(json!({"cancelled":true})));
                };
                vec![(path, "")]
            };
            return Ok(express::ok_json(
                c.sources.lock_or_recover().register(candidates, &c.current),
            ));
        }
        c.sources.lock_or_recover().request(op, &body)
    });
    let mut resp = match tokio::time::timeout(PICK_TIMEOUT, job).await {
        Ok(Ok(Ok(r))) => r,
        Ok(Ok(Err(reason))) => express::json(409, &json!({ "error":reason })),
        _ => express::json(504, &json!({ "error":"timeout" })),
    };
    resp.headers_mut()
        .insert("cache-control", HeaderValue::from_static("no-store"));
    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn batch_keeps_offsets_and_order_and_rechecks_every_selected_file() {
        let tmp = std::env::temp_dir().join(crate::auth::random_hex(16));
        let other = tmp.join("source");
        fs::create_dir_all(other.join("index")).unwrap();
        fs::create_dir_all(other.join("personas")).unwrap();
        fs::write(other.join("index/sidebar.json"), b"{}").unwrap();
        for i in 0..64 {
            fs::write(other.join(format!("personas/p{i}.json")), [7, i, 9]).unwrap();
        }
        let mut sources = Sources::default();
        let list = sources.register(vec![(other.clone(), "Bard")], &tmp.join("dest"));
        let token = list["locations"][0]["token"].as_str().unwrap();
        let mut body = json!({"token":token});
        sources.request("list", &body).unwrap();
        let files = &sources.roots[token].files;
        let index = |n| {
            files
                .iter()
                .position(|f| f.key == format!("personas/p{n}.json"))
                .unwrap()
        };
        let mut ranges = Vec::new();
        let mut expected = Vec::<u8>::new();
        for i in (0..62).rev() {
            ranges.push([index(i), 1, 1]);
            expected.push(i);
        }
        ranges.push([index(33), 0, 3]);
        expected.extend_from_slice(&[7, 33, 9]);
        ranges.push([index(0), 1, 0]);
        body["ranges"] = json!(ranges);
        let rt = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        let res = sources.request("readMany", &body).unwrap();
        let output = rt
            .block_on(axum::body::to_bytes(res.into_body(), expected.len()))
            .unwrap();
        assert_eq!(output.as_ref(), expected.as_slice());
        fs::write(other.join("personas/p62.json"), b"unselected").unwrap();
        sources.request("verify", &body).unwrap();
        fs::write(other.join("personas/p4.json"), b"edited").unwrap();
        assert_eq!(sources.request("verify", &body).unwrap_err(), "changed");
        assert_eq!(sources.request("readMany", &body).unwrap_err(), "changed");
        fs::remove_dir_all(tmp).unwrap();
    }

    #[test]
    fn capabilities_only_read_recognized_files_and_expire_on_change() {
        let tmp = std::env::temp_dir().join(crate::auth::random_hex(16));
        let other = tmp.join("source");
        fs::create_dir_all(other.join("database")).unwrap();
        fs::create_dir_all(other.join("secrets")).unwrap();
        fs::write(other.join(DATABASE), b"example").unwrap();
        fs::write(other.join("secrets/credentials.json"), b"unrelated").unwrap();
        fs::write(other.join("database/dbbackup-old.bin"), b"old").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(other.join("secrets"), other.join("assets")).unwrap();
        let mut sources = Sources::default();
        let list = sources.register(
            vec![(other.clone(), "Risu"), (other.clone(), "Risu")],
            &tmp.join("dest"),
        );
        assert_eq!(list["locations"].as_array().unwrap().len(), 1);
        let token = &list["locations"][0]["token"];
        let body = json!({"token":token, "index":0, "offset":1, "count":3});
        assert!(sources.request("list", &body).is_ok());
        let files = &sources.roots[token.as_str().unwrap()].files;
        assert_eq!(files.len(), 1);
        assert_eq!(
            files[0].read(&other.canonicalize().unwrap(), 1, 3).unwrap(),
            b"xam"
        );
        assert!(sources.request("read", &body).is_ok());
        let batch = |ranges| json!({"token":token, "ranges":ranges});
        let r = sources
            .request("readMany", &batch(json!([[0, 1, 3], [0, 5, 2]])))
            .unwrap();
        let rt = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        let bytes = rt.block_on(axum::body::to_bytes(r.into_body(), 5)).unwrap();
        assert_eq!(bytes.as_ref(), b"xamle");
        assert_eq!(
            sources
                .request("readMany", &batch(json!([[0, 0, 1], [0, 0, LIMIT]])))
                .unwrap_err(),
            "range"
        );
        assert_eq!(
            sources
                .request("readMany", &batch(json!([[1, 0, 0]])))
                .unwrap_err(),
            "invalid"
        );
        assert_eq!(
            sources.request("readMany", &batch(json!([]))).unwrap_err(),
            "invalid"
        );
        assert_eq!(
            sources
                .request("readMany", &batch(json!(vec![[0, 0, 1]; 65])))
                .unwrap_err(),
            "invalid"
        );
        assert!(sources
            .request("read", &json!({"token":token, "index":1}))
            .is_err());
        assert!(sources
            .request(
                "read",
                &json!({"token":token, "index":0,"offset":1,"count":u64::MAX})
            )
            .is_err());
        fs::write(other.join("risuai.db-wal"), b"uncommitted").unwrap();
        assert_eq!(sources.request("verify", &body).unwrap_err(), "busy");
        fs::remove_file(other.join("risuai.db-wal")).unwrap();
        fs::write(other.join(DATABASE), b"changed!").unwrap();
        assert_eq!(sources.request("verify", &body).unwrap_err(), "changed");
        assert_eq!(
            sources
                .request("readMany", &batch(json!([[0, 0, 1]])))
                .unwrap_err(),
            "changed"
        );
        assert!(sources.request("forget", &body).is_ok());
        assert_eq!(sources.request("list", &body).unwrap_err(), "expired");
        fs::remove_dir_all(tmp).unwrap();
    }
}
