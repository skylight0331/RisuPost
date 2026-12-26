// Where the server keeps its data. The default is the app data directory; the
// user can pick another folder in the app's settings. The server only records
// the request in data-location.json (in the default directory); the move itself
// happens here, at the next start, before the server runs: copy, verify, and
// only then delete the original. A failure leaves the original untouched.

use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const CONFIG_FILE: &str = "data-location.json";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    /// None means the default directory.
    #[serde(default)]
    pub current: Option<PathBuf>,
    #[serde(default)]
    pub pending: Option<Pending>,
    #[serde(default)]
    pub last_result: Option<LastResult>,
}

impl Config {
    /// A disconnected custom drive must go through the missing-folder
    /// prompt, before the server has a chance to create a new empty DB.
    pub fn can_start_early(&self) -> bool {
        self.pending.is_none() && self.current.as_ref().map_or(true, |path| path.is_dir())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pending {
    pub target: PathBuf,
    /// "move" copies this installation's data there; "use-existing" switches
    /// to RisuPost data already in the target and copies nothing.
    #[serde(default = "default_mode")]
    pub mode: String,
}

fn default_mode() -> String {
    "move".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LastResult {
    pub ok: bool,
    pub message: String,
    pub at: u64,
    /// "INTERRUPTED" when an earlier move into the target was cut off.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    /// Set on a move that succeeded with problems (originals left behind).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

pub fn read_config(default_dir: &Path) -> Config {
    fs::read_to_string(default_dir.join(CONFIG_FILE))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn write_config(default_dir: &Path, config: &Config) -> io::Result<()> {
    let text = serde_json::to_string_pretty(config).map_err(io::Error::other)?;
    let path = default_dir.join(CONFIG_FILE);
    let temp = default_dir.join(format!("{CONFIG_FILE}.tmp"));
    fs::write(&temp, text)?;
    fs::rename(&temp, &path)
}

/// Written into the new folder before copying and removed once the move is
/// recorded; a folder that still has it holds a half copy, not RisuPost data.
/// Lists the copied top-level entries (`{"entries": [...]}`) so the server can
/// clear exactly those when the folder is chosen again (server/node/app-shell.cjs).
pub const MOVING_MARKER: &str = ".risupost-moving";

/// A folder holds RisuPost (PocketRisu server) data when it has save/.
pub fn has_risupost_data(dir: &Path) -> bool {
    dir.join("save").is_dir()
}

/// True when a move into `dir` was interrupted before it was recorded.
pub fn interrupted_move(dir: &Path) -> bool {
    dir.join(MOVING_MARKER).is_file()
}

/// What a move is doing, for the progress display.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Scanning,
    Copying,
    Verifying,
    Cleaning,
}

pub fn same_path(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| {
        let text = p.to_string_lossy().replace('/', "\\");
        let text = text.trim_end_matches('\\').to_string();
        if cfg!(windows) { text.to_lowercase() } else { text }
    };
    norm(a) == norm(b)
}

#[derive(Debug)]
pub struct MoveReport {
    pub files: u64,
    pub bytes: u64,
    /// Originals that could not be deleted after a verified copy.
    pub leftovers: Vec<String>,
}

struct Entry {
    relative: PathBuf,
    size: u64,
}

/// Moves the top-level entries of `from` (except `exclude`) into `to`.
/// `commit` runs after the copy is verified and before any original is
/// deleted (it records the new location); if it fails, the copy is removed.
pub fn move_data(
    from: &Path,
    to: &Path,
    exclude: &[&str],
    progress: impl FnMut(u8, Step),
    commit: impl FnOnce() -> Result<(), String>,
) -> Result<MoveReport, String> {
    move_data_with(from, to, exclude, progress, |_| {}, commit)
}

fn move_data_with(
    from: &Path,
    to: &Path,
    exclude: &[&str],
    mut progress: impl FnMut(u8, Step),
    after_copy: impl FnOnce(&Path),
    commit: impl FnOnce() -> Result<(), String>,
) -> Result<MoveReport, String> {
    progress(0, Step::Scanning);
    if !from.is_dir() {
        return Err(format!("The current data folder does not exist: {}", from.display()));
    }
    if same_path(from, to) || to.starts_with(from) || from.starts_with(to) {
        return Err("The new folder must not be inside the current data folder or contain it.".into());
    }
    fs::create_dir_all(to).map_err(|e| format!("Cannot create {}: {e}", to.display()))?;

    let mut names = Vec::new();
    for item in fs::read_dir(from).map_err(|e| format!("Cannot read {}: {e}", from.display()))? {
        let item = item.map_err(|e| e.to_string())?;
        let name = item.file_name();
        if name.to_string_lossy().eq_ignore_ascii_case(MOVING_MARKER)
            || exclude.iter().any(|x| name.to_string_lossy().eq_ignore_ascii_case(x))
        {
            continue;
        }
        if to.join(&name).exists() {
            return Err(format!(
                "The new folder already contains \"{}\"; nothing was moved.",
                name.to_string_lossy()
            ));
        }
        names.push(PathBuf::from(name));
    }

    let mut files = Vec::new();
    for name in &names {
        collect(from, name, &mut files)?;
    }
    let total_bytes: u64 = files.iter().map(|f| f.size).sum();

    let marker = to.join(MOVING_MARKER);
    let listed: Vec<String> = names.iter().map(|n| n.to_string_lossy().into_owned()).collect();
    fs::write(&marker, serde_json::json!({ "entries": listed }).to_string())
        .map_err(|e| format!("Cannot write {}: {e}", marker.display()))?;
    let abandon = |message: String| {
        remove_entries(to, &names);
        let _ = fs::remove_file(&marker);
        Err(message)
    };

    if let Err(message) = copy_all(from, to, &names, &files, total_bytes, &mut progress) {
        return abandon(message);
    }
    after_copy(to);

    progress(99, Step::Verifying);
    if let Err(message) = verify(to, &names, &files, total_bytes) {
        return abandon(message);
    }
    // From here on the copy is the data: a crash or a closed window while the
    // originals are deleted must not leave the app pointing at a half-deleted folder.
    if let Err(message) = commit() {
        return abandon(message);
    }
    let _ = fs::remove_file(&marker);

    progress(99, Step::Cleaning);
    let mut leftovers = Vec::new();
    for name in &names {
        let path = from.join(name);
        let result = if path.is_dir() { fs::remove_dir_all(&path) } else { fs::remove_file(&path) };
        if let Err(e) = result {
            leftovers.push(format!("{}: {e}", path.display()));
        }
    }
    progress(100, Step::Cleaning);
    Ok(MoveReport {
        files: files.len() as u64,
        bytes: total_bytes,
        leftovers,
    })
}

fn collect(root: &Path, relative: &Path, out: &mut Vec<Entry>) -> Result<(), String> {
    let path = root.join(relative);
    let meta = fs::symlink_metadata(&path).map_err(|e| format!("Cannot read {}: {e}", path.display()))?;
    if meta.file_type().is_symlink() {
        return Err(format!("Links are not supported: {}", path.display()));
    }
    if meta.is_dir() {
        for item in fs::read_dir(&path).map_err(|e| format!("Cannot read {}: {e}", path.display()))? {
            let item = item.map_err(|e| e.to_string())?;
            collect(root, &relative.join(item.file_name()), out)?;
        }
    } else {
        out.push(Entry {
            relative: relative.to_path_buf(),
            size: meta.len(),
        });
    }
    Ok(())
}

fn copy_all(
    from: &Path,
    to: &Path,
    names: &[PathBuf],
    files: &[Entry],
    total_bytes: u64,
    progress: &mut impl FnMut(u8, Step),
) -> Result<(), String> {
    // Empty directories too, so the copy has the same shape.
    for name in names {
        if from.join(name).is_dir() {
            copy_dirs(&from.join(name), &to.join(name))?;
        }
    }
    let mut done = 0u64;
    let mut last = u8::MAX;
    let mut buffer = vec![0u8; 1 << 20];
    for entry in files {
        let source = from.join(&entry.relative);
        let target = to.join(&entry.relative);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Cannot create {}: {e}", parent.display()))?;
        }
        let mut input = File::open(&source).map_err(|e| format!("Cannot read {}: {e}", source.display()))?;
        let mut output = File::create(&target).map_err(|e| format!("Cannot write {}: {e}", target.display()))?;
        loop {
            let read = input.read(&mut buffer).map_err(|e| format!("Cannot read {}: {e}", source.display()))?;
            if read == 0 {
                break;
            }
            output
                .write_all(&buffer[..read])
                .map_err(|e| format!("Cannot write {}: {e}", target.display()))?;
            done += read as u64;
            let percent = if total_bytes == 0 { 99 } else { (done * 99 / total_bytes) as u8 };
            if percent != last {
                last = percent;
                progress(percent, Step::Copying);
            }
        }
        output.sync_all().map_err(|e| format!("Cannot write {}: {e}", target.display()))?;
    }
    Ok(())
}

fn copy_dirs(from: &Path, to: &Path) -> Result<(), String> {
    fs::create_dir_all(to).map_err(|e| format!("Cannot create {}: {e}", to.display()))?;
    for item in fs::read_dir(from).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        if item.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            copy_dirs(&item.path(), &to.join(item.file_name()))?;
        }
    }
    Ok(())
}

fn verify(to: &Path, names: &[PathBuf], files: &[Entry], total_bytes: u64) -> Result<(), String> {
    let mut copied = Vec::new();
    for name in names {
        collect(to, name, &mut copied).map_err(|e| format!("Checking the copy failed: {e}"))?;
    }
    let copied_bytes: u64 = copied.iter().map(|f| f.size).sum();
    if copied.len() != files.len() || copied_bytes != total_bytes {
        return Err(format!(
            "The copy does not match the original ({} of {} files, {} of {} bytes); nothing was moved.",
            copied.len(),
            files.len(),
            copied_bytes,
            total_bytes
        ));
    }
    for entry in files {
        let size = fs::metadata(to.join(&entry.relative)).map(|m| m.len()).ok();
        if size != Some(entry.size) {
            return Err(format!(
                "The copy of {} does not match the original; nothing was moved.",
                entry.relative.display()
            ));
        }
    }
    Ok(())
}

fn remove_entries(root: &Path, names: &[PathBuf]) {
    for name in names {
        let path = root.join(name);
        if path.is_dir() {
            let _ = fs::remove_dir_all(&path);
        } else {
            let _ = fs::remove_file(&path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    static COUNTER: AtomicU32 = AtomicU32::new(0);

    fn temp_root() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "risupost-move-test-{}-{}",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn fill(dir: &Path) {
        fs::create_dir_all(dir.join("save/sub")).unwrap();
        fs::create_dir_all(dir.join("backups/empty")).unwrap();
        fs::write(dir.join("save/a.bin"), vec![1u8; 3_000_000]).unwrap();
        fs::write(dir.join("save/sub/b.txt"), "hello").unwrap();
        fs::write(dir.join("desktop-port"), "16001").unwrap();
        fs::write(dir.join(CONFIG_FILE), "{}").unwrap();
    }

    #[test]
    fn early_start_requires_an_available_location_and_no_move() {
        let root = temp_root();
        let mut config = Config::default();
        assert!(config.can_start_early());
        config.current = Some(root.join("disconnected"));
        assert!(!config.can_start_early());
        fs::write(root.join("file"), "").unwrap();
        config.current = Some(root.join("file"));
        assert!(!config.can_start_early());
        config.current = Some(root.clone());
        assert!(config.can_start_early());
        config.pending = Some(Pending { target: root.join("other"), mode: "move".into() });
        assert!(!config.can_start_early());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn moves_verifies_and_removes_the_original() {
        let root = temp_root();
        let from = root.join("from");
        let to = root.join("to");
        fill(&from);
        let mut seen = Vec::new();
        let report = move_data(&from, &to, &[CONFIG_FILE], |p, _| seen.push(p), || Ok(())).unwrap();
        assert_eq!(report.files, 3);
        assert_eq!(report.bytes, 3_000_000 + 5 + 5);
        assert!(report.leftovers.is_empty());
        assert_eq!(fs::read(to.join("save/sub/b.txt")).unwrap(), b"hello");
        assert!(to.join("backups/empty").is_dir());
        assert!(!to.join(CONFIG_FILE).exists());
        assert!(!from.join("save").exists());
        assert!(from.join(CONFIG_FILE).exists());
        assert_eq!(seen.last(), Some(&100));
        assert!(!interrupted_move(&to));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn marks_the_target_until_the_move_is_recorded() {
        let root = temp_root();
        let from = root.join("from");
        let to = root.join("to");
        fill(&from);
        // A leftover marker in the source is never carried along.
        fs::write(from.join(MOVING_MARKER), "{}").unwrap();
        let mut during = None;
        let mut steps = Vec::new();
        move_data_with(
            &from,
            &to,
            &[CONFIG_FILE],
            |_, step| steps.push(step),
            |to| during = Some(fs::read_to_string(to.join(MOVING_MARKER)).unwrap()),
            || {
                assert!(interrupted_move(&to));
                Ok(())
            },
        )
        .unwrap();
        let listed: serde_json::Value = serde_json::from_str(&during.unwrap()).unwrap();
        let mut entries: Vec<String> = listed["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap().to_string())
            .collect();
        entries.sort();
        assert_eq!(entries, ["backups", "desktop-port", "save"]);
        assert!(!interrupted_move(&to));
        assert_eq!(steps.first(), Some(&Step::Scanning));
        assert!(steps.contains(&Step::Copying) && steps.contains(&Step::Verifying));
        assert_eq!(steps.last(), Some(&Step::Cleaning));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn refuses_a_target_with_the_same_entries() {
        let root = temp_root();
        let from = root.join("from");
        let to = root.join("to");
        fill(&from);
        fs::create_dir_all(to.join("save")).unwrap();
        fs::write(to.join("save/other.bin"), "other").unwrap();
        let error = move_data(&from, &to, &[CONFIG_FILE], |_, _| {}, || Ok(())).unwrap_err();
        assert!(error.contains("already contains"));
        assert!(from.join("save/a.bin").is_file());
        assert_eq!(fs::read(to.join("save/other.bin")).unwrap(), b"other");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn failed_verification_keeps_the_original_and_cleans_the_copy() {
        let root = temp_root();
        let from = root.join("from");
        let to = root.join("to");
        fill(&from);
        fs::create_dir_all(&to).unwrap();
        fs::write(to.join("unrelated.txt"), "keep").unwrap();
        let error = move_data_with(&from, &to, &[CONFIG_FILE], |_, _| {}, |to| {
            fs::write(to.join("save/a.bin"), "truncated").unwrap();
        }, || panic!("must not commit a bad copy"))
        .unwrap_err();
        assert!(error.contains("does not match"));
        assert_eq!(fs::metadata(from.join("save/a.bin")).unwrap().len(), 3_000_000);
        assert!(from.join("desktop-port").is_file());
        assert!(!to.join("save").exists());
        assert!(!to.join("desktop-port").exists());
        assert!(to.join("unrelated.txt").is_file());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn refuses_nested_folders() {
        let root = temp_root();
        let from = root.join("from");
        fill(&from);
        assert!(move_data(&from, &from.join("inner"), &[], |_, _| {}, || Ok(())).is_err());
        assert!(from.join("save/a.bin").is_file());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn failed_commit_keeps_the_original_and_cleans_the_copy() {
        let root = temp_root();
        let from = root.join("from");
        let to = root.join("to");
        fill(&from);
        let error = move_data(&from, &to, &[CONFIG_FILE], |_, _| {}, || Err("disk full".into())).unwrap_err();
        assert_eq!(error, "disk full");
        assert_eq!(fs::metadata(from.join("save/a.bin")).unwrap().len(), 3_000_000);
        assert!(!to.join("save").exists());
        assert!(!interrupted_move(&to));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn config_round_trips() {
        let root = temp_root();
        let config = Config {
            current: Some(root.join("x")),
            pending: Some(Pending { target: root.join("y"), mode: "move".into() }),
            last_result: None,
        };
        write_config(&root, &config).unwrap();
        let read = read_config(&root);
        assert_eq!(read.current, config.current);
        assert_eq!(read.pending.unwrap().target, root.join("y"));
        let _ = fs::remove_dir_all(&root);
    }
}
