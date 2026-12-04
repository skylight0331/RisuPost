#!/usr/bin/env node
// Backup benchmark + large round trip between two server builds (same
// synthetic data): "ref" = --ref-bin (default: --rust-bin itself) and "rust".
// Until 0.9.0 the reference was the Node server.
// Synthetic data only — never point this at a real data folder.
//
//   node server/rust/conformance/bench-backup.mjs [--assets 5000] [--asset-kb 64]
//        [--chars 100] [--chats 5] [--msgs 100] [--tmp <dir>] [--port-base 6210]
//        [--rust-bin <exe>] [--ref-bin <exe>]
//
// Per server (fresh data folder, restarted before each measured step so the
// peak working set belongs to that step):
//   fill      DB + N assets through /api/write
//   export    GET /api/backup/export streamed to a file (time, peak WS)
//   save      POST /api/backup/server/save (server backup file)
//   snapshot  POST /api/patch + /api/db/flush with POCKETRISU_BACKUP_INTERVAL_MS=0
//             (persist + snapshot rotation)
//   import    POST /api/backup/import of the OTHER server's export (cross)
//   verify    re-export after the import; frame sets compared across servers
//             and with the source export (name, size, sha256; DB decoded)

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
const ASSETS = Number(opt('assets', '5000')), ASSET_KB = Number(opt('asset-kb', '64'))
const CHARS = Number(opt('chars', '100')), CHATS = Number(opt('chats', '5')), MSGS = Number(opt('msgs', '100'))
const TMP = path.resolve(opt('tmp', path.join(os.tmpdir(), 'risupost-bench-backup')))
const PORT_BASE = Number(opt('port-base', '6210'))
const exe = process.platform === 'win32' ? '.exe' : ''
const RUST_BIN = path.resolve(opt('rust-bin', path.join(HERE, '../target/release/risupost-server' + exe)))
const REF_BIN = opt('ref-bin', '') ? path.resolve(opt('ref-bin', '')) : RUST_BIN
const requireRepo = createRequire(path.join(REPO, 'package.json'))
const { Packr, Unpackr } = requireRepo('msgpackr')
const packr = new Packr({ useRecords: false })
const unpackr = new Unpackr({ int64AsType: 'number', useRecords: false })
const MAGIC = Buffer.from([0, 82, 73, 83, 85, 83, 65, 86, 69, 0, 7])
const hex = (s) => Buffer.from(s).toString('hex')
const DBHEX = hex('database/database.bin')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let seed = 11
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const words = ['그녀는', '창밖을', '바라보았다', 'the', 'quiet', 'evening', 'light', '바람이', '불었다', 'and', 'nothing', 'moved']
const sentence = (n) => Array.from({ length: n }, () => words[Math.floor(rnd() * words.length)]).join(' ')
const blob = Buffer.from(Array.from({ length: ASSET_KB * 1024 }, () => Math.floor(rnd() * 256)))
const assetKey = (i) => `assets/b${String(i).padStart(6, '0')}.png`

function buildDb() {
    const characters = []
    const perChar = Math.ceil(ASSETS / CHARS)
    for (let c = 0; c < CHARS; c++) {
        const chats = []
        for (let h = 0; h < CHATS; h++) {
            const message = []
            for (let m = 0; m < MSGS; m++) message.push({ role: m % 2 ? 'char' : 'user', data: sentence(20 + Math.floor(rnd() * 60)), chatId: `m-${c}-${h}-${m}`, time: 1700000000000 + m })
            chats.push({ id: `chat-${c}-${h}`, name: `Chat ${h}`, message, note: '', localLore: [] })
        }
        const extra = []
        for (let i = c * perChar; i < Math.min(ASSETS, (c + 1) * perChar); i++) extra.push([`a${i}`, assetKey(i), 'png'])
        characters.push({ chaId: `cha-${c}`, name: `캐릭터 ${c}`, type: 'character', image: extra[0]?.[1] ?? '', desc: sentence(200), chatPage: 0, chatFolders: [], additionalAssets: extra, chats })
    }
    return { characters, botPresets: [{ id: 'p1', name: 'Default' }], botPresetsId: 0, modules: [], personas: [], pluginCustomStorage: { bench: 'x'.repeat(1000) } }
}

const fillAgent = new http.Agent({ keepAlive: true, maxSockets: 8 })
function req(port, method, p, headers = {}, body = null, sink = null, ag = false) {
    return new Promise((resolve, reject) => {
        const t0 = process.hrtime.bigint()
        const isStream = body && typeof body.pipe === 'function'
        const h = { ...headers }
        if (body && !isStream) h['content-length'] = body.length
        const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: h, agent: ag }, (res) => {
            const chunks = []
            let n = 0
            res.on('data', (c) => { n += c.length; if (sink) sink.write(c); else chunks.push(c) })
            res.on('end', async () => {
                if (sink) await new Promise((ok) => sink.end(ok))
                resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), bytes: n, ms: Number(process.hrtime.bigint() - t0) / 1e6 })
            })
        })
        r.setTimeout(3_600_000)
        r.on('error', reject)
        if (isStream) body.pipe(r)
        else { if (body) r.write(body); r.end() }
    })
}

function mem(pid) {
    const out = execSync(`powershell -NoProfile -Command "$p=Get-Process -Id ${pid}; '' + $p.WorkingSet64 + ' ' + $p.PeakWorkingSet64 + ' ' + $p.PrivateMemorySize64 + ' ' + $p.PeakPagedMemorySize64"`).toString().trim()
    const [ws, peak, priv, peakPriv] = out.split(' ').map((x) => Number(x) / 1048576)
    return { ws: +ws.toFixed(0), peak: +peak.toFixed(0), priv: +priv.toFixed(0), peakPriv: +peakPriv.toFixed(0) }
}

async function start(kind, port, data) {
    const env = { ...process.env, PORT: String(port), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: REPO, RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true',
        RISUPOST_DEFAULT_DATA_DIR: data, RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: '86400000', POCKETRISU_BACKUP_INTERVAL_MS: '0',
        TMP: path.join(data, '.tmp'), TEMP: path.join(data, '.tmp') }
    fs.mkdirSync(path.join(data, '.tmp'), { recursive: true })
    const p = kind === 'rust' ? spawn(RUST_BIN, [], { cwd: data, env, stdio: ['pipe', 'ignore', 'ignore'] })
        : spawn(REF_BIN, [], { cwd: data, env, stdio: ['pipe', 'ignore', 'ignore'] })
    live[kind] = p
    for (;;) { try { await req(port, 'GET', '/api/test_auth'); break } catch { if (p.exitCode !== null) throw new Error(`${kind} exited`); await sleep(20) } }
    return p
}
const live = {}
async function stop(p) { if (p.exitCode !== null || p.signalCode) return; const e = new Promise((r) => p.once('exit', r)); p.stdin.end(); await Promise.race([e, sleep(120000)]); if (p.exitCode === null) p.kill() }

/** Frame set of a .bin file: [name, size, sha256 | decoded DB], sorted by name. */
function frameSet(file) {
    const fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(4)
    const frames = []
    let pos = 0
    const size = fs.fstatSync(fd).size
    let lastIsDb = false
    let dbValue = null
    while (pos + 8 <= size) {
        fs.readSync(fd, head, 0, 4, pos); const nl = head.readUInt32LE(0)
        const nameBuf = Buffer.alloc(nl); fs.readSync(fd, nameBuf, 0, nl, pos + 4)
        fs.readSync(fd, head, 0, 4, pos + 4 + nl); const dl = head.readUInt32LE(0)
        const data = Buffer.alloc(dl); fs.readSync(fd, data, 0, dl, pos + 8 + nl)
        pos += 8 + nl + dl
        const name = nameBuf.toString('utf-8')
        lastIsDb = name === 'database.risudat'
        if (lastIsDb) { dbValue = unpackr.unpack(data.subarray(0, 11).equals(MAGIC) ? data.subarray(11) : data); frames.push([name, '<db>', crypto.createHash('sha256').update(JSON.stringify(dbValue)).digest('hex')]) }
        else frames.push([name, dl, crypto.createHash('sha256').update(data).digest('hex')])
    }
    fs.closeSync(fd)
    frames.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    return { frames, dbValue, trailing: size - pos, lastIsDb, digest: crypto.createHash('sha256').update(JSON.stringify(frames)).digest('hex') }
}

async function session(port) {
    const pw = crypto.randomBytes(16).toString('hex')
    await req(port, 'POST', '/api/set_password', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ password: pw })))
    return pw
}
async function cookieOf(port, T) {
    return (await req(port, 'POST', '/api/session', { 'risu-auth': T })).headers['set-cookie'][0].split(';')[0]
}
async function login(port, pw) {
    return JSON.parse((await req(port, 'POST', '/api/login', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ password: pw })))).body).token
}

const kinds = ['ref', 'rust']
const ports = { ref: PORT_BASE, rust: PORT_BASE + 1 }
const st = {}
const results = { ref: { server: 'ref' }, rust: { server: 'rust' } }

async function phase1(kind, dbBytes) {
    const port = ports[kind], data = path.join(TMP, kind)
    fs.rmSync(data, { recursive: true, force: true }); fs.mkdirSync(data, { recursive: true })
    let p = await start(kind, port, data)
    const pw = await session(port)
    let T = await login(port, pw)
    const out = results[kind]
    let t0 = Date.now()
    await req(port, 'POST', '/api/write', { 'risu-auth': T, 'file-path': DBHEX, 'content-type': 'application/octet-stream' }, dbBytes)
    let next = 0
    const worker = async () => {
        while (next < ASSETS) {
            const i = next++
            const b = Buffer.from(blob); b.writeUInt32LE(i, 0)
            const r = await req(port, 'POST', '/api/write', { 'risu-auth': T, 'file-path': hex(assetKey(i)), 'content-type': 'application/octet-stream' }, b, null, fillAgent)
            if (r.status !== 200) throw new Error(`${kind} asset write ${r.status}`)
        }
    }
    await Promise.all(Array.from({ length: 8 }, worker))
    fillAgent.destroy()
    await req(port, 'POST', '/api/db/flush', { cookie: await cookieOf(port, T) })
    out.fillMs = Date.now() - t0
    await stop(p)

    // export
    p = await start(kind, port, data); T = await login(port, pw)
    out.idle = mem(p.pid)
    const file = path.join(TMP, `${kind}-export.bin`)
    const ex = await req(port, 'GET', '/api/backup/export', { 'risu-auth': T }, null, fs.createWriteStream(file))
    out.export = { ms: Math.round(ex.ms), mb: +(ex.bytes / 1048576).toFixed(1), status: ex.status, ...mem(p.pid) }
    await stop(p)

    // server save
    p = await start(kind, port, data); T = await login(port, pw)
    const sv = await req(port, 'POST', '/api/backup/server/save', { 'risu-auth': T })
    out.serverSave = { ms: Math.round(sv.ms), status: sv.status, ...mem(p.pid) }
    for (const f of fs.readdirSync(path.join(data, 'backups'))) fs.rmSync(path.join(data, 'backups', f), { force: true })
    await stop(p)

    // snapshot (persist + rotation)
    p = await start(kind, port, data); T = await login(port, pw)
    const h = JSON.parse((await req(port, 'POST', '/api/patch', { 'risu-auth': T, 'file-path': DBHEX, 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ expectedHash: '0', patch: [] })))).body).serverHash
    const before = mem(p.pid)
    const pr = await req(port, 'POST', '/api/patch', { 'risu-auth': T, 'file-path': DBHEX, 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ expectedHash: h, patch: [{ op: 'replace', path: '/characters/0/name', value: 'renamed' }] })))
    const fl = await req(port, 'POST', '/api/db/flush', { cookie: await cookieOf(port, T) })
    const snaps = JSON.parse((await req(port, 'GET', '/api/db/snapshots', { 'risu-auth': T })).body)
    out.snapshot = { patchStatus: pr.status, flushMs: Math.round(fl.ms), snapshots: snaps.snapshots?.length, loadPeak: before.peak, ...mem(p.pid) }
    await stop(p)
    st[kind] = { data, pw, file }
}

async function phase2(kind) {
    const other = kind === 'ref' ? 'rust' : 'ref'
    const port = ports[kind], { data, pw } = st[kind]
    const src = st[other].file
    const out = results[kind]
    let p = await start(kind, port, data)
    let T = await login(port, pw)
    const im = await req(port, 'POST', '/api/backup/import', { 'risu-auth': T, 'content-type': 'application/octet-stream', 'content-length': fs.statSync(src).size }, fs.createReadStream(src, { highWaterMark: 1 << 20 }))
    out.importOther = { ms: Math.round(im.ms), status: im.status, body: im.body.toString().slice(0, 160), ...mem(p.pid) }
    await stop(p)
    p = await start(kind, port, data); T = await login(port, pw)
    const file = path.join(TMP, `${kind}-reexport.bin`)
    await req(port, 'GET', '/api/backup/export', { 'risu-auth': T }, null, fs.createWriteStream(file))
    await stop(p)
    st[kind].re = file
}

fs.mkdirSync(TMP, { recursive: true })
const db = buildDb()
const dbBytes = Buffer.concat([MAGIC, packr.pack(db)])
console.log(`synthetic: ${CHARS} chars × ${CHATS} chats × ${MSGS} msgs (${(dbBytes.length / 1048576).toFixed(1)} MB msgpack), ${ASSETS} assets × ${ASSET_KB} KB = ${(ASSETS * ASSET_KB / 1024).toFixed(0)} MB`)
try {
    for (const k of kinds) await phase1(k, dbBytes)
    const fs0 = { ref: frameSet(st.ref.file), rust: frameSet(st.rust.file) }
    console.log(`exports: ref ${fs0.ref.frames.length} frames, rust ${fs0.rust.frames.length} frames, same set: ${fs0.ref.digest === fs0.rust.digest}, db last: ${fs0.ref.lastIsDb}/${fs0.rust.lastIsDb}`)
    const fileHash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
    const sameBytes = fileHash(st.ref.file) === fileHash(st.rust.file)
    if (fs0.ref.digest !== fs0.rust.digest) {
        const a = new Map(fs0.ref.frames.map((f) => [f[0], JSON.stringify(f)])), b = new Map(fs0.rust.frames.map((f) => [f[0], JSON.stringify(f)]))
        const d = [...new Set([...a.keys(), ...b.keys()])].filter((n) => a.get(n) !== b.get(n))
        console.log('differing frames:', d.length, d.slice(0, 10).map((n) => [a.get(n), b.get(n)]))
        const out = []
        const walk = (x, y, p) => { if (out.length > 20) return; if (x && y && typeof x === 'object' && typeof y === 'object') { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], p + '.' + k) } else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(p + ': ref=' + JSON.stringify(x)?.slice(0, 120) + ' R=' + JSON.stringify(y)?.slice(0, 120)) }
        walk(fs0.ref.dbValue, fs0.rust.dbValue, 'db')
        console.log(out.join('\n'))
    }
    console.log(`exports byte-identical: ${sameBytes}`)
    for (const k of kinds) await phase2(k)
    const fs1 = { ref: frameSet(st.ref.re), rust: frameSet(st.rust.re) }
    console.log(`round trip: ref(imported rust .bin) re-export == rust export: ${fs1.ref.digest === fs0.rust.digest}; rust(imported ref .bin) re-export == ref export: ${fs1.rust.digest === fs0.ref.digest}`)
    for (const k of kinds) console.log(JSON.stringify(results[k]))
} catch (e) {
    console.error('bench failed:', e?.stack || e)
    for (const k of kinds) console.log(JSON.stringify(results[k]))
} finally {
    for (const k of kinds) if (live[k]) await stop(live[k]).catch(() => {})
    try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }) } catch (e) { console.error('cleanup:', e.message) }
}
process.exit(0)
