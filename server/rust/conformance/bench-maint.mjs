#!/usr/bin/env node
// Data-care benchmark on a large synthetic library, the Rust server (and a second build with --ref-bin; until 0.9.0 the Node server):
// orphan preview, trash preview, backup self-test, /api/db/stats/characters.
// Both servers get the same library (written through the HTTP API + inlay
// files on disk), then each operation runs --runs times (median, ms).
//
//   node server/rust/conformance/bench-maint.mjs --rust-bin <exe> [--ref-bin <exe>] [--port-base 6217] [--tmp <dir>]
//        [--chars 300] [--chats 10] [--msgs 40] [--assets 3000] [--inlays 3000] [--archived 40] [--runs 3]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../..')
const { Packr } = createRequire(path.join(REPO, 'package.json'))('msgpackr')
const packr = new Packr({ useRecords: false })
const RISU_MAGIC = Buffer.from([0, 82, 73, 83, 85, 83, 65, 86, 69, 0, 7])
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d }
const BASE = Number(opt('port-base', '6217'))
const TMP = path.resolve(opt('tmp', path.join(os.tmpdir(), 'risupost-bench-maint')))
const RUST_BIN = opt('rust-bin')
const REF_BIN = opt('ref-bin', '') ? path.resolve(opt('ref-bin', '')) : ''
const N = { chars: +opt('chars', 300), chats: +opt('chats', 10), msgs: +opt('msgs', 40), assets: +opt('assets', 3000), inlays: +opt('inlays', 3000), archived: +opt('archived', 40), runs: +opt('runs', 3) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
const agent = new http.Agent({ keepAlive: true })
const DBKEY = Buffer.from('database/database.bin').toString('hex')

function call(port, method, p, headers = {}, body) {
    return new Promise((resolve, reject) => {
        const r = http.request({ host: '127.0.0.1', port, method, path: p, agent, headers: { ...headers, ...(body ? { 'content-length': body.length } : {}) } }, (res) => {
            const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(c) }))
        })
        r.on('error', reject); if (body) r.write(body); r.end()
    })
}
const jcall = async (port, method, p, h, obj) => {
    const r = await call(port, method, p, { ...h, 'content-type': 'application/json' }, obj === undefined ? undefined : Buffer.from(JSON.stringify(obj)))
    try { return { status: r.status, json: JSON.parse(r.body) } } catch { return { status: r.status, json: null } }
}

function library() {
    const characters = []
    for (let c = 0; c < N.chars; c++) {
        const chats = []
        for (let h = 0; h < N.chats; h++) {
            const message = []
            for (let m = 0; m < N.msgs; m++) {
                const inl = (c * N.chats * N.msgs + h * N.msgs + m) % N.inlays
                message.push({ role: m % 2 ? 'char' : 'user', data: `message ${m} of chat ${h} ${'lorem ipsum '.repeat(8)}${m % 5 === 0 ? `{{inlay::inl-${inl}}}` : ''}`, chatId: `m${c}-${h}-${m}` })
            }
            chats.push({ id: `ch-${c}-${h}`, name: `chat ${h}`, message })
        }
        characters.push({ chaId: `cha-${c}`, name: `Char ${c}`, image: `assets/a${(c * 7) % N.assets}.png`, desc: `{{inlay::inl-${(c * 13) % N.inlays}}}`,
            emotionImages: [[`e`, `assets/a${(c * 7 + 1) % N.assets}.png`]], trashTime: c % 50 === 1 ? 5 : undefined, chats })
    }
    return { characters, modules: [], botPresets: [{ id: 'p1', name: 'P' }], botPresetsId: 0 }
}

async function startServer(kind, port) {
    const dir = path.join(TMP, `${kind}-${Date.now()}`)
    fs.mkdirSync(dir, { recursive: true })
    const env = { ...process.env, PORT: String(port), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: REPO, RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true', RISUPOST_DEFAULT_DATA_DIR: dir, RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: '86400000', VITEST: '1' }
    const [cmd, a] = kind === 'ref' ? [REF_BIN, []] : [RUST_BIN, []]
    const proc = spawn(cmd, a, { cwd: dir, env, stdio: ['pipe', 'ignore', 'ignore'] })
    for (let i = 0; i < 500; i++) { try { await call(port, 'GET', '/api/test_auth'); break } catch { await sleep(20) } }
    const pw = 'bench-' + Math.random().toString(36).slice(2)
    await jcall(port, 'POST', '/api/set_password', {}, { password: pw })
    const { json } = await jcall(port, 'POST', '/api/login', {}, { password: pw })
    return { kind, port, proc, dir, h: { 'risu-auth': json.token } }
}
async function stop(s) {
    const ex = new Promise((r) => s.proc.once('exit', r)); s.proc.stdin.end(); await Promise.race([ex, sleep(30000)])
    try { fs.rmSync(s.dir, { recursive: true, force: true }) } catch { /* ignore */ }
}

async function load(s, lib) {
    const t0 = Date.now()
    const body = Buffer.concat([RISU_MAGIC, packr.pack(lib)])
    const w = await call(s.port, 'POST', '/api/write', { ...s.h, 'file-path': DBKEY, 'content-type': 'application/octet-stream' }, body)
    if (w.status !== 200) throw new Error(`write ${w.status} ${w.body}`)
    for (let i = 0; i < N.assets; i += 50) {
        const batch = []
        for (let j = i; j < Math.min(N.assets, i + 50); j++) batch.push({ key: `assets/a${j}.png`, value: Buffer.alloc(2048, j % 251).toString('base64') })
        await jcall(s.port, 'POST', '/api/assets/bulk-write', s.h, batch)
    }
    const inl = path.join(s.dir, 'save', 'inlays')
    fs.mkdirSync(inl, { recursive: true })
    const old = new Date(1000)
    for (let i = 0; i < N.inlays; i++) { const f = path.join(inl, `inl-${i}.png`); fs.writeFileSync(f, Buffer.alloc(1024, i % 251)); fs.utimesSync(f, old, old) }
    for (let c = 2; c < 2 + N.archived; c++) await jcall(s.port, 'POST', `/api/characters/cha-${c}/archive`, s.h, {})
    return Date.now() - t0
}

async function timeIt(fn) {
    const t = []
    for (let i = 0; i < N.runs; i++) { const t0 = process.hrtime.bigint(); const r = await fn(); if (r.status !== 200) throw new Error(`status ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`); t.push(Number(process.hrtime.bigint() - t0) / 1e6) }
    return Math.round(median(t))
}

async function main() {
    if (!RUST_BIN) throw new Error('--rust-bin required')
    fs.mkdirSync(TMP, { recursive: true })
    const lib = library()
    const results = { library: { ...N, dbBytes: packr.pack(lib).length } }
    for (const [kind, port] of [...(REF_BIN ? [['ref', BASE]] : []), ['rust', BASE + 1]]) {
        const s = await startServer(kind, port)
        try {
            const out = { loadMs: await load(s, lib) }
            const pv = await jcall(s.port, 'GET', '/api/maintenance/orphans/preview', s.h)
            out.previewResult = pv.json && { assets: pv.json.assets?.count, inlays: pv.json.inlays?.count, blocked: pv.json.inlays?.blocked }
            out.orphanPreviewMs = await timeIt(() => jcall(s.port, 'GET', '/api/maintenance/orphans/preview', s.h))
            out.trashPreviewMs = await timeIt(() => jcall(s.port, 'POST', '/api/maintenance/trash/preview', s.h, { chaIds: lib.characters.filter((c) => c.trashTime).map((c) => c.chaId) }))
            out.statsCharactersMs = await timeIt(() => jcall(s.port, 'GET', '/api/db/stats/characters', s.h))
            out.statsMs = await timeIt(() => jcall(s.port, 'GET', '/api/db/stats', s.h))
            const st = await jcall(s.port, 'POST', '/api/maintenance/backup-selftest/run', s.h, {})
            out.selfTestResult = st.json?.result && { ok: st.json.result.ok, entries: st.json.result.entries, bytes: st.json.result.bytes, error: st.json.result.error }
            out.selfTestMs = await timeIt(() => jcall(s.port, 'POST', '/api/maintenance/backup-selftest/run', s.h, {}))
            results[kind] = out
        } finally { await stop(s) }
    }
    console.log(JSON.stringify(results, null, 2))
    agent.destroy()
}
main().catch((e) => { console.error(e); process.exit(1) })
