//! Read-only path selection. Never race writes: a slow POST could have
//! reached the other device already, even after we dropped its response.
use super::*;
use futures_util::stream::{FuturesUnordered, StreamExt};
use std::future::Future;

pub(super) type Connection = (Value, Remote, VersionAnswer);

/// Give the preferred path a short lead. On immediate failure, start the
/// alternatives immediately. Dropping the queue cancels all losing GETs.
async fn race<T, F>(paths: Vec<F>) -> Result<T, SyncError>
where
    F: Future<Output = Result<T, SyncError>>,
{
    let mut paths = paths.into_iter();
    let mut error = SyncError::offline("No address to reach this device at");
    let Some(first) = paths.next() else { return Err(error) };
    let mut queue = FuturesUnordered::new();
    queue.push(first);
    if paths.len() > 0 {
        tokio::select! {
            Some(result) = queue.next() => match result {
                Ok(value) => return Ok(value),
                Err(e) => error = e,
            },
            _ = tokio::time::sleep(HEAD_START) => {}
        }
        queue.extend(paths);
    }
    while let Some(result) = queue.next().await {
        match result {
            Ok(value) => return Ok(value),
            // Keep an authentication or protocol error in preference to
            // the inevitable timeout of a disused secondary address.
            Err(e) if error.offline => error = e,
            Err(_) => {}
        }
    }
    Err(error)
}

impl Sync {
    fn warm_path(&self, id: &str) -> Option<String> {
        self.vol.lock_or_recover().verified.get(id)
            .filter(|(_, at)| at.elapsed() < Duration::from_secs(60))
            .map(|(url, _)| url.clone())
    }

    pub(super) async fn connect(&self, peer: &Value) -> Result<Connection, SyncError> {
        let known = urls_of(peer);
        let id = peer.get("id").as_str().unwrap_or("");
        let warm = self.warm_path(id);
        let checks = known.iter().map(|url| {
            let remote = self.remote_for(peer, url);
            // A private IPv4 address can immediately be reassigned on a
            // Wi-Fi switch. Only cache the identity check on HTTPS paths.
            let verified = url.starts_with("https://") && warm.as_ref() == Some(url);
            async move {
                if !verified { remote.identify(id).await?; }
                let answer = remote.version(PROBE_TIMEOUT).await?;
                Ok((remote, answer, verified))
            }
        }).collect();
        let (remote, answer, verified) = match race(checks).await {
            Ok(value) => value,
            Err(e) => {
                self.vol.lock_or_recover().verified.remove(id);
                return Err(e);
            }
        };
        let url = &remote.url;
        if !verified {
            self.vol.lock_or_recover().verified.insert(id.to_string(), (url.clone(), Instant::now()));
        }
        let mut all = vec![Value::from(url.as_str())];
        all.extend(str_vals(&known));
        all.extend(str_vals(&answer.addresses));
        let urls = unique(all);
        let mut reached = peer.clone();
        if peer.get("url").as_str() != Some(url.as_str()) || urls != known {
            reached.set("url", Value::from(url.as_str()));
            reached.set("urls", Value::from(str_vals(&urls)));
            let r2 = reached.clone();
            self.blocking(move |s| s.update_peer(&r2)).await;
            if peer.get("url").as_str() != Some(url.as_str()) {
                log::info!("[Sync] {} answered at {url}", passes::peer_label(peer));
            }
        }
        Ok((reached, remote, answer))
    }

    /// Activation and pause are small control messages. Race only the
    /// unauthenticated hello, then send the message once to the winner.
    pub(super) async fn signal_peer(&self, peer: &Value, body: Value) -> Result<Value, SyncError> {
        let id = peer.get("id").as_str().unwrap_or("");
        let paths = urls_of(peer);
        let checks = paths.iter().map(|url| {
            let remote = self.remote_for(peer, url);
            async move {
                remote.identify(id).await?;
                Ok(remote)
            }
        }).collect();
        race(checks).await?.question(body).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[tokio::test]
    async fn preferred_fast_path_sends_nothing_else() {
        let attempts = AtomicUsize::new(0);
        let calls = (0..8).map(|n| {
            let attempts = &attempts;
            async move { attempts.fetch_add(1, Ordering::SeqCst); Ok(n) }
        }).collect();
        assert_eq!(race(calls).await.unwrap(), 0);
        assert_eq!(attempts.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn offline_first_path_does_not_block_live_alternative() {
        let calls = (0..3).map(|n| async move {
            match n {
                0 => std::future::pending().await,
                1 => Err(SyncError::offline("offline")),
                _ => Ok(n),
            }
        }).collect();
        let result = tokio::time::timeout(Duration::from_secs(2), race(calls)).await.unwrap();
        assert_eq!(result.unwrap(), 2);
    }

    #[tokio::test]
    async fn report_auth_or_protocol_failure_even_if_alternate_is_offline() {
        let paths = (0..3).map(|n| async move {
            if n == 1 { Err::<(), _>(SyncError::coded("wrong protocol", "PROTOCOL_MISMATCH")) }
            else { Err(SyncError::offline("offline")) }
        }).collect();
        assert_eq!(race(paths).await.unwrap_err().code.as_deref(), Some("PROTOCOL_MISMATCH"));
    }
}
