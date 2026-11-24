//! Standalone server: same env vars and cwd rules as `node server/node/server.cjs`.
//! Shuts down (flush + WAL checkpoint) on Ctrl+C / SIGTERM, and when stdin
//! closes if `RISUPOST_EXIT_ON_STDIN_CLOSE=1` (the shells' contract).

use risupost_server::{logging, server, Config};

fn main() {
    logging::init();
    let cfg = Config::from_env();
    let watch_stdin = cfg.exit_on_stdin_close;
    let rt = match server::runtime() {
        Ok(rt) => rt,
        Err(e) => {
            eprintln!("[Server] runtime: {e}");
            std::process::exit(1);
        }
    };
    let code = rt.block_on(async move {
        let (tx, rx) = tokio::sync::oneshot::channel::<()>();
        if watch_stdin {
            let tx_stdin = std::sync::Mutex::new(Some(tx));
            std::thread::spawn(move || {
                use std::io::Read;
                let mut buf = [0u8; 256];
                let mut stdin = std::io::stdin();
                while matches!(stdin.read(&mut buf), Ok(n) if n > 0) {}
                if let Some(tx) = tx_stdin.lock().unwrap().take() {
                    let _ = tx.send(());
                }
            });
        } else {
            std::mem::forget(tx);
        }
        let shutdown = async move {
            tokio::select! {
                _ = rx => log::info!("[Server] stdin closed, flushing pending data..."),
                _ = ctrl_c() => log::info!("[Server] Received signal, flushing pending data..."),
            }
        };
        match server::run(cfg, shutdown, |_| {}).await {
            Ok(()) => 0,
            Err(e) => {
                log::error!("[Server] Failed to start server : {e}");
                1
            }
        }
    });
    std::process::exit(code);
}

async fn ctrl_c() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let mut term = signal(SignalKind::terminate()).expect("sigterm");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {},
            _ = term.recv() => {},
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}
