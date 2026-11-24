#!/usr/bin/env node
// Runs one existing server/node/*.test.ts against the Rust server (via
// node-shim.cjs) from a patched copy in conformance/.out/vitest/:
//   - `SERVER_PATH`/`HERE` keep pointing at server/node, so the shim swaps in
//     the Rust binary and relative imports still resolve;
//   - `fs.rmSync(tmpDir…)` in hooks retries for up to 15 s. On Windows the
//     test's SIGTERM is a hard kill of the shim, after which the Rust server
//     still finishes its graceful shutdown (closes keep-alive sockets, flushes,
//     checkpoints) while holding the data folder; the original cleanup then
//     fails with EPERM although every assertion passed.
// The test file itself is not modified.
//
//   node server/rust/conformance/run-node-test.mjs <name.test.ts> --rust-bin <exe> [-- <vitest args>]
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../..')
const args = process.argv.slice(2)
const name = args[0]
const bi = args.indexOf('--rust-bin')
const bin = bi >= 0 ? args[bi + 1] : process.env.RISUPOST_TEST_SERVER_BIN
const extra = args.includes('--') ? args.slice(args.indexOf('--') + 1) : []
if (!name || !bin) {
    console.error('usage: run-node-test.mjs <name.test.ts> --rust-bin <exe> [-- vitest args]')
    process.exit(2)
}
const src = path.join(REPO, 'server/node', name)
const nodeDir = path.join(REPO, 'server/node').replace(/\\/g, '/')
let text = fs.readFileSync(src, 'utf-8')
text = text
    .replace(/const HERE = path\.dirname\(fileURLToPath\(import\.meta\.url\)\)/, `const HERE = ${JSON.stringify(nodeDir)}`)
    .replace(/from '\.\/([^']+)'/g, (_, p) => `from '${nodeDir}/${p}'`)
    .replace(/require\('\.\/([^']+)'\)/g, (_, p) => `require('${nodeDir}/${p}')`)
    .replace(/fs\.rmSync\((\w+), \{ recursive: true, force: true \}\)/g, 'await __rmRetry($1)')
    // Remaining `import.meta.url` (createRequire(...)('./utils.cjs'), new URL('../../test/...', ...))
    // resolve against the original file, not the copy.
    .replace(/import\.meta\.url/g, JSON.stringify(pathToFileURL(src).href))
    // Graceful stop through the shim's stdin (RISUPOST_SHIM_STDIN_STOP below):
    // the shim exits only after the Rust server has flushed and let go of the folder.
    .replace(/child\.kill\('SIGTERM'\)/g, ";(child.stdin && !child.stdin.destroyed ? child.stdin.end() : child.kill('SIGTERM'))")
text += `
async function __rmRetry(dir) {
    const fs2 = await import('node:fs')
    for (let i = 0; i < 150; i++) {
        try { fs2.rmSync(dir, { recursive: true, force: true }); return } catch (e) { if (i === 149) throw e }
        await new Promise((r) => setTimeout(r, 100))
    }
}
`
const outDir = path.join(HERE, '.out', 'vitest')
fs.mkdirSync(outDir, { recursive: true })
const dst = path.join(outDir, name.replace(/\.test\.ts$/, '.rust.test.ts'))
fs.writeFileSync(dst, text)
const env = { ...process.env, RISUPOST_SHIM_STDIN_STOP: '1', RISUPOST_TEST_SERVER_BIN: path.resolve(bin), NODE_OPTIONS: `--require ${path.join(HERE, 'node-shim.cjs').split(path.sep).join('/')}` }
// Same settings as vitest.config.server.ts (node environment), our copy only.
const cfg = path.join(outDir, 'vitest.config.mjs')
fs.writeFileSync(cfg, `export default { test: { environment: 'node', include: [${JSON.stringify(path.relative(REPO, dst).split(path.sep).join('/'))}], testTimeout: 30000, hookTimeout: 30000 } }\n`)
const r = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vitest', 'run', '--root', REPO, '--config', cfg, ...extra], { cwd: REPO, env, stdio: 'inherit', shell: process.platform === 'win32' })
process.exit(r.status ?? 1)
