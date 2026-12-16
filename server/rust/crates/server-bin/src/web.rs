//! Installable, personal web edition. Its entry point cannot fall through
//! to the development server's all-interfaces defaults, even if renamed.
use risupost_server::{logging, server, web_host, AppZip, Config};
use std::{env, fs, io, path::PathBuf, process::Command};

fn data_home() -> io::Result<PathBuf> {
    let path = if let Some(dir) = env::var_os("RISUPOST_WEB_DATA") {
        PathBuf::from(dir)
    } else if cfg!(windows) {
        PathBuf::from(env::var_os("LOCALAPPDATA").ok_or(io::ErrorKind::NotFound)?)
            .join("RisuPost-Web")
    } else {
        env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
            .ok_or(io::ErrorKind::NotFound)?
            .join("risupost-web")
    };
    if !path.is_absolute() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "RISUPOST_WEB_DATA must be absolute",
        ));
    }
    let mut dirs = fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut dirs, 0o700);
    dirs.recursive(true).create(&path)?;
    fs::canonicalize(path)
}

fn open_browser(port: u16) {
    let url = format!("http://127.0.0.1:{port}/");
    #[cfg(windows)]
    let _ = Command::new("rundll32.exe")
        .arg("url.dll,FileProtocolHandler")
        .arg(url)
        .spawn();
    #[cfg(not(windows))]
    if env::var_os("DISPLAY").is_some() || env::var_os("WAYLAND_DISPLAY").is_some() {
        let _ = Command::new("xdg-open").arg(url).spawn();
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut launch = true;
    let mut follow_stdin = false;
    for arg in env::args().skip(1) {
        match arg.as_str() {
            "--no-open" => launch = false,
            "--exit-on-stdin-close" => follow_stdin = true,
            "--version" => {
                println!("RisuPost Web {}", env!("CARGO_PKG_VERSION"));
                return Ok(());
            }
            "--help" | "-h" => {
                println!("risupost-web [--no-open]\nListens on 127.0.0.1:6138. Optional settings: RISUPOST_WEB_PORT, RISUPOST_WEB_DATA (absolute), RISUPOST_WEB_ORIGIN (private HTTPS reverse proxy).");
                return Ok(());
            }
            _ => return Err("Unexpected option. Use --help.".into()),
        }
    }
    let origin = web_host::canonical_origin(&env::var("RISUPOST_WEB_ORIGIN").unwrap_or_default())?;
    let port = env::var("RISUPOST_WEB_PORT")
        .unwrap_or_else(|_| "6138".into())
        .parse::<u16>()?;
    if port < 1024 {
        return Err("Use a port between 1024 and 65535.".into());
    }
    let exe = env::current_exe()?;
    let root = exe
        .parent()
        .ok_or("Cannot find the web application folder")?;
    let zip = root.join("dist.zip");
    if !zip.is_file() {
        return Err("Extract dist.zip next to the application and keep it zipped.".into());
    }
    let data = data_home()?;
    let lock = fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .open(data.join(".web.lock"))?;
    lock.try_lock()
        .map_err(|_| "This web library is already open in another server.")?;
    if data.join("desktop-port").exists()
        || data.join("save").exists() && !data.join(".web-library").exists()
    {
        return Err(
            "Choose a separate empty folder. Use backup and restore to transfer existing data."
                .into(),
        );
    }
    fs::write(data.join(".web-library"), b"RisuPost Web\n")?;
    logging::init();
    let env_map: std::collections::HashMap<String, String> = std::env::vars().collect();
    let mut cfg = Config::from_map(env_map, data.clone());
    cfg.host = Some("127.0.0.1".into());
    cfg.port = port;
    cfg.app_root = root.to_owned();
    cfg.app_zip = Some(AppZip {
        path: zip,
        offset: 0,
        length: None,
        prefer_gzip: true,
    });
    cfg.tunnel_disabled = true;
    cfg.update_check = false;
    cfg.web_origin = Some(origin.clone());
    let rt = server::runtime()?;
    let stop = async move {
        if !follow_stdin {
            shutdown().await;
            return;
        }
        let (tx, rx) = tokio::sync::oneshot::channel();
        std::thread::spawn(move || {
            let _ = io::copy(&mut io::stdin(), &mut io::sink());
            let _ = tx.send(());
        });
        tokio::select! {
            _ = shutdown() => {},
            _ = rx => {},
        }
    };
    rt.block_on(server::run(cfg, stop, move |port| {
        println!(
            "\nRisuPost Web {}  http://127.0.0.1:{port}/",
            env!("CARGO_PKG_VERSION")
        );
        println!("Data: {}\nPress Ctrl+C to save and stop.", data.display());
        if !origin.is_empty() {
            println!("Allowed private HTTPS origin: {origin}");
        }
        if launch {
            open_browser(port);
        }
    }))?;
    drop(lock);
    Ok(())
}

async fn shutdown() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let mut term = signal(SignalKind::terminate()).expect("SIGTERM");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {},
            _ = term.recv() => {},
        }
    }
    #[cfg(windows)]
    {
        let mut close = tokio::signal::windows::ctrl_close().expect("console close");
        let mut interrupt = tokio::signal::windows::ctrl_break().expect("console break");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {},
            _ = close.recv() => {},
            _ = interrupt.recv() => {},
        }
    }
}
