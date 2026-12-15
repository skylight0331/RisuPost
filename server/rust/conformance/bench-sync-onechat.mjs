#!/usr/bin/env node
// "One chat changed" sync pass, step by step, for one or more Rust server
// binaries (alternating within the same run). Two servers (home, phone) on
// loopback hold the synthetic database of bench-db-data.mjs, already paired
// and synced once. Synthetic data only — never point this at a real folder.
//
//   node server/rust/conformance/bench-sync-onechat.mjs --bins base=<exe>,new=<exe>
//        [--rounds 3] [--tmp <dir>] [--port 6620] [--live 5]
//
// Per round and binary: the prepared pair is copied with unbuffered I/O
// (robocopy /J, file cache cold), both servers start, both screens read the
// database (GET /api/read, as an open app does), home changes one chat
// (POST /api/chat-content, pending save), phone runs a pass  -> "cold".
// Then both restart on the same folders (file cache warm, sync caches empty),
// home changes another chat, phone runs a pass                -> "warm".
// Optional --live N also measures N more edits without restarting either server.
// Reported: pass time, peak Working Set of each server (100 ms samples),
// the report, and the [Sync]/[Load]/[Persist] lap lines (RISUPOST_LOG=debug).

import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../..')
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d }
const parent = path.resolve(opt('tmp', os.tmpdir()))
const PORT = Number(opt('port', '6620'))
const ROUNDS = Number(opt('rounds', '3'))
const LIVE = Number(opt('live', '0'))
if (!Number.isSafeInteger(LIVE) || LIVE < 0) throw new Error('--live expects a non-negative integer')
const BINS = opt('bins', '').split(',').filter(Boolean).map((s) => { const i = s.indexOf('='); return { name: s.slice(0, i), exe: path.resolve(s.slice(i + 1)) } })
if (!BINS.length || new Set(BINS.map(b => b.name.toLowerCase())).size !== BINS.length || BINS.some(b => !/^[a-zA-Z0-9_-]+$/.test(b.name) || !fs.statSync(b.exe).isFile())) {
    throw new Error('--bins name=exe[,name=exe] required (alphanumeric, _ or - labels)')
}
if (!Number.isSafeInteger(PORT) || PORT < 1024 || PORT > 65474 || !Number.isSafeInteger(ROUNDS) || ROUNDS < 1) {
    throw new Error('Choose a valid benchmark port and positive round count')
}
fs.mkdirSync(parent, {recursive:true})
// Keep every temporary name inside a new directory, even with --tmp.
const TMP = fs.mkdtempSync(path.join(parent, 'risupost-bench-sync-'))
const { buildDb } = await import('./bench-db-data.mjs')
const requireRepo = createRequire(path.join(REPO, 'package.json'))
const { Packr } = requireRepo('msgpackr')
const { decodeRisuSave } = requireRepo('./test/compat/helpers/risusave.cjs')
const packr = new Packr({ useRecords: false })
const MAGIC = Buffer.from([0, 82, 73, 83, 85, 83, 65, 86, 69, 0, 7])
const DBHEX = Buffer.from('database/database.bin').toString('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const [HP, PP] = [PORT, PORT + 1]

function req(port, method, p, headers = {}, body = null) {
    return new Promise((resolve, reject) => {
        const t0 = process.hrtime.bigint()
        const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { ...headers, ...(body ? { 'content-length': body.length } : {}) }, agent: false }, (res) => {
            const chunks = []
            res.on('data', (c) => chunks.push(c))
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), ms: Number(process.hrtime.bigint() - t0) / 1e6 }))
        })
        r.setTimeout(900000, () => r.destroy(new Error('Request timed out')))
        r.on('error', reject)
        if (body) r.write(body)
        r.end()
    })
}
const json = (port, method, p, token, body) => req(port, method, p, { 'risu-auth': token, ...(body ? { 'content-type': 'application/json' } : {}) }, body ? Buffer.from(JSON.stringify(body)) : null)

async function sampled(pids, fn) {
    const ps = spawn('powershell', ['-NoProfile', '-Command', `while($true){ (Get-Process -Id ${pids.join(',')} | ForEach-Object { $_.Id.ToString() + ':' + $_.WorkingSet64 + ':' + $_.PrivateMemorySize64 }) -join ' '; Start-Sleep -Milliseconds 100 }`], { stdio: ['ignore', 'pipe', 'ignore'] })
    const peak = Object.fromEntries(pids.map((p) => [p, { ws: 0, priv: 0 }]))
    let buf = ''
    ps.stdout.on('data', (c) => {
        buf += c
        const lines = buf.split('\n')
        buf = lines.pop()
        for (const line of lines) for (const part of line.trim().split(' ')) {
            const [pid, ws, priv] = part.split(':').map(Number)
            if (pid in peak) { peak[pid].ws = Math.max(peak[pid].ws, ws / 1048576); peak[pid].priv = Math.max(peak[pid].priv, priv / 1048576) }
        }
    })
    try {
        await sleep(1500)
        const t0 = process.hrtime.bigint()
        const result = await fn()
        const ms = Number(process.hrtime.bigint() - t0) / 1e6
        await sleep(300)
        return { ms: Math.round(ms), result, peak: pids.map((p) => ({ ws: +peak[p].ws.toFixed(1), priv: +peak[p].priv.toFixed(1) })) }
    } finally { ps.kill() }
}

async function start(exe, port, data, name, log) {
    await new Promise((resolve, reject) => {
        const probe = net.createServer().once('error', reject)
        probe.listen(port, '127.0.0.1', () => probe.close(resolve))
    })
    const env = { ...process.env, PORT: String(port), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: REPO, RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true',
        RISUPOST_DEFAULT_DATA_DIR: data, RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: '86400000', POCKETRISU_DEVICE_NAME: name, POCKETRISU_SYNC_PRESENCE_TTL_MS: '86400000',
        POCKETRISU_SYNC_DISCOVERY_PORT: String(port + 60), RISUPOST_LOG: 'debug' }
    delete env.NODE_OPTIONS
    const fd = fs.openSync(log, 'a')
    const p = spawn(exe, [], { cwd: data, env, stdio: ['pipe', fd, fd] })
    fs.closeSync(fd)
    const deadline = Date.now() + 90_000
    while (p.exitCode === null && !p.signalCode && Date.now() < deadline) {
        try {
            const greeting = await req(port, 'GET', '/api/sync/hello')
            if (greeting.status === 200 && p.exitCode === null) return p
        } catch { /* still listening */ }
        await sleep(50)
    }
    await stop(p)
    throw new Error(name + ' did not start, see ' + log)
}
async function stop(p) {
    if (!p || p.exitCode !== null || p.signalCode) return
    await new Promise(resolve => {
        const timer = setTimeout(() => p.kill(), 60_000)
        p.once('exit', () => { clearTimeout(timer); resolve() })
        p.stdin.end()
    })
}
function rmrf(d) { fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }) }
function coldCopy(src, dst) {
    const r = spawnSync('robocopy', [src, dst, '/E', '/J', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], { stdio: 'ignore' })
    if (r.status === null || r.status >= 8) throw new Error(`robocopy failed ${r.status}`)
}

const pw = crypto.randomBytes(12).toString('hex')
const hashed = crypto.createHash('sha256').update(pw).digest('hex')
const login = async (port) => JSON.parse((await req(port, 'POST', '/api/login', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ password: hashed })))).body).token
const presence = (port, t, screen = 'home') => req(port, 'POST', '/api/sync/presence', { 'risu-auth': t, 'x-session-id': 'bench', 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ screen })))

async function startPair(exe, root, logs, init = false) {
    const home = await start(exe, HP, path.join(root, 'home'), 'home', logs.home)
    let phone
    try {
        phone = await start(exe, PP, path.join(root, 'phone'), 'phone', logs.phone)
        if (init) {
            for (const port of [HP, PP]) {
                const setup = await req(port, 'POST', '/api/set_password', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ password: hashed })))
                if (setup.status !== 200) throw new Error('Password setup failed: ' + setup.status)
            }
        }
        const [HT, PT] = [await login(HP), await login(PP)]
        if (!HT || !PT) throw new Error('Benchmark login failed')
        // Do not start a background pass by announcing presence before the timed run.
        return { home, phone, HT, PT }
    } catch (error) {
        await Promise.all([stop(home), stop(phone)])
        throw error
    }
}

async function prepare(exe, root) {
    fs.mkdirSync(path.join(root, 'home'), { recursive: true })
    fs.mkdirSync(path.join(root, 'phone'), { recursive: true })
    const logs = { home: path.join(TMP, 'prep-home.log'), phone: path.join(TMP, 'prep-phone.log') }
    const { home, phone, HT, PT } = await startPair(exe, root, logs, true)
    try {
        for (const [port, t] of [[HP, HT], [PP, PT]]) { await json(port, 'POST', '/api/sync/settings', t, { ask: false }); await presence(port, t) }
        const db = buildDb()
        const dbBytes = Buffer.concat([MAGIC, packr.pack(db)])
        console.log(`synthetic DB ${(dbBytes.length / 1048576).toFixed(1)} MB msgpack`)
        const w = await req(HP, 'POST', '/api/write', { 'risu-auth': HT, 'file-path': DBHEX, 'content-type': 'application/octet-stream' }, dbBytes)
        if (w.status !== 200) throw new Error(`write ${w.status}`)
        const first = await json(PP, 'POST', '/api/sync/peers', PT, { url: `http://127.0.0.1:${HP}`, password: pw, firstSync: 'adopt-remote' })
        if (first.status !== 200) throw new Error(`pair ${first.status} ${first.body}`)
        // a settled pass so both sides have their index and base
        await json(PP, 'POST', '/api/sync/run', PT, {})
    } finally {
        await Promise.all([stop(home), stop(phone)])
    }
}

function lapLines(file, from) {
    const text = fs.readFileSync(file, 'utf8').slice(from)
    return text.split(/\r?\n/).filter((l) => /\[(Sync|Load|Persist|Read)\]/.test(l) && !/queue wait 0 ms/.test(l)).map((l) => l.replace(/^\[DEBUG\] /, ''))
}

let chatN = 0
async function onePass(pair, logs, root, live) {
    if (live) {
        // Keep the automatic pass out of the edit and sampling warm-up.
        await Promise.all([presence(HP, pair.HT, 'other'), presence(PP, pair.PT, 'other')])
    }
    const wal = () => ['home', 'phone'].map(d =>
        fs.statSync(path.join(root, d, 'save', 'risuai.db-wal'), { throwIfNoEntry: false })?.size ?? 0)
    const before = wal()
    // Both screens are open (they read the database), as when a user syncs.
    const hr = await req(HP, 'GET', '/api/read', { 'risu-auth': pair.HT, 'file-path': DBHEX })
    const pr = await req(PP, 'GET', '/api/read', { 'risu-auth': pair.PT, 'file-path': DBHEX })
    if (hr.status !== 200 || pr.status !== 200) throw new Error(`screen read ${hr.status} ${pr.status}`)
    await sleep(1500) // background work after the first read settles
    const marks = { home: fs.statSync(logs.home).size, phone: fs.statSync(logs.phone).size }
    const c = 5 + (chatN++ % 50)
    const chat = Buffer.concat([MAGIC, packr.pack({ id: `chat-${c}-0`, name: 'Chat 1', message: [{ role: 'user', data: `changed on home ${chatN}`, chatId: 'n1' }] })])
    const cp = await req(HP, 'POST', `/api/chat-content/cha-${c}/0`, { 'risu-auth': pair.HT, 'x-chat-id': `chat-${c}-0`, 'content-type': 'application/octet-stream' }, chat)
    if (cp.status !== 200) throw new Error(`chat post ${cp.status} ${cp.body}`)
    const s = await sampled([pair.home.pid, pair.phone.pid], async () => {
        await presence(HP, pair.HT)
        await presence(PP, pair.PT)
        const r = await json(PP, 'POST', '/api/sync/run', pair.PT, {})
        return Object.values(JSON.parse(r.body).reports ?? {})[0]
    })
    // The phone's view: what a screen there reads next (after sync replaced the data).
    const rd = await req(PP, 'GET', '/api/read', { 'risu-auth': pair.PT, 'file-path': DBHEX })
    const actual = await req(PP, 'GET', '/api/chat-content/cha-' + c + '/0', { 'risu-auth': pair.PT, 'x-chat-id': 'chat-' + c + '-0' })
    if (actual.status !== 200 || (await decodeRisuSave(actual.body))?.message?.at(-1)?.data !== 'changed on home ' + chatN)
        throw new Error('Phone did not receive edit ' + chatN)
    return { walBefore: before, walAfter: wal(), screenReadMs: [Math.round(hr.ms), Math.round(pr.ms)], chatPostMs: Math.round(cp.ms), passMs: s.ms, peakHome: s.peak[0], peakPhone: s.peak[1], report: s.result && { pulled: s.result.pulled, pushed: s.result.pushed, diverged: s.result.diverged },
        phoneReadAfterMs: Math.round(rd.ms), phoneEtag: rd.headers['x-db-etag'], home: lapLines(logs.home, marks.home), phone: lapLines(logs.phone, marks.phone) }
}

const template = path.join(TMP, 'template')
await prepare(BINS[0].exe, template)
const results = []
for (let round = 1; round <= ROUNDS; round++) {
    for (const bin of (round % 2 ? BINS : [...BINS].reverse())) {
        const root = path.join(TMP, `run-${bin.name}-${round}`)
        coldCopy(template, root)
        const logs = { home: path.join(TMP, `${bin.name}-${round}-home.log`), phone: path.join(TMP, `${bin.name}-${round}-phone.log`) }
        for (const mode of ['cold', 'warm']) {
            const pair = await startPair(bin.exe, root, logs)
            try {
                for (let n = 0; n <= (mode === 'warm' ? LIVE : 0); n++) {
                    const r = await onePass(pair, logs, root, n > 0)
                    Object.assign(r, { bin: bin.name, round, mode: n ? 'live' : mode })
                    results.push(r)
                    console.log(JSON.stringify(r))
                }
            } finally {
                await stop(pair.home)
                await stop(pair.phone)
            }
        }
        rmrf(root)
        fs.rmSync(logs.home, { force: true })
        fs.rmSync(logs.phone, { force: true })
    }
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); return (s[Math.floor((s.length - 1) / 2)] + s[Math.floor(s.length / 2)]) / 2 }
for (const bin of BINS) for (const mode of (LIVE ? ['cold', 'warm', 'live'] : ['cold', 'warm'])) {
    const rs = results.filter((r) => r.bin === bin.name && r.mode === mode)
    console.log(`${bin.name} ${mode}: pass median ${med(rs.map((r) => r.passMs))} ms [${rs.map((r) => r.passMs).join(', ')}], peak WS home ${med(rs.map((r) => r.peakHome.ws))} / phone ${med(rs.map((r) => r.peakPhone.ws))} MB, peak private home ${med(rs.map((r) => r.peakHome.priv))} / phone ${med(rs.map((r) => r.peakPhone.priv))} MB, phone read after ${med(rs.map((r) => r.phoneReadAfterMs))} ms`)
}
rmrf(template)
for (const f of ['prep-home.log', 'prep-phone.log']) fs.rmSync(path.join(TMP, f), { force: true })
fs.rmdirSync(TMP)
