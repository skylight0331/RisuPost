//! Bounded, ordered file work for one-click import. Called from an existing
//! blocking task. A source capability or destination lock must outlive every
//! worker, including when a worker fails or the client closes the request.

pub(crate) fn file_chunks<T: Sync, R: Send, E: Send>(
    items: &[T],
    unavailable: fn() -> E,
    run: impl Fn(&[T]) -> Result<R, E> + Sync,
) -> Result<Vec<R>, E> {
    if items.is_empty() {
        return Ok(Vec::new());
    }
    let workers = if items.len() < 12 {
        1
    } else {
        std::thread::available_parallelism()
            .map_or(1, usize::from)
            .min(8)
            .min(items.len() / 4)
    };
    if workers <= 1 {
        return run(items).map(|r| vec![r]);
    }
    std::thread::scope(|scope| {
        let mut chunks = items.chunks(items.len().div_ceil(workers));
        let first = chunks.next().unwrap();
        let run = &run;
        let mut handles = Vec::new();
        for chunk in chunks {
            handles.push(
                std::thread::Builder::new()
                    .spawn_scoped(scope, move || run(chunk))
                    .map_err(|_| unavailable())?,
            );
        }
        let mut results = vec![run(first)?];
        for handle in handles {
            results.push(handle.join().map_err(|_| unavailable())??);
        }
        Ok(results)
    })
}

/// Publish a complete inlay without replacing a concurrent writer. The
/// caller validates every ID and makes the directory once per batch.
#[cfg(not(windows))]
pub(crate) fn publish_file(
    store: &crate::inlays::InlayStore,
    name: &str,
    bytes: &[u8],
) -> std::io::Result<()> {
    store.write_raw_if_missing(name, bytes).map(|_| ())
}

#[cfg(windows)]
pub(crate) fn publish_file(
    store: &crate::inlays::InlayStore,
    name: &str,
    bytes: &[u8],
) -> std::io::Result<()> {
    use std::io::{Error, ErrorKind, Write};
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    // MoveFileW refuses an existing destination. Both paths are in the same
    // directory. This avoids linking and then deleting a second directory
    // entry for every image and every sidecar on Windows.
    // https://learn.microsoft.com/windows/win32/api/winbase/nf-winbase-movefilew
    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileW(from: *const u16, to: *const u16) -> i32;
    }
    if !crate::inlays::InlayStore::is_raw_name(name) {
        return Err(Error::new(
            ErrorKind::InvalidInput,
            "Invalid inlay file name",
        ));
    }
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let temp = store
        .dir()
        .join(format!(".partial-{}", uuid::Uuid::new_v4()));
    let mut file = std::fs::File::create_new(&temp)?;
    let written = file.write_all(bytes);
    drop(file);
    let result = written.and_then(|()| {
        let from = wide(&temp);
        let to = wide(&store.dir().join(name));
        // SAFETY: Both buffers are NUL-terminated UTF-16, owned by this
        // scope and valid throughout the synchronous API call.
        if unsafe { MoveFileW(from.as_ptr(), to.as_ptr()) } != 0 {
            crate::inlays::InlayStore::bump_generation();
            return Ok(true);
        }
        match Error::last_os_error() {
            e if e.kind() == ErrorKind::AlreadyExists => Ok(false),
            // Rust's filesystem API also handles extended-length paths.
            e if e.raw_os_error() == Some(206) => store.commit_staged_raw_if_missing(name, &temp),
            e => Err(e),
        }
    });
    if !matches!(result, Ok(true)) {
        let _ = std::fs::remove_file(temp);
    }
    result.map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concurrent_import_reads_one_complete_winner_and_leaves_no_partial_files() {
        let root =
            std::env::temp_dir().join(format!("risupost-inlay-import-{}", uuid::Uuid::new_v4()));
        let store = crate::inlays::InlayStore::new(&root);
        store.ensure_dir().unwrap();
        let name = format!("{}.png", uuid::Uuid::new_v4());
        let images: Vec<u8> = (1..=32).collect();
        file_chunks(
            &images,
            || std::io::Error::other("worker error"),
            |rows| {
                for &id in rows {
                    publish_file(&store, &name, &vec![id; 16384])?;
                }
                Ok(())
            },
        )
        .unwrap();
        let file = std::fs::read(store.dir().join(&name)).unwrap();
        assert_eq!(file.len(), 16384);
        assert!(images.contains(&file[0]) && file.iter().all(|b| *b == file[0]));
        assert_eq!(std::fs::read_dir(store.dir()).unwrap().count(), 1);
        std::fs::remove_file(store.dir().join(name)).unwrap();
        std::fs::remove_dir(store.dir()).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
