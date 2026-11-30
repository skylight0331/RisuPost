//! The C entry points end to end on the host: start from a payload.zip like
//! the app bundle's, GET /, flush, hand over an opened file, stop. (The iOS
//! targets themselves are built and run only in CI: .github/workflows/ios.yml.)

use risupost_ios::*;
use std::ffi::{c_char, CString};
use std::io::{Read, Write};
use std::time::Duration;

fn temp_dir() -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("risupost-ios-host-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
    std::fs::create_dir_all(&d).unwrap();
    d
}

/// A stored (uncompressed) zip with one entry, `dist/index.html`.
fn write_payload(path: &std::path::Path, html: &[u8]) {
    fn crc32(data: &[u8]) -> u32 {
        let mut c = 0xFFFF_FFFFu32;
        for &b in data {
            c ^= b as u32;
            for _ in 0..8 {
                c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 };
            }
        }
        !c
    }
    let name = b"dist/index.html";
    let crc = crc32(html);
    let mut z = Vec::new();
    // local file header
    z.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
    z.extend_from_slice(&[20, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    z.extend_from_slice(&crc.to_le_bytes());
    z.extend_from_slice(&(html.len() as u32).to_le_bytes());
    z.extend_from_slice(&(html.len() as u32).to_le_bytes());
    z.extend_from_slice(&(name.len() as u16).to_le_bytes());
    z.extend_from_slice(&0u16.to_le_bytes());
    z.extend_from_slice(name);
    z.extend_from_slice(html);
    let cd_start = z.len();
    // central directory
    z.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
    z.extend_from_slice(&[20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    z.extend_from_slice(&crc.to_le_bytes());
    z.extend_from_slice(&(html.len() as u32).to_le_bytes());
    z.extend_from_slice(&(html.len() as u32).to_le_bytes());
    z.extend_from_slice(&(name.len() as u16).to_le_bytes());
    z.extend_from_slice(&[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    z.extend_from_slice(name);
    let cd_len = z.len() - cd_start;
    // end of central directory
    z.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    z.extend_from_slice(&[0, 0, 0, 0, 1, 0, 1, 0]);
    z.extend_from_slice(&(cd_len as u32).to_le_bytes());
    z.extend_from_slice(&(cd_start as u32).to_le_bytes());
    z.extend_from_slice(&0u16.to_le_bytes());
    std::fs::write(path, z).unwrap();
}

fn get(port: i32, path: &str) -> String {
    let mut s = std::net::TcpStream::connect(("127.0.0.1", port as u16)).unwrap();
    s.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
    write!(s, "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n").unwrap();
    let mut out = String::new();
    let _ = s.read_to_string(&mut out);
    out
}

fn c(s: &str) -> CString {
    CString::new(s).unwrap()
}

#[test]
fn start_serve_flush_open_stop() {
    let root = temp_dir();
    let data = root.join("data");
    let zip = root.join("payload.zip");
    write_payload(&zip, b"<!doctype html><html><body>risupost ios host test</body></html>");
    let opened = root.join("incoming-1");
    std::fs::write(&opened, b"x").unwrap();

    let (d, z, t, n, v) = (c(&data.to_string_lossy()), c(&zip.to_string_lossy()), c(&"ab".repeat(32)), c("Host"), c("0.8.0"));
    unsafe { risupost_ios_init(d.as_ptr()) };
    let port = unsafe { risupost_ios_start(d.as_ptr(), z.as_ptr(), 6117, 40, t.as_ptr(), n.as_ptr(), v.as_ptr()) };
    if port < 0 {
        let mut buf = [0 as c_char; 512];
        unsafe { risupost_ios_last_error(buf.as_mut_ptr(), buf.len()) };
        panic!("start failed: {}", unsafe { std::ffi::CStr::from_ptr(buf.as_ptr()) }.to_string_lossy());
    }
    assert!((6117..6157).contains(&port), "port {port}");
    assert_eq!(risupost_ios_port(), port);
    // Starting again returns the running server.
    assert_eq!(unsafe { risupost_ios_start(d.as_ptr(), z.as_ptr(), 6117, 40, t.as_ptr(), n.as_ptr(), v.as_ptr()) }, port);

    let page = get(port, "/");
    assert!(page.starts_with("HTTP/1.1 200"), "{page}");
    assert!(page.contains("risupost ios host test"));

    assert!(risupost_ios_flush(5_000));
    risupost_ios_set_visible(false);
    risupost_ios_release_memory();
    risupost_ios_set_visible(true);

    let (p, name) = (c(&opened.to_string_lossy()), c("Card.png"));
    assert!(unsafe { risupost_ios_open_file(p.as_ptr(), name.as_ptr()) });
    let bad = c("notes.txt");
    assert!(!unsafe { risupost_ios_open_file(p.as_ptr(), bad.as_ptr()) });

    assert!(risupost_ios_stop(30_000));
    assert_eq!(risupost_ios_port(), 0);
    assert!(data.join("logs").join("server.log").is_file());
    // The same port is free again for the next launch (origin stays the same).
    let again = unsafe { risupost_ios_start(d.as_ptr(), z.as_ptr(), port as u16, 1, t.as_ptr(), n.as_ptr(), v.as_ptr()) };
    assert_eq!(again, port);
    assert!(risupost_ios_stop(30_000));
    let _ = std::fs::remove_dir_all(root);
}
