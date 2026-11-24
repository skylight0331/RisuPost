//! Device sync (묶음 K, PORTING.md) — Rust port of `server/node/sync/`,
//! protocol 5. Wire format, stored metadata (`sync/meta/*`) and entity
//! hashes are the same as Node's, so a Node device and a Rust device pair and
//! sync with each other.

pub mod blobs;
pub mod decide;
pub mod entities;
pub mod index;
pub mod lan;
pub mod local_data;
pub mod reconcile;
pub mod server_sync;
pub mod session;
pub mod store;

#[cfg(test)]
mod tests;

pub use server_sync::{router, PROTOCOL};
