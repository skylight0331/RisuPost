//! Locks that survive a panic elsewhere.
//!
//! `std::sync::Mutex` is poisoned when a thread panics while holding it, and
//! `lock().unwrap()` then panics in every later caller: one bad request would
//! take down every route that touches the same state. The server runs inside
//! the shell process with `panic = "unwind"` (tokio turns a panicking task into
//! a failed response), so a poisoned lock is recovered instead:
//!
//! - [`LockExt::lock_or_recover`] / [`RwLockExt::read_or_recover`] /
//!   [`RwLockExt::write_or_recover`]: take the guard as it is. For state whose
//!   every update is a single step (a map insert, a slot assignment, a counter),
//!   or a SQLite connection (an interrupted transaction rolls back when dropped).
//! - [`LockExt::lock_or_reset`]: for caches, whose parts must agree with each
//!   other (an LRU's byte count and entries): a poisoned cache is emptied and
//!   rebuilt on the next miss.
//!
//! Normal (unpoisoned) locking behaves exactly like `lock().unwrap()`.

use std::sync::{Mutex, MutexGuard, PoisonError, RwLock, RwLockReadGuard, RwLockWriteGuard};

pub trait LockExt<T: ?Sized> {
    /// `lock()`, taking the data as it is if a panicking holder poisoned it.
    fn lock_or_recover(&self) -> MutexGuard<'_, T>;

    /// `lock()`; if poisoned, the data is replaced with its default first and
    /// the poison cleared. For caches only.
    fn lock_or_reset(&self) -> MutexGuard<'_, T>
    where
        T: Default;
}

impl<T: ?Sized> LockExt<T> for Mutex<T> {
    #[inline]
    fn lock_or_recover(&self) -> MutexGuard<'_, T> {
        self.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn lock_or_reset(&self) -> MutexGuard<'_, T>
    where
        T: Default,
    {
        match self.lock() {
            Ok(g) => g,
            Err(p) => {
                let mut g = p.into_inner();
                *g = T::default();
                self.clear_poison();
                g
            }
        }
    }
}

pub trait RwLockExt<T: ?Sized> {
    /// `read()`, taking the data as it is if a panicking writer poisoned it.
    fn read_or_recover(&self) -> RwLockReadGuard<'_, T>;
    /// `write()`, taking the data as it is if a panicking writer poisoned it.
    fn write_or_recover(&self) -> RwLockWriteGuard<'_, T>;
}

impl<T: ?Sized> RwLockExt<T> for RwLock<T> {
    #[inline]
    fn read_or_recover(&self) -> RwLockReadGuard<'_, T> {
        self.read().unwrap_or_else(PoisonError::into_inner)
    }
    #[inline]
    fn write_or_recover(&self) -> RwLockWriteGuard<'_, T> {
        self.write().unwrap_or_else(PoisonError::into_inner)
    }
}

/// `Mutex::into_inner`, taking the data as it is if poisoned.
pub fn into_inner_or_recover<T>(m: Mutex<T>) -> T {
    m.into_inner().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    fn poison<T: Send + Sync + 'static>(m: &Arc<Mutex<T>>) {
        let m2 = m.clone();
        let _ = std::thread::spawn(move || {
            let _g = m2.lock().unwrap();
            panic!("poison on purpose");
        })
        .join();
        assert!(m.is_poisoned());
    }

    #[test]
    fn recover_keeps_the_data() {
        let m = Arc::new(Mutex::new(vec![1, 2]));
        poison(&m);
        m.lock_or_recover().push(3);
        assert_eq!(*m.lock_or_recover(), vec![1, 2, 3]);
    }

    #[test]
    fn reset_empties_and_clears_poison() {
        let m = Arc::new(Mutex::new(vec![1, 2]));
        poison(&m);
        assert!(m.lock_or_reset().is_empty());
        assert!(!m.is_poisoned());
        m.lock_or_reset().push(7);
        assert_eq!(*m.lock_or_reset(), vec![7]);
    }

    #[test]
    fn rwlock_recovers() {
        let l = Arc::new(RwLock::new(String::from("a")));
        let l2 = l.clone();
        let _ = std::thread::spawn(move || {
            let _g = l2.write().unwrap();
            panic!("poison on purpose");
        })
        .join();
        l.write_or_recover().push('b');
        assert_eq!(&*l.read_or_recover(), "ab");
    }
}
