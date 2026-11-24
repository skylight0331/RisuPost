//! The service can stop and start the server again in one process.
use risupost_android::{android_config, start_server, stop_server};
use std::io::{Read, Write};
use std::time::Duration;

fn http(port: u16, method: &str, path: &str, headers: &str, body: &str) -> String {
    let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
    s.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
    write!(
        s,
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n{headers}Content-Length: {}\r\n\r\n{body}",
        body.len()
    )
    .unwrap();
    let mut out = String::new();
    let _ = s.read_to_string(&mut out);
    out
}

fn get(port: u16, path: &str) -> String {
    http(port, "GET", path, "", "")
}

/// The page's shell login (token injected by MainActivity), then /api/app/info.
fn shell_login_info(port: u16, token: &str) -> String {
    let r = http(port, "POST", "/api/shell-login", "Content-Type: application/json\r\n", &format!("{{\"token\":\"{token}\"}}"));
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let jwt = r.split("\"token\":\"").nth(1).and_then(|t| t.split('"').next()).expect("jwt").to_string();
    http(port, "GET", "/api/app/info", &format!("risu-auth: {jwt}\r\n"), "")
}

#[test]
fn start_stop_start() {
    let dir = std::env::temp_dir().join(format!("risupost-android-restart-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let cfg = || android_config(dir.to_string_lossy().into(), dir.to_string_lossy().into(), None, 0, "t".repeat(64), "Test phone".into());

    let p1 = start_server(cfg()).unwrap();
    assert_eq!(start_server(cfg()).unwrap(), p1, "second start returns the running port");
    let hello = get(p1, "/api/sync/hello");
    assert!(hello.starts_with("HTTP/1.1 200"), "{hello}");
    assert!(hello.contains("\"protocol\":6") && hello.contains("Test phone"), "{hello}");
    let info = shell_login_info(p1, &"t".repeat(64));
    assert!(info.starts_with("HTTP/1.1 200") && info.contains("\"platform\":\"android\""), "{info}");
    let id1 = std::fs::read_to_string(dir.join("save/__instance_id")).unwrap();
    assert!(stop_server(Duration::from_secs(20)));
    assert!(stop_server(Duration::from_secs(1)), "stop with nothing running");

    let p2 = start_server(cfg()).unwrap();
    let hello = get(p2, "/api/sync/hello");
    assert!(hello.starts_with("HTTP/1.1 200"), "{hello}");
    assert_eq!(std::fs::read_to_string(dir.join("save/__instance_id")).unwrap(), id1);
    assert!(stop_server(Duration::from_secs(20)));
    let _ = std::fs::remove_dir_all(&dir);
}
