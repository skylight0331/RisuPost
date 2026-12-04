'use strict';
// Server entry for the tests in this folder. They start a server the way they
// always have — `spawn(process.execPath, [SERVER_ENTRY], { cwd, env })` — and
// this script runs the Rust server binary in its place:
//
//   RISUPOST_TEST_SERVER_BIN    the risupost-server executable (required)
//   RISUPOST_TEST_SERVER_BIN2   a second build ("rust2"), e.g. 0.8.5 next to this tree
//   RISUPOST_TEST_SERVER_MAP    "home=rust,phone=rust2": implementation per device
//                               (POCKETRISU_DEVICE_NAME); others use
//   RISUPOST_TEST_SERVER_DEFAULT  (rust|rust2, default rust)
//   RISUPOST_TEST_SERVER_ENV_RUST / _RUST2   "K=V;K=V" for that implementation only
//                               (e.g. RISUPOST_DOC_FORMAT=rows on one side of a sync)
//   RISUPOST_TEST_DISCOVERY_PORT  overrides POCKETRISU_SYNC_DISCOVERY_PORT, so
//                               discovery stays off the installed app's port
//   RISUPOST_TEST_STDIN_STOP=1  closing this process's stdin stops the server
//                               gracefully (tests that stop with child.stdin.end())
//
// This process stays the parent: stdout/stderr are shared, the exit code is
// forwarded, and the server watches its stdin (RISUPOST_EXIT_ON_STDIN_CLOSE=1),
// so it also ends when this process is killed (a hard kill on Windows).
// Replaces node-shim.cjs, which redirected server/node/server.cjs the same way
// while the Node server existed.

const { spawn } = require('child_process');

function implFor(device) {
    const map = {};
    for (const part of String(process.env.RISUPOST_TEST_SERVER_MAP || '').split(',')) {
        const [k, v] = part.split('=').map(s => s && s.trim());
        if (k && v) map[k] = v;
    }
    return map[device] || process.env.RISUPOST_TEST_SERVER_DEFAULT || 'rust';
}

const impl = implFor(process.env.POCKETRISU_DEVICE_NAME || '');
if (impl !== 'rust' && impl !== 'rust2') {
    console.error(`[launcher] unknown implementation "${impl}" (rust or rust2; the Node server was removed in 0.9.0)`);
    process.exit(1);
}
const bin = impl === 'rust2' ? process.env.RISUPOST_TEST_SERVER_BIN2 : process.env.RISUPOST_TEST_SERVER_BIN;
if (!bin) {
    console.error(`[launcher] ${impl === 'rust2' ? 'RISUPOST_TEST_SERVER_BIN2' : 'RISUPOST_TEST_SERVER_BIN'} is not set`);
    process.exit(1);
}
const env = { ...process.env, RISUPOST_EXIT_ON_STDIN_CLOSE: '1' };
delete env.NODE_OPTIONS;
if (process.env.RISUPOST_TEST_DISCOVERY_PORT) env.POCKETRISU_SYNC_DISCOVERY_PORT = process.env.RISUPOST_TEST_DISCOVERY_PORT;
for (const part of String(process.env['RISUPOST_TEST_SERVER_ENV_' + impl.toUpperCase()] || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) env[part.slice(0, i).trim()] = part.slice(i + 1);
}
const child = spawn(bin, [], { cwd: process.cwd(), env, stdio: ['pipe', 'inherit', 'inherit'] });
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
child.on('error', (e) => { console.error('[launcher] cannot start', bin, e.message); process.exit(1); });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => child.stdin.end());
// Only when stdin is a pipe from the test: a test that spawns with stdin
// 'ignore' (sync-e2e) gets the null device, which "ends" at once.
let stdinIsPipe = false;
try { const st = require('fs').fstatSync(0); stdinIsPipe = !st.isCharacterDevice() && !st.isFile(); } catch { /* no stdin */ }
if (process.env.RISUPOST_TEST_STDIN_STOP === '1' && stdinIsPipe) {
    process.stdin.on('end', () => child.stdin.end());
    process.stdin.on('error', () => child.stdin.end());
    process.stdin.resume();
}
