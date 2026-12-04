// 0.8.6 guard experiment: what does a 0.8.x server do with a data folder
// that 0.9.0 moved to its row format, and does sync spread a deletion to the
// paired device? Two real servers over HTTP, API only (the "screen saves an
// empty database" step is done with the same /api/write calls bootstrap.ts
// makes for a missing database.bin).
//
//   node server/rust/conformance/guard-e2e.mjs --bin <risupost-server.exe> [--tmp <dir>]
//        [--discovery-port 16191] [--expect guard|none] [--ports 6890-6899]
//
// Scenarios (each starts from a fresh pair: home + phone, phone filled from home):
//   idle         home's folder migrated, home restarted; no screen. home runs a pass, then phone.
//   fresh-write  as idle, but first a screen on home writes a new empty database
//                ({} then a default-looking one), as bootstrap.ts does; then passes.
//   migrating    0.9 stopped mid-migration (doc/meta state "migrating", database.bin
//                still there): the old database must stay usable.
//   reverted     0.9 "back to the old format": doc/meta removed, database.bin written back.
//
// The migrated folder follows the contract in
// .claude/release-check/0.9.0-storage-design.md ("0.8.6 가드와의 계약"):
// kv `doc/meta` = JSON {format: 2, state: "active", ...}, rows under `doc/`,
// `database/database.bin` renamed to `database/legacy-0.8.bin`.
//
// --expect guard: exit 1 unless the phone kept its data in every scenario and
// home refused DB reads/writes with code NEW_STORAGE_FORMAT where the contract
// says so. --expect none: only report (the 0.8.5 experiment).

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../../..')
const { decodeRisuSave, encodeRisuSaveLegacy } = require(path.join(repo, 'test/compat/helpers/risusave.cjs'))

const arg = (name, fallback) => {
    const i = process.argv.indexOf(name)
    return i >= 0 ? process.argv[i + 1] : fallback
}
const bin = path.resolve(arg('--bin', path.join(repo, 'server/rust/target/debug/risupost-server.exe')))
const tmp = path.resolve(arg('--tmp', path.join(here, '.out/guard-e2e')))
const discoveryPort = Number(arg('--discovery-port', '16191'))
const expectMode = arg('--expect', 'none')
const only = arg('--only', null)?.split(',')
const PASSWORD = 'correct horse'
const hex = (t) => Buffer.from(t, 'utf-8').toString('hex')
const sha256 = (t) => createHash('sha256').update(t).digest('hex')
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

// --ports 6890-6899: servers take ports from this range in turn (default: OS-chosen).
const portRange = /^(\d+)-(\d+)$/.exec(arg('--ports', '') || '')
let nextPort = 0
const canBind = (port) => new Promise((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
})
async function freePort() {
    if (portRange) {
        const lo = Number(portRange[1]), n = Number(portRange[2]) - lo + 1
        for (let i = 0; i < n; i++) {
            const port = lo + ((nextPort + i) % n)
            if (await canBind(port)) { nextPort = (port - lo + 1) % n; return port }
        }
        throw new Error('no free port in --ports')
    }
    return new Promise((resolve, reject) => {
        const probe = createServer()
        probe.once('error', reject)
        probe.listen(0, '127.0.0.1', () => {
            const { port } = probe.address()
            probe.close(() => resolve(port))
        })
    })
}

class Device {
    constructor(name, dir, port) { Object.assign(this, { name, dir, port, token: '', log: '', child: null }) }
    get url() { return `http://127.0.0.1:${this.port}` }
    async start() {
        this.child = spawn(bin, [], {
            cwd: this.dir,
            env: {
                ...process.env,
                PORT: String(this.port), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: repo,
                POCKETRISU_DEVICE_NAME: this.name,
                POCKETRISU_SYNC_INTERVAL_MS: '3600000',
                POCKETRISU_SYNC_DISCOVERY_PORT: String(discoveryPort),
                POCKETRISU_SYNC_RELOCATE_INTERVAL_MS: '0',
                POCKETRISU_SYNC_PRESENCE_TTL_MS: '3600000',
                RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true',
                RISUPOST_EXIT_ON_STDIN_CLOSE: '1',
            },
            stdio: ['pipe', 'pipe', 'pipe'],
        })
        this.child.stdout.on('data', c => { this.log += c })
        this.child.stderr.on('data', c => { this.log += c })
        const deadline = Date.now() + 60_000
        for (;;) {
            try { if ((await fetch(`${this.url}/api/sync/hello`)).ok) break } catch { /* not yet */ }
            if (this.child.exitCode !== null || Date.now() > deadline) throw new Error(`${this.name} did not start:\n${this.log}`)
            await sleep(150)
        }
    }
    async stop() {
        const c = this.child
        if (!c || c.exitCode !== null) return
        await new Promise(resolve => { c.once('exit', resolve); c.stdin.end() })
        this.child = null
    }
    async login() {
        const body = JSON.stringify({ password: sha256(PASSWORD) })
        await fetch(`${this.url}/api/set_password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
        const r = await fetch(`${this.url}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
        this.token = (await r.json()).token
        if (!this.token) throw new Error(`${this.name}: login failed`)
        await this.json('/api/sync/presence', { screen: 'home' }, 'POST', { 'x-session-id': `screen-${this.name}` })
    }
    call(route, init = {}) {
        return fetch(this.url + route, { ...init, headers: { 'risu-auth': this.token, ...(init.headers || {}) } })
    }
    async json(route, body, method = body === undefined ? 'GET' : 'POST', extra = {}) {
        const r = await this.call(route, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...extra }, body: body === undefined ? undefined : JSON.stringify(body) })
        const text = await r.text()
        let parsed = null
        try { parsed = JSON.parse(text) } catch { parsed = text }
        return { status: r.status, body: parsed }
    }
    /** { status, bytes, db?, code? } — never throws on an empty or refused read. */
    async readDb() {
        const r = await this.call('/api/read', { headers: { 'file-path': hex('database/database.bin') } })
        const buf = Buffer.from(await r.arrayBuffer())
        const out = { status: r.status, bytes: buf.length }
        if (r.status === 200 && buf.length > 0) out.db = await decodeRisuSave(buf)
        else { try { out.code = JSON.parse(buf.toString('utf-8')).code } catch { /* not json */ } }
        return out
    }
    async writeDb(db) {
        const r = await this.call('/api/write', { method: 'POST', headers: { 'file-path': hex('database/database.bin'), 'content-type': 'application/octet-stream' }, body: Buffer.from(encodeRisuSaveLegacy(db)) })
        const text = await r.text()
        let code
        try { code = JSON.parse(text).code } catch { /* */ }
        return { status: r.status, code }
    }
    async writeKey(key, value) {
        return (await this.call('/api/write', { method: 'POST', headers: { 'file-path': hex(key), 'content-type': 'application/octet-stream' }, body: value })).status
    }
    async readKey(key) {
        const r = await this.call('/api/read', { headers: { 'file-path': hex(key) } })
        return Buffer.from(await r.arrayBuffer())
    }
    async run() { return this.json('/api/sync/run', {}) }
}

function seedDb() {
    return {
        temperature: 80,
        characters: [
            { chaId: 'alice', name: 'Alice', desc: 'seed', chatPage: 0, chats: [{ id: 'a1', name: 'Chat 1', message: [{ role: 'user', data: 'hello' }], note: '', localLore: [] }] },
            { chaId: 'bob', name: 'Bob', desc: '', chatPage: 0, chats: [{ id: 'b1', name: 'Chat 1', message: [], note: '', localLore: [] }] },
        ],
    }
}

const names = (r) => r.db ? (r.db.characters || []).map(c => c.chaId) : null

/** What 0.9.0 leaves after a confirmed migration (design S3 step 5), or the in-between states. */
function migrateFolder(dir, state) {
    if (state === 'reverted') {
        migrateFolder(dir, 'active')
        const db = new DatabaseSync(path.join(dir, 'save', 'risuai.db'))
        db.exec('BEGIN')
        // 0.9 "back to the old format": the document written back under its
        // old key, then doc/* (doc/meta last, same transaction) removed.
        db.prepare("UPDATE kv SET key = 'database/database.bin' WHERE key = 'database/legacy-0.8.bin'").run()
        db.prepare("UPDATE manifest_chunks SET manifest_key = 'database/database.bin' WHERE manifest_key = 'database/legacy-0.8.bin'").run()
        db.prepare("DELETE FROM kv WHERE key LIKE 'doc/%' AND key <> 'doc/meta'").run()
        db.prepare("DELETE FROM kv WHERE key = 'doc/meta'").run()
        db.exec('COMMIT')
        db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
        db.close()
        return
    }
    const db = new DatabaseSync(path.join(dir, 'save', 'risuai.db'))
    const row = db.prepare('SELECT value FROM kv WHERE key = ?').get('database/database.bin')
    if (!row) throw new Error('no database.bin to migrate')
    const now = Date.now()
    const put = db.prepare('INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)')
    db.exec('BEGIN')
    {
        put.run('doc/meta', Buffer.from(JSON.stringify({ format: 2, rev: 1, state, rootKeyOrder: ['temperature', 'characters'], migratedFrom: '0.8.5', migratedAt: now })), now)
        put.run('doc/root', Buffer.from(JSON.stringify({ temperature: 80 })), now)
        put.run('doc/char/alice', Buffer.from(JSON.stringify({ chaId: 'alice', name: 'Alice' })), now)
        put.run('doc/chat/alice/a1', Buffer.from(JSON.stringify({ id: 'a1' })), now)
        if (state === 'active') {
            // Confirm: the original key is renamed in the same transaction.
            db.prepare("UPDATE kv SET key = 'database/legacy-0.8.bin' WHERE key = 'database/database.bin'").run()
            db.prepare("UPDATE manifest_chunks SET manifest_key = 'database/legacy-0.8.bin' WHERE manifest_key = 'database/database.bin'").run()
        }
    }
    db.exec('COMMIT')
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    db.close()
}

function kvKeys(dir, like) {
    const db = new DatabaseSync(path.join(dir, 'save', 'risuai.db'), { readOnly: true })
    const rows = db.prepare('SELECT key, length(value) AS n FROM kv WHERE key LIKE ? ORDER BY key').all(like)
    db.close()
    return rows.map(r => `${r.key}(${r.n})`)
}

async function pair(tag) {
    const base = path.join(tmp, tag)
    fs.rmSync(base, { recursive: true, force: true })
    const mk = async (name) => { const d = path.join(base, name); fs.mkdirSync(d, { recursive: true }); return new Device(name, d, await freePort()) }
    const home = await mk('home'), phone = await mk('phone')
    await Promise.all([home.start(), phone.start()])
    await Promise.all([home.login(), phone.login()])
    for (const d of [home, phone]) await d.json('/api/sync/settings', { ask: false })
    const w = await home.writeDb(seedDb())
    if (w.status !== 200) throw new Error(`seed write ${w.status}`)
    await home.writeKey('assets/portrait.png', Buffer.from('not really a png'))
    const p = await phone.json('/api/sync/peers', { url: home.url, password: PASSWORD, firstSync: 'adopt-remote' })
    if (p.status !== 200) throw new Error(`pair ${p.status} ${JSON.stringify(p.body)}`)
    // Make home know the phone too (its index/base for phone), as after real use.
    await home.run()
    return { home, phone }
}

function summarizeRun(r) {
    if (r.status !== 200) return { status: r.status, body: r.body }
    const reps = Object.values(r.body.reports || {})
    const rep = reps[0]
    if (!rep) return { status: 200, report: null }
    return { status: 200, report: { pulled: rep.pulled, pushed: rep.pushed, removedHere: rep.removedHere, removedThere: rep.removedThere, diverged: rep.diverged, conflictCount: rep.conflictCount, error: rep.error, code: rep.code, state: rep.state } }
}

async function scenario(tag, state, screenWrites) {
    const log = []
    const note = (step, data) => { log.push({ step, ...data }); console.log(`[${tag}] ${step}: ${JSON.stringify(data)}`) }
    const { home, phone } = await pair(tag)
    try {
        note('paired', { home: names(await home.readDb()), phone: names(await phone.readDb()) })
        await home.stop()
        migrateFolder(home.dir, state)
        note('home folder', { doc: kvKeys(home.dir, 'doc/%'), database: kvKeys(home.dir, 'database/%') })
        await home.start()
        await home.login()
        await sleep(1500) // the boot-time pass (sync_all right after start)
        note('phone after home boot pass', { phone: names(await phone.readDb()) })
        const read = await home.readDb()
        note('home /api/read database.bin', { status: read.status, bytes: read.bytes, code: read.code, characters: names(read) })
        if (screenWrites) {
            // bootstrap.ts on a missing database.bin: setItem(encodeRisuSaveLegacy({})), then the fresh default database.
            const w1 = await home.writeDb({})
            const w2 = await home.writeDb({ characters: [], didFirstSetup: false, language: 'ko', temperature: 70 })
            note('home screen writes a new database', { w1, w2 })
        }
        const statusA = await home.json('/api/sync/status')
        note('home sync status', { status: statusA.status, peers: statusA.body?.peers?.map(p => ({ state: p.state, error: p.error, code: p.code })) ?? statusA.body })
        note('home runs a pass', summarizeRun(await home.run()))
        note('phone after home pass', { phone: names(await phone.readDb()) })
        note('phone runs a pass', summarizeRun(await phone.run()))
        const statusB = await phone.json('/api/sync/status')
        note('phone sync status', { peers: statusB.body?.peers?.map(p => ({ state: p.state, error: p.error, code: p.code ?? p.errorCode, lastError: p.lastError })) ?? statusB.body })
        const phoneDb = await phone.readDb()
        note('phone after its pass', { phone: names(phoneDb), temperature: phoneDb.db?.temperature })
        note('home after', { home: names(await home.readDb()), doc: kvKeys(home.dir, 'doc/%'), database: kvKeys(home.dir, 'database/%'), assets: kvKeys(home.dir, 'assets/%') })
        return { tag, state, screenWrites, log, phoneKept: JSON.stringify(names(phoneDb)) === JSON.stringify(['alice', 'bob']), homeRead: read }
    } finally {
        await Promise.all([home.stop(), phone.stop()])
    }
}

fs.mkdirSync(tmp, { recursive: true })
const plan = [
    ['idle', 'active', false],
    ['fresh-write', 'active', true],
    ['migrating', 'migrating', false],
    ['reverted', 'reverted', false],
]
const results = []
for (const [tag, state, writes] of plan) {
    if (only && !only.includes(tag)) continue
    try { results.push(await scenario(tag, state, writes)) } catch (e) { results.push({ tag, error: String(e?.stack || e) }); console.error(e) }
}
const out = path.join(tmp, `guard-e2e-${path.basename(path.dirname(bin))}.json`)
fs.writeFileSync(out, JSON.stringify(results, null, 2))
console.log('\nSUMMARY')
for (const r of results) console.log(`${r.tag}: ${r.error ? 'ERROR ' + r.error.split('\n')[0] : `phone kept Alice+Bob = ${r.phoneKept}; home read ${r.homeRead.status} ${r.homeRead.code ?? ''} ${JSON.stringify(names(r.homeRead))}`}`)
console.log(`written ${out}`)

if (expectMode === 'guard') {
    let ok = true
    for (const r of results) {
        if (r.error || !r.phoneKept) { ok = false; continue }
        const blocked = r.state === 'active'
        if (blocked && !(r.homeRead.status === 409 && r.homeRead.code === 'NEW_STORAGE_FORMAT')) ok = false
        if (!blocked && r.homeRead.status !== 200) ok = false
    }
    console.log(ok ? 'EXPECT guard: OK' : 'EXPECT guard: FAILED')
    process.exit(ok ? 0 : 1)
}
