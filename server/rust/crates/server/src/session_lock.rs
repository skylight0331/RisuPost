//! Port of `server/node/session-lock.cjs` (single-writer session lock).
//! Pure state machine; the async idle wait lives in [`SessionLock::when_idle`].

use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::Duration;
use tokio::sync::Notify;

const MAX_TRACKED_BOOTS: usize = 50;

#[derive(Clone, Debug, PartialEq)]
struct Active {
    id: Option<String>,
    last_write_at: i64,
}

#[derive(Default)]
struct Inner {
    active: Option<Active>,
    /// Insertion-ordered (id, boot ms; 0 = booted before every write).
    boots: VecDeque<(String, i64)>,
    claimed_from: VecDeque<(String, Option<Active>)>,
    running: usize,
}

#[derive(Debug, Default, Clone, Copy, PartialEq)]
pub struct WriteCheck {
    pub ok: bool,
    pub took_over: bool,
    pub passive: bool,
}

pub struct SessionLock {
    inner: Mutex<Inner>,
    idle: Notify,
    now: fn() -> i64,
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

impl Default for SessionLock {
    fn default() -> Self {
        Self::new()
    }
}

impl Inner {
    fn boot(&self, id: &str) -> Option<i64> {
        self.boots.iter().find(|(k, _)| k == id).map(|(_, v)| *v)
    }
}

impl SessionLock {
    pub fn new() -> Self {
        SessionLock { inner: Mutex::new(Inner::default()), idle: Notify::new(), now: now_ms }
    }

    #[cfg(test)]
    fn with_clock(now: fn() -> i64) -> Self {
        SessionLock { inner: Mutex::new(Inner::default()), idle: Notify::new(), now }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn register(&self, id: &str, missed_writes: bool) {
        if id.is_empty() {
            return;
        }
        let now = (self.now)();
        let mut s = self.lock();
        s.boots.retain(|(k, _)| k != id);
        s.claimed_from.retain(|(k, _)| k != id);
        s.boots.push_back((id.to_string(), if missed_writes { 0 } else { now }));
        if s.boots.len() > MAX_TRACKED_BOOTS {
            s.boots.pop_front();
        }
        if missed_writes {
            if s.active.as_ref().and_then(|a| a.id.as_deref()) == Some(id) {
                s.active = Some(Active { id: None, last_write_at: now });
            }
            return;
        }
        if s.active.is_none() {
            s.active = Some(Active { id: Some(id.to_string()), last_write_at: now });
        }
    }

    pub fn check_write(&self, id: &str, user_active: bool) -> WriteCheck {
        let ok = WriteCheck { ok: true, ..Default::default() };
        if id.is_empty() {
            return ok;
        }
        let now = (self.now)();
        let mut s = self.lock();
        let Some(active) = s.active.clone() else {
            if s.boot(id) == Some(0) {
                return WriteCheck::default();
            }
            s.active = Some(Active { id: Some(id.to_string()), last_write_at: now });
            return ok;
        };
        if active.id.as_deref() == Some(id) {
            s.active.as_mut().unwrap().last_write_at = now;
            return ok;
        }
        let fresh = matches!(s.boot(id), Some(b) if b > active.last_write_at);
        if fresh && user_active {
            s.active = Some(Active { id: Some(id.to_string()), last_write_at: now });
            return WriteCheck { ok: true, took_over: true, passive: false };
        }
        if fresh {
            return WriteCheck { ok: true, took_over: false, passive: true };
        }
        WriteCheck::default()
    }

    pub fn revoke_all(&self) {
        let now = (self.now)();
        self.lock().active = Some(Active { id: None, last_write_at: now });
    }

    pub fn claim(&self, id: &str) -> bool {
        let now = (self.now)();
        let mut s = self.lock();
        if id.is_empty() || s.boot(id).is_some() {
            return false;
        }
        let prev = s.active.clone();
        s.claimed_from.retain(|(k, _)| k != id);
        s.claimed_from.push_back((id.to_string(), prev));
        if s.claimed_from.len() > MAX_TRACKED_BOOTS {
            s.claimed_from.pop_front();
        }
        s.active = Some(Active { id: Some(id.to_string()), last_write_at: now });
        true
    }

    pub fn unclaim(&self, id: &str) {
        let mut s = self.lock();
        let Some(pos) = s.claimed_from.iter().position(|(k, _)| k == id) else { return };
        let (_, replaced) = s.claimed_from.remove(pos).unwrap();
        if s.active.as_ref().and_then(|a| a.id.as_deref()) == Some(id) {
            s.active = replaced;
            return;
        }
        for (_, holder) in s.claimed_from.iter_mut() {
            if holder.as_ref().and_then(|h| h.id.as_deref()) == Some(id) {
                *holder = replaced.clone();
            }
        }
    }

    pub fn write_started(&self) {
        self.lock().running += 1;
    }

    pub fn write_ended(&self) {
        let mut s = self.lock();
        if s.running > 0 {
            s.running -= 1;
        }
        if s.running == 0 {
            drop(s);
            self.idle.notify_waiters();
        }
    }

    pub fn is_idle(&self) -> bool {
        self.lock().running == 0
    }

    /// True once nothing is under way, false after `timeout`.
    pub async fn when_idle(&self, timeout: Duration) -> bool {
        let notified = self.idle.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        if self.is_idle() {
            return true;
        }
        tokio::time::timeout(timeout, notified).await.is_ok()
    }

    /// release(id): the holder set itself aside; its last write still counts.
    pub fn release(&self, id: &str) -> bool {
        let mut s = self.lock();
        match s.active.as_mut() {
            Some(a) if !id.is_empty() && a.id.as_deref() == Some(id) => {
                a.id = None;
                true
            }
            _ => false,
        }
    }

    pub fn active_id(&self) -> Option<String> {
        self.lock().active.as_ref().and_then(|a| a.id.clone())
    }

    /// 'active' | 'stale' | 'free' | 'unknown' | 'fresh'
    pub fn peek(&self, id: &str) -> &'static str {
        if id.is_empty() {
            return "active";
        }
        let s = self.lock();
        let Some(active) = &s.active else {
            return if s.boot(id) == Some(0) { "stale" } else { "free" };
        };
        if active.id.as_deref() == Some(id) {
            return "active";
        }
        match s.boot(id) {
            None => "unknown",
            Some(b) if b > active.last_write_at => "fresh",
            Some(_) => "stale",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicI64, Ordering};
    static CLOCK: AtomicI64 = AtomicI64::new(1000);
    fn clock() -> i64 {
        CLOCK.load(Ordering::SeqCst)
    }
    fn tick() {
        CLOCK.fetch_add(10, Ordering::SeqCst);
    }

    #[test]
    fn serial_switch() {
        let l = SessionLock::with_clock(clock);
        l.register("A", false);
        tick();
        assert!(l.check_write("A", true).ok);
        tick();
        l.register("B", false);
        tick();
        assert_eq!(l.peek("B"), "fresh");
        let r = l.check_write("B", false);
        assert!(r.ok && r.passive);
        let r = l.check_write("B", true);
        assert!(r.ok && r.took_over);
        tick();
        assert!(!l.check_write("A", true).ok);
        assert_eq!(l.peek("A"), "stale");
        assert!(l.claim("C"));
        assert!(!l.claim("B"));
        l.unclaim("C");
        assert_eq!(l.active_id().as_deref(), Some("B"));
    }
}
