'use strict';
// Point the existing server tests (server/node/*.test.ts) at the Rust server
// without editing them. They all start the server as
//   spawn(process.execPath, [<repo>/server/node/server.cjs], { cwd, env })
// so a preload that sees that entry point can launch the Rust binary instead:
//
//   RISUPOST_TEST_SERVER_BIN=<repo>/server/rust/target/release/risupost-server.exe
//   NODE_OPTIONS="--require <repo>/server/rust/conformance/node-shim.cjs"
//   pnpm vitest run --config vitest.config.server.ts server/node/shellLogin.test.ts
//
// Mixed devices (sync-e2e: one server per device, told apart by
// POCKETRISU_DEVICE_NAME): RISUPOST_TEST_SERVER_MAP="home=rust,phone=node"
// picks the implementation per device; devices not listed use
// RISUPOST_TEST_SERVER_DEFAULT (rust|node, default rust). "node" leaves the
// spawned process alone (it loads server.cjs as usual).
// RISUPOST_TEST_DISCOVERY_PORT overrides POCKETRISU_SYNC_DISCOVERY_PORT for
// every spawned server (Node or Rust), so discovery tests stay on a port no
// installed RisuPost listens on.
//
// The shim process stays alive as the parent: stdout/stderr are shared, the
// exit code is forwarded, and the Rust server watches its stdin
// (RISUPOST_EXIT_ON_STDIN_CLOSE=1) so it ends when the shim is killed (the
// tests' SIGTERM is a hard kill on Windows). Tests that inject Node code into
// the server process (hubProxy's `--require fakeHub`) cannot be redirected.

const path = require('path');
const bin = process.env.RISUPOST_TEST_SERVER_BIN;
const main = process.argv[1] ? path.resolve(process.argv[1]) : '';
const target = path.resolve(__dirname, '../../node/server.cjs');
const isServer = main.toLowerCase() === target.toLowerCase();

function implFor(device) {
    const map = {};
    for (const part of String(process.env.RISUPOST_TEST_SERVER_MAP || '').split(',')) {
        const [k, v] = part.split('=').map(s => s && s.trim());
        if (k && v) map[k] = v;
    }
    return map[device] || process.env.RISUPOST_TEST_SERVER_DEFAULT || 'rust';
}

// Test processes (not the server): the compat helpers stop the server with
// SIGTERM (a hard kill of this shim on Windows) and remove the data folder
// right away, while the Rust server is still finishing its graceful shutdown
// → EBUSY/EPERM. Retry folder removal for a while, test side only.
if (bin && !isServer && process.env.RISUPOST_SHIM_RM_RETRY === '1') {
    const fsp = require('fs').promises;
    const orig = fsp.rm.bind(fsp);
    fsp.rm = async function (p, opts) {
        for (let i = 0; ; i++) {
            try { return await orig(p, opts); } catch (e) {
                if (i >= 150 || !['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(e && e.code)) throw e;
                await new Promise((r) => setTimeout(r, 100));
            }
        }
    };
    try { require('module').syncBuiltinESMExports(); } catch {}
}

if (isServer && process.env.RISUPOST_TEST_DISCOVERY_PORT) {
    process.env.POCKETRISU_SYNC_DISCOVERY_PORT = process.env.RISUPOST_TEST_DISCOVERY_PORT;
}

if (bin && isServer && implFor(process.env.POCKETRISU_DEVICE_NAME || '') !== 'node') {
    const { spawn } = require('child_process');
    const Module = require('module');
    const env = { ...process.env, RISUPOST_EXIT_ON_STDIN_CLOSE: '1' };
    delete env.NODE_OPTIONS;
    const child = spawn(bin, [], { cwd: process.cwd(), env, stdio: ['pipe', 'inherit', 'inherit'] });
    child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
    child.on('error', (e) => { console.error('[node-shim] cannot start', bin, e.message); process.exit(1); });
    for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => child.stdin.end());
    // run-node-test.mjs: the patched test closes the shim's stdin instead of
    // SIGTERM (a hard kill on Windows that leaves the Rust server finishing its
    // shutdown while the test already opens the data folder). Closing stdin
    // shuts the server down gracefully and the shim exits after it.
    if (process.env.RISUPOST_SHIM_STDIN_STOP === '1') {
        process.stdin.on('end', () => child.stdin.end());
        process.stdin.on('error', () => child.stdin.end());
        process.stdin.resume();
    }
    // Keep the shim alive and skip loading server.cjs itself.
    setInterval(() => {}, 1 << 30);
    const origLoad = Module._load;
    Module._load = function (request, parent, isMain) {
        if (isMain && path.resolve(request).toLowerCase() === target.toLowerCase()) return {};
        return origLoad.apply(this, arguments);
    };
}
