#!/usr/bin/env node
// Large-database benchmark (same synthetic data, same steps): the Rust server,
// and with --ref-bin a second build next to it (until 0.9.0: the Node server).
// Synthetic data only — never point this at a real data folder.
//
//   node server/rust/conformance/bench-db.mjs [--chars 200] [--chats 10] [--msgs 100]
//        [--tmp <dir>] [--port-base 6212] [--target both|ref|rust] [--ref-bin <exe>] [--runs 3]
//        [--rust-bin <exe>] [--rust-env K=V]...
//
// --rust-env: environment for the Rust server (R11: RISUPOST_DOC_FORMAT=rows).
// writeBytes*: the server process's WriteTransferCount over that step (Windows).
//
// Steps per server (fresh data folder):
//   write   POST /api/write of the whole DB (client full write)
//   flush   POST /api/db/flush (nothing pending → cheap)
//   restart
//   read1   GET /api/read database.bin (cold: decode + strip + manifests)
//   read2   GET /api/read (warm)
//   patch   POST /api/patch (one small op) ×runs
//   persist POST /api/db/flush right after a patch (full database.bin rewrite)
//   chatget GET /api/chat-content (one chat body)
//   chatpost POST /api/chat-content + flush
// Memory: Working Set / private bytes after load (idle) and peak working set.

import { spawn, execSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../..')
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d }
const CHARS = Number(opt('chars', '200')), CHATS = Number(opt('chats', '10')), MSGS = Number(opt('msgs', '100'))
const RUNS = Number(opt('runs', '3'))
const TMP = path.resolve(opt('tmp', path.join(os.tmpdir(), 'risupost-bench')))
const PORT_BASE = Number(opt('port-base', '6212'))
const REF_BIN = opt('ref-bin', '') ? path.resolve(opt('ref-bin', '')) : ''
const TARGET = opt('target', REF_BIN ? 'both' : 'rust')
if (TARGET !== 'rust' && !REF_BIN) throw new Error('--target both|ref needs --ref-bin')
const exe = process.platform === 'win32' ? '.exe' : ''
const RUST_BIN = path.resolve(opt('rust-bin', path.join(HERE, '../target/release/risupost-server' + exe)))
const RUST_ENV = Object.fromEntries(args.flatMap((a, i) => (a === '--rust-env' && args[i + 1]?.includes('=') ? [args[i + 1]] : []))
    .map((kv) => [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)]))
const requireRepo = createRequire(path.join(REPO, 'package.json'))
const { Packr } = requireRepo('msgpackr')
const packr = new Packr({ useRecords: false })
const MAGIC = Buffer.from([0, 82, 73, 83, 85, 83, 65, 86, 69, 0, 7])
const DBHEX = Buffer.from('database/database.bin').toString('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let seed = 7
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const words = ['그녀는', '창밖을', '바라보았다', 'the', 'quiet', 'evening', 'light', '바람이', '불었다', 'and', 'nothing', 'moved', '"안녕"', '하고', '말했다.']
const sentence = (n) => Array.from({ length: n }, () => words[Math.floor(rnd() * words.length)]).join(' ')

export function buildDb() {
    const characters = []
    for (let c = 0; c < CHARS; c++) {
        const chats = []
        for (let h = 0; h < CHATS; h++) {
            const message = []
            for (let m = 0; m < MSGS; m++) {
                message.push({ role: m % 2 ? 'char' : 'user', data: sentence(20 + Math.floor(rnd() * 60)), chatId: `m-${c}-${h}-${m}`, time: 1700000000000 + m * 1000, saying: m % 2 ? `cha-${c}` : undefined })
            }
            chats.push({ id: `chat-${c}-${h}`, name: `Chat ${h + 1}`, message, note: '', localLore: [], lastDate: 1700000000000 + h, fmIndex: -1, hypaV3Data: { summaries: [] } })
        }
        characters.push({
            chaId: `cha-${c}`, name: `캐릭터 ${c}`, type: 'character', image: `assets/img${c}.png`, firstMessage: sentence(40), desc: sentence(300),
            personality: sentence(50), scenario: sentence(50), alternateGreetings: [sentence(30)], tags: ['bench'], chatPage: 0, chatFolders: [],
            emotionImages: [[`e${c}`, `assets/e${c}.png`]], additionalAssets: Array.from({ length: 20 }, (_, i) => [`a${i}`, `assets/c${c}a${i}.png`, 'png']),
            globalLore: Array.from({ length: 10 }, (_, i) => ({ key: `k${i}`, content: sentence(80), comment: '', mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false })),
            chats, lastInteraction: 1700000000000 + c,
        })
    }
    return {
        characters, botPresets: [{ id: 'p1', name: 'Default', temperature: 80, mainPrompt: sentence(200) }], botPresetsId: 0,
        modules: [{ id: 'mod-1', name: 'Mod', assets: Array.from({ length: 200 }, (_, i) => [`m${i}`, `assets/m${i}.webp`]) }],
        personas: [], pluginCustomStorage: {}, language: 'ko', temperature: 80,
    }
}

function req(port, method, p, headers = {}, body = null) {
    return new Promise((resolve, reject) => {
        const t0 = process.hrtime.bigint()
        const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { ...headers, ...(body ? { 'content-length': body.length } : {}) }, agent: false }, (res) => {
            const chunks = []
            res.on('data', (c) => chunks.push(c))
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), ms: Number(process.hrtime.bigint() - t0) / 1e6 }))
        })
        r.setTimeout(600000)
        r.on('error', reject)
        if (body) r.write(body)
        r.end()
    })
}

function written(pid) {
    try {
        return Number(execSync(`powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').WriteTransferCount"`).toString().trim())
    } catch { return NaN }
}
const mb = (n) => +(n / 1048576).toFixed(2)

function mem(pid) {
    const out = execSync(`powershell -NoProfile -Command "$p=Get-Process -Id ${pid}; '' + $p.WorkingSet64 + ' ' + $p.PrivateMemorySize64 + ' ' + $p.PeakWorkingSet64"`).toString().trim()
    const [ws, priv, peak] = out.split(' ').map((x) => Number(x) / 1048576)
    return { ws: +ws.toFixed(1), priv: +priv.toFixed(1), peak: +peak.toFixed(1) }
}

async function start(kind, port, data) {
    const env = { ...process.env, PORT: String(port), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: REPO, RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true',
        RISUPOST_DEFAULT_DATA_DIR: data, RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: '86400000', ...(kind === 'rust' ? RUST_ENV : {}) }
    const logFd = process.env.BENCH_LOG ? fs.openSync(`${process.env.BENCH_LOG}-${kind}.log`, 'a') : 'ignore'
    if (process.env.BENCH_LOG) env.RISUPOST_LOG = 'debug'
    const p = kind === 'rust' ? spawn(RUST_BIN, [], { cwd: data, env, stdio: ['pipe', logFd, logFd] })
        : spawn(REF_BIN, [], { cwd: data, env, stdio: ['pipe', 'ignore', 'ignore'] })
    for (;;) { try { await req(port, 'GET', '/api/test_auth'); break } catch { await sleep(20) } }
    return p
}
async function stop(p) { const e = new Promise((r) => p.once('exit', r)); p.stdin.end(); await Promise.race([e, sleep(60000)]); if (p.exitCode === null) p.kill() }

async function bench(kind, port, dbBytes) {
    const data = path.join(TMP, `${kind}-${Date.now()}`)
    fs.mkdirSync(data, { recursive: true })
    let p = await start(kind, port, data)
    const pw = crypto.randomBytes(16).toString('hex')
    await req(port, 'POST', '/api/set_password', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ password: pw })))
    const login = async () => JSON.parse((await req(port, 'POST', '/api/login', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ password: pw })))).body).token
    let T = await login()
    const cookie = (await req(port, 'POST', '/api/session', { 'risu-auth': T })).headers['set-cookie'][0].split(';')[0]
    const out = { server: kind }
    const w = await req(port, 'POST', '/api/write', { 'risu-auth': T, 'file-path': DBHEX, 'content-type': 'application/octet-stream' }, dbBytes)
    out.write = Math.round(w.ms)
    if (w.status !== 200) out.writeError = w.body.toString().slice(0, 200)
    await stop(p)
    p = await start(kind, port, data)
    T = await login()
    const r1 = await req(port, 'GET', '/api/read', { 'risu-auth': T, 'file-path': DBHEX })
    out.readCold = Math.round(r1.ms)
    out.viewBytes = r1.body.length
    const r2 = await req(port, 'GET', '/api/read', { 'risu-auth': T, 'file-path': DBHEX })
    out.readWarm = Math.round(r2.ms)
    out.memAfterLoad = mem(p.pid)
    // hash via a deliberate mismatch
    const getHash = async () => JSON.parse((await req(port, 'POST', '/api/patch', { 'risu-auth': T, 'file-path': DBHEX, 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ expectedHash: '0', patch: [] })))).body).serverHash
    const patches = [], persists = [], persistWrites = []
    const w0 = written(p.pid)
    for (let i = 0; i < RUNS; i++) {
        const h = await getHash()
        const pr = await req(port, 'POST', '/api/patch', { 'risu-auth': T, 'file-path': DBHEX, 'content-type': 'application/json' },
            Buffer.from(JSON.stringify({ expectedHash: h, patch: [{ op: 'replace', path: `/characters/${i}/name`, value: `renamed ${i}` }] })))
        if (pr.status !== 200) out.patchError = pr.body.toString().slice(0, 200)
        patches.push(Math.round(pr.ms))
        const wb = written(p.pid)
        const fl = await req(port, 'POST', '/api/db/flush', { cookie })
        persists.push(Math.round(fl.ms))
        persistWrites.push(mb(written(p.pid) - wb))
    }
    out.patch = patches
    out.persist = persists
    out.writeBytesPatchPersistMB = mb(written(p.pid) - w0)
    out.writeBytesPerPersistMB = persistWrites
    const cg = await req(port, 'GET', '/api/chat-content/cha-5/0', { 'risu-auth': T, 'x-chat-id': 'chat-5-0' })
    out.chatGet = Math.round(cg.ms)
    const w1 = written(p.pid)
    const chat = Buffer.concat([MAGIC, packr.pack({ id: 'chat-5-0', name: 'Chat 1', message: [{ role: 'user', data: 'new', chatId: 'n1' }] })])
    const cp = await req(port, 'POST', '/api/chat-content/cha-5/0', { 'risu-auth': T, 'x-chat-id': 'chat-5-0', 'content-type': 'application/octet-stream' }, chat)
    const cf = await req(port, 'POST', '/api/db/flush', { cookie })
    out.chatPostPlusFlush = Math.round(cp.ms + cf.ms)
    out.writeBytesChatPostMB = mb(written(p.pid) - w1)
    out.memEnd = mem(p.pid)
    out.dbFile = Math.round(fs.statSync(path.join(data, 'save/risuai.db')).size / 1048576)
    if (kind === 'rust' && Object.keys(RUST_ENV).length) out.env = RUST_ENV
    await stop(p)
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    return out
}

const db = buildDb()
const dbBytes = Buffer.concat([MAGIC, packr.pack(db)])
console.log(`synthetic DB: ${CHARS} chars × ${CHATS} chats × ${MSGS} msgs = ${CHARS * CHATS * MSGS} messages, ${(dbBytes.length / 1048576).toFixed(1)} MB msgpack`)
fs.mkdirSync(TMP, { recursive: true })
const kinds = TARGET === 'both' ? ['ref', 'rust'] : [TARGET]
for (const [i, k] of kinds.entries()) {
    const r = await bench(k, PORT_BASE + i, dbBytes)
    console.log(JSON.stringify(r))
}
process.exit(0)
