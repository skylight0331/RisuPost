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

fn is_virtual_adapter_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.contains("vethernet")
        || lower.contains("wsl")
        || lower.contains("docker")
        || lower.contains("hyper-v")
        || lower.contains("vmware")
        || lower.contains("vmnet")
        || lower.contains("vbox")
        || lower.starts_with("virbr")
        || lower.starts_with("br-")
        || lower.contains("virtual")
}

/// IPv4 addresses of this machine on its private/Tailscale networks, filtered
/// to exclude link-local (169.254.x.x), public, and non-routable adapters, and
/// ordered so real physical Wi-Fi/Ethernet LANs rank ahead of virtual bridges.
pub fn local_networks() -> Vec<Network> {
    let mut out: Vec<(u8, Network)> = Vec::new();
    let Ok(ifs) = if_addrs::get_if_addrs() else { return Vec::new() };
    for i in ifs {
        if i.is_loopback() {
            continue;
        }
        if let if_addrs::IfAddr::V4(v4) = &i.addr {
            if v4.ip.is_link_local() || v4.ip.is_unspecified() || v4.ip.is_broadcast() {
                continue;
            }
            let a = v4.ip.octets();
            let address = v4.ip.to_string();
            let is_ts = is_tailscale_address(&address);
            let is_private_lan = a[0] == 10 || (a[0] == 192 && a[1] == 168) || (a[0] == 172 && (16..=31).contains(&a[1]));
            if !is_ts && !is_private_lan {
                continue;
            }
            let m = v4.netmask.octets();
            // Skip /32 point-to-point broadcast (broadcast == own IP)
            let broadcast = if v4.netmask == Ipv4Addr::BROADCAST {
                String::new()
            } else {
                Ipv4Addr::new(a[0] | !m[0], a[1] | !m[1], a[2] | !m[2], a[3] | !m[3]).to_string()
            };
            let kind = if is_ts { "tailscale" } else { "lan" };
            let rank = if is_ts {
                3
            } else if is_virtual_adapter_name(&i.name) {
                2
            } else if a[0] == 172 && (16..=31).contains(&a[1]) {
                1
            } else {
                0
            };
            out.push((rank, Network { address, broadcast, kind }));
        }
    }
    out.sort_by_key(|(rank, _)| *rank);
    out.into_iter().map(|(_, n)| n).collect()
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

static TS_DNS_CACHE: LazyLock<Mutex<Option<(Instant, Option<String>)>>> = LazyLock::new(|| Mutex::new(None));

/// Non-blocking cached Tailscale MagicDNS lookup (never blocks a Tokio worker).
/// Use [`tailscale_dns_name_async`] in async handlers to refresh with a 1.5s timeout.
pub fn tailscale_dns_name() -> Option<String> {
    if let Ok(guard) = TS_DNS_CACHE.lock() {
        if let Some((at, ref cached)) = *guard {
            if at.elapsed() < Duration::from_secs(60) {
                return cached.clone();
            }
        }
    }
    None
}

/// Async Tailscale MagicDNS hostname (`<host>.<tailnet>.ts.net`), queried via
/// `tailscale status --json` at most once every 60 seconds with a 1.5s timeout.
pub async fn tailscale_dns_name_async() -> Option<String> {
    if let Ok(guard) = TS_DNS_CACHE.lock() {
        if let Some((at, ref cached)) = *guard {
            if at.elapsed() < Duration::from_secs(60) {
                return cached.clone();
            }
        }
    }
    #[cfg(target_os = "android")]
    {
        if let Ok(mut guard) = TS_DNS_CACHE.lock() {
            *guard = Some((Instant::now(), None));
        }
        return None;
    }
    #[cfg(not(target_os = "android"))]
    {
        let task = tokio::task::spawn_blocking(|| {
            let mut cmd = std::process::Command::new("tailscale");
            cmd.args(["status", "--json"])
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::null());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
            }
            cmd.output()
        });
        let found = match tokio::time::timeout(Duration::from_millis(1500), task).await {
            Ok(Ok(Ok(out))) if out.status.success() => serde_json::from_slice::<serde_json::Value>(&out.stdout)
                .ok()
                .and_then(|val| {
                    val.get("Self")
                        .and_then(|s| s.get("DNSName"))
                        .and_then(|d| d.as_str())
                        .map(|s| s.trim().trim_end_matches('.').to_string())
                })
                .filter(|s| !s.is_empty()),
            _ => None,
        };
        if let Ok(mut guard) = TS_DNS_CACHE.lock() {
            *guard = Some((Instant::now(), found.clone()));
        }
        found
    }
}

impl LanState {
    pub fn to_json(&self) -> serde_json::Value {
        let ts_dns = if self.tailscale { tailscale_dns_name() } else { None };
        self.to_json_with_dns(ts_dns)
    }

    pub fn to_json_with_dns(&self, ts_dns: Option<String>) -> serde_json::Value {
        json!({
            "enabled": self.enabled,
            "port": self.port,
            "addresses": self.addresses.iter().map(|(u, k)| json!({"url": u, "kind": k})).collect::<Vec<_>>(),
            "tailscale": self.tailscale,
            "tailscaleDns": ts_dns,
        })
    }

    pub async fn to_json_async(&self) -> serde_json::Value {
        let ts_dns = if self.tailscale { tailscale_dns_name_async().await } else { None };
        self.to_json_with_dns(ts_dns)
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
                    let mut consecutive_errs = 0u32;
                    loop {
                        tokio::select! {
                            r = sock.recv_from(&mut buf) => {
                                let Ok((n, from)) = r else {
                                    consecutive_errs = consecutive_errs.saturating_add(1);
                                    let backoff = (consecutive_errs.min(20) as u64) * 50;
                                    tokio::time::sleep(Duration::from_millis(backoff)).await;
                                    continue;
                                };
                                consecutive_errs = 0;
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
    /// (deviceId, name, url). Sends a second UDP probe burst after 180ms to
    /// overcome Wi-Fi broadcast packet loss.
    pub async fn discover(&self, timeout: Duration) -> Vec<(String, String, String)> {
        self.discover_inner(timeout, None).await
    }

    /// Fast targeted relocation lookup: returns immediately as soon as `target_id` answers.
    pub async fn discover_peer(&self, target_id: &str, timeout: Duration) -> Option<(String, String, String)> {
        self.discover_inner(timeout, Some(target_id)).await.into_iter().find(|(id, _, _)| id == target_id)
    }

    async fn discover_inner(&self, timeout: Duration, stop_on_id: Option<&str>) -> Vec<(String, String, String)> {
        let mut found: indexmap::IndexMap<String, (String, String, bool)> = indexmap::IndexMap::new();
        let mut sockets: Vec<(UdpSocket, Vec<SocketAddr>)> = Vec::new();
        let networks = local_networks();
        // Default wildcard socket covers loopback + default route + directed subnet broadcasts.
        if let Ok(sock) = bind_udp(0, false) {
            let _ = sock.set_broadcast(true);
            let mut targets: indexmap::IndexSet<String> = indexmap::IndexSet::new();
            targets.insert("127.0.0.1".into());
            targets.insert("255.255.255.255".into());
            for n in networks.iter().filter(|n| n.kind == "lan" && !n.broadcast.is_empty()) {
                targets.insert(n.broadcast.clone());
            }
            let addrs = targets
                .iter()
                .filter_map(|t| t.parse::<Ipv4Addr>().ok().map(|ip| SocketAddr::from((ip, self.discovery_port))))
                .collect();
            sockets.push((sock, addrs));
        }
        // On multi-NIC machines (Windows with WSL/Hyper-V/Docker/VPN adapters),
        // sending from 0.0.0.0 often routes 255.255.255.255 only out a virtual NIC.
        // Bind one extra probe socket per real LAN interface so Wi-Fi/Ethernet always transmits.
        for n in networks.iter().filter(|n| n.kind == "lan") {
            let Ok(ip) = n.address.parse::<Ipv4Addr>() else { continue };
            let Ok(sock) = bind_udp_on(ip, 0, false) else { continue };
            let _ = sock.set_broadcast(true);
            let mut addrs = Vec::with_capacity(2);
            if !n.broadcast.is_empty() {
                if let Ok(bcast) = n.broadcast.parse::<Ipv4Addr>() {
                    addrs.push(SocketAddr::from((bcast, self.discovery_port)));
                }
            }
            addrs.push(SocketAddr::from((Ipv4Addr::BROADCAST, self.discovery_port)));
            sockets.push((sock, addrs));
        }
        if sockets.is_empty() {
            return Vec::new();
        }
        async fn send_burst(sockets: &[(UdpSocket, Vec<SocketAddr>)]) {
            for (sock, addrs) in sockets {
                for addr in addrs {
                    let _ = sock.send_to(PROBE, *addr).await;
                }
            }
        }
        send_burst(&sockets).await;
        let start = tokio::time::Instant::now();
        let deadline = start + timeout;
        let mut retries: Vec<tokio::time::Instant> = Vec::new();
        if timeout > Duration::from_millis(260) {
            retries.push(start + Duration::from_millis(220));
        }
        if timeout > Duration::from_millis(750) {
            retries.push(start + Duration::from_millis(650));
        }
        let mut retry_idx = 0usize;
        let mut bufs: Vec<Vec<u8>> = (0..sockets.len()).map(|_| vec![0u8; 2048]).collect();
        loop {
            let now = tokio::time::Instant::now();
            if now >= deadline {
                break;
            }
            let wait_until = retries.get(retry_idx).copied().map(|t| t.min(deadline)).unwrap_or(deadline);
            let recv_any = async {
                use futures_util::future::select_all;
                let futs: Vec<_> = sockets
                    .iter()
                    .zip(bufs.iter_mut())
                    .map(|((sock, _), buf)| Box::pin(async move { sock.recv_from(buf).await }))
                    .collect();
                let (res, idx, _) = select_all(futs).await;
                (idx, res)
            };
            let r = tokio::time::timeout_at(wait_until, recv_any).await;
            let Ok((idx, Ok((n, from)))) = r else {
                if r.is_err() {
                    if let Some(&next_retry) = retries.get(retry_idx) {
                        if tokio::time::Instant::now() >= next_retry && tokio::time::Instant::now() < deadline {
                            retry_idx += 1;
                            send_burst(&sockets).await;
                            continue;
                        }
                    }
                    break;
                }
                // Brief sleep avoids spinning on persistent ICMP/WSAECONNRESET errors
                tokio::time::sleep(Duration::from_millis(10)).await;
                continue;
            };
            let Ok(reply) = serde_json::from_slice::<serde_json::Value>(&bufs[idx][..n]) else { continue };
            let Some(id) = reply.get("deviceId").and_then(|v| v.as_str()) else { continue };
            let port = reply
                .get("port")
                .and_then(|v| v.as_f64())
                .filter(|p| p.fract() == 0.0 && *p >= 1.0 && *p <= 65535.0);
            if reply.get("app").and_then(|v| v.as_str()) != Some(self.app_tag) || id == self.device_id || port.is_none() {
                continue;
            }
            let name = match reply.get("name") {
                Some(serde_json::Value::String(s)) => s.clone(),
                None | Some(serde_json::Value::Null) => String::new(),
                Some(other) => other.to_string(),
            };
            let (host, is_loopback) = match from.ip() {
                std::net::IpAddr::V6(v6) => {
                    let mapped = v6.to_ipv4_mapped();
                    let lb = mapped.map(|v| v.is_loopback()).unwrap_or_else(|| v6.is_loopback());
                    (mapped.map(|v| v.to_string()).unwrap_or_else(|| v6.to_string()), lb)
                }
                std::net::IpAddr::V4(v4) => (v4.to_string(), v4.is_loopback()),
            };
            let url = format!("http://{host}:{}", port.unwrap() as u16);
            // Prefer a non-loopback LAN reply over 127.0.0.1 if both respond.
            let should_replace = match found.get(id) {
                None => true,
                Some((_, _, prev_lb)) => *prev_lb && !is_loopback,
            };
            if should_replace {
                found.insert(id.to_string(), (name, url, is_loopback));
            }
            if stop_on_id == Some(id) && !is_loopback {
                break;
            }
        }
        found.into_iter().map(|(id, (name, url, _))| (id, name, url)).collect()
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
    bind_udp_on(Ipv4Addr::UNSPECIFIED, port, reuse)
}

fn bind_udp_on(ip: Ipv4Addr, port: u16, reuse: bool) -> std::io::Result<UdpSocket> {
    let s = socket2::Socket::new(socket2::Domain::IPV4, socket2::Type::DGRAM, Some(socket2::Protocol::UDP))?;
    if reuse {
        s.set_reuse_address(true)?;
    }
    s.bind(&SocketAddr::from((ip, port)).into())?;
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
