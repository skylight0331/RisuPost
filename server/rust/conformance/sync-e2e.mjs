// Runs server/node/sync/sync-e2e.test.ts (two real servers syncing over
// HTTP) with every mix of implementations: (Node, Node), (Rust, Rust),
// (Node, Rust), (Rust, Node) — home first, phone second. The test file is
// unchanged; node-shim.cjs swaps the server per device name.
//
//   node server/rust/conformance/sync-e2e.mjs --bin <risupost-server.exe> [--tmp <dir>]
//        [--only node-node,rust-rust,...] [--discovery-base 16190] [-t <test name filter>]
//
// Temporary data directories go under --tmp (TMP/TEMP of the test run).
// Discovery probes use --discovery-base + n (never the installed app's 16101).

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../../..')
const arg = (name, fallback) => {
    const i = process.argv.indexOf(name)
    return i >= 0 ? process.argv[i + 1] : fallback
}
const bin = path.resolve(arg('--bin', path.join(repo, 'server/rust/target/debug/risupost-server.exe')))
const tmp = path.resolve(arg('--tmp', path.join(here, '.out/e2e-tmp')))
const base = Number(arg('--discovery-base', '16190'))
const filter = arg('-t', null)
const combos = [['node', 'node'], ['rust', 'rust'], ['node', 'rust'], ['rust', 'node']]
const only = arg('--only', null)?.split(',')
fs.mkdirSync(tmp, { recursive: true })
const results = []
for (const [i, [home, phone]] of combos.entries()) {
    const name = `${home}-${phone}`
    if (only && !only.includes(name)) continue
    const out = path.join(tmp, `vitest-${name}.json`)
    const env = {
        ...process.env,
        TMP: tmp, TEMP: tmp, TMPDIR: tmp,
        RISUPOST_TEST_SERVER_BIN: bin,
        NODE_OPTIONS: `--require ${path.join(here, 'node-shim.cjs')}`,
        RISUPOST_TEST_SERVER_MAP: `home=${home},phone=${phone},kiosk=${home}`,
        RISUPOST_TEST_SERVER_DEFAULT: home,
        RISUPOST_TEST_DISCOVERY_PORT: String(base + i),
    }
    const args = [path.join(repo, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'vitest.config.server.ts', 'server/node/sync/sync-e2e.test.ts',
        '--reporter=default', '--reporter=json', `--outputFile.json=${out}`]
    if (filter) args.push('-t', filter)
    const t0 = Date.now()
    const r = spawnSync(process.execPath, args, { cwd: repo, env, stdio: 'inherit' })
    let summary = { name, exit: r.status, ms: Date.now() - t0 }
    try {
        const j = JSON.parse(fs.readFileSync(out, 'utf-8'))
        summary = { ...summary, passed: j.numPassedTests, failed: j.numFailedTests, total: j.numTotalTests,
            failures: j.testResults.flatMap(f => f.assertionResults.filter(a => a.status === 'failed').map(a => `${a.fullName}: ${(a.failureMessages[0] || '').split('\n')[0]}`)) }
    } catch (e) { summary.error = String(e.message) }
    results.push(summary)
}
console.log(JSON.stringify(results, null, 2))
fs.mkdirSync(path.join(here, '.out'), { recursive: true })
fs.writeFileSync(path.join(here, '.out/sync-e2e.json'), JSON.stringify(results, null, 2))
