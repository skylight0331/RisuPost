#!/usr/bin/env node
// First /api/read of database.bin after a server restart, with the OS file
// cache cold and warm, for one or more Rust server binaries (alternating
// within the same run). Synthetic data only (bench-db-data.mjs) — never point
// this at a real data folder.
//
//   node server/rust/conformance/bench-read-cold.mjs --bins base=<exe>,new=<exe>
//        [--rounds 3] [--tmp <dir>] [--port 6610] [--chars 200 --chats 10 --msgs 100]
//        [--then-chat]   (GET /api/chat-content right after the first read)
//
// cold: the prepared data folder is copied with unbuffered I/O (robocopy /J)
//       into a fresh folder, so the copy's pages are not in the file cache.
// warm: the same folder again right after (server restarted, file cache warm).
// Each start runs with RISUPOST_LOG=debug; the [Load]/[Read] lap lines of the
// first read are reported with the timings.

import { spawn, execSync, spawnSync } from 'node:child_process'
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
const TMP = path.resolve(opt('tmp', path.join(os.tmpdir(), 'risupost-bench-read')))
const PORT = Number(opt('port', '6610'))
const ROUNDS = Number(opt('rounds', '3'))
const BINS = opt('bins', '').split(',').filter(Boolean).map((s) => { const i = s.indexOf('='); return { name: s.slice(0, i), exe: path.resolve(s.slice(i + 1)) } })
if (!BINS.length) throw new Error('--bins name=exe[,name=exe] required')
const THEN_CHAT = args.includes('--then-chat')
const { buildDb } = await import('./bench-db-data.mjs')
const requireRepo = createRequire(path.join(REPO, 'server/node/server.cjs'))
const { Packr } = requireRepo('msgpackr')
const MAGIC = Buffer.from([0, 82, 73, 83, 85, 83, 65, 86, 69, 0, 7])
const DBHEX = Buffer.from('database/database.bin').toString('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function req(method, p, headers = {}, body = null) {
    return new Promise((resolve, reject) => {
        const t0 = process.hrtime.bigint()
        const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...headers, ...(body ? { 'content-length': body.length } : {}) }, agent: false }, (res) => {
            let first = null
            const chunks = []
            res.on('data', (c) => { if (first === null) first = Number(process.hrtime.bigint() - t0) / 1e6; chunks.push(c) })
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), ms: Number(process.hrtime.bigint() - t0) / 1e6, firstByte: first }))
        })
        r.setTimeout(600000)
        r.on('error', reject)
        if (body) r.write(body)
        r.end()
    })
}

function mem(pid) {
    const out = execSync(`powershell -NoProfile -Command "$p=Get-Process -Id ${pid}; '' + $p.WorkingSet64 + ' ' + $p.PrivateMemorySize64 + ' ' + $p.PeakWorkingSet64"`).toString().trim()
    const [ws, priv, peak] = out.split(' ').map((x) => +(Number(x) / 1048576).toFixed(1))
    return { ws, priv, peak }
}

async function start(exe, data, log) {
    const env = { ...process.env, PORT: String(PORT), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: REPO, RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true',
        RISUPOST_DEFAULT_DATA_DIR: data, RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: '86400000', RISUPOST_LOG: 'debug', POCKETRISU_SYNC_DISCOVERY_PORT: String(PORT + 50) }
    const fd = fs.openSync(log, 'w')
    const t0 = process.hrtime.bigint()
    const p = spawn(exe, [], { cwd: data, env, stdio: ['pipe', fd, fd] })
    for (;;) { try { await req('GET', '/api/test_auth'); break } catch { await sleep(10) } }
    p.startMs = Number(process.hrtime.bigint() - t0) / 1e6
    fs.closeSync(fd)
    return p
}
async function stop(p) { const e = new Promise((r) => p.once('exit', r)); p.stdin.end(); await Promise.race([e, sleep(60000)]); if (p.exitCode === null) p.kill() }

function laps(log) {
    return fs.readFileSync(log, 'utf8').split(/\r?\n/).filter((l) => /\[(Load|Read|Kv)\]/.test(l)).map((l) => l.replace(/^\[DEBUG\] /, ''))
}

function rmrf(d) { fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }) }

function coldCopy(src, dst) {
    const r = spawnSync('robocopy', [src, dst, '/E', '/J', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], { stdio: 'ignore' })
    if (r.status >= 8) throw new Error(`robocopy failed ${r.status}`)
}

const pw = crypto.randomBytes(16).toString('hex')
async function login() { return JSON.parse((await req('POST', '/api/login', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ password: pw })))).body).token }

async function measure(bin, data, label) {
    const log = path.join(TMP, `${bin.name}-${label}-${Date.now()}.log`)
    const p = await start(bin.exe, data, log)
    const T = await login()
    const r1 = await req('GET', '/api/read', { 'risu-auth': T, 'file-path': DBHEX })
    // --then-chat: the screen asks for a chat body right after the first read
    // (while the chat bodies may still be decoding in the background).
    const chat = THEN_CHAT ? await req('GET', '/api/chat-content/cha-5/0', { 'risu-auth': T, 'x-chat-id': 'chat-5-0' }) : null
    if (chat && chat.status !== 200) throw new Error(`chat-content ${chat.status}`)
    if (THEN_CHAT) await sleep(1500)
    const r2 = await req('GET', '/api/read', { 'risu-auth': T, 'file-path': DBHEX })
    const m = mem(p.pid)
    await stop(p)
    const out = { bin: bin.name, mode: label, startMs: Math.round(p.startMs), read1: Math.round(r1.ms), chatMs: chat && Math.round(chat.ms), read1FirstByte: Math.round(r1.firstByte ?? 0), read2: Math.round(r2.ms), bytes: r1.body.length,
        etag: r1.headers['x-db-etag'], md5: crypto.createHash('md5').update(r1.body).digest('hex'), mem: m, laps: laps(log) }
    fs.rmSync(log, { force: true })
    return out
}

fs.mkdirSync(TMP, { recursive: true })
const template = path.join(TMP, 'template')
rmrf(template)
fs.mkdirSync(template, { recursive: true })
{
    const db = buildDb()
    const dbBytes = Buffer.concat([MAGIC, new Packr({ useRecords: false }).pack(db)])
    console.log(`synthetic DB ${(dbBytes.length / 1048576).toFixed(1)} MB msgpack`)
    const p = await start(BINS[0].exe, template, path.join(TMP, 'prepare.log'))
    await req('POST', '/api/set_password', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ password: pw })))
    const T = await login()
    const w = await req('POST', '/api/write', { 'risu-auth': T, 'file-path': DBHEX, 'content-type': 'application/octet-stream' }, dbBytes)
    if (w.status !== 200) throw new Error(`write ${w.status} ${w.body}`)
    // one read so the startup migrations (ids, plugin split, markers) are behind us
    await req('GET', '/api/read', { 'risu-auth': T, 'file-path': DBHEX })
    await stop(p)
}
const results = []
for (let round = 1; round <= ROUNDS; round++) {
    for (const bin of BINS) {
        const data = path.join(TMP, `run-${bin.name}-${round}`)
        rmrf(data)
        coldCopy(template, data)
        const cold = await measure(bin, data, 'cold')
        const warm = await measure(bin, data, 'warm')
        rmrf(data)
        for (const r of [cold, warm]) { r.round = round; results.push(r); console.log(JSON.stringify(r)) }
    }
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)] }
for (const bin of BINS) for (const mode of ['cold', 'warm']) {
    const rs = results.filter((r) => r.bin === bin.name && r.mode === mode)
    console.log(`${bin.name} ${mode}: read1 median ${med(rs.map((r) => r.read1))} ms [${rs.map((r) => r.read1).join(', ')}], read2 ${med(rs.map((r) => r.read2))} ms, chat ${rs.map((r) => r.chatMs).join('/')} ms, peak WS [${rs.map((r) => r.mem.peak).join(', ')}] MB, priv ${med(rs.map((r) => r.mem.priv))} MB, ws ${med(rs.map((r) => r.mem.ws))} MB`)
}
rmrf(template)
process.exit(0)
