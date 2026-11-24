//! Sync tests: Node-generated fixtures (hashes, decompose/compose, reconcile,
//! classify — `conformance/gen-sync-fixtures.cjs`) and ports of the Node
//! scenario tests (sync.test.ts, local-data.test.ts, setup-bundles.test.ts,
//! blobs.test.ts) against in-memory devices.

mod fixtures;
mod scenarios;
