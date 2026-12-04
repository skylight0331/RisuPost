// Runs server-tests/sync-e2e.test.ts (two real servers syncing over HTTP)
// for each mix of server builds — home first, phone second. The test starts
// its servers through server-tests/launcher.cjs, which picks the build per
// device name.
//
//   node server/rust/conformance/sync-e2e.mjs --bin <risupost-server.exe> [--tmp <dir>]
//        [--only rust-rust,...] [--discovery-base 16190] [--ports 6890-6899]
//        [-t <test name filter>] [--bin2 <other risupost-server.exe>]
//
// Without --bin2: one mix, (rust, rust). --bin2 adds a second build ("rust2",
// e.g. a 0.8.5 build next to this tree's, or the same build with other
// settings) and the mixes (rust, rust2) and (rust2, rust).
// RISUPOST_TEST_SERVER_ENV_RUST / RISUPOST_TEST_SERVER_ENV_RUST2 ("K=V;K=V") in
// this script's environment reach that build's servers only, e.g.
// RISUPOST_TEST_SERVER_ENV_RUST="RISUPOST_DOC_FORMAT=rows" with --bin2 = --bin
// for rows ↔ legacy. (Until 0.9.0 the Node server was a third implementation.)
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
const ports = arg('--ports', null)
const filter = arg('-t', null)
const bin2 = arg('--bin2', null) ? path.resolve(arg('--bin2', null)) : null
const combos = [['rust', 'rust']]
if (bin2) combos.push(['rust', 'rust2'], ['rust2', 'rust'])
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
        ...(bin2 ? { RISUPOST_TEST_SERVER_BIN2: bin2 } : {}),
        ...(ports ? { RISUPOST_TEST_PORTS: ports } : {}),
        RISUPOST_TEST_SERVER_MAP: `home=${home},phone=${phone},kiosk=${home}`,
        RISUPOST_TEST_SERVER_DEFAULT: home,
        RISUPOST_TEST_DISCOVERY_PORT: String(base + i),
    }
    delete env.NODE_OPTIONS
    const args = [path.join(repo, 'node_modules/vitest/vitest.mjs'), 'run', '--root', repo, '--config', path.join(here, 'server-tests/vitest.config.mjs'),
        'server-tests/sync-e2e.test.ts', '--reporter=default', '--reporter=json', `--outputFile.json=${out}`]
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
console.log(`rust = ${bin}${process.env.RISUPOST_TEST_SERVER_ENV_RUST ? ` (${process.env.RISUPOST_TEST_SERVER_ENV_RUST})` : ''}`)
if (bin2) console.log(`rust2 = ${bin2}${process.env.RISUPOST_TEST_SERVER_ENV_RUST2 ? ` (${process.env.RISUPOST_TEST_SERVER_ENV_RUST2})` : ''}`)
console.log(JSON.stringify(results, null, 2))
fs.mkdirSync(path.join(here, '.out'), { recursive: true })
fs.writeFileSync(path.join(here, '.out/sync-e2e.json'), JSON.stringify(results, null, 2))
process.exit(results.some((r) => r.exit !== 0) ? 1 : 0)
