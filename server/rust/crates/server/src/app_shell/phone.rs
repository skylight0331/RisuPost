//! The desktop checks the phone's certificate before opening its login page.
//! Neither the phone password nor a session cookie passes through this API.
use super::{desktop_guard, AppState, ConnectInfo, Ext, Request, Resp, State};
use crate::{express, lock::LockExt};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    net::{Ipv4Addr, SocketAddr},
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio_rustls::{
    rustls::{
        self, client::danger::*, pki_types::*, DigitallySignedStruct, Error, SignatureScheme,
    },
    TlsConnector,
};

pub struct PhoneWindow {
    pub address: Ipv4Addr,
    pub certificate: Vec<u8>,
    pub fingerprint: String,
}

pub enum PhoneWindowResult {
    Opened,
    Focused,
    OtherWindow,
    Unsupported,
    Failed,
}

// Accept exactly the canonical form produced by phoneEndpoint(). No URL
// parser shortcuts, user info, alternate ports, public addresses or DNS.
fn address(url: &str) -> Option<Ipv4Addr> {
    let ip = url
        .strip_prefix("https://")?
        .strip_suffix(":6137/")?
        .parse()
        .ok()?;
    crate::browser_server::private(ip).then_some(ip)
}

/// Capture only the public leaf certificate and deliberately fail the TLS
/// handshake. There is no HTTP request, redirect, client auth, or trust
/// exception in this probe. The actual connection is made by the webview.
#[derive(Default, Debug)]
struct Probe(Mutex<Option<Vec<u8>>>);

impl ServerCertVerifier for Probe {
    fn verify_server_cert(
        &self,
        leaf: &CertificateDer<'_>,
        _: &[CertificateDer<'_>],
        _: &ServerName<'_>,
        _: &[u8],
        _: UnixTime,
    ) -> Result<ServerCertVerified, Error> {
        *self.0.lock_or_recover() = Some(leaf.to_vec());
        Err(Error::InvalidCertificate(
            rustls::CertificateError::UnknownIssuer,
        ))
    }

    fn verify_tls12_signature(
        &self,
        _: &[u8],
        _: &CertificateDer<'_>,
        _: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, Error> {
        Err(Error::General("probe only".into()))
    }
    fn verify_tls13_signature(
        &self,
        _: &[u8],
        _: &CertificateDer<'_>,
        _: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, Error> {
        Err(Error::General("probe only".into()))
    }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        rustls::crypto::ring::default_provider()
            .signature_verification_algorithms
            .supported_schemes()
    }
}

pub(crate) async fn certificate(addr: SocketAddr) -> Option<Vec<u8>> {
    let probe = Arc::new(Probe::default());
    let config = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .ok()?
    .dangerous()
    .with_custom_certificate_verifier(probe.clone())
    .with_no_client_auth();
    tokio::time::timeout(Duration::from_secs(6), async {
        let stream = tokio::net::TcpStream::connect(addr).await.ok()?;
        let _ = TlsConnector::from(Arc::new(config))
            .connect(ServerName::from(addr.ip()), stream)
            .await;
        probe.0.lock_or_recover().take()
    })
    .await
    .ok()
    .flatten()
}

pub(super) async fn connect(
    State(s): State<AppState>,
    axum::Extension(c): Ext,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    req: Request,
) -> Resp {
    if let Err(r) = desktop_guard(&s, addr, &req) {
        return r;
    }
    let unsupported = || express::json(404, &json!({"error":"unsupported"}));
    if !matches!(c.platform.as_str(), "windows" | "linux") {
        return unsupported();
    }
    let Some(hooks) = c.bridge.hooks() else {
        return unsupported();
    };
    if !hooks.supports_phone_windows() {
        return unsupported();
    }
    let bad = || express::json(400, &json!({"error":"address"}));
    let Ok(bytes) = axum::body::to_bytes(req.into_body(), 512).await else {
        return bad();
    };
    let Ok(body) = serde_json::from_slice::<Value>(&bytes) else {
        return bad();
    };
    let Some(ip) = body["url"].as_str().and_then(address) else {
        return bad();
    };
    let expected = body.get("fingerprint");
    if expected.is_some_and(|v| {
        !v.as_str()
            .is_some_and(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
    }) {
        return bad();
    }
    let Some(der) = certificate((ip, 6137).into()).await else {
        return express::json(502, &json!({"error":"unreachable"}));
    };
    let fingerprint = format!("{:X}", Sha256::digest(&der));
    let Some(expected) = expected else {
        return express::ok_json(json!({"fingerprint":fingerprint}));
    };
    if expected.as_str() != Some(&fingerprint) {
        return express::json(409, &json!({"error":"changed"}));
    }
    let phone = PhoneWindow {
        address: ip,
        certificate: der,
        fingerprint,
    };
    let open = tokio::task::spawn_blocking(move || hooks.open_phone_window(phone));
    match open.await {
        Ok(PhoneWindowResult::Opened) => express::ok_json(json!({"opened":true})),
        Ok(PhoneWindowResult::Focused) => express::ok_json(json!({"opened":true,"focused":true})),
        Ok(PhoneWindowResult::OtherWindow) => express::json(409, &json!({"error":"otherWindow"})),
        Ok(PhoneWindowResult::Unsupported) => unsupported(),
        _ => express::json(503, &json!({"error":"window"})),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_phone_server_addresses() {
        for ip in [
            "10.9.0.1",
            "172.31.2.4",
            "192.168.0.2",
            "100.64.0.1",
            "100.127.255.254",
        ] {
            assert_eq!(address(&format!("https://{ip}:6137/")), ip.parse().ok());
        }
        for url in [
            "https://user@192.168.1.2:6137/",
            "https://192.168.1.2:6137/?key=123",
            "https://192.168.1.2:6137/path",
            "http://192.168.1.2:6137/",
            "https://127.0.0.1:6137/",
            "https://100.128.0.1:6137/",
            "https://10.1.1.1:6138/",
            "https://10.001.0.1:6137/",
            "https://localhost:6137/",
            "https://[::1]:6137/",
            "https://8.8.8.8:6137/",
        ] {
            assert_eq!(address(url), None, "{url}");
        }
    }
}
