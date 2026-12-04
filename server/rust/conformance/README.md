# Conformance harness (server/rust/conformance)

HTTP-level checks for the Rust server. Until 0.9.0 the Node server
(`server/node/`) was the reference implementation and every scenario ran
against both. The Node server is gone; its role is taken by **frozen Rust
responses** in `recorded/`, made from a build whose answers matched Node's
(see "Last Node comparison" below).

Everything here starts servers on fresh temporary data folders and sends
nothing outside 127.0.0.1.

## run.mjs: scenarios against records

```
cd server/rust && cargo build --release -p risupost-server-bin
node server/rust/conformance/run.mjs [--only <substr>] [--rust-bin <exe>] [--tmp <dir>]
     [--port-base 6210] [--mock-port <port>] [--keep] [--verbose]
     [--rust-env K=V]... [--fail-on-log <text>]
```

- `scenarios/NN-name.json`: the steps. `recorded/NN-name.json`: the normalized
  response of every step (`{scenario, scenarioSha256, steps: [{step, record}]}`).
- Default mode compares each step with its record. A scenario without a record,
  or whose scenario file changed since it was recorded (`scenarioSha256`), fails.
- Storage format: the server runs with its default, the row format since
  0.9.0. The records were made in the old format (`database.bin`); the answers
  are the same in both, except sizes of storage itself (`/api/db/stats`
  `prefixes.database/*.totalSize`, ignored in 63-maintenance). Run once with
  `--rust-env RISUPOST_DOC_FORMAT=legacy` as well: it must pass the same records.
- Result: `.out/last-run.json`; exit code 1 when anything differs.
- `--rust-env K=V` (repeatable): environment for the server, e.g.
  `RISUPOST_DOC_FORMAT=legacy` (the old format; the row format is the default). `--fail-on-log "VERIFY MISMATCH"` fails a
  scenario when a server log line contains the text.
- Ports: `--port-base` ("ref" side with `--ref-bin`), +1 (the server under
  test), +2 (mock upstream, `--mock-port`). Servers get
  `POCKETRISU_SYNC_DISCOVERY_PORT=16195`, off the installed app's port.

### Live comparison of two builds (`--ref-bin`)

```
node server/rust/conformance/run.mjs --rust-bin <this build> --ref-bin <other build>
     [--ref-env K=V]... [--rust-env K=V]... [--skip-swap] [--rust-app-zip <zip>]
```

No records: the two binaries run side by side ("ref" and "rust") and are
compared live, as Node and Rust were. Uses:

- old release vs this tree (e.g. the 0.8.5 binary);
- the same build twice with different settings, e.g. legacy vs rows (R11):
  `--ref-bin <exe> --rust-bin <exe> --ref-env RISUPOST_DOC_FORMAT=legacy
  --rust-env RISUPOST_DOC_VERIFY=1 --fail-on-log "VERIFY MISMATCH"`;
- `--skip-swap` runs "swap" steps as plain restarts (each folder stays with its
  server), for formats the other side cannot read;
- `--rust-app-zip` serves the SPA from a zip on the "rust" side only.

### App root

Every server gets the same generated app root (`fixtureAppRoot()` in run.mjs:
`dist/index.html`, a few assets, a 10.6 MB CRLF tokenizer JSON, `package.json`
version 1.17.0, all with mtime 2026-01-01). Records therefore do not depend on
the last `pnpm build`.

### Normalization

On top of the per-scenario `compare` rules (see `record()` in run.mjs):

- JWTs, session cookies, `RateLimit-Reset`/`Retry-After` seconds, 13-digit ms
  in file names, the sha1 half of weak ETags are masked.
- A weak ETag `W/"<length hex>-<sha1>"` is recomputed from the compared part of
  the body, and its length half is masked when the body had ignored fields
  (`compare.body` none/ignore/drop/pick), timing fields (`VOLATILE_KEYS`) or
  masked paths (`<DATA>`, `<EXT>`, `<ROOT>`): the number of digits of a value
  that is not compared would otherwise leak in through the length.
- Bodies over 32 KB are kept as `{digest, chars}`. `<MOCK>`, `<MOCK_HOST>`,
  `<ACCOUNT>`, `<SELF>` replace the run's own ports.

## Changing records

Records are reviewed like code: a changed record is a changed HTTP answer.

1. A server change that should not change answers: run `run.mjs`; it must pass
   as is. Do not re-record to make it pass.
2. A new or edited scenario: `node server/rust/conformance/run.mjs --record --only <name>`.
   It writes records only for scenarios that have none or whose scenario file
   changed. Any other record whose responses would change is left alone and
   listed.
3. An intended change of answers: `node server/rust/conformance/run.mjs --record --update --only <name>`,
   then check `git diff server/rust/conformance/recorded/` step by step: only the
   steps you meant to change may differ. Say why in the commit message.
4. Then run the default mode three times: a step that differs between runs is a
   harness problem (an unmasked timing or random value) — fix the
   normalization, not the record.

## Other tools

- `run-server-tests.mjs --bin <exe> [--ports 6890-6899] [--tmp <dir>] [<filter>...]`:
  the HTTP tests in `server-tests/` (archiveBatch, archiveRestore, autoSweep,
  backupDownload, duplicateIds, shellLogin, sync-e2e) — moved from
  `server/node/` in 0.9.0. They start the server through `server-tests/launcher.cjs`
  (env `RISUPOST_TEST_SERVER_BIN`, `_BIN2`, `_MAP`, `_DEFAULT`,
  `RISUPOST_TEST_SERVER_ENV_RUST` / `_RUST2`, `RISUPOST_TEST_DISCOVERY_PORT`).
  The servers use the default (row) format, except archiveRestore and
  duplicateIds, which read and edit `database.bin` in the SQLite file and set
  `RISUPOST_DOC_FORMAT=legacy` themselves.
- `sync-e2e.mjs --bin <exe> [--bin2 <other exe>] [--ports ..] [--tmp ..]`: two
  real servers syncing. Mixes: (rust, rust), and with `--bin2` also
  (rust, rust2) and (rust2, rust). The servers use the row format (the
  default); `RISUPOST_TEST_SERVER_ENV_RUST="RISUPOST_DOC_FORMAT=legacy"` runs
  them in the old one. With `--bin2` = `--bin` and
  `RISUPOST_TEST_SERVER_ENV_RUST2="RISUPOST_DOC_FORMAT=legacy"`: rows ↔ legacy.
- `guard-e2e.mjs --bin <exe> [--expect guard|none] [--ports ..]`: 0.8.x guard
  against folders in the 0.9.0 row format (`--bin` is a 0.8.x build: 0.8.6
  with `--expect guard`, 0.8.5 with `--expect none`).
- `bench-*.mjs`: measurements on synthetic data; `--ref-bin` adds a second build.
- `spa-boot.mjs`, `spa-flow.mjs`, `gen-abort/`: the SPA in headless Chromium
  against the Rust server.
- `test/compat/` (repo root, `pnpm test:compat`): black-box tests through
  `test/compat/helpers/spawnServer.ts`, which starts `RISUPOST_TEST_SERVER_BIN`
  (default `server/rust/target/release/risupost-server`). `RISUPOST_TEST_PORTS=lo-hi`
  keeps them in a port range; with a small range add `--no-file-parallelism`
  (files running side by side otherwise take each other's ports). The
  environment reaches the servers: `RISUPOST_DOC_FORMAT=legacy` runs them in
  the old format. `db-chunking` measures kv chunks of `database.bin`, which
  only the old format has, so its servers are pinned to `legacy` in the test
  itself; everything else passes in either format. `test/compat/helpers/risusave.cjs` is a frozen copy
  of the former `server/node/utils.cjs` (RisuSave encode/decode for the tests).

## Last Node comparison (0.9.0, before removal)

Node server vs the Rust release build with the 0.9.0 storage flag off
(legacy), all 26 scenarios: 1071/1075 steps equal. The 4 remaining
differences are known and the records keep the Rust answer:

| Step | Node | Rust |
| --- | --- | --- |
| 00-static 36 big json identity range | `vary: Accept-Encoding` on a 206 range answer | no `vary` on range answers (not compressed) |
| 00-static 37 wasm range (zip) | same | same |
| 50-backup 47 snapshot list | one snapshot fewer: two snapshots in the same millisecond share a key and the second replaces the first | both kept |
| 50-backup 52 snapshot list after restore | same, one fewer | both kept |

Earlier differences that came from the harness, not the server (a weak ETag
whose length carried the digits of an ignored field or timing; 52-chat-stats 6,
63-maintenance 20, 50-backup 45/60, 33-db-stub-rows 19), are handled by the
normalization above.

Node-side fixtures that the Rust tests still use were frozen before removal:
`crates/server/src/jshash` (fingerprints), `crates/server/src/sync/tests/fixtures*`
(entity split/merge), `src/ts/storage/chatFingerprint.test.ts`.
