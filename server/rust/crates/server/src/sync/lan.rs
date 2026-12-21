//! Port of `server/node/sync/lan.cjs`: a second listener open to the local
//! network that serves only the sync routes and the login a new device
//! needs to pair (`ALLOWED_PATHS`, enforced before routing), and the UDP
//! discovery responder / probe. Both wait on sockets only (no polling).

use crate::lock::LockExt;
use axum::extract::Request;
use axum::response::IntoResponse;
use axum::Router;
use serde_json::json;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};
use tokio::net::UdpSocket;
use tokio::sync::watch;

pub const DEFAULT_SYNC_PORT: u16 = 16100;
pub const DEFAULT_DISCOVERY_PORT: u16 = 16101;
pub const PROBE: &[u8] = b"risupost-sync-probe-v1";

const SYNC_PATHS: &[&str] = &[
    "hello", "pair", "version", "question", "index", "entities", "apply", "apply-blocks",
    "base", "blobs", "blobs/read", "blobs/write",
];

/// `ALLOWED_PATHS` (exact pathname match, query ignored).
pub fn is_allowed(url: &str) -> bool {
    let path = url.split('?').next().unwrap_or("");
    if path == "/api/login" {
        return true;
    }
    match path.strip_prefix("/api/sync/") {
        Some(rest) => SYNC_PATHS.contains(&rest) || rest.strip_prefix("watch/").is_some_and(|n| {
            !n.is_empty() && n.len() <= 20 && n.bytes().all(|c| c.is_ascii_digit()) && n.parse::<u64>().is_ok()
        }),
        None => false,
    }
}

/// Tailscale hands out addresses from the carrier-grade NAT range 100.64.0.0/10.
pub fn is_tailscale_address(address: &str) -> bool {
    let mut parts = address.split('.').map(|p| p.parse::<f64>().unwrap_or(f64::NAN));
    let a = parts.next().unwrap_or(f64::NAN);
    let b = parts.next().unwrap_or(f64::NAN);
    a == 100.0 && (64.0..=127.0).contains(&b)
}

#[derive(Clone, Debug)]
pub struct Network {
    pub address: String,
    pub broadcast: String,
    pub kind: &'static str,
}

/// IPv4 addresses of this machine on its networks, with their broadcast addresses.
pub fn local_networks() -> Vec<Network> {
    let mut out = Vec::new();
    let Ok(ifs) = if_addrs::get_if_addrs() else { return out };
    for i in ifs {
        if i.is_loopback() {
            continue;
        }
        if let if_addrs::IfAddr::V4(v4) = &i.addr {
            let a = v4.ip.octets();
            let m = v4.netmask.octets();
            let b = Ipv4Addr::new(a[0] | !m[0], a[1] | !m[1], a[2] | !m[2], a[3] | !m[3]);
            let address = v4.ip.to_string();
            let kind = if is_tailscale_address(&address) { "tailscale" } else { "lan" };
            out.push(Network { address, broadcast: b.to_string(), kind });
        }
    }
    out
}

pub fn discovery_port(env: &std::collections::HashMap<String, String>) -> u16 {
    env.get("POCKETRISU_SYNC_DISCOVERY_PORT").and_then(|v| v.trim().parse::<f64>().ok()).filter(|n| *n > 0.0 && *n < 65536.0).map(|n| n as u16).unwrap_or(DEFAULT_DISCOVERY_PORT)
}

struct Running {
    port: u16,
    stop: watch::Sender<bool>,
}

pub struct Lan {
    app_tag: &'static str,
    device_id: String,
    name: String,
    discovery_port: u16,
    running: Mutex<Option<Running>>,
}

#[derive(Clone, Debug)]
pub struct LanState {
    pub enabled: bool,
    pub port: Option<u16>,
    pub addresses: Vec<(String, &'static str)>,
    pub tailscale: bool,
}

/// Best-effort cached Tailscale MagicDNS hostname (`<host>.<tailnet>.ts.net`),
/// queried via `tailscale status --json` at most once every 60 seconds.
pub fn tailscale_dns_name() -> Option<String> {
    static CACHE: LazyLock<Mutex<Option<(Instant, Option<String>)>>> = LazyLock::new(|| Mutex::new(None));
    if let Ok(guard) = CACHE.lock() {
        if let Some((at, ref cached)) = *guard {
            if at.elapsed() < Duration::from_secs(60) {
                return cached.clone();
            }
        }
    }
    let found = (|| -> Option<String> {
        let mut cmd = std::process::Command::new("tailscale");
        cmd.args(["status", "--json"])
            .stdin(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let out = cmd.output().ok()?;
        if !out.status.success() {
            return None;
        }
        let val: serde_json::Value = serde_json::from_slice(&out.stdout).ok()?;
        let dns = val
            .get("Self")
            .and_then(|s| s.get("DNSName"))
            .and_then(|d| d.as_str())?
            .trim()
            .trim_end_matches('.')
            .to_string();
        if dns.is_empty() { None } else { Some(dns) }
    })();
    if let Ok(mut guard) = CACHE.lock() {
        *guard = Some((Instant::now(), found.clone()));
    }
    found
}

impl LanState {
    pub fn to_json(&self) -> serde_json::Value {
        let ts_dns = if self.tailscale { tailscale_dns_name() } else { None };
        json!({
            "enabled": self.enabled,
            "port": self.port,
            "addresses": self.addresses.iter().map(|(u, k)| json!({"url": u, "kind": k})).collect::<Vec<_>>(),
            "tailscale": self.tailscale,
            "tailscaleDns": ts_dns,
        })
    }
}

/// Requests outside the sync routes never reach the app.
async fn gate(req: Request, next: axum::middleware::Next) -> axum::response::Response {
    let pq = req.uri().path_and_query().map(|p| p.as_str().to_string()).unwrap_or_default();
    if !is_allowed(&pq) {
        let body = serde_json::to_vec(&json!({"error": "Not available on the sync listener"})).unwrap();
        return (axum::http::StatusCode::NOT_FOUND, [(axum::http::header::CONTENT_TYPE, "application/json")], body).into_response();
    }
    next.run(req).await
}

impl Lan {
    pub fn new(app_tag: &'static str, device_id: String, name: String, discovery_port: u16) -> Lan {
        Lan { app_tag, device_id, name, discovery_port, running: Mutex::new(None) }
    }

    /// enable(wantedPort): binds 0.0.0.0, serves `app` behind the path gate, answers probes.
    pub async fn enable(self: &Arc<Self>, wanted: u16, app: Router) -> Result<LanState, String> {
        if let Some(r) = self.running.lock_or_recover().as_ref() {
            if r.port == wanted {
                return Ok(self.state());
            }
        }
        self.disable();
        let listener = tokio::net::TcpListener::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, wanted))).await.map_err(|e| lan_bind_error(&e, wanted))?;
        let port = listener.local_addr().map(|a| a.port()).unwrap_or(wanted);
        let (stop, mut rx) = watch::channel(false);
        let gated = app.layer(axum::middleware::from_fn(gate));
        let mut rx2 = rx.clone();
        tokio::spawn(async move {
            let serve = axum::serve(listener, gated.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(async move {
                let _ = rx.changed().await;
            });
            let _ = std::future::IntoFuture::into_future(serve).await;
        });
        // Discovery is a convenience: without it, pairing by address still works.
        match bind_udp(self.discovery_port, true) {
            Ok(sock) => {
                let reply = serde_json::to_vec(&json!({"app": self.app_tag, "deviceId": self.device_id, "name": self.name, "port": port})).unwrap();
                tokio::spawn(async move {
                    let mut buf = [0u8; 512];
                    loop {
                        tokio::select! {
                            r = sock.recv_from(&mut buf) => {
                                let Ok((n, from)) = r else { continue };
                                if &buf[..n] == PROBE {
                                    let _ = sock.send_to(&reply, from).await;
                                }
                            }
                            _ = rx2.changed() => break,
                        }
                    }
                });
            }
            Err(e) => log::warn!("[Sync] Discovery responder unavailable: {e}"),
        }
        *self.running.lock_or_recover() = Some(Running { port, stop });
        log::info!("[Sync] Accepting devices on the local network, port {port}");
        Ok(self.state())
    }

    pub fn disable(&self) {
        if let Some(r) = self.running.lock_or_recover().take() {
            let _ = r.stop.send(true);
        }
    }

    pub fn state(&self) -> LanState {
        let networks = local_networks();
        let port = self.running.lock_or_recover().as_ref().map(|r| r.port);
        let mut addresses: Vec<(String, &'static str)> = match port {
            Some(p) => networks.iter().map(|n| (format!("http://{}:{p}", n.address), n.kind)).collect(),
            None => Vec::new(),
        };
        addresses.sort_by_key(|(_, k)| if *k == "lan" { 0 } else { 1 });
        LanState { enabled: port.is_some(), port, addresses, tailscale: networks.iter().any(|n| n.kind == "tailscale") }
    }

    pub fn own_addresses(&self) -> Vec<String> {
        self.state().addresses.into_iter().map(|(u, _)| u).collect()
    }

    /// Devices on the local network that accept sync, other than this one:
    /// (deviceId, name, url).
    pub async fn discover(&self, timeout: Duration) -> Vec<(String, String, String)> {
        let mut found: indexmap::IndexMap<String, (String, String)> = indexmap::IndexMap::new();
        let Ok(sock) = bind_udp(0, false) else { return Vec::new() };
        let _ = sock.set_broadcast(true);
        let mut targets: indexmap::IndexSet<String> = indexmap::IndexSet::new();
        targets.insert("127.0.0.1".into());
        targets.insert("255.255.255.255".into());
        for n in local_networks().into_iter().filter(|n| n.kind == "lan") {
            targets.insert(n.broadcast);
        }
        for t in &targets {
            if let Ok(ip) = t.parse::<Ipv4Addr>() {
                let _ = sock.send_to(PROBE, SocketAddr::from((ip, self.discovery_port))).await;
            }
        }
        let deadline = tokio::time::Instant::now() + timeout;
        let mut buf = vec![0u8; 2048];
        loop {
            let r = tokio::time::timeout_at(deadline, sock.recv_from(&mut buf)).await;
            let Ok(Ok((n, from))) = r else {
                if r.is_err() {
                    break;
                }
                continue;
            };
            let Ok(reply) = serde_json::from_slice::<serde_json::Value>(&buf[..n]) else { continue };
            let Some(id) = reply.get("deviceId").and_then(|v| v.as_str()) else { continue };
            let port = reply.get("port").and_then(|v| v.as_f64()).filter(|p| p.fract() == 0.0);
            if reply.get("app").and_then(|v| v.as_str()) != Some(self.app_tag) || id == self.device_id || port.is_none() {
                continue;
            }
            let name = match reply.get("name") {
                Some(serde_json::Value::String(s)) => s.clone(),
                None | Some(serde_json::Value::Null) => String::new(),
                Some(other) => other.to_string(),
            };
            let host = match from.ip() {
                std::net::IpAddr::V6(v6) => v6.to_ipv4_mapped().map(|v| v.to_string()).unwrap_or_else(|| v6.to_string()),
                std::net::IpAddr::V4(v4) => v4.to_string(),
            };
            found.insert(id.to_string(), (name, format!("http://{host}:{}", port.unwrap() as i64)));
        }
        found.into_iter().map(|(id, (name, url))| (id, name, url)).collect()
    }
}

fn lan_bind_error(e: &std::io::Error, port: u16) -> String {
    match e.kind() {
        std::io::ErrorKind::AddrInUse => format!("listen EADDRINUSE: address already in use 0.0.0.0:{port}"),
        std::io::ErrorKind::PermissionDenied => format!("listen EACCES: permission denied 0.0.0.0:{port}"),
        _ => e.to_string(),
    }
}

fn bind_udp(port: u16, reuse: bool) -> std::io::Result<UdpSocket> {
    let s = socket2::Socket::new(socket2::Domain::IPV4, socket2::Type::DGRAM, Some(socket2::Protocol::UDP))?;
    if reuse {
        s.set_reuse_address(true)?;
    }
    s.bind(&SocketAddr::from((Ipv4Addr::UNSPECIFIED, port)).into())?;
    s.set_nonblocking(true)?;
    UdpSocket::from_std(s.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn allowed_paths() {
        for p in ["/api/sync/hello", "/api/sync/blobs/read?x=1", "/api/login", "/api/sync/apply", "/api/sync/question", "/api/sync/watch/7?x=1", "/api/sync/apply-blocks"] {
            assert!(is_allowed(p), "{p}");
        }
        for p in ["/api/sync/status", "/api/sync/hello/", "/api/read", "/", "/api/sync/blobs/x", "/api/login/", "/API/login", "/api/sync/peers", "/api/sync/undo", "/api/sync/watch/", "/api/sync/watch/-1", "/api/sync/watch/1/a", "/api/sync/events/2", "/api/sync/watch/18446744073709551616"] {
            assert!(!is_allowed(p), "{p}");
        }
    }
    #[test]
    fn tailscale() {
        assert!(is_tailscale_address("100.64.0.1"));
        assert!(is_tailscale_address("100.127.255.255"));
        assert!(!is_tailscale_address("100.63.0.1"));
        assert!(!is_tailscale_address("100.128.0.1"));
        assert!(!is_tailscale_address("192.168.0.1"));
        assert!(!is_tailscale_address("10.0.0.1"));
    }
}
