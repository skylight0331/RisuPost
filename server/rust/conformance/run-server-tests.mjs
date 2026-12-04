#!/usr/bin/env node
// Runs the HTTP tests in server-tests/ (moved from server/node/ in 0.9.0)
// against a Rust server binary, through server-tests/launcher.cjs.
//
//   node server/rust/conformance/run-server-tests.mjs --bin <risupost-server.exe>
//        [--ports 6890-6899] [--tmp <dir>] [<file filter>...] [-- <vitest args>]
//
// --ports: the range servers are started on (default: OS-chosen ports).
// --tmp: TMP/TEMP of the test run (test data folders go there).
// sync-e2e.test.ts needs its device mixes: run it with sync-e2e.mjs instead
// (here it runs with every device on --bin).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../..')
const argv = process.argv.slice(2)
const dash = argv.indexOf('--')
const args = dash >= 0 ? argv.slice(0, dash) : argv
const extra = dash >= 0 ? argv.slice(dash + 1) : []
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const bin = opt('bin') || process.env.RISUPOST_TEST_SERVER_BIN
if (!bin) {
    console.error('usage: run-server-tests.mjs --bin <risupost-server.exe> [--ports 6890-6899] [--tmp <dir>] [filter...] [-- vitest args]')
    process.exit(2)
}
const filters = args.filter((a, i) => !a.startsWith('--') && !['--bin', '--ports', '--tmp'].includes(args[i - 1]))
const env = { ...process.env, RISUPOST_TEST_SERVER_BIN: path.resolve(bin), RISUPOST_TEST_STDIN_STOP: '1' }
delete env.NODE_OPTIONS
if (opt('ports')) env.RISUPOST_TEST_PORTS = opt('ports')
if (opt('tmp')) {
    const tmp = path.resolve(opt('tmp'))
    fs.mkdirSync(tmp, { recursive: true })
    Object.assign(env, { TMP: tmp, TEMP: tmp, TMPDIR: tmp })
}
const r = spawnSync(process.execPath, [path.join(REPO, 'node_modules/vitest/vitest.mjs'), 'run', '--root', REPO, '--config', path.join(HERE, 'server-tests/vitest.config.mjs'), ...filters, ...extra],
    { cwd: REPO, env, stdio: 'inherit' })
process.exit(r.status ?? 1)
