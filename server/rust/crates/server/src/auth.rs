//! Password, server JWT (HS256, 5 min), `risu-session` cookie sessions, shell
//! token and the login rate limiter — server.cjs 1495-1513, 2060-2115,
//! 2255-2292, 3400-3483, 3968-4105, 4362-4371.

use crate::lock::{LockExt, RwLockExt};
use base64::engine::general_purpose::{URL_SAFE_NO_PAD, STANDARD};
use base64::Engine;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::{Mutex, RwLock};
use subtle::ConstantTimeEq;

type HmacSha256 = Hmac<Sha256>;

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn random_hex(n: usize) -> String {
    let mut b = vec![0u8; n];
    getrandom::fill(&mut b).expect("os rng");
    hex::encode(b)
}

/// Outcome of `checkAuth` when it fails: (status, error message).
#[derive(Debug, Clone, PartialEq)]
pub struct AuthError(pub u16, pub &'static str);

pub struct Auth {
    password: RwLock<String>,
    password_path: PathBuf,
    jwt_secret: String,
    sessions: Mutex<HashMap<String, i64>>,
    session_file: PathBuf,
    shell_digest: Option<[u8; 32]>,
    pub instance_id: String,
    pub limiter: RateLimiter,
}

impl Auth {
    /// Loads/creates `save/__password`, `__jwt_secret`, `__instance_id`, `__sessions`.
    pub fn load(save_dir: &std::path::Path, shell_token: &str) -> std::io::Result<Auth> {
        let password_path = save_dir.join("__password");
        let password = std::fs::read(&password_path).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();

        let secret_path = save_dir.join("__jwt_secret");
        let jwt_secret = match std::fs::read_to_string(&secret_path) {
            Ok(s) => s.trim().to_string(),
            Err(_) => {
                let s = random_hex(64);
                std::fs::write(&secret_path, &s)?;
                s
            }
        };

        let id_path = save_dir.join("__instance_id");
        let instance_id = match std::fs::read_to_string(&id_path) {
            Ok(s) => s.trim().to_string(),
            Err(_) => {
                let s = uuid::Uuid::new_v4().to_string();
                std::fs::write(&id_path, &s)?;
                s
            }
        };

        let session_file = save_dir.join("__sessions");
        let mut sessions = HashMap::new();
        if let Ok(text) = std::fs::read_to_string(&session_file) {
            if let Ok(serde_json::Value::Array(items)) = serde_json::from_str::<serde_json::Value>(&text) {
                let now = now_ms();
                for it in items {
                    if let (Some(t), Some(exp)) = (it.get(0).and_then(|v| v.as_str()), it.get(1).and_then(|v| v.as_f64())) {
                        if exp as i64 > now {
                            sessions.insert(t.to_string(), exp as i64);
                        }
                    }
                }
            }
        }

        let shell_digest = (!shell_token.is_empty()).then(|| Sha256::digest(shell_token.as_bytes()).into());
        Ok(Auth {
            password: RwLock::new(password),
            password_path,
            jwt_secret,
            sessions: Mutex::new(sessions),
            session_file,
            shell_digest,
            instance_id,
            limiter: RateLimiter::new(10, 30_000),
        })
    }

    pub fn has_password(&self) -> bool {
        !self.password.read_or_recover().is_empty()
    }

    /// `req.body.password.trim() === password.trim()` (the client sends sha256 hex).
    pub fn password_matches(&self, given: &str) -> bool {
        let p = self.password.read_or_recover();
        !given.is_empty() && given.trim() == p.trim()
    }

    /// /api/set_password: only when unset. Returns false if already set.
    pub fn set_password_if_unset(&self, value: &str) -> std::io::Result<bool> {
        let mut p = self.password.write_or_recover();
        if !p.is_empty() {
            return Ok(false);
        }
        std::fs::write(&self.password_path, value.as_bytes())?;
        *p = value.to_string();
        Ok(true)
    }

    pub fn create_jwt(&self) -> String {
        let now = now_ms() / 1000;
        let header = URL_SAFE_NO_PAD.encode(br#"{"alg":"HS256","typ":"JWT"}"#);
        let payload = URL_SAFE_NO_PAD.encode(format!(r#"{{"iat":{now},"exp":{}}}"#, now + 300));
        let mut mac = HmacSha256::new_from_slice(self.jwt_secret.as_bytes()).unwrap();
        mac.update(format!("{header}.{payload}").as_bytes());
        let sig = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
        format!("{header}.{payload}.{sig}")
    }

    /// `checkAuth(req)`; `None` header = missing.
    pub fn check_jwt(&self, header: Option<&str>, allow_expired: bool) -> Result<(), AuthError> {
        let Some(token) = header.filter(|h| !h.is_empty()) else {
            return Err(AuthError(400, "No auth header"));
        };
        let mut parts = token.split('.');
        let (h, p) = (parts.next().unwrap_or(""), parts.next());
        let sig = parts.next();
        let decode = |s: &str| node_b64url_decode(s);
        let internal = AuthError(500, "Internal Server Error");
        // JSON.parse failures (and a missing payload part) throw -> 500.
        let header_json: serde_json::Value = serde_json::from_slice(&decode(h)).map_err(|_| internal.clone())?;
        let Some(p) = p else { return Err(internal) };
        let payload: serde_json::Value = serde_json::from_slice(&decode(p)).map_err(|_| internal.clone())?;
        if !allow_expired {
            let now = (now_ms() / 1000) as f64;
            // `jsonPayload.exp < now`: undefined/NaN compare false (not expired).
            if let Some(exp) = js_number(payload.get("exp")) {
                if exp < now {
                    return Err(AuthError(400, "Token Expired"));
                }
            }
        }
        if header_json.get("alg").and_then(|v| v.as_str()) != Some("HS256") {
            return Err(AuthError(400, "Unsupported Algorithm"));
        }
        // Buffer.from(undefined) throws.
        let Some(sig) = sig else { return Err(internal) };
        let mut mac = HmacSha256::new_from_slice(self.jwt_secret.as_bytes()).unwrap();
        mac.update(h.as_bytes());
        mac.update(b".");
        mac.update(p.as_bytes());
        let expected = mac.finalize().into_bytes();
        let actual = decode(sig);
        if actual.len() != expected.len() || !bool::from(actual.ct_eq(&expected)) {
            return Err(AuthError(400, "Invalid Signature"));
        }
        Ok(())
    }

    pub fn session_valid(&self, token: Option<&str>) -> bool {
        let Some(t) = token else { return false };
        self.sessions.lock_or_recover().get(t).copied().unwrap_or(0) > now_ms()
    }

    /// New 7-day session cookie token; prunes expired ones and saves `__sessions`.
    pub fn new_session(&self) -> String {
        let token = random_hex(32);
        let now = now_ms();
        let mut s = self.sessions.lock_or_recover();
        s.insert(token.clone(), now + 7 * 24 * 60 * 60 * 1000);
        s.retain(|_, exp| *exp >= now);
        self.save_sessions(&s);
        token
    }

    #[cfg(feature = "personal-web")]
    pub(crate) fn forget_session(&self, token: &str) {
        let mut sessions = self.sessions.lock_or_recover();
        sessions.remove(token);
        self.save_sessions(&sessions);
    }

    fn save_sessions(&self, s: &HashMap<String, i64>) {
        let list: Vec<serde_json::Value> = s.iter().map(|(k, v)| serde_json::json!([k, v])).collect();
        let _ = std::fs::write(&self.session_file, serde_json::to_vec(&list).unwrap_or_default());
    }

    pub fn shell_enabled(&self) -> bool {
        self.shell_digest.is_some()
    }

    pub fn shell_token_matches(&self, given: &str) -> bool {
        let Some(expected) = &self.shell_digest else { return false };
        if given.is_empty() {
            return false;
        }
        let d: [u8; 32] = Sha256::digest(given.as_bytes()).into();
        bool::from(d.ct_eq(expected))
    }
}

/// `Number(x)` for the JSON values a payload can hold, None = NaN/undefined.
fn js_number(v: Option<&serde_json::Value>) -> Option<f64> {
    match v? {
        serde_json::Value::Number(n) => n.as_f64(),
        serde_json::Value::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
        serde_json::Value::Null => Some(0.0),
        serde_json::Value::String(s) => {
            let t = s.trim();
            if t.is_empty() { Some(0.0) } else { t.parse().ok() }
        }
        _ => None,
    }
}

/// Node `Buffer.from(s, 'base64url')`: accepts both alphabets, ignores
/// padding and invalid characters, never fails.
pub fn node_b64url_decode(s: &str) -> Vec<u8> {
    let cleaned: String = s
        .chars()
        .filter_map(|c| match c {
            'A'..='Z' | 'a'..='z' | '0'..='9' => Some(c),
            '-' | '+' => Some('+'),
            '_' | '/' => Some('/'),
            _ => None,
        })
        .collect();
    let mut t = cleaned;
    if t.len() % 4 == 1 {
        t.pop();
    }
    while t.len() % 4 != 0 {
        t.push('=');
    }
    STANDARD.decode(t.as_bytes()).unwrap_or_default()
}

/// express-rate-limit 8 MemoryStore, fixed window per client key, shared by
/// /api/login and /api/shell-login (draft-6 headers).
pub struct RateLimiter {
    pub limit: u32,
    pub window_ms: i64,
    clients: Mutex<HashMap<String, (u32, i64)>>,
}

pub struct RateInfo {
    pub limit: u32,
    pub remaining: u32,
    pub reset_secs: i64,
    pub exceeded: bool,
}

impl RateLimiter {
    pub fn new(limit: u32, window_ms: i64) -> Self {
        RateLimiter { limit, window_ms, clients: Mutex::new(HashMap::new()) }
    }

    pub fn hit(&self, ip: IpAddr) -> RateInfo {
        let key = rate_key(ip);
        let now = now_ms();
        let mut c = self.clients.lock_or_recover();
        c.retain(|_, (_, reset)| *reset > now);
        let e = c.entry(key).or_insert((0, now + self.window_ms));
        e.0 += 1;
        let hits = e.0;
        let reset_secs = ((e.1 - now) as f64 / 1000.0).ceil() as i64;
        RateInfo { limit: self.limit, remaining: self.limit.saturating_sub(hits), reset_secs, exceeded: hits > self.limit }
    }
}

/// ipKeyGenerator: IPv4 as is, IPv6 masked to /56.
fn rate_key(ip: IpAddr) -> String {
    match ip {
        IpAddr::V4(v4) => v4.to_string(),
        IpAddr::V6(v6) => {
            let mut seg = v6.segments();
            seg[3] &= 0xff00;
            for s in seg.iter_mut().skip(4) {
                *s = 0;
            }
            format!("{}/56", std::net::Ipv6Addr::from(seg))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn auth() -> Auth {
        let dir = std::env::temp_dir().join(format!("rp-auth-{}", random_hex(4)));
        std::fs::create_dir_all(&dir).unwrap();
        Auth::load(&dir, "tok").unwrap()
    }

    #[test]
    fn jwt_roundtrip() {
        let a = auth();
        let t = a.create_jwt();
        assert_eq!(a.check_jwt(Some(&t), false), Ok(()));
        assert_eq!(a.check_jwt(None, false), Err(AuthError(400, "No auth header")));
        let bad = format!("{}x", &t[..t.len() - 1]);
        assert_eq!(a.check_jwt(Some(&bad), false).unwrap_err().1, "Invalid Signature");
        assert_eq!(a.check_jwt(Some("garbage"), false).unwrap_err().0, 500);
        assert!(a.shell_token_matches("tok"));
        assert!(!a.shell_token_matches("tok2"));
    }

    #[test]
    fn limiter() {
        let l = RateLimiter::new(2, 30_000);
        let ip: IpAddr = "127.0.0.1".parse().unwrap();
        assert!(!l.hit(ip).exceeded);
        assert_eq!(l.hit(ip).remaining, 0);
        assert!(l.hit(ip).exceeded);
    }
}
