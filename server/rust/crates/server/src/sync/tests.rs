//! Sync tests: Node-generated fixtures (hashes, decompose/compose, reconcile,
//! classify — `conformance/gen-sync-fixtures.cjs`, removed with the Node server
//! in 0.9.0; the fixtures stay as the frozen reference) and ports of the Node
//! scenario tests (sync.test.ts, local-data.test.ts, setup-bundles.test.ts,
//! blobs.test.ts) against in-memory devices.

mod fixtures;
mod scenarios;
