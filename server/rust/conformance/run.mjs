#!/usr/bin/env node
// Conformance runner: HTTP scenarios (scenarios/*.json) against the Rust
// server on a fresh empty data folder, each response normalized and compared.
// See README.md in this folder.
//
//   node server/rust/conformance/run.mjs [--only <substr>] [--rust-bin <exe>]
//        [--tmp <dir>] [--port-base 6210] [--mock-port <port>] [--keep] [--verbose]
//        [--rust-env K=V]... [--fail-on-log <text>]
//        [--record [--update]]
//        [--ref-bin <exe>] [--ref-env K=V]... [--skip-swap] [--rust-app-zip <zip>]
//
// Modes:
//   default      compare with the frozen records in recorded/<scenario>.json
//                (the reference since the Node server was removed in 0.9.0).
//   --record     write records for scenarios that have none (or whose scenario
//                file changed). A record whose responses would change is left
//                alone and listed, unless --update is given too.
//   --ref-bin    no records: run this second binary as the reference side
//                ("ref") next to --rust-bin ("rust") and compare them live —
//                e.g. a 0.8.5 build vs this tree, or the same build twice with
//                different --ref-env / --rust-env (R11: legacy vs rows).
//                --skip-swap runs "swap" steps as plain restarts (folders stay
//                with their server), for formats the other side cannot read.
//                Without --ref-bin, "swap" steps are always plain restarts.
//
// --rust-env / --ref-env add environment variables to that side only.
// --fail-on-log <text>: a server log line containing it fails the scenario.
// Every server gets the same generated app root (dist/ + package.json, fixed
// contents and mtimes; see fixtureAppRoot) so records do not depend on the
// last `pnpm build`. Exit code 1 when any step differs.

import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { createRequire } from 'node:module'
import { startMock } from './mock-target.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const RUST_ROOT = path.resolve(HERE, '..')
const REPO = path.resolve(RUST_ROOT, '../..')

const args = process.argv.slice(2)
const opt = (name, def) => {
    const i = args.indexOf(`--${name}`)
    return i >= 0 ? args[i + 1] : def
}
const flag = (name) => args.includes(`--${name}`)
const ONLY = opt('only', '')
const PORT_BASE = Number(opt('port-base', '6210'))
const TMP = path.resolve(opt('tmp', process.env.RISUPOST_CONF_TMP || path.join(os.tmpdir(), 'risupost-conformance')))
const exe = process.platform === 'win32' ? '.exe' : ''
// --rust-app-zip <zip> (with --ref-bin): the "rust" side serves dist out of this
// zip (Config.app_zip), the reference from the fixture folder. Static ETag /
// Last-Modified then come from different clocks (file mtime vs zip entry
// time): only their shape is compared.
const RUST_APP_ZIP = opt('rust-app-zip', '')
const RUST_BIN = path.resolve(opt('rust-bin', process.env.RISUPOST_RUST_SERVER_BIN || path.join(RUST_ROOT, 'target/release/risupost-server' + exe)))
const KEEP = flag('keep')
const REF_BIN = opt('ref-bin', '') ? path.resolve(opt('ref-bin', '')) : ''
const SKIP_SWAP = flag('skip-swap')
const FAIL_ON_LOG = opt('fail-on-log', '')
const RECORD = flag('record')
const UPDATE = flag('update')
const RECORDED = path.join(HERE, 'recorded')
if (RECORD && REF_BIN) { console.error('--record and --ref-bin do not mix: records come from --rust-bin alone'); process.exit(2) }
if (flag('target') || args.includes('--target')) { console.error('--target is gone with the Node server: the default compares --rust-bin with recorded/, --ref-bin compares two binaries'); process.exit(2) }
// Repeatable K=V options → env object.
const envOpts = (name) => Object.fromEntries(args.flatMap((a, i) => (a === `--${name}` && args[i + 1]?.includes('=') ? [args[i + 1]] : []))
    .map((kv) => [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)]))
const SIDE_ENV = { ref: envOpts('ref-env'), rust: envOpts('rust-env') }
// Local fake upstream for scenarios with "mock": true ({{MOCK}} = its origin).
const MOCK_PORT = Number(opt('mock-port', String(PORT_BASE + 2)))
// Harness-only packages (msgpackr, fflate, ws, better-sqlite3, wasm-vips) from the repo's node_modules.
const requireRepo = createRequire(path.join(REPO, 'package.json'))
// Chat-delta fingerprints ({{prefixfp:..}}): the app's own implementation.
let chatFingerprint = null
const { Packr, Unpackr } = requireRepo('msgpackr')
const packr = new Packr({ useRecords: false })
const unpackr = new Unpackr({ int64AsType: 'number', useRecords: false })
const RISU_MAGIC = Buffer.from([0, 82, 73, 83, 85, 83, 65, 86, 69, 0, 7])
// msgpack-decoded value → JSON-comparable (binary as {"$bin": hex}, undefined marked)
function jsonable(v) {
    if (v === undefined) return { $undefined: true }
    if (v instanceof Uint8Array) return { $bin: Buffer.from(v).toString('hex') }
    if (v instanceof Date) return { $date: v.toISOString() }
    if (Array.isArray(v)) return v.map(jsonable)
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).map((k) => [k, jsonable(v[k])]))
    return v
}
const VERBOSE = flag('verbose')

// ── servers ────────────────────────────────────────────────────────────────

// "ref" exists only with --ref-bin; otherwise the records are the reference.
const KINDS = {
    ref: () => ({ cmd: REF_BIN, args: [] }),
    rust: () => ({ cmd: RUST_BIN, args: [] }),
}

// ── fixture app root ───────────────────────────────────────────────────────
// What a server needs under POCKETRISU_APP_ROOT: package.json (version) and
// dist/ (00-static and every GET /). Generated, not the repo's last build:
// fixed bytes and a fixed mtime, so static ETags, Last-Modified and bodies
// are the same on every machine and after every `pnpm build`. The file names
// are the ones 00-static asks for; the contents only have to exercise the same
// paths (index injection and re-serialization, compression threshold, ranges,
// a >10 MB JSON, binary types).
const FIXTURE_MTIME = new Date('2026-01-01T00:00:00Z')
const FIXTURE_VERSION = '1.17.0'
function fixtureFiles() {
    let seed = 20260101
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed }
    const bytes = (n) => Buffer.from(Array.from({ length: n }, () => rnd() & 0xff))
    const NL = String.fromCharCode(10)
    const CRLF = String.fromCharCode(13, 10)
    const index = [
        '<!doctype html>',
        '<html lang="en">',
        '  <head>',
        '    <!-- a comment the injection drops -->',
        '    <meta charset="UTF-8" />',
        '    <link rel="icon" type="image/png" href="/favicon.png" />',
        '    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />',
        '    <title>RisuPost</title>',
        '    <script type="module" crossorigin src="/assets/index-BfFkJP6n.js"></script>',
        '    <link rel="stylesheet" crossorigin href="/assets/OptionInput-DQZsr_v0.css">',
        '    <style>body { background: #282a36; } .a > .b { color: red; }</style>',
        '    <script>if (1 < 2 && 3 > 2) { window.__boot = "<head>" }</script>',
        '  </head>',
        '  <body>',
        '    <div id="app"></div>',
        '    <noscript>JavaScript is needed.<br/></noscript>',
        ...Array.from({ length: 40 }, (_, i) => `    <!-- filler ${i} --><p hidden>line ${i}: ${'lorem ipsum '.repeat(4)}</p>`),
        '  </body>',
        '</html>',
        '',
    ].join(NL)
    const js = Array.from({ length: 4000 }, (_, i) => `export const v${i} = ${JSON.stringify('value ' + i + ' ' + 'abcdefghij'.repeat(i % 7))};`).join(NL) + NL
    const css = '.option-input{display:flex;gap:4px}' + NL
    const wasm = Buffer.concat([Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]), bytes(64 * 1024)])
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bytes(4096)])
    const svg = '<svg width="98" height="96" xmlns="http://www.w3.org/2000/svg"><path fill="#fff" d="M48.8 0C21.8 0 0 22 0 49.2c0 21.8 14 40.2 33.4 46.7"/></svg>' + NL
    // A >10 MB tokenizer-like JSON with CRLF line ends (00-static 34–36 range into the middle).
    const vocab = []
    let size = 0
    for (let i = 0; size < 10_600_000; i++) { const t = `      "▁tok ${i}${i % 3 ? ' x' : ''}",`; vocab.push(t); size += Buffer.byteLength(t) + 2 }
    const tokenizer = `{${CRLF}  "model": {${CRLF}    "merges": [${CRLF}${vocab.join(CRLF)}${CRLF}      "end"${CRLF}    ]${CRLF}  }${CRLF}}${CRLF}`
    return {
        'package.json': JSON.stringify({ name: 'pocketrisu', private: true, version: FIXTURE_VERSION }, null, 2) + NL,
        'dist/index.html': index,
        'dist/favicon.png': png,
        'dist/assets/index-BfFkJP6n.js': js,
        'dist/assets/OptionInput-DQZsr_v0.css': css,
        'dist/assets/tiktoken_bg-YjhjrOPs.wasm': wasm,
        'dist/icon/github-mark-white.svg': svg,
        'dist/token/claude/LICENSE': 'MIT License' + NL + NL + 'Fixture text without an extension.' + NL,
        'dist/token/gemma/tokenizer.json': tokenizer,
    }
}
function fixtureAppRoot(dir) {
    fs.rmSync(dir, { recursive: true, force: true })
    for (const [rel, data] of Object.entries(fixtureFiles())) {
        const p = path.join(dir, rel)
        fs.mkdirSync(path.dirname(p), { recursive: true })
        fs.writeFileSync(p, data)
        fs.utimesSync(p, FIXTURE_MTIME, FIXTURE_MTIME)
    }
    return dir
}
let APP_ROOT = ''

function serverEnv(port, dataDir, extra) {
    const env = { ...process.env }
    for (const k of Object.keys(env)) {
        if (/^(POCKETRISU_|RISUPOST_|RISU_)/.test(k) || k === 'PORT' || k === 'NODE_OPTIONS') delete env[k]
    }
    return {
        ...env,
        PORT: String(port),
        POCKETRISU_HOST: '127.0.0.1',
        POCKETRISU_APP_ROOT: APP_ROOT,
        RISU_UPDATE_CHECK: 'false',
        RISU_TUNNEL_DISABLED: 'true',
        RISUPOST_DEFAULT_DATA_DIR: dataDir,
        RISUPOST_EXIT_ON_STDIN_CLOSE: '1',
        // Sync loop / LAN must not reach outside during tests.
        POCKETRISU_SYNC_INTERVAL_MS: String(24 * 3600 * 1000),
        // Never the installed app's discovery port (16101), should LAN sync start.
        POCKETRISU_SYNC_DISCOVERY_PORT: '16195',
        TMP: path.join(dataDir, '.tmp'),
        TEMP: path.join(dataDir, '.tmp'),
        ...extra,
    }
}

async function startServer(kind, port, dataDir, extraEnv) {
    fs.mkdirSync(path.join(dataDir, '.tmp'), { recursive: true })
    const { cmd, args: a } = KINDS[kind](port)
    if (!fs.existsSync(cmd)) throw new Error(`server binary missing: ${cmd} (cargo build --release)`)
    const t0 = process.hrtime.bigint()
    const zipEnv = kind === 'rust' && RUST_APP_ZIP ? { RISUPOST_APP_ZIP: path.resolve(RUST_APP_ZIP) } : {}
    const proc = spawn(cmd, a, { cwd: dataDir, env: serverEnv(port, dataDir, { ...extraEnv, ...zipEnv, ...SIDE_ENV[kind] }), stdio: ['pipe', 'pipe', 'pipe'] })
    let log = ''
    proc.stdout.on('data', (c) => { log += c })
    proc.stderr.on('data', (c) => { log += c })
    const deadline = Date.now() + 30_000
    while (Date.now() < deadline) {
        if (proc.exitCode !== null) throw new Error(`${kind} server exited early (${proc.exitCode})\n${log}`)
        try {
            await request(port, { method: 'GET', path: '/api/test_auth', headers: {} })
            const startMs = Number(process.hrtime.bigint() - t0) / 1e6
            return { kind, port, dataDir, proc, startMs, log: () => log }
        } catch { /* not yet */ }
        await sleep(20)
    }
    proc.kill()
    throw new Error(`${kind} server did not start\n${log}`)
}

async function stopServer(s) {
    if (!s || s.proc.exitCode !== null) return
    const exited = new Promise((r) => s.proc.once('exit', r))
    s.proc.stdin.end() // shell contract: stdin close -> flush -> exit
    const t = await Promise.race([exited.then(() => 'ok'), sleep(25_000).then(() => 'timeout')])
    if (t === 'timeout') { s.proc.kill(); await exited }
}

// ── http ───────────────────────────────────────────────────────────────────

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)) }

function request(port, { method, path: p, headers, body }) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, method, path: p, headers, agent: false }, (res) => {
            const chunks = []
            let done = false
            res.on('data', (c) => chunks.push(c))
            res.on('end', () => { done = true; resolve({ status: res.statusCode, headers: res.headers, raw: Buffer.concat(chunks) }) })
            // A response cut mid-body (socket destroyed, no terminating chunk)
            // is a result to compare, not a harness failure.
            const cut = () => { if (!done) { done = true; resolve({ status: res.statusCode, headers: res.headers, raw: Buffer.concat(chunks), aborted: true }) } }
            res.on('aborted', cut)
            res.on('error', cut)
            res.on('close', cut)
        })
        req.setTimeout(60_000, () => req.destroy(new Error('timeout')))
        req.on('error', reject)
        if (body) req.write(body)
        req.end()
    })
}

function decodeBody(res) {
    const enc = res.headers['content-encoding']
    try {
        if (enc === 'gzip') return zlib.gunzipSync(res.raw)
        if (enc === 'br') return zlib.brotliDecompressSync(res.raw)
        if (enc === 'deflate') return zlib.inflateSync(res.raw)
    } catch (e) { return Buffer.from(`<undecodable ${enc}: ${e.message}>`) }
    return res.raw
}

// ── scenario evaluation ────────────────────────────────────────────────────

function subst(value, vars) {
    // "{{json:VAR}}" as a whole string value → the captured JSON value itself (objects/arrays in bodies).
    if (typeof value === 'string' && /^\{\{json:[A-Z][A-Z0-9_]*\}\}$/.test(value)) return JSON.parse(vars[value.slice(7, -2)])
    if (typeof value === 'string') {
        return value.replace(/\{\{([^}]+)\}\}/g, (_, expr) => {
            const [fn, ...rest] = expr.split(':')
            const arg = rest.join(':')
            if (fn === 'hex') return Buffer.from(subst(arg, vars), 'utf-8').toString('hex')
            // {{hexvar:VAR}}: hex of a captured value (file-path headers for captured keys)
            if (fn === 'hexvar') { if (!(arg in vars)) throw new Error(`unknown variable {{${arg}}}`); return Buffer.from(String(vars[arg]), 'utf-8').toString('hex') }
            if (fn === 'b64') return Buffer.from(subst(arg, vars), 'utf-8').toString('base64')
            if (fn === 'sha256') return crypto.createHash('sha256').update(subst(arg, vars)).digest('hex')
            if (fn === 'repeat') { const [n, ...s] = arg.split(','); return s.join(',').repeat(Number(n)) }
            if (fn === 'prefixfp') {
                // {{prefixfp:COUNT:VAR}}: chat-delta base fingerprint of the first COUNT messages in VAR (a captured JSON array)
                const [n, name] = arg.split(':')
                const msgs = JSON.parse(vars[name])
                return chatFingerprint.prefixFingerprint(chatFingerprint.messageFingerprints(msgs.slice(0, Number(n))), Number(n))
            }
            if (!(expr in vars)) {
                // Only UPPER_CASE names are variables; anything else ({{inlay::x}}…) is data.
                if (/^[A-Z][A-Z0-9_]*$/.test(expr)) throw new Error(`unknown variable {{${expr}}}`)
                return `{{${expr}}}`
            }
            return vars[expr]
        })
    }
    if (Array.isArray(value)) return value.map((v) => subst(v, vars))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, subst(v, vars)]))
    return value
}

function buildRequest(step, vars) {
    const headers = subst(step.headers || {}, vars)
    // /proxy2 helpers: encodeURIComponent(JSON) / encodeURIComponent(url).
    if (step.risu_header !== undefined) headers['risu-header'] = encodeURIComponent(JSON.stringify(subst(step.risu_header, vars)))
    if (step.risu_url !== undefined) headers['risu-url'] = encodeURIComponent(subst(step.risu_url, vars))
    let body = null
    if (step.json !== undefined) {
        body = Buffer.from(JSON.stringify(subst(step.json, vars)))
        headers['content-type'] ??= 'application/json'
    } else if (step.text !== undefined) {
        body = Buffer.from(subst(step.text, vars))
        headers['content-type'] ??= 'text/plain'
    } else if (step.zip_entries !== undefined) {
        // {"<path in zip>": "text" | "b64:<base64>"} zipped with fflate (repo node_modules)
        const { zipSync } = requireRepo('fflate')
        const files = {}
        for (const [n, v] of Object.entries(subst(step.zip_entries, vars))) files[n] = v.startsWith('b64:') ? Buffer.from(v.slice(4), 'base64') : Buffer.from(v, 'utf-8')
        body = Buffer.from(zipSync(files))
        headers['content-type'] ??= 'application/octet-stream'
    } else if (step.bin_var !== undefined || step.bin_var_other !== undefined) {
        // captured raw body ("capture": {"X": "body.b64"}) of this server, or of the other one
        body = Buffer.from(vars[step.bin_var !== undefined ? step.bin_var : '__OTHER_BIN'] || '', 'base64')
        headers['content-type'] ??= 'application/octet-stream'
    } else if (step.bin_b64 !== undefined) {
        body = Buffer.from(subst(step.bin_b64, vars), 'base64')
        headers['content-type'] ??= 'application/octet-stream'
    } else if (step.risusave !== undefined) {
        body = Buffer.concat([RISU_MAGIC, packr.pack(subst(step.risusave, vars))])
        headers['content-type'] ??= 'application/octet-stream'
    } else if (step.raw !== undefined) {
        body = Buffer.from(subst(step.raw, vars))
    }
    if (body) headers['content-length'] = String(body.length)
    return { method: step.method || 'GET', path: subst(step.path, vars), headers, body }
}

const DEFAULT_HEADERS = [
    'content-type', 'cache-control', 'content-encoding', 'vary', 'etag', 'location', 'set-cookie',
    'content-disposition', 'content-range', 'accept-ranges', 'last-modified', 'content-security-policy',
    'x-content-type-options', 'x-db-etag', 'ratelimit-policy', 'ratelimit-limit', 'ratelimit-remaining',
    'ratelimit-reset', 'retry-after',
]
const JWT_RE = /^[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}$/
const MD5_KEYS = new Set(['etag', 'currentEtag'])
const VOLATILE_KEYS = new Set(['timings'])

function getPath(obj, p) {
    return p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)
}
// A key may itself hold dots (`prefixes.database/database.bin.totalSize`):
// at each level the longest run of segments that is a key wins.
function setPath(obj, p, v) {
    const ks = p.split('.')
    let o = obj
    let i = 0
    while (i < ks.length) {
        if (o == null || typeof o !== 'object') return
        let j = ks.length
        while (j > i + 1 && !(ks.slice(i, j).join('.') in o)) j--
        const k = ks.slice(i, j).join('.')
        if (j === ks.length) {
            if (k in o) o[k] = v
            return
        }
        o = o[k]
        i = j
    }
}
function normJson(v, key) {
    if (typeof v === 'string') {
        if (JWT_RE.test(v)) return '<jwt>'
        if (MD5_KEYS.has(key) && /^[0-9a-f]{32}$/.test(v)) return '<md5>'
        return v
    }
    if (key && VOLATILE_KEYS.has(key) && v && typeof v === 'object') return '<volatile>'
    if (Array.isArray(v)) return v.map((x) => normJson(x))
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, normJson(v[k], k)]))
    return v
}

// wasm-vips (repo node_modules), loaded once in main() when a scenario uses body mode "image"
let VIPS = null
function imageInfo(buf) {
    const b = buf
    // WebP: lossy ("VP8 " chunk, alone or inside VP8X with metadata) vs lossless (VP8L)
    const isWebp = b.length >= 16 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'
    const fmt = isWebp ? (b.includes(Buffer.from('VP8 ')) ? 'webp-lossy' : b.includes(Buffer.from('VP8L')) ? 'webp-lossless' : 'webp-?')
        : b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpeg' : b.subarray(0, 3).toString('latin1') === 'GIF' ? 'gif' : 'unknown'
    if (!VIPS) return { format: fmt, decoded: 'vips not loaded' }
    try {
        const im = VIPS.Image.newFromBuffer(b)
        const out = { format: fmt, width: im.width, height: im.height, bands: im.bands }
        im.avg() // forces a full decode
        im.delete()
        return out
    } catch (e) { return { format: fmt, invalid: String(e.message).split(String.fromCharCode(10))[0] } }
}

function record(res, step) {
    const cmp = step.compare || {}
    // A body compared only in part (ignored / dropped / picked fields, or not at
    // all) still leaks the skipped parts through its length, which is the first
    // half of an express-style weak ETag (W/"<length hex>-<sha1>"): an ignored
    // count going from 9 to 10, or a snapshot more or less, changes it. Mask
    // the length for those steps; the compared part of the body still checks
    // the content.
    const partialBody = cmp.body === 'none' || (cmp.ignore || []).length > 0 || (cmp.drop || []).length > 0 || Object.keys(cmp.pick || {}).length > 0
    const names = [...DEFAULT_HEADERS, ...(cmp.headers || [])].filter((h) => !(cmp.ignore_headers || []).includes(h))
    const headers = {}
    for (const h of names) {
        let v = res.headers[h]
        if (v === undefined) continue
        if (Array.isArray(v)) v = v.join('\n')
        if (h === 'set-cookie') v = v.replace(/=([0-9a-f]{32,})/g, '=<hex>')
        if (h === 'etag') v = v.replace(/^W\/"([0-9a-f]+)-[A-Za-z0-9+/]{27}"$/, partialBody ? 'W/"<len>-<sha1>"' : 'W/"$1-<sha1>"')
        if (h === 'ratelimit-reset' || h === 'retry-after') v = /^\d+$/.test(v) ? '<secs>' : v
        if (h === 'x-db-etag') v = /^[0-9a-f]{32}$/.test(v) ? '<md5>' : v
        if (h === 'content-disposition') v = v.replace(/-\d{13}/g, '-<ms>')
        // /api/asset ETags are kv updated_at / file mtime milliseconds
        if (h === 'etag') v = v.replace(/^"(thumb-)?\d{12,14}"$/, '"$1<ms>"')
        // zip ETag = W/"<size>-<entry time>-<crc32>"; folder = W/"<size>-<mtime>": compare the size and the shape.
        if (RUST_APP_ZIP && h === 'etag') v = v.replace(/^W\/"([0-9a-f]+)-[0-9a-f]{9,12}(-[0-9a-f]{8})?"$/, 'W/"$1-<mtime>"')
        if (RUST_APP_ZIP && h === 'last-modified') v = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(v) ? '<http-date>' : v
        headers[h] = v
    }
    const body = decodeBody(res)
    const ct = String(res.headers['content-type'] || '')
    let bodyOut
    const mode = cmp.body || (ct.includes('json') ? 'json' : ct.startsWith('text/') ? 'text' : 'bytes')
    if (mode === 'none') bodyOut = '<not compared>'
    else if (mode === 'risusave') {
        if (body.length === 0) bodyOut = '<empty>'
        else {
            try {
                const raw = body.subarray(0, 11).equals(RISU_MAGIC) ? body.subarray(11) : body
                let j = jsonable(unpackr.unpack(raw))
                // Sync snapshots include the document write time and a hash of
                // plugin timestamps. Retain the device-row epoch and validate
                // the shape. The entity hashes and rev remain byte-exact.
                if (step.path === '/api/sync/index' && typeof j?.snapshot === 'string') {
                    j.snapshot = j.snapshot.replace(/^[0-9]{13}\|[a-f0-9]{64}\|([0-9]+)$/, '<ms>|<plugin-version>|$1')
                }
                for (const p of cmp.ignore || []) setPath(j, p.replace(/^risusave\./, ''), '<ignored>')
                bodyOut = normJson(j)
            } catch (e) { bodyOut = { undecodable: e.message, length: body.length } }
        }
    }
    else if (mode === 'json') {
        try {
            let j = JSON.parse(body.toString('utf-8'))
            // The initial values of both wake-up counters are milliseconds
            // since epoch. Keep unexpected types or absent fields visible.
            const revision = step.path === '/api/sync/status' ? 'eventRevision' : step.path === '/api/sync/version' ? 'watchRevision' : null
            if (revision && Number.isSafeInteger(j?.[revision]) && j[revision] > 1e12) j[revision] = '<event-counter>'
            for (const p of cmp.ignore || []) setPath(j, p.replace(/^json\./, ''), '<ignored>')
            // "drop": paths removed on both sides (a key only one server sends, documented in PORTING.md)
            for (const p of cmp.drop || []) {
                const ks = p.replace(/^json\./, '').split('.')
                const o = getPath(j, ks.slice(0, -1).join('.') || '')
                if (ks.length === 1) delete j[ks[0]]
                else if (o && typeof o === 'object') delete o[ks.at(-1)]
            }
            // "pick": {"a.b": ["f1","f2"]} keeps only those fields of each element of array a.b
            for (const [p, fields] of Object.entries(cmp.pick || {})) {
                const arr = getPath(j, p)
                if (Array.isArray(arr)) setPath(j, p, arr.map((e) => Object.fromEntries(fields.filter((f) => e && f in e).map((f) => [f, e[f]]))))
            }
            bodyOut = normJson(j)
        } catch { bodyOut = { invalidJson: body.toString('utf-8').slice(0, 300) } }
    } else if (mode === 'backup') {
        // .bin frames as a set: [name, length, sha256] sorted by name; the
        // database entry is decoded (msgpack value) — entry order is not
        // compared (PORTING.md "백업 순서").
        const frames = []
        let o = 0
        while (o + 8 <= body.length) {
            const nl = body.readUInt32LE(o); const name = body.subarray(o + 4, o + 4 + nl).toString('utf-8')
            const dl = body.readUInt32LE(o + 4 + nl); const data = body.subarray(o + 8 + nl, o + 8 + nl + dl)
            o += 8 + nl + dl
            if (name === 'database.risudat') {
                let v
                try { v = normJson(jsonable(unpackr.unpack(data.subarray(0, 11).equals(RISU_MAGIC) ? data.subarray(11) : data))) } catch (e) { v = { undecodable: e.message } }
                for (const p of cmp.ignore || []) setPath(v, p.replace(/^db\./, ''), '<ignored>')
                frames.push([name, '<db>', v])
            } else frames.push([name, dl, crypto.createHash('sha256').update(data).digest('hex')])
        }
        frames.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        bodyOut = { frames, trailing: body.length - o, lastIsDb: frames.length === 0 || body.length === 0 ? null : true }
    } else if (mode === 'ndjson') {
        // event lines without the timing-dependent progress / heartbeat ones
        bodyOut = body.toString('utf-8').split(String.fromCharCode(10)).filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return { raw: l } } })
            .filter((e) => e.type !== 'progress' && e.type !== 'heartbeat').map((e) => {
                for (const p of cmp.ignore || []) setPath(e, p.replace(/^json\./, ''), '<ignored>')
                return normJson(e)
            })
    } else if (mode === 'image') {
        // Generated images (thumbnails, WebP re-encodes) are not byte-equal
        // across encoders: compare format, size and that it decodes.
        bodyOut = imageInfo(body)
    } else if (mode === 'sse') {
        // `data: <json>` events; fields in compare.sse_drop removed
        const NL = String.fromCharCode(10)
        bodyOut = body.toString('utf-8').split(NL + NL).filter((l) => l.startsWith('data: ')).map((l) => {
            let e
            try { e = JSON.parse(l.slice(6)) } catch { return { raw: l } }
            for (const k of cmp.sse_drop || []) delete e[k]
            return normJson(e)
        })
    } else if (mode === 'text') bodyOut = body.toString('utf-8')
    else bodyOut = { length: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex') }
    // Same for a JSON body with VOLATILE_KEYS (`timings`: milliseconds, whose
    // digit count varies run to run).
    if (typeof headers.etag === 'string' && (mode === 'json' || mode === 'ndjson') && [...VOLATILE_KEYS].some((k) => body.includes(Buffer.from(`"${k}":`)))) {
        headers.etag = headers.etag.replace(/^W\/"[0-9a-f]+-/, 'W/"<len>-')
    }
    const out = { status: res.status, headers, body: bodyOut, _bodyBuf: body, _rawHeaders: res.headers }
    if (res.aborted) out.aborted = true
    return out
}

// ── WebSocket steps ({"ws": "/path?..."}) ───────────────────────────────────
// Collects text messages until one whose type is in `until_types` (or close /
// timeout). Normalized: pings dropped, ids masked, consecutive `chunk` events
// merged (TCP chunking differs between servers), `date`-like headers dropped.
function wsStep(port, step, vars) {
    const { WebSocket } = requireRepo('ws')
    const p = subst(step.ws, vars)
    const until = step.until_types || ['done', 'error']
    return new Promise((resolve) => {
        const msgs = []
        let status = null
        let settled = false
        const ws = new WebSocket(`ws://127.0.0.1:${port}${p}`)
        const finish = (how) => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            try { ws.terminate() } catch { /* ignore */ }
            resolve({ status, end: how, messages: normWs(msgs, step) })
        }
        const timer = setTimeout(() => finish('timeout'), step.timeout_ms || 10_000)
        ws.on('unexpected-response', (_req, res) => { status = res.statusCode; res.resume(); finish('rejected') })
        ws.on('upgrade', (res) => { status = res.statusCode })
        ws.on('message', (data) => {
            let m
            try { m = JSON.parse(String(data)) } catch { m = { raw: String(data) } }
            msgs.push(m)
            if (until.includes(m.type)) finish('until')
        })
        ws.on('close', () => finish('closed'))
        ws.on('error', () => finish('error'))
    })
}

function normWs(msgs, step) {
    const out = []
    const dropHeaders = new Set(['date', ...(step.ignore_ws_headers || [])])
    for (const m of msgs) {
        if (m.type === 'ping') { if (typeof m.ts !== 'number') out.push({ badPing: m }); continue }
        if (m.type === 'job_accepted') { out.push({ type: m.type, jobId: typeof m.jobId === 'string' && m.jobId ? '<id>' : m.jobId }); continue }
        if (m.type === 'chunk') {
            const prev = out.at(-1)
            const data = Buffer.from(m.dataBase64 || '', 'base64').toString('latin1')
            if (prev && prev.type === 'chunk') prev.data += data
            else out.push({ type: 'chunk', data })
            continue
        }
        if (m.type === 'upstream_headers') {
            const h = Object.fromEntries(Object.keys(m.headers || {}).filter((k) => !dropHeaders.has(k)).sort().map((k) => [k, m.headers[k]]))
            out.push({ type: m.type, status: m.status, headers: h })
            continue
        }
        if (m.type === 'error' && step.ws_error_prefix) {
            out.push({ ...m, message: String(m.message).slice(0, step.ws_error_prefix) })
            continue
        }
        out.push(m)
    }
    // "ws_chunk_json_drop": the merged chunk text is JSON (mock /echo) — drop these paths.
    for (const m of out) {
        if (m.type !== 'chunk' || !step.ws_chunk_json_drop) continue
        try {
            const j = JSON.parse(m.data)
            for (const p of step.ws_chunk_json_drop) {
                const ks = p.split('.')
                const o = ks.length > 1 ? getPath(j, ks.slice(0, -1).join('.')) : j
                if (o && typeof o === 'object') delete o[ks.at(-1)]
            }
            m.data = normJson(j)
        } catch { /* not JSON: compare as text */ }
    }
    return out
}

function capture(step, rec, vars) {
    for (const [name, p] of Object.entries(step.capture || {})) {
        let v
        if (p.startsWith('json.')) v = getPath(JSON.parse(rec._bodyBuf.toString('utf-8')), p.slice(5))
        else if (p.startsWith('header.')) v = rec.headers[p.slice(7)] ?? ''
        // raw (un-normalized) response header, e.g. an ms ETag to send back
        else if (p.startsWith('rawheader.')) v = rec._rawHeaders?.[p.slice(10)] ?? ''
        else if (p === 'text') v = rec._bodyBuf.toString('utf-8')
        else if (p === 'body.b64') v = rec._bodyBuf.toString('base64')
        else if (p.startsWith('risusave.')) v = getPath(unpackr.unpack(rec._bodyBuf.subarray(11)), p.slice(9))
        if (p.startsWith('cookie.')) v = (String(rec.rawSetCookie || '')).match(new RegExp(`${p.slice(7)}=([^;]+)`))?.[1]
        vars[name] = v === undefined ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v))
    }
}

function checkExpect(step, rec) {
    const e = step.expect
    if (!e) return []
    const errs = []
    if (e.status !== undefined && rec.status !== e.status) errs.push(`expected status ${e.status}, got ${rec.status}`)
    if (e.json) {
        for (const [p, v] of Object.entries(e.json)) {
            const got = rec.body && typeof rec.body === 'object' ? getPath(rec.body, p) : undefined
            if (JSON.stringify(got) !== JSON.stringify(v)) errs.push(`expected ${p}=${JSON.stringify(v)}, got ${JSON.stringify(got)}`)
        }
    }
    return errs
}

// Each server's own folders differ: show them as <DATA> / <EXT>, and the
// scenario's folder holding both as <ROOT> (also with `requestedAt`-like times masked by callers).
function maskPaths(v, vars) {
    if (typeof v === 'string') {
        let s = v
        for (const [name, p] of [['<EXT>', vars.EXT], ['<DATA>', vars.DATA], ['<ROOT>', vars.ROOT]]) if (p) s = s.split(p).join(name)
        return s
    }
    if (Array.isArray(v)) return v.map((x) => maskPaths(x, vars))
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskPaths(x, vars)]))
    return v
}

const stable = (o) => JSON.stringify(o, (k, v) => (k === '_bodyBuf' || k === 'rawSetCookie' || k === '_rawHeaders' || k === '_masked' ? undefined : v), 2)

// What is compared and recorded for one step: ports chosen for this run (the
// mock upstream, the fake account server, the server itself) shown as <MOCK>
// (<MOCK_HOST> without the scheme) / <ACCOUNT> / <SELF>, and bodies above
// BIG_BODY chars as a digest so records stay small (00-static's 10 MB JSON).
const BIG_BODY = 32 * 1024
function comparable(rec, vars) {
    let r = rec
    if (r && r.body !== undefined) {
        const b = JSON.stringify(r.body)
        if (b && b.length > BIG_BODY) r = { ...r, body: { digest: crypto.createHash('sha256').update(b).digest('hex'), chars: b.length } }
    }
    const s0 = stable(r)
    let s = s0
    for (const [name, p] of [['<MOCK>', vars.MOCK], ['<MOCK_HOST>', vars.MOCK?.replace('http://', '')], ['<ACCOUNT>', vars.ACCOUNT_URL], ['<SELF>', vars.SELF]]) if (p) s = s.split(p).join(name)
    // A body with a folder or port in it has a machine-dependent length, which
    // a weak ETag (W/"<length hex>-…") carries: mask that length as well.
    if (s !== s0 || rec?._masked) {
        const o = JSON.parse(s)
        if (typeof o?.headers?.etag === 'string') o.headers.etag = o.headers.etag.replace(/^W\/"[0-9a-f]+-/, 'W/"<len>-')
        s = JSON.stringify(o, null, 2)
    }
    return s
}

// ── records ────────────────────────────────────────────────────────────────
// recorded/<scenario>.json: {scenario, scenarioSha256, steps: [{step, record}]}
// — one entry per non-action step, in order (null for "no_compare" steps).
const sha256File = (f) => crypto.createHash('sha256').update(fs.readFileSync(f, 'utf-8').replace(/\r\n/g, '\n')).digest('hex')
const recordPath = (name) => path.join(RECORDED, `${name}.json`)
function loadRecord(name) {
    try { return JSON.parse(fs.readFileSync(recordPath(name), 'utf-8')) } catch { return null }
}

async function runScenario(file) {
    const sc = JSON.parse(fs.readFileSync(file, 'utf-8'))
    const name = path.basename(file, '.json')
    const kinds = REF_BIN ? ['ref', 'rust'] : ['rust']
    const ports = { ref: PORT_BASE, rust: PORT_BASE + 1 }
    const root = path.join(TMP, `${name}-${Date.now()}`)
    const dirs = Object.fromEntries(kinds.map((k) => [k, path.join(root, k)]))
    const baseVars = { PASSWORD: crypto.randomBytes(32).toString('hex'), MOCK: `http://127.0.0.1:${MOCK_PORT}`, ...(sc.vars || {}) }
    const vars = Object.fromEntries(kinds.map((k) => [k, { ...baseVars, SELF: `127.0.0.1:${ports[k]}` }]))
    // {{DATA}} = this server's data folder, {{EXT}} = a scratch folder beside it
    // (app-shell data-location targets). Both are masked to <DATA>/<EXT> in records.
    for (const k of kinds) { vars[k].ROOT = root; vars[k].DATA = dirs[k]; vars[k].EXT = `${dirs[k]}-ext`; fs.mkdirSync(vars[k].EXT, { recursive: true }) }
    const env = sc.env || {}
    const servers = {}
    const results = []
    const startTimes = {}
    // Compared against the record (default) or collected for it (--record).
    const rec0 = REF_BIN ? null : loadRecord(name)
    const scenarioSha256 = sha256File(file)
    const recorded = []
    let recordIndex = 0
    const recordState = REF_BIN ? null : !rec0 ? 'missing' : rec0.scenarioSha256 !== scenarioSha256 ? 'scenario-changed' : 'ok'
    // "fake_account": true -> one fake risuai.xyz account server per side
    // (test/compat/helpers/fakeRisuAccount.ts, 127.0.0.1, OS-chosen port);
    // {{ACCOUNT}} in env is that side's URL.
    const fakes = {}
    const envFor = (k) => subst(env, { ...baseVars, ACCOUNT: fakes[k]?.server.url ?? '' })
    try {
        if (sc.fake_account) {
            const fa = await import(pathToFileURL(path.join(REPO, 'test/compat/helpers/fakeRisuAccount.ts')).href)
            for (const k of kinds) {
                const account = fa.createFakeAccount()
                fakes[k] = { account, server: await fa.startFakeAccountServer(account, 0) }
                vars[k].ACCOUNT_TOKEN = account.token
                vars[k].ACCOUNT_ID = account.id
                vars[k].ACCOUNT_URL = fakes[k].server.url
            }
        }
        for (const k of kinds) {
            fs.mkdirSync(dirs[k], { recursive: true })
            servers[k] = await startServer(k, ports[k], dirs[k], envFor(k))
            startTimes[k] = servers[k].startMs
        }
        for (const [i, step] of sc.steps.entries()) {
            const label = step.name || `${step.method || 'GET'} ${step.path || step.action}`
            if (step.action === 'restart' || step.action === 'swap') {
                for (const k of kinds) await stopServer(servers[k])
                // Folders change servers only between two binaries (--ref-bin);
                // alone, a swap is a restart ("written by one, opened by the other").
                if (step.action === 'swap' && kinds.length === 2 && !SKIP_SWAP) [dirs.ref, dirs.rust] = [dirs.rust, dirs.ref]
                for (const k of kinds) servers[k] = await startServer(k, ports[k], dirs[k], envFor(k))
                results.push({ step: label, ok: true, action: true })
                continue
            }
            if (step.action === 'sleep') { await sleep(step.ms || 100); continue }
            // {"action":"fake","faults":[{key,status,times}],"expire_after":n,"clear_log":true}
            if (step.action === 'fake') {
                for (const k of kinds) {
                    const a = fakes[k].account
                    if (step.faults) a.faults.push(...step.faults.map((f) => ({ ...f })))
                    if (step.expire_after !== undefined) a.expireAfter = step.expire_after
                    if (step.clear_log) a.log.length = 0
                }
                continue
            }
            // {"action":"fs","ops":[{"mkdir":p},{"write":p,"text":t},{"rm":p}]} on each side's own paths
            if (step.action === 'fs') {
                for (const k of kinds) {
                    for (const op of step.ops || []) {
                        if (op.mkdir) fs.mkdirSync(subst(op.mkdir, vars[k]), { recursive: true })
                        if (op.write) fs.writeFileSync(subst(op.write, vars[k]), subst(op.text ?? '', vars[k]))
                        if (op.rm) fs.rmSync(subst(op.rm, vars[k]), { recursive: true, force: true })
                        // {"utimes": p, "ms": t}: set atime/mtime (age a file for grace-period rules)
                        if (op.utimes) fs.utimesSync(subst(op.utimes, vars[k]), new Date(op.ms ?? 0), new Date(op.ms ?? 0))
                        // {"sql": "..."}: run against this server's live save/risuai.db (WAL, so the server keeps running)
                        if (op.sql) {
                            const Database = requireRepo('better-sqlite3')
                            const db = new Database(path.join(dirs[k], 'save', 'risuai.db'))
                            try { db.pragma('busy_timeout = 5000'); db.exec(subst(op.sql, vars[k])) } finally { db.close() }
                        }
                    }
                }
                continue
            }
            const recs = {}
            for (const k of kinds) {
                // {"fs_exists": [paths]} compares which of these paths exist (and file text with "fs_read")
                if (step.fs_exists !== undefined || step.fs_read !== undefined) {
                    recs[k] = {
                        exists: (step.fs_exists || []).map((p) => fs.existsSync(subst(p, vars[k]))),
                        read: (step.fs_read || []).map((p) => { try { return maskPaths(JSON.parse(fs.readFileSync(subst(p, vars[k]), 'utf-8')), vars[k]) } catch (e) { return `<${e.code || 'unreadable'}>` } }),
                    }
                    continue
                }
                // {"sql_query": "SELECT ..."}: rows from this side's live save/risuai.db (read-only)
                if (step.sql_query !== undefined) {
                    const Database = requireRepo('better-sqlite3')
                    const db = new Database(path.join(dirs[k], 'save', 'risuai.db'), { readonly: true, fileMustExist: true })
                    try { recs[k] = { rows: db.prepare(subst(step.sql_query, vars[k])).all() } } finally { db.close() }
                    continue
                }
                // {"fake_log": true}: the reads this side's fake account answered, in order
                if (step.fake_log) {
                    recs[k] = { log: fakes[k].account.log.map((e) => ({ ...e, path: e.path.replace(/\|[0-9a-f-]{36}$/, '|<uuid>') })), token: fakes[k].account.token === vars[k].ACCOUNT_TOKEN ? 'same' : 'renewed' }
                    continue
                }
                if (step.ws !== undefined) {
                    recs[k] = await wsStep(ports[k], step, vars[k])
                    continue
                }
                // "until": repeat the request until `expect` holds (polling a job's status).
                const tries = step.until ? (step.until_tries || 200) : 1
                for (let t = 0; t < tries; t++) {
                    const other = kinds.find((x) => x !== k) || k
                    const req = buildRequest(step, step.bin_var_other ? { ...vars[k], __OTHER_BIN: vars[other][step.bin_var_other] } : vars[k])
                    const res = await request(ports[k], req)
                    const rec = record(res, step)
                    rec.rawSetCookie = res.headers['set-cookie']?.join('\n')
                    recs[k] = rec
                    if (!step.until || checkExpect(step, rec).length === 0) break
                    await sleep(step.until_ms || 50)
                }
                capture(step, recs[k], vars[k])
                if (recs[k].body && typeof recs[k].body === 'object') {
                    const masked = maskPaths(recs[k].body, vars[k])
                    if (JSON.stringify(masked) !== JSON.stringify(recs[k].body)) recs[k]._masked = true
                    recs[k].body = masked
                }
            }
            const errs = []
            for (const k of kinds) for (const e of checkExpect(step, recs[k])) errs.push(`${k}: ${e}`)
            const stepLabel = `${i + 1}. ${label}`
            const got = step.no_compare ? null : comparable(recs.rust, vars.rust)
            let diff = null
            if (REF_BIN) {
                if (!step.no_compare) {
                    const a = comparable(recs.ref, vars.ref)
                    if (a !== got) diff = { ref: JSON.parse(a), rust: JSON.parse(got) }
                }
            } else {
                recorded.push({ step: stepLabel, record: got === null ? null : JSON.parse(got) })
                const want = rec0?.steps?.[recordIndex]
                recordIndex++
                if (recordState === 'ok') {
                    if (!want || want.step !== stepLabel) errs.push(`record out of step: recorded ${JSON.stringify(want?.step)} here (re-record: --record --update)`)
                    else if (got !== null && JSON.stringify(want.record) !== JSON.stringify(JSON.parse(got))) diff = { recorded: want.record, rust: JSON.parse(got) }
                }
            }
            const ok = errs.length === 0 && !diff
            results.push({ step: stepLabel, ok, errs, diff, record: VERBOSE ? Object.fromEntries(kinds.map((k) => [k, JSON.parse(stable(recs[k]))])) : undefined })
        }
        if (!REF_BIN && recordState === 'ok' && rec0.steps.length !== recorded.length) {
            results.push({ step: 'record', ok: false, errs: [`record has ${rec0.steps.length} steps, the scenario ${recorded.length}`] })
        }
    } catch (e) {
        results.push({ step: 'harness', ok: false, errs: [String(e?.stack || e)] })
    } finally {
        for (const k of kinds) await stopServer(servers[k]).catch(() => {})
        // --fail-on-log <text>: a server log line containing it fails the scenario
        // (R11: "VERIFY MISMATCH" of RISUPOST_DOC_VERIFY=1).
        for (const k of kinds) {
            const log = servers[k]?.log?.() || ''
            if (FAIL_ON_LOG && log.includes(FAIL_ON_LOG)) results.push({ step: `log (${k})`, ok: false, errs: log.split(/\r?\n/).filter((l) => l.includes(FAIL_ON_LOG)).slice(0, 5) })
        }
        for (const k of kinds) await fakes[k]?.server.close().catch(() => {})
        if (!KEEP) fs.rmSync(root, { recursive: true, force: true })
    }
    // Without a usable record there is nothing to compare: that is a failure
    // (and the reason to run --record), not a pass.
    if (!REF_BIN && recordState !== 'ok' && !RECORD) {
        results.push({ step: 'record', ok: false, errs: [recordState === 'missing' ? `no record in recorded/${name}.json (node server/rust/conformance/run.mjs --record --only ${name})` : `scenarios/${name}.json changed since it was recorded (re-record: --record --only ${name})`] })
    }
    return { scenario: name, group: sc.group, results, startTimes, recordState, recorded: { scenario: name, scenarioSha256, steps: recorded } }
}

// --record: write recorded/<name>.json when there is none or the scenario
// changed; an existing record whose responses differ only with --update.
// Never from a run that failed its own expectations or the harness.
function writeRecord(r) {
    const failed = r.results.filter((s) => !s.action && !s.ok && !s.diff && s.step !== 'record')
    if (failed.length) return `not recorded: ${failed.length} step(s) failed on their own (${failed.map((s) => s.step).slice(0, 3).join('; ')})`
    const changed = r.results.filter((s) => s.diff).map((s) => s.step)
    if (r.recordState === 'ok' && changed.length === 0) return 'unchanged'
    if (r.recordState === 'ok' && !UPDATE) return `NOT updated: ${changed.length} step(s) differ from the record (${changed.slice(0, 5).join('; ')}${changed.length > 5 ? ' …' : ''}); check them, then --record --update`
    fs.mkdirSync(RECORDED, { recursive: true })
    fs.writeFileSync(recordPath(r.scenario), JSON.stringify(r.recorded, null, 1) + '\n')
    return r.recordState === 'ok' ? `updated (${changed.length} step(s): ${changed.slice(0, 5).join('; ')}${changed.length > 5 ? ' …' : ''})` : `written (${r.recordState})`
}

async function main() {
    const dir = path.join(HERE, 'scenarios')
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f.includes(ONLY)).sort().map((f) => path.join(dir, f))
    fs.mkdirSync(TMP, { recursive: true })
    APP_ROOT = fixtureAppRoot(path.join(TMP, 'app-root'))
    if (files.some((f) => fs.readFileSync(f, 'utf-8').includes('"image"'))) VIPS = await requireRepo('wasm-vips')()
    if (files.some((f) => fs.readFileSync(f, 'utf-8').includes('{{prefixfp:'))) chatFingerprint = await import(pathToFileURL(path.join(REPO, 'src/ts/storage/chatFingerprint.ts')).href)
    const needsMock = files.some((f) => JSON.parse(fs.readFileSync(f, 'utf-8')).mock)
    const mock = needsMock ? await startMock(MOCK_PORT) : null
    const all = []
    let pass = 0, fail = 0
    const envText = (k) => (Object.keys(SIDE_ENV[k]).length ? ' ' + JSON.stringify(SIDE_ENV[k]) : '')
    if (REF_BIN) console.log(`ref: ${REF_BIN}${envText('ref')}\nrust: ${RUST_BIN}${envText('rust')}${SKIP_SWAP ? '\nswap steps run as restarts' : ''}`)
    else console.log(`rust: ${RUST_BIN}${envText('rust')}\n${RECORD ? 'recording into' : 'compared with'} ${path.relative(REPO, RECORDED)}`)
    const recordNotes = []
    for (const f of files) {
        const r = await runScenario(f)
        all.push({ ...r, recorded: undefined })
        for (const s of r.results) {
            if (s.action) continue
            if (s.ok) pass++
            else fail++
            const mark = s.ok ? 'ok  ' : 'FAIL'
            if (!s.ok || VERBOSE) console.log(`${mark} ${r.scenario} :: ${s.step}`)
            for (const e of s.errs || []) console.log(`       ${e}`)
            if (s.diff) console.log(`       diff:\n${JSON.stringify(s.diff, null, 2).split('\n').map((l) => '         ' + l).join('\n')}`)
            if (VERBOSE && s.record) console.log(JSON.stringify(s.record, null, 2))
        }
        const st = Object.entries(r.startTimes).map(([k, v]) => `${k} ${v.toFixed(0)}ms`).join(', ')
        console.log(`-- ${r.scenario}: ${r.results.filter((s) => !s.action && s.ok).length}/${r.results.filter((s) => !s.action).length} steps (start: ${st})`)
        if (RECORD) { const note = writeRecord(r); recordNotes.push(`${r.scenario}: ${note}`); console.log(`   record: ${note}`) }
    }
    const outDir = path.join(HERE, '.out')
    fs.mkdirSync(outDir, { recursive: true })
    fs.writeFileSync(path.join(outDir, 'last-run.json'), JSON.stringify(all, null, 2))
    console.log(`\n${pass} passed, ${fail} failed (${files.length} scenario files)`)
    if (RECORD) console.log(`records:\n  ${recordNotes.join('\n  ')}`)
    if (mock) { mock.closeAllConnections?.(); mock.close() }
    // --record exits 0 when every record it was asked for is written or unchanged.
    if (RECORD) process.exit(recordNotes.some((n) => /: (not recorded|NOT updated)/.test(n)) ? 1 : 0)
    process.exit(fail ? 1 : 0)
}

main()
