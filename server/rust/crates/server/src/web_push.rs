//! Web Push (RFC 8291 `aes128gcm` + RFC 8292 VAPID ES256) and Cloud Sync
//! CORS-free proxy (WebDAV / S3-compatible) using existing `ring` + `reqwest`.
//!
//! Enables background reply completion notifications for iPhone Safari PWA
//! (iOS 16.4+) and desktop/mobile browsers connected to a PC/home RisuPost server.

use crate::body::{self, JsBody};
use crate::value::Value;
use crate::express::{self, Resp};
use crate::state::AppState;
use axum::extract::{Request, State};
use axum::http::{HeaderName, HeaderValue, Method};
use axum::routing::{get, post};
use axum::Router;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_128_GCM};
use ring::agreement::{self, EphemeralPrivateKey, UnparsedPublicKey, ECDH_P256};
use ring::hkdf::{KeyType, Salt, HKDF_SHA256};
use ring::rand::{SecureRandom, SystemRandom};
use ring::signature::{EcdsaKeyPair, KeyPair, ECDSA_P256_SHA256_FIXED_SIGNING};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const KV_VAPID: &str = "config/webpush/vapid";
const KV_SUBS: &str = "config/webpush/subscriptions";
const MAX_SUBSCRIPTIONS: usize = 32;

#[derive(Clone, Serialize, Deserialize)]
struct VapidStore {
    pkcs8_b64: String,
    public_b64: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushSubscription {
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub created_at: i64,
}

struct FixedLen(usize);
impl KeyType for FixedLen {
    fn len(&self) -> usize {
        self.0
    }
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/push/vapid-public-key", get(vapid_public_key))
        .route("/api/push/subscribe", post(subscribe))
        .route("/api/push/unsubscribe", post(unsubscribe))
        .route("/api/push/notify", post(notify_all))
        .route("/api/push/test", post(send_test))
        .route("/api/cloud-sync/proxy", post(cloud_sync_proxy))
}

fn ensure_vapid(s: &AppState) -> Result<VapidStore, String> {
    if let Ok(Some(raw)) = s.kv.get(KV_VAPID) {
        if let Ok(stored) = serde_json::from_slice::<VapidStore>(&raw) {
            if !stored.pkcs8_b64.is_empty() && !stored.public_b64.is_empty() {
                return Ok(stored);
            }
        }
    }
    let rng = SystemRandom::new();
    let pkcs8 = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &rng)
        .map_err(|e| format!("VAPID keygen failed: {e}"))?;
    let pair = EcdsaKeyPair::from_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, pkcs8.as_ref(), &rng)
        .map_err(|e| format!("VAPID key load failed: {e}"))?;
    let stored = VapidStore {
        pkcs8_b64: URL_SAFE_NO_PAD.encode(pkcs8.as_ref()),
        public_b64: URL_SAFE_NO_PAD.encode(pair.public_key().as_ref()),
    };
    let bytes = serde_json::to_vec(&stored).map_err(|e| e.to_string())?;
    s.kv.set(KV_VAPID, &bytes).map_err(|e| e.to_string())?;
    Ok(stored)
}

fn read_subs(s: &AppState) -> Vec<PushSubscription> {
    s.kv.get(KV_SUBS)
        .ok()
        .flatten()
        .and_then(|b| serde_json::from_slice::<Vec<PushSubscription>>(&b).ok())
        .unwrap_or_default()
}

fn write_subs(s: &AppState, subs: &[PushSubscription]) -> Result<(), String> {
    let bytes = serde_json::to_vec(subs).map_err(|e| e.to_string())?;
    s.kv.set(KV_SUBS, &bytes).map_err(|e| e.to_string())
}

/// RFC 8292 VAPID ES256 Authorization header (`vapid t=<jwt>, k=<pub_b64url>`).
pub fn build_vapid_header(pkcs8: &[u8], pub_b64: &str, audience: &str) -> Result<String, String> {
    let rng = SystemRandom::new();
    let pair = EcdsaKeyPair::from_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, pkcs8, &rng)
        .map_err(|e| format!("VAPID key parse failed: {e}"))?;
    let exp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        + 12 * 3600;
    let header_b64 = URL_SAFE_NO_PAD.encode(r#"{"typ":"JWT","alg":"ES256"}"#);
    let claims = json!({
        "aud": audience,
        "exp": exp,
        "sub": "mailto:risupost@localhost"
    })
    .to_string();
    let claims_b64 = URL_SAFE_NO_PAD.encode(claims.as_bytes());
    let signing_input = format!("{header_b64}.{claims_b64}");
    let sig = pair
        .sign(&rng, signing_input.as_bytes())
        .map_err(|e| format!("VAPID sign failed: {e}"))?;
    let jwt = format!("{signing_input}.{}", URL_SAFE_NO_PAD.encode(sig.as_ref()));
    Ok(format!("vapid t={jwt}, k={pub_b64}"))
}

/// RFC 8291 `aes128gcm` Web Push content encryption.
pub fn encrypt_web_push(payload: &[u8], ua_public: &[u8], auth_secret: &[u8]) -> Result<Vec<u8>, String> {
    if ua_public.len() != 65 || ua_public[0] != 0x04 {
        return Err("Invalid subscription p256dh public key (expected 65-byte uncompressed P-256 point)".into());
    }
    if auth_secret.len() != 16 {
        return Err("Invalid subscription auth secret (expected 16 bytes)".into());
    }
    let rng = SystemRandom::new();
    let eph_priv = EphemeralPrivateKey::generate(&ECDH_P256, &rng).map_err(|_| "ECDH keygen failed".to_string())?;
    let as_public_bytes = eph_priv
        .compute_public_key()
        .map_err(|_| "ECDH public key derivation failed".to_string())?;
    let as_public = as_public_bytes.as_ref();
    if as_public.len() != 65 {
        return Err("Unexpected ephemeral public key length".into());
    }

    let mut salt = [0u8; 16];
    rng.fill(&mut salt).map_err(|_| "Random salt failed".to_string())?;

    let peer = UnparsedPublicKey::new(&ECDH_P256, ua_public);
    let ikm = agreement::agree_ephemeral(eph_priv, &peer, |shared| {
        let prk_key = Salt::new(HKDF_SHA256, auth_secret).extract(shared);
        let mut key_info = Vec::with_capacity(14 + 65 + 65);
        key_info.extend_from_slice(b"WebPush: info\0");
        key_info.extend_from_slice(ua_public);
        key_info.extend_from_slice(as_public);
        let mut out = [0u8; 32];
        let info_slice: [&[u8]; 1] = [&key_info];
        prk_key
            .expand(&info_slice, FixedLen(32))
            .and_then(|okm| okm.fill(&mut out))
            .map_err(|_| "HKDF ikm expand failed".to_string())?;
        Ok::<[u8; 32], String>(out)
    })
    .map_err(|_| "ECDH agreement failed".to_string())??;

    let prk = Salt::new(HKDF_SHA256, &salt).extract(&ikm);
    let mut cek = [0u8; 16];
    let mut nonce_bytes = [0u8; 12];
    prk.expand(&[b"Content-Encoding: aes128gcm\0"], FixedLen(16))
        .and_then(|okm| okm.fill(&mut cek))
        .map_err(|_| "HKDF cek expand failed".to_string())?;
    prk.expand(&[b"Content-Encoding: nonce\0"], FixedLen(12))
        .and_then(|okm| okm.fill(&mut nonce_bytes))
        .map_err(|_| "HKDF nonce expand failed".to_string())?;

    let mut buf = Vec::with_capacity(payload.len() + 1 + 16);
    buf.extend_from_slice(payload);
    buf.push(0x02); // final record delimiter per RFC 8188

    let key = LessSafeKey::new(UnboundKey::new(&AES_128_GCM, &cek).map_err(|_| "AES key init failed".to_string())?);
    key.seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce_bytes), Aad::empty(), &mut buf)
        .map_err(|_| "AES-GCM encrypt failed".to_string())?;

    let rs: u32 = 4096;
    let mut body = Vec::with_capacity(16 + 4 + 1 + 65 + buf.len());
    body.extend_from_slice(&salt);
    body.extend_from_slice(&rs.to_be_bytes());
    body.push(65u8);
    body.extend_from_slice(as_public);
    body.extend_from_slice(&buf);
    Ok(body)
}

fn decode_b64_flex(s: &str) -> Result<Vec<u8>, String> {
    let clean = s.trim().trim_end_matches('=');
    URL_SAFE_NO_PAD
        .decode(clean)
        .or_else(|_| base64::engine::general_purpose::STANDARD_NO_PAD.decode(clean))
        .map_err(|e| format!("Invalid base64 key: {e}"))
}

fn endpoint_audience(endpoint: &str) -> Result<String, String> {
    let url = reqwest::Url::parse(endpoint).map_err(|e| format!("Invalid push endpoint URL: {e}"))?;
    if url.scheme() != "https" {
        return Err("Push endpoint must use https".into());
    }
    let host = url.host_str().ok_or("Push endpoint missing host")?;
    Ok(match url.port() {
        Some(p) => format!("https://{host}:{p}"),
        None => format!("https://{host}"),
    })
}

async fn send_push_to_all(s: &AppState, payload_json: serde_json::Value) -> Result<(usize, usize, usize), String> {
    let vapid = ensure_vapid(s)?;
    let pkcs8 = URL_SAFE_NO_PAD
        .decode(&vapid.pkcs8_b64)
        .map_err(|e| format!("Invalid stored VAPID key: {e}"))?;
    let subs = read_subs(s);
    if subs.is_empty() {
        return Ok((0, 0, 0));
    }
    let payload_bytes = serde_json::to_vec(&payload_json).map_err(|e| e.to_string())?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;

    let mut sent = 0usize;
    let mut failed = 0usize;
    let mut expired = Vec::new();

    for sub in &subs {
        let Ok(aud) = endpoint_audience(&sub.endpoint) else {
            failed += 1;
            continue;
        };
        let Ok(ua_pub) = decode_b64_flex(&sub.p256dh) else {
            failed += 1;
            continue;
        };
        let Ok(auth_sec) = decode_b64_flex(&sub.auth) else {
            failed += 1;
            continue;
        };
        let Ok(auth_hdr) = build_vapid_header(&pkcs8, &vapid.public_b64, &aud) else {
            failed += 1;
            continue;
        };
        let Ok(encrypted) = encrypt_web_push(&payload_bytes, &ua_pub, &auth_sec) else {
            failed += 1;
            continue;
        };
        match client
            .post(&sub.endpoint)
            .header("Authorization", auth_hdr)
            .header("Content-Encoding", "aes128gcm")
            .header("Content-Type", "application/octet-stream")
            .header("TTL", "1800")
            .header("Urgency", "normal")
            .body(encrypted)
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => sent += 1,
            Ok(resp) if resp.status().as_u16() == 404 || resp.status().as_u16() == 410 => {
                expired.push(sub.endpoint.clone());
                failed += 1;
            }
            Ok(resp) => {
                log::warn!("[WebPush] endpoint returned HTTP {}", resp.status());
                failed += 1;
            }
            Err(e) => {
                log::warn!("[WebPush] send error: {e}");
                failed += 1;
            }
        }
    }

    let removed = expired.len();
    if !expired.is_empty() {
        let remaining: Vec<PushSubscription> = subs
            .into_iter()
            .filter(|sub| !expired.iter().any(|x| x == &sub.endpoint))
            .collect();
        let _ = write_subs(s, &remaining);
    }
    Ok((sent, failed, removed))
}

async fn vapid_public_key(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    match ensure_vapid(&s) {
        Ok(v) => {
            let count = read_subs(&s).len();
            express::json(200, &json!({ "publicKey": v.public_b64, "subscriptionCount": count }))
        }
        Err(e) => express::error(500, e),
    }
}

async fn subscribe(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let (parts, raw_body) = req.into_parts();
    let body = match body::parse_js(&parts.headers, raw_body).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(r) => return r,
    };
    let endpoint = body.get("endpoint").as_str().unwrap_or("").trim().to_string();
    let keys = body.get("keys");
    let p256dh = keys.get("p256dh").as_str().or_else(|| body.get("p256dh").as_str()).unwrap_or("").trim().to_string();
    let auth = keys.get("auth").as_str().or_else(|| body.get("auth").as_str()).unwrap_or("").trim().to_string();
    let label = body.get("label").as_str().map(|s| s.chars().take(80).collect::<String>());
    if let Err(e) = endpoint_audience(&endpoint) {
        return express::error(400, e);
    }
    if decode_b64_flex(&p256dh).map(|v| v.len() == 65).unwrap_or(false) == false {
        return express::error(400, "Invalid p256dh key");
    }
    if decode_b64_flex(&auth).map(|v| v.len() == 16).unwrap_or(false) == false {
        return express::error(400, "Invalid auth secret");
    }
    let mut subs = read_subs(&s);
    subs.retain(|x| x.endpoint != endpoint);
    subs.push(PushSubscription {
        endpoint,
        p256dh,
        auth,
        label,
        created_at: crate::auth::now_ms(),
    });
    if subs.len() > MAX_SUBSCRIPTIONS {
        let drop_n = subs.len() - MAX_SUBSCRIPTIONS;
        subs.drain(0..drop_n);
    }
    if let Err(e) = write_subs(&s, &subs) {
        return express::error(500, e);
    }
    express::json(200, &json!({ "ok": true, "subscriptionCount": subs.len() }))
}

async fn unsubscribe(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let (parts, raw_body) = req.into_parts();
    let body = match body::parse_js(&parts.headers, raw_body).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(r) => return r,
    };
    let endpoint = body.get("endpoint").as_str().unwrap_or("").trim();
    let mut subs = read_subs(&s);
    if endpoint.is_empty() {
        subs.clear();
    } else {
        subs.retain(|x| x.endpoint != endpoint);
    }
    if let Err(e) = write_subs(&s, &subs) {
        return express::error(500, e);
    }
    express::json(200, &json!({ "ok": true, "subscriptionCount": subs.len() }))
}

async fn notify_all(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let (parts, raw_body) = req.into_parts();
    let body = match body::parse_js(&parts.headers, raw_body).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(r) => return r,
    };
    let title = body.get("title").as_str().unwrap_or("RisuPost").chars().take(120).collect::<String>();
    let msg = body.get("body").as_str().unwrap_or("").chars().take(400).collect::<String>();
    let tag = body.get("tag").as_str().unwrap_or("risupost-reply").chars().take(64).collect::<String>();
    let url = body.get("url").as_str().unwrap_or("/").chars().take(256).collect::<String>();
    let payload = json!({ "title": title, "body": msg, "tag": tag, "url": url });
    match send_push_to_all(&s, payload).await {
        Ok((sent, failed, removed)) => express::json(200, &json!({ "ok": true, "sent": sent, "failed": failed, "removed": removed })),
        Err(e) => express::error(500, e),
    }
}

async fn send_test(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let payload = json!({
        "title": "RisuPost",
        "body": "웹 푸시 알림이 정상적으로 연결되었습니다!",
        "tag": "risupost-test",
        "url": "/"
    });
    match send_push_to_all(&s, payload).await {
        Ok((sent, failed, removed)) => express::json(200, &json!({ "ok": sent > 0, "sent": sent, "failed": failed, "removed": removed })),
        Err(e) => express::error(500, e),
    }
}

// ── Cloud Sync CORS-free Proxy (WebDAV / S3 / R2) ────────────────────────

fn allowed_cloud_method(m: &str) -> Option<Method> {
    match m.to_ascii_uppercase().as_str() {
        "GET" => Some(Method::GET),
        "HEAD" => Some(Method::HEAD),
        "PUT" => Some(Method::PUT),
        "POST" => Some(Method::POST),
        "DELETE" => Some(Method::DELETE),
        "PROPFIND" => Method::from_bytes(b"PROPFIND").ok(),
        "MKCOL" => Method::from_bytes(b"MKCOL").ok(),
        _ => None,
    }
}

fn is_blocked_cloud_url(parsed: &reqwest::Url) -> bool {
    if !matches!(parsed.scheme(), "https" | "http") {
        return true;
    }
    match parsed.host() {
        None => true,
        Some(url::Host::Domain(dom)) => {
            let lower = dom.trim_end_matches('.').to_ascii_lowercase();
            lower == "localhost"
                || lower.ends_with(".localhost")
                || lower == "metadata.google.internal"
        }
        Some(url::Host::Ipv4(ip)) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_link_local()
                || ip.is_broadcast()
                || ip.is_multicast()
        }
        Some(url::Host::Ipv6(ip)) => {
            if let Some(v4) = ip.to_ipv4_mapped() {
                v4.is_loopback()
                    || v4.is_unspecified()
                    || v4.is_link_local()
                    || v4.is_broadcast()
                    || v4.is_multicast()
            } else {
                ip.is_loopback()
                    || ip.is_unspecified()
                    || ip.is_multicast()
                    || (ip.segments()[0] & 0xffc0) == 0xfe80 // fe80::/10 link-local
            }
        }
    }
}

fn cloud_sync_client() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(120))
            .pool_idle_timeout(Duration::from_secs(60))
            .redirect(reqwest::redirect::Policy::custom(|attempt| {
                if attempt.previous().len() >= 5 {
                    return attempt.error("Too many cloud sync redirects");
                }
                if is_blocked_cloud_url(attempt.url()) {
                    return attempt.error("Redirect to blocked cloud target");
                }
                attempt.follow()
            }))
            .build()
            .expect("cloud sync HTTP client")
    })
}

fn should_forward_cloud_request_header(name: &str) -> bool {
    !matches!(
        name.to_ascii_lowercase().as_str(),
        "host" | "content-length" | "transfer-encoding" | "connection"
    )
}

fn copy_cloud_response_headers(src: &reqwest::header::HeaderMap, dst: &mut axum::http::HeaderMap) {
    let ct = src
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream");
    if let Ok(ct_val) = HeaderValue::from_str(ct) {
        dst.insert(axum::http::header::CONTENT_TYPE, ct_val);
    }
    if let Some(cl_val) = src
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| HeaderValue::from_str(s).ok())
    {
        dst.insert(axum::http::header::CONTENT_LENGTH, cl_val);
    }
    if let Some(etag) = src
        .get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| HeaderValue::from_str(s).ok())
    {
        dst.insert(axum::http::header::ETAG, etag.clone());
        // Mirror ETag into a custom header so reverse proxies/CDNs cannot strip or weaken it.
        dst.insert(HeaderName::from_static("x-cloud-etag"), etag);
    }
    for key in ["x-amz-request-id", "x-amz-id-2", "retry-after"] {
        if let Some(val) = src
            .get(key)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| HeaderValue::from_str(s).ok())
        {
            if let Ok(hn) = HeaderName::from_bytes(key.as_bytes()) {
                dst.insert(hn, val);
            }
        }
    }
    dst.insert(
        axum::http::header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, no-transform"),
    );
}

async fn cloud_sync_proxy(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let target_url = req
        .headers()
        .get("x-cloud-url")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .trim()
        .to_string();
    let method_str = req
        .headers()
        .get("x-cloud-method")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("GET")
        .trim()
        .to_string();
    let headers_json = req
        .headers()
        .get("x-cloud-headers")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("{}")
        .to_string();
    let explicit_empty = req
        .headers()
        .get("x-cloud-empty-body")
        .and_then(|v| v.to_str().ok())
        == Some("1");
    let incoming_content_len = req
        .headers()
        .get(axum::http::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok());

    let Ok(parsed) = reqwest::Url::parse(&target_url) else {
        return express::error(400, "Invalid x-cloud-url");
    };
    if !matches!(parsed.scheme(), "https" | "http") {
        return express::error(400, "Only http/https cloud URLs are supported");
    }
    if is_blocked_cloud_url(&parsed) {
        return express::error(403, "Blocked cloud target address");
    }
    let Some(method) = allowed_cloud_method(&method_str) else {
        return express::error(400, "Unsupported cloud HTTP method");
    };

    let client = cloud_sync_client();
    let mut builder = client.request(method.clone(), parsed);
    if let Ok(map) = serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(&headers_json) {
        for (k, v) in map {
            if !should_forward_cloud_request_header(&k) {
                continue;
            }
            if let Some(vs) = v.as_str() {
                if let (Ok(hn), Ok(hv)) = (HeaderName::from_bytes(k.as_bytes()), HeaderValue::from_str(vs)) {
                    builder = builder.header(hn, hv);
                }
            }
        }
    }
    // Stream upload bodies directly without buffering in server RAM.
    let body_capable = matches!(
        method.as_str(),
        "PUT" | "POST" | "PROPFIND" | "MKCOL"
    );
    let has_body = body_capable && !explicit_empty && incoming_content_len != Some(0);
    if has_body {
        if let Some(len) = incoming_content_len {
            builder = builder.header(reqwest::header::CONTENT_LENGTH, len);
        }
        let body_stream = req.into_body().into_data_stream();
        builder = builder.body(reqwest::Body::wrap_stream(body_stream));
    } else if matches!(method.as_str(), "PUT" | "POST") {
        // Strict S3/R2 gateways require Content-Length: 0 for empty POST (?uploads=) / PUT requests.
        builder = builder.header(reqwest::header::CONTENT_LENGTH, 0);
    }
    match builder.send().await {
        Ok(resp) => {
            let status = resp.status();
            let src_headers = resp.headers().clone();
            let stream = resp.bytes_stream();
            let mut out = axum::response::Response::new(axum::body::Body::from_stream(stream));
            *out.status_mut() = axum::http::StatusCode::from_u16(status.as_u16())
                .unwrap_or(axum::http::StatusCode::BAD_GATEWAY);
            copy_cloud_response_headers(&src_headers, out.headers_mut());
            out
        }
        Err(e) => express::error(502, format!("Cloud sync request failed: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vapid_jwt_and_rfc8291_encryption_work() {
        let rng = SystemRandom::new();
        let pkcs8 = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &rng).unwrap();
        let pair = EcdsaKeyPair::from_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, pkcs8.as_ref(), &rng).unwrap();
        let pub_b64 = URL_SAFE_NO_PAD.encode(pair.public_key().as_ref());

        let hdr = build_vapid_header(pkcs8.as_ref(), &pub_b64, "https://fcm.googleapis.com").unwrap();
        assert!(hdr.starts_with("vapid t="));
        assert!(hdr.contains(&format!(", k={pub_b64}")));
        let jwt = hdr.strip_prefix("vapid t=").unwrap().split(',').next().unwrap();
        assert_eq!(jwt.split('.').count(), 3);

        // Encrypt a payload for a freshly generated UA keypair
        let ua_priv = EphemeralPrivateKey::generate(&ECDH_P256, &rng).unwrap();
        let ua_pub = ua_priv.compute_public_key().unwrap();
        let auth = [7u8; 16];
        let encrypted = encrypt_web_push(br#"{"title":"Hi"}"#, ua_pub.as_ref(), &auth).unwrap();
        // Header is 16 (salt) + 4 (rs) + 1 (idlen=65) + 65 (pub) = 86 bytes, plus ciphertext (14 + 1 + 16 = 31)
        assert_eq!(encrypted.len(), 86 + 31);
        assert_eq!(encrypted[20], 65);
        assert_eq!(encrypted[21], 0x04);
    }

    #[test]
    fn cloud_proxy_forwards_etag_and_filters_hop_headers() {
        assert!(!should_forward_cloud_request_header("Host"));
        assert!(!should_forward_cloud_request_header("content-length"));
        assert!(!should_forward_cloud_request_header("Transfer-Encoding"));
        assert!(should_forward_cloud_request_header("Authorization"));
        assert!(should_forward_cloud_request_header("x-amz-content-sha256"));

        let mut src = reqwest::header::HeaderMap::new();
        src.insert(reqwest::header::CONTENT_TYPE, reqwest::header::HeaderValue::from_static("application/xml"));
        src.insert(reqwest::header::ETAG, reqwest::header::HeaderValue::from_static("\"abc123etag\""));
        src.insert("x-amz-request-id", reqwest::header::HeaderValue::from_static("req-999"));
        src.insert("retry-after", reqwest::header::HeaderValue::from_static("3"));

        let mut dst = axum::http::HeaderMap::new();
        copy_cloud_response_headers(&src, &mut dst);

        assert_eq!(dst.get(axum::http::header::ETAG).unwrap(), "\"abc123etag\"");
        assert_eq!(dst.get("x-cloud-etag").unwrap(), "\"abc123etag\"");
        assert_eq!(dst.get("x-amz-request-id").unwrap(), "req-999");
        assert_eq!(dst.get("retry-after").unwrap(), "3");
        assert_eq!(dst.get(axum::http::header::CACHE_CONTROL).unwrap(), "no-store, no-transform");
    }
}
