#!/usr/bin/env node
// Assets / inlay thumbnails / chat search benchmark, Node vs Rust (synthetic
// data only — never point this at a real data folder).
//
//   node server/rust/conformance/bench-assets.mjs --rust-bin <exe> [--tmp <dir>]
//        [--port-base 6215] [--target both|ref|rust] [--ref-bin <exe>] [--assets 20000] [--asset-kb 16]
//        [--big-mb 256] [--thumbs 40] [--chars 200 --chats 10 --msgs 100] [--only assets,thumbs,search]
//
// Each phase starts a fresh server on a fresh folder, loads data, restarts
// (so the peak working set covers the measured requests only) and reports
// times (ms) plus the process peak working set (MB).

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
const TMP = path.resolve(opt('tmp', path.join(os.tmpdir(), 'risupost-bench-assets')))
const PORT_BASE = Number(opt('port-base', '6215'))
const REF_BIN = opt('ref-bin', '') ? path.resolve(opt('ref-bin', '')) : ''
// "ref": a second build (--ref-bin) next to --rust-bin; until 0.9.0 the Node server.
const TARGET = opt('target', REF_BIN ? 'both' : 'rust')
if (TARGET !== 'rust' && !REF_BIN) throw new Error('--target both|ref needs --ref-bin')
const ONLY = opt('only', 'assets,thumbs,search').split(',')
const N_ASSETS = Number(opt('assets', '20000')), ASSET_KB = Number(opt('asset-kb', '16')), BIG_MB = Number(opt('big-mb', '256'))
const N_THUMBS = Number(opt('thumbs', '40'))
const CHARS = Number(opt('chars', '200')), CHATS = Number(opt('chats', '10')), MSGS = Number(opt('msgs', '100'))
const exe = process.platform === 'win32' ? '.exe' : ''
const RUST_BIN = path.resolve(opt('rust-bin', path.join(HERE, '../target/release/risupost-server' + exe)))
const requireRepo = createRequire(path.join(REPO, 'package.json'))
const { Packr } = requireRepo('msgpackr')
const packr = new Packr({ useRecords: false })
const MAGIC = Buffer.from([0, 82, 73, 83, 85, 83, 65, 86, 69, 0, 7])
const hex = (s) => Buffer.from(s, 'utf-8').toString('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const median = (a) => { const s = [...a].sort((x, y) => x - y); return +s[Math.floor(s.length / 2)].toFixed(1) }

function req(port, method, p, headers = {}, body = null, { discard = false } = {}) {
    return new Promise((resolve, reject) => {
        const t0 = process.hrtime.bigint()
        const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { ...headers, ...(body ? { 'content-length': body.length } : {}) }, agent: false }, (res) => {
            const chunks = []
            let n = 0
            res.on('data', (c) => { n += c.length; if (!discard) chunks.push(c) })
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), bytes: n, ms: Number(process.hrtime.bigint() - t0) / 1e6 }))
        })
        r.setTimeout(600000)
        r.on('error', reject)
        if (body) r.write(body)
        r.end()
    })
}

function mem(pid) {
    const out = execSync(`powershell -NoProfile -Command "$p=Get-Process -Id ${pid}; '' + $p.WorkingSet64 + ' ' + $p.PeakWorkingSet64"`).toString().trim()
    const [ws, peak] = out.split(' ').map((x) => Number(x) / 1048576)
    return { ws: +ws.toFixed(1), peak: +peak.toFixed(1) }
}

async function start(kind, port, data) {
    const env = { ...process.env, PORT: String(port), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: REPO, RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true',
        RISUPOST_DEFAULT_DATA_DIR: data, RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: '86400000' }
    const p = kind === 'rust' ? spawn(RUST_BIN, [], { cwd: data, env, stdio: ['pipe', 'ignore', 'ignore'] })
        : spawn(REF_BIN, [], { cwd: data, env, stdio: ['pipe', 'ignore', 'ignore'] })
    for (;;) { try { await req(port, 'GET', '/api/test_auth'); break } catch { await sleep(20) } }
    return p
}
async function stop(p) { const e = new Promise((r) => p.once('exit', r)); p.stdin.end(); await Promise.race([e, sleep(60000)]); if (p.exitCode === null) p.kill() }

async function session(port, pw, first) {
    const j = (o) => Buffer.from(JSON.stringify(o))
    if (first) await req(port, 'POST', '/api/set_password', { 'content-type': 'application/json' }, j({ password: pw }))
    const T = JSON.parse((await req(port, 'POST', '/api/login', { 'content-type': 'application/json' }, j({ password: pw }))).body).token
    const s = await req(port, 'POST', '/api/session', { 'risu-auth': T })
    const C = String(s.headers['set-cookie']).match(/risu-session=([^;]+)/)[1]
    return { T, cookie: `risu-session=${C}` }
}

let seed = 7
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }

async function phaseAssets(kind, port, data) {
    const pw = crypto.randomBytes(16).toString('hex')
    let p = await start(kind, port, data)
    let { T } = await session(port, pw, true)
    const blob = crypto.randomBytes(ASSET_KB * 1024)
    for (let i = 0; i < N_ASSETS; i += 200) {
        const batch = []
        for (let k = i; k < Math.min(N_ASSETS, i + 200); k++) { blob.writeUInt32LE(k, 0); batch.push({ key: `assets/${k.toString(16).padStart(8, '0')}.png`, value: blob.toString('base64') }) }
        await req(port, 'POST', '/api/assets/bulk-write', { 'risu-auth': T, 'content-type': 'application/json' }, Buffer.from(JSON.stringify(batch)))
    }
    const big = Buffer.alloc(BIG_MB * 1048576)
    for (let o = 0; o < big.length; o += 65536) big.writeUInt32LE(o, o)
    await req(port, 'POST', '/api/write', { 'risu-auth': T, 'file-path': hex('assets/big.mp4'), 'content-type': 'application/octet-stream' }, big)
    await stop(p)
    p = await start(kind, port, data)
    const s = await session(port, pw, false)
    const out = {}
    const list = []
    for (let i = 0; i < 3; i++) list.push((await req(port, 'GET', '/api/list', { 'risu-auth': s.T, 'key-prefix': 'assets/' })).ms)
    out.list_ms = median(list)
    const st = []
    for (let i = 0; i < 3; i++) { const r = await req(port, 'GET', '/api/db/stats', { 'risu-auth': s.T }); st.push(r.status === 200 ? r.ms : NaN) }
    out.db_stats_ms = median(st)
    out.mem_after_list = mem(p.pid)
    const small = []
    const t0 = Date.now()
    for (let i = 0; i < 1000; i++) small.push((await req(port, 'GET', `/api/asset/${hex(`assets/${(i * 7 % N_ASSETS).toString(16).padStart(8, '0')}.png`)}`, { cookie: s.cookie }, null, { discard: true })).ms)
    out.small_asset_median_ms = median(small)
    out.small_asset_1000_total_ms = Date.now() - t0
    const bigr = await req(port, 'GET', `/api/asset/${hex('assets/big.mp4')}`, { cookie: s.cookie }, null, { discard: true })
    out.big_asset_ms = +bigr.ms.toFixed(0)
    out.big_asset_MBps = +(bigr.bytes / 1048576 / (bigr.ms / 1000)).toFixed(0)
    out.big_asset_ok = bigr.bytes === big.length
    out.mem_end = mem(p.pid)
    await stop(p)
    return out
}

async function phaseThumbs(kind, port, data, images) {
    const pw = crypto.randomBytes(16).toString('hex')
    let p = await start(kind, port, data)
    let { T } = await session(port, pw, true)
    for (let i = 0; i < images.length; i++) {
        const body = Buffer.from(JSON.stringify({ data: `data:image/jpeg;base64,${images[i].toString('base64')}`, ext: 'jpg', name: `p${i}`, type: 'image' }))
        await req(port, 'POST', '/api/write', { 'risu-auth': T, 'file-path': hex(`inlay/t${i}`), 'content-type': 'application/octet-stream' }, body)
    }
    await stop(p)
    p = await start(kind, port, data)
    const s = await session(port, pw, false)
    const out = {}
    const all = async () => {
        const t0 = Date.now()
        let next = 0
        const worker = async () => { while (next < images.length) { const i = next++; const r = await req(port, 'GET', `/api/asset/${hex(`inlay_thumb/t${i}`)}`, { cookie: s.cookie }); if (r.status !== 200) throw new Error(`thumb ${i} ${r.status}`) } }
        await Promise.all(Array.from({ length: 6 }, worker)) // a browser's 6 connections
        return Date.now() - t0
    }
    out.thumbs_cold_ms = await all()
    out.mem_after_cold = mem(p.pid)
    out.thumbs_cached_ms = await all()
    const one = await req(port, 'GET', `/api/asset/${hex('inlay/t0')}`, { cookie: s.cookie }, null, { discard: true })
    out.inlay_read_ms = +one.ms.toFixed(1)
    const l = []
    for (let i = 0; i < 3; i++) l.push((await req(port, 'GET', '/api/list', { 'risu-auth': s.T, 'key-prefix': 'inlay/' })).ms)
    out.inlay_list_ms = median(l)
    await stop(p)
    return out
}

const words = ['그녀는', '창밖을', '바라보았다', 'the', 'quiet', 'evening', 'light', '바람이', '불었다', 'and', 'nothing', 'moved', '"안녕"', '하고', '말했다.']
const sentence = (n) => Array.from({ length: n }, () => words[Math.floor(rnd() * words.length)]).join(' ')
function buildDb() {
    seed = 7
    const characters = []
    for (let c = 0; c < CHARS; c++) {
        const chats = []
        for (let h = 0; h < CHATS; h++) {
            const message = []
            for (let m = 0; m < MSGS; m++) message.push({ role: m % 2 ? 'char' : 'user', data: sentence(20 + Math.floor(rnd() * 60)) + (m === 50 && h === 3 && c % 40 === 7 ? ' 희귀한단어' : ''), chatId: `m-${c}-${h}-${m}`, time: 1700000000000 + m * 1000 })
            chats.push({ id: `chat-${c}-${h}`, name: `Chat ${h + 1}`, message, note: '', localLore: [], lastDate: 1700000000000 + c * 100 + h, hypaV3Data: { summaries: [] } })
        }
        characters.push({ chaId: `cha-${c}`, name: `캐릭터 ${c}`, type: 'character', image: '', firstMessage: sentence(40), desc: sentence(300), chats, chatFolders: [], lastInteraction: 1700000000000 + c })
    }
    return { characters, botPresets: [{ id: 'p1', name: 'Default' }], botPresetsId: 0, personas: [], pluginCustomStorage: {} }
}

async function phaseSearch(kind, port, data, dbBytes) {
    const pw = crypto.randomBytes(16).toString('hex')
    let p = await start(kind, port, data)
    let { T } = await session(port, pw, true)
    await req(port, 'POST', '/api/write', { 'risu-auth': T, 'file-path': hex('database/database.bin'), 'content-type': 'application/octet-stream' }, dbBytes)
    await req(port, 'POST', '/api/db/flush', { cookie: (await session(port, pw, false)).cookie })
    await stop(p)
    p = await start(kind, port, data)
    const s = await session(port, pw, false)
    const out = {}
    const q = async (query) => {
        const r = await req(port, 'GET', `/api/search/chats?${query}`, { 'risu-auth': s.T })
        const j = JSON.parse(r.body)
        return { ms: r.ms, n: j.results?.length, scanned: j.scanned?.messages }
    }
    const cold = await q('q=quiet%20evening')
    out.search_cold_ms = +cold.ms.toFixed(0)
    out.mem_after_load = mem(p.pid)
    const warm = []
    for (let i = 0; i < 3; i++) warm.push((await q('q=quiet%20evening')).ms)
    out.search_first_page_ms = median(warm)
    const rare = []
    let rr
    for (let i = 0; i < 3; i++) { rr = await q(`q=${encodeURIComponent('희귀한단어')}`); rare.push(rr.ms) }
    out.search_full_scan_ms = median(rare)
    out.full_scan = { hits: rr.n, scanned: rr.scanned }
    const none = []
    for (let i = 0; i < 3; i++) none.push((await q('q=zzzz%20qqqq')).ms)
    out.search_no_hit_ms = median(none)
    const phrase = []
    for (let i = 0; i < 3; i++) phrase.push((await q(`q=${encodeURIComponent('"창밖을 바라보았다 the"')}&limit=200`)).ms)
    out.search_phrase_200_ms = median(phrase)
    out.mem_end = mem(p.pid)
    await stop(p)
    return out
}

async function main() {
    fs.mkdirSync(TMP, { recursive: true })
    const kinds = TARGET === 'both' ? ['ref', 'rust'] : [TARGET]
    const result = { conditions: { assets: N_ASSETS, asset_kb: ASSET_KB, big_mb: BIG_MB, thumbs: N_THUMBS, messages: CHARS * CHATS * MSGS, os: `${os.platform()} ${os.release()}`, cpus: os.cpus().length, node: process.version } }
    let images = null, dbBytes = null
    if (ONLY.includes('thumbs')) {
        const vips = await requireRepo('wasm-vips')()
        images = []
        for (let i = 0; i < N_THUMBS; i++) {
            const x = vips.Image.xyz(2400, 1800)
            const noise = vips.Image.gaussnoise(2400, 1800, { sigma: 20 + i })
            const a = x.extractBand(0).multiply(255 / 2400).add(noise).cast('uchar')
            const b = x.extractBand(1).multiply(255 / 1800).cast('uchar')
            images.push(Buffer.from(vips.Image.bandjoin([a, b, a.flip('horizontal')]).writeToBuffer('.jpg', { Q: 85 })))
        }
        result.conditions.thumb_source = `${N_THUMBS} × JPEG 2400×1800 (~${(images.reduce((s, b) => s + b.length, 0) / N_THUMBS / 1024).toFixed(0)} KiB), 6 parallel requests`
    }
    if (ONLY.includes('search')) {
        dbBytes = Buffer.concat([MAGIC, packr.pack(buildDb())])
        result.conditions.db_mb = +(dbBytes.length / 1048576).toFixed(1)
    }
    for (const kind of kinds) {
        const port = PORT_BASE + (kind === 'rust' ? 1 : 0)
        result[kind] = {}
        for (const phase of ONLY) {
            const data = path.join(TMP, `${kind}-${phase}-${Date.now()}`)
            fs.mkdirSync(data, { recursive: true })
            try {
                if (phase === 'assets') result[kind].assets = await phaseAssets(kind, port, data)
                if (phase === 'thumbs') result[kind].thumbs = await phaseThumbs(kind, port, data, images)
                if (phase === 'search') result[kind].search = await phaseSearch(kind, port, data, dbBytes)
            } finally {
                fs.rmSync(data, { recursive: true, force: true })
            }
            console.error(kind, phase, JSON.stringify(result[kind][phase]))
        }
    }
    console.log(JSON.stringify(result, null, 2))
    process.exit(0)
}
main()
