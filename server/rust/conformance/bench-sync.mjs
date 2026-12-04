#!/usr/bin/env node
// Device sync benchmark: two servers of the same implementation (home, phone)
// on loopback, the synthetic database of bench-db.mjs on home. Synthetic
// data only — never point this at a real data folder.
//
//   node server/rust/conformance/bench-sync.mjs [--chars 200 --chats 10 --msgs 100]
//        [--tmp <dir>] [--port-base 6213] [--target both|ref|rust] [--rust-bin <exe>] [--ref-bin <exe>]
//
// Phases (phone runs every pass, "ask every time" off on both):
//   first     pairing + first full sync (adopt-remote: phone takes home's data)
//   unsettled a pass with nothing changed but nothing remembered (settings toggle clears it)
//   settled   the next pass (both versions unchanged: only /version calls)
//   onechat   one chat changed on home (chat-content POST + flush), then a pass
// Peak Working Set of each server is sampled every 100 ms during each phase.

import { spawn } from 'node:child_process'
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
const TMP = path.resolve(opt('tmp', path.join(os.tmpdir(), 'risupost-bench-sync')))
const PORT_BASE = Number(opt('port-base', '6213'))
const REF_BIN = opt('ref-bin', '') ? path.resolve(opt('ref-bin', '')) : ''
// "ref": a second build (--ref-bin); until 0.9.0 the Node server.
const TARGET = opt('target', REF_BIN ? 'both' : 'rust')
if (TARGET !== 'rust' && !REF_BIN) throw new Error('--target both|ref needs --ref-bin')
const RUST_BIN = path.resolve(opt('rust-bin', path.join(HERE, '../target/release/risupost-server.exe')))
const { buildDb } = await import('./bench-db-data.mjs')
const requireRepo = createRequire(path.join(REPO, 'package.json'))
const { Packr } = requireRepo('msgpackr')
const packr = new Packr({ useRecords: false })
const MAGIC = Buffer.from([0, 82, 73, 83, 85, 83, 65, 86, 69, 0, 7])
const DBHEX = Buffer.from('database/database.bin').toString('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function req(port, method, p, headers = {}, body = null) {
    return new Promise((resolve, reject) => {
        const t0 = process.hrtime.bigint()
        const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { ...headers, ...(body ? { 'content-length': body.length } : {}) }, agent: false }, (res) => {
            const chunks = []
            res.on('data', (c) => chunks.push(c))
            res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks), ms: Number(process.hrtime.bigint() - t0) / 1e6 }))
        })
        r.setTimeout(900000)
        r.on('error', reject)
        if (body) r.write(body)
        r.end()
    })
}
const json = (port, method, p, token, body) => req(port, method, p, { 'risu-auth': token, ...(body ? { 'content-type': 'application/json' } : {}) }, body ? Buffer.from(JSON.stringify(body)) : null)

/** Peak working set (MB) of the given pids while `fn` runs. */
async function sampled(pids, fn) {
    const ps = spawn('powershell', ['-NoProfile', '-Command', `while($true){ (Get-Process -Id ${pids.join(',')} | ForEach-Object { $_.Id.ToString() + ':' + $_.WorkingSet64 }) -join ' '; Start-Sleep -Milliseconds 100 }`], { stdio: ['ignore', 'pipe', 'ignore'] })
    const peak = Object.fromEntries(pids.map((p) => [p, 0]))
    let buf = ''
    ps.stdout.on('data', (c) => {
        buf += c
        const lines = buf.split('\n')
        buf = lines.pop()
        for (const line of lines) for (const part of line.trim().split(' ')) {
            const [pid, ws] = part.split(':').map(Number)
            if (pid in peak) peak[pid] = Math.max(peak[pid], ws / 1048576)
        }
    })
    await sleep(1500) // powershell start-up
    const t0 = process.hrtime.bigint()
    const result = await fn()
    const ms = Number(process.hrtime.bigint() - t0) / 1e6
    await sleep(250)
    ps.kill()
    return { ms: Math.round(ms), result, peak: pids.map((p) => +peak[p].toFixed(1)) }
}

async function start(kind, port, data, name) {
    const env = { ...process.env, PORT: String(port), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: REPO, RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true',
        RISUPOST_DEFAULT_DATA_DIR: data, RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: '86400000', POCKETRISU_DEVICE_NAME: name, POCKETRISU_SYNC_PRESENCE_TTL_MS: '86400000',
        POCKETRISU_SYNC_DISCOVERY_PORT: String(16196 + (kind === 'rust' ? 1 : 0)) }
    delete env.NODE_OPTIONS
    const p = kind === 'rust' ? spawn(RUST_BIN, [], { cwd: data, env, stdio: ['pipe', 'ignore', 'ignore'] })
        : spawn(REF_BIN, [], { cwd: data, env, stdio: ['pipe', 'ignore', 'ignore'] })
    for (;;) { try { await req(port, 'GET', '/api/sync/hello'); break } catch { await sleep(30) } }
    return p
}
async function stop(p) { const e = new Promise((r) => p.once('exit', r)); p.stdin.end(); await Promise.race([e, sleep(60000)]); if (p.exitCode === null) p.kill() }

async function bench(kind, dbBytes) {
    const root = path.join(TMP, `${kind}-${Date.now()}`)
    const [hd, pd] = [path.join(root, 'home'), path.join(root, 'phone')]
    fs.mkdirSync(hd, { recursive: true })
    fs.mkdirSync(pd, { recursive: true })
    const [hp, pp] = [PORT_BASE, PORT_BASE + 1]
    const home = await start(kind, hp, hd, 'home')
    const phone = await start(kind, pp, pd, 'phone')
    const pw = crypto.randomBytes(12).toString('hex')
    const hashed = crypto.createHash('sha256').update(pw).digest('hex')
    const token = async (port) => {
        await req(port, 'POST', '/api/set_password', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ password: hashed })))
        return JSON.parse((await req(port, 'POST', '/api/login', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ password: hashed })))).body).token
    }
    const [HT, PT] = [await token(hp), await token(pp)]
    for (const [port, t] of [[hp, HT], [pp, PT]]) await json(port, 'POST', '/api/sync/settings', t, { ask: false })
    // Automatic sync (0.6.0) changes data only while both devices are on the home screen.
    for (const [port, t] of [[hp, HT], [pp, PT]]) await req(port, 'POST', '/api/sync/presence', { 'risu-auth': t, 'x-session-id': 'bench', 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ screen: 'home' })))
    const w = await req(hp, 'POST', '/api/write', { 'risu-auth': HT, 'file-path': DBHEX, 'content-type': 'application/octet-stream' }, dbBytes)
    if (w.status !== 200) throw new Error(`write ${w.status}`)
    const pids = [home.pid, phone.pid]
    const out = { server: kind }
    const first = await sampled(pids, () => json(pp, 'POST', '/api/sync/peers', PT, { url: `http://127.0.0.1:${hp}`, password: pw, firstSync: 'adopt-remote' }))
    const firstBody = JSON.parse(first.result.body)
    out.first = { ms: first.ms, peakHomeMB: first.peak[0], peakPhoneMB: first.peak[1], status: first.result.status, diverged: firstBody.report?.diverged, error: firstBody.error }
    const run = async () => {
        const r = await json(pp, 'POST', '/api/sync/run', PT, {})
        return Object.values(JSON.parse(r.body).reports ?? {})[0]
    }
    await json(pp, 'POST', '/api/sync/settings', PT, { ask: false }) // clears "settled"
    const unsettled = await sampled(pids, run)
    out.unsettled = { ms: unsettled.ms, peakHomeMB: unsettled.peak[0], peakPhoneMB: unsettled.peak[1], report: unsettled.result && { pulled: unsettled.result.pulled, pushed: unsettled.result.pushed } }
    const settled = await sampled(pids, run)
    out.settled = { ms: settled.ms, report: settled.result }
    // One chat changed on home.
    const chat = Buffer.concat([MAGIC, packr.pack({ id: 'chat-5-0', name: 'Chat 1', message: [{ role: 'user', data: 'changed on home', chatId: 'n1' }] })])
    const cp = await req(hp, 'POST', '/api/chat-content/cha-5/0', { 'risu-auth': HT, 'x-chat-id': 'chat-5-0', 'content-type': 'application/octet-stream' }, chat)
    if (cp.status !== 200) throw new Error(`chat post ${cp.status} ${cp.body}`)
    const one = await sampled(pids, run)
    out.onechat = { ms: one.ms, peakHomeMB: one.peak[0], peakPhoneMB: one.peak[1], report: one.result && { pulled: one.result.pulled, pushed: one.result.pushed, diverged: one.result.diverged } }
    const h = JSON.parse((await json(pp, 'GET', '/api/sync/history', PT)).body).entries[0]
    out.onechat.last = h && { ok: h.ok, error: h.error, pulled: h.pulled }
    const idle = await sampled(pids, () => sleep(2000))
    out.idleMB = idle.peak
    await sleep(60000)
    out.idleAfter60sMB = (await sampled(pids, () => sleep(1000))).peak
    await stop(home)
    await stop(phone)
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    return out
}

const db = buildDb()
const dbBytes = Buffer.concat([MAGIC, packr.pack(db)])
console.log(`synthetic DB: ${db.characters.length} chars, ${db.characters.reduce((n, c) => n + c.chats.length, 0)} chats, ${db.characters.reduce((n, c) => n + c.chats.reduce((m, h) => m + h.message.length, 0), 0)} messages, ${(dbBytes.length / 1048576).toFixed(1)} MB msgpack`)
fs.mkdirSync(TMP, { recursive: true })
for (const k of TARGET === 'both' ? ['ref', 'rust'] : [TARGET]) console.log(JSON.stringify(await bench(k, dbBytes)))
process.exit(0)
