// Moved from server/node/ in 0.9.0 (Node server removed): starts the Rust
// server through launcher.cjs (sync-e2e.mjs runs it per device mix).
// Two real servers, each with its own data directory, syncing over HTTP —
// including the case the whole feature exists for: one of them is switched
// off while both sides keep changing.

import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer, request } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { REPO, SERVER_ENTRY, freePort } from './helpers'
import { observeFileRequest, type FileObserver } from './sync-file-wire'

const require = createRequire(import.meta.url)
const { decodeRisuSave, encodeRisuSaveLegacy, calculateHash } = require('../../../../test/compat/helpers/risusave.cjs')

const repo = REPO
const PASSWORD = 'correct horse'
const hex = (text: string) => Buffer.from(text, 'utf-8').toString('hex')
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const pluginRow = (key: string) => `plugin-storage/${Buffer.from(key, 'utf-8').toString('base64url')}`

class Device {
    process: ChildProcess | null = null
    token = ''
    log = ''
    // Where this device's one screen is (POST /api/sync/presence), sent again
    // after every login: automatic sync needs both devices on home or sync.
    screen: string | null = 'home'
    constructor(readonly name: string, readonly dir: string, readonly port: number, readonly discoveryPort: number,
        readonly env: Record<string, string> = {}) {}
    get url() { return `http://127.0.0.1:${this.port}` }

    async start(direct = false) {
        // A crash test needs a handle to the Rust child itself. Killing the
        // launcher only closes its stdin, which lets Rust flush before exit.
        const bin = direct ? process.env.RISUPOST_TEST_SERVER_BIN : process.execPath
        const overrides: Record<string, string> = {}
        if (!bin) throw new Error('RISUPOST_TEST_SERVER_BIN is required')
        if (direct) {
            for (const part of (process.env.RISUPOST_TEST_SERVER_ENV_RUST ?? '').split(';')) {
                const i = part.indexOf('=')
                if (i > 0) overrides[part.slice(0, i).trim()] = part.slice(i + 1)
            }
            overrides.RISUPOST_EXIT_ON_STDIN_CLOSE = '1'
        }
        this.process = spawn(bin, direct ? [] : [SERVER_ENTRY], {
            cwd: this.dir,
            env: {
                ...process.env,
                ...overrides,
                PORT: String(this.port),
                POCKETRISU_HOST: '127.0.0.1',
                // Include the secondary LAN listener and discovery sockets.
                RISUPOST_SYNC_LOOPBACK_ONLY: '1',
                POCKETRISU_APP_ROOT: repo,
                RISUPOST_DEFAULT_DATA_DIR: this.dir,
                POCKETRISU_DEVICE_NAME: this.name,
                // Only tests exercising periodic recovery opt into short intervals.
                POCKETRISU_SYNC_INTERVAL_MS: '3600000',
                POCKETRISU_SYNC_DISCOVERY_PORT: (direct && process.env.RISUPOST_TEST_DISCOVERY_PORT) || String(this.discoveryPort),
                POCKETRISU_SYNC_RELOCATE_INTERVAL_MS: '0',
                RISU_UPDATE_CHECK: 'false',
                RISU_TUNNEL_DISABLED: 'true',
                RISUPOST_TEST_STDIN_STOP: '1',
                // A screen reported once stays for the whole test.
                POCKETRISU_SYNC_PRESENCE_TTL_MS: '3600000',
                ...this.env,
            },
            stdio: ['pipe', 'pipe', 'pipe'],
        })
        this.process.stdout!.on('data', chunk => { this.log += chunk })
        this.process.stderr!.on('data', chunk => { this.log += chunk })
        const deadline = Date.now() + 60_000
        for (;;) {
            try {
                if ((await fetch(`${this.url}/api/sync/hello`)).ok) break
            } catch { /* not listening yet */ }
            if (this.process.exitCode !== null || Date.now() > deadline) throw new Error(`${this.name} did not start:\n${this.log}`)
            await new Promise(resolve => setTimeout(resolve, 150))
        }
    }

    async crash() {
        const child = this.process
        if (!child || child.spawnfile !== process.env.RISUPOST_TEST_SERVER_BIN || child.exitCode !== null) {
            throw new Error('Expected a live direct test server')
        }
        const exited = new Promise<void>(resolve => child.once('exit', () => resolve()))
        expect(child.kill('SIGKILL')).toBe(true)
        await exited
        this.process = null
    }

    async stop() {
        const child = this.process
        if (!child || child.exitCode !== null) return
        // Reading the database flushes pending saves; a killed process on
        // Windows gets no chance to do that itself.
        await this.readBytes().catch(() => {})
        // Let the launcher wait for Rust to release the SQLite handles.
        // Killing just the parent races a restart against the old WAL on Windows.
        await new Promise<void>(resolve => {
            if (child.exitCode !== null || child.signalCode) return resolve()
            const timer = setTimeout(() => child.kill(), 12_000)
            child.once('exit', () => { clearTimeout(timer); resolve() })
            child.stdin!.end()
        })
        this.process = null
    }

    async login() {
        await fetch(`${this.url}/api/set_password`, {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: sha256(PASSWORD) }),
        })
        const response = await fetch(`${this.url}/api/login`, {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: sha256(PASSWORD) }),
        })
        this.token = (await response.json()).token
        expect(this.token).toBeTruthy()
        if (this.screen) await this.present(this.screen)
    }

    /** Reports this device's screen as being on `screen` (home, sync, other, hidden). */
    async present(screen: string, id = `screen-${this.name}`, details: {serial?: number, flushed?: boolean, sendOnly?: boolean, saved?: boolean, resting?: boolean} = {}) {
        if (id === `screen-${this.name}`) this.screen = screen === 'hidden' ? null : screen
        const result = await this.call('/api/sync/presence', {
            method: 'POST', headers: { 'content-type': 'application/json', 'x-session-id': id }, body: JSON.stringify({ screen, ...details }),
        })
        expect(result.status).toBe(200)
        return result.json()
    }

    async call(route: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
        return fetch(this.url + route, { ...init, headers: { 'risu-auth': this.token, ...init.headers } })
    }

    async json(route: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
        const response = await this.call(route, {
            method,
            headers: body === undefined ? {} : { 'content-type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
        })
        return { status: response.status, body: await response.json() }
    }

    // Empty, newly initialized peers have no MessagePack payload to decode.
    private async readBytes() {
        const response = await this.call('/api/read', { headers: { 'file-path': hex('database/database.bin') } })
        expect(response.status).toBe(200)
        return Buffer.from(await response.arrayBuffer())
    }

    /** The database as a page would load it: chats are stubs. */
    async readDb() {
        return decodeRisuSave(await this.readBytes())
    }

    async writeDb(db: unknown) {
        const response = await this.call('/api/write', {
            method: 'POST',
            headers: { 'file-path': hex('database/database.bin'), 'content-type': 'application/octet-stream' },
            body: Buffer.from(encodeRisuSaveLegacy(db)),
        })
        expect(response.status).toBe(200)
    }

    async writeKey(key: string, value: Buffer<ArrayBuffer>) {
        const response = await this.call('/api/write', {
            method: 'POST', headers: { 'file-path': hex(key), 'content-type': 'application/octet-stream' }, body: value,
        })
        expect(response.status).toBe(200)
    }

    async readKey(key: string) {
        const response = await this.call('/api/read', { headers: { 'file-path': hex(key) } })
        return Buffer.from(await response.arrayBuffer())
    }

    async readChat(chaId: string, chatId: string) {
        const db = await this.readDb()
        const character = db.characters.find((c: any) => c.chaId === chaId)
        const index = character.chats.findIndex((c: any) => c.id === chatId)
        expect(index).toBeGreaterThanOrEqual(0)
        const response = await this.call(`/api/chat-content/${chaId}/${index}`, { headers: { 'x-chat-id': chatId } })
        expect(response.status).toBe(200)
        return decodeRisuSave(Buffer.from(await response.arrayBuffer()))
    }

    async run() {
        const run = await this.json('/api/sync/run', {})
        expect(run.status).toBe(200)
        return Object.values(run.body.reports)[0] as any
    }

    async readPlugin(key: string) {
        const response = await this.call('/api/read', { headers: { 'file-path': hex(pluginRow(key)) } })
        const body = Buffer.from(await response.arrayBuffer())
        return body.length > 0 ? JSON.parse(body.toString('utf-8')) : null
    }

    async writePlugin(key: string, value: unknown) {
        await this.writeKey(pluginRow(key), Buffer.from(JSON.stringify(value), 'utf-8'))
    }

    async removePlugin(key: string) {
        expect((await this.call('/api/remove', { headers: { 'file-path': hex(pluginRow(key)) } })).status).toBe(200)
    }

    // What the browser does to deactivate a character: the server writes
    // the row, the page moves the character to the stub list and saves.
    async deactivate(chaId: string) {
        const archived = await this.json(`/api/characters/${chaId}/archive`, {})
        expect(archived.status).toBe(200)
        const db = await this.readDb()
        db.characters = db.characters.filter((c: any) => c.chaId !== chaId)
        db.nodeOnlyArchivedCharacters = [...(db.nodeOnlyArchivedCharacters ?? []), archived.body.stub]
        await this.writeDb(db)
    }

    async activate(chaId: string) {
        const before = await this.readDb()
        const stub = before.nodeOnlyArchivedCharacters.find((s: any) => s.chaId === chaId)
        const activated = await this.json(`/api/characters/${chaId}/activate`, { archivedAt: stub.archivedAt })
        expect(activated.status).toBe(200)
        const db = await this.readDb()
        db.characters.push(activated.body.character)
        db.nodeOnlyArchivedCharacters = db.nodeOnlyArchivedCharacters.filter((s: any) => s.chaId !== chaId)
        await this.writeDb(db)
    }

    /** Deactivated characters in full, read from this device's archive rows. */
    async archivedInline() {
        const response = await this.call('/api/characters/archived/inline')
        expect(response.status).toBe(200)
        return (await decodeRisuSave(Buffer.from(await response.arrayBuffer()))).characters
    }

    async writeChat(chaId: string, chatId: string, chat: unknown) {
        const db = await this.readDb()
        const index = db.characters.find((c: any) => c.chaId === chaId).chats.findIndex((c: any) => c.id === chatId)
        const response = await this.call(`/api/chat-content/${chaId}/${index}`, {
            method: 'POST',
            headers: { 'x-chat-id': chatId, 'content-type': 'application/json' },
            body: JSON.stringify(chat),
        })
        expect(response.status).toBe(200)
    }
}

// A manual /run bypasses the settled caches (including file lists).
// Verify the result of that real check, including deletions and conflicts.
function expectUnchangedPass(report: any) {
    expect(report).toMatchObject({
        pulled: 0, pushed: 0, removedHere: 0, removedThere: 0, rowsPulled: 0,
        conflictCount: 0, conflicts: [], diverged: 0, uncertain: 0, skipped: [],
        files: { pulled: 0, pushed: 0 },
    })
}

function seedDb() {
    return {
        temperature: 80,
        characters: [
            {
                chaId: 'alice', name: 'Alice', desc: 'made on the server', chatPage: 0,
                chats: [{ id: 'a1', name: 'Chat 1', message: [{ role: 'user', data: 'hello' }], note: '', localLore: [] }],
            },
            {
                chaId: 'bob', name: 'Bob', desc: '', chatPage: 0,
                chats: [{ id: 'b1', name: 'Chat 1', message: [], note: '', localLore: [] }],
            },
        ],
    }
}

it.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('rust2'))('expires writer revisions on a patch, full write and restart without breaking legacy reads', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'risupost-revision-'))
    const d = new Device('writer', dir, await freePort(), await freePort())
    const headers = { 'file-path': hex('database/database.bin') }
    const patch = async (before: any, temperature: number, fast = true) => {
        const res = await d.call('/api/patch', {
            method: 'POST',
            headers: { ...headers, 'content-type': 'application/json', ...(fast ? {'x-risu-patch-revision': '1'} : {}) },
            body: JSON.stringify({expectedHash:calculateHash(before).toString(16), patch:[{op:'replace', path:'/temperature', value:temperature}]}),
        })
        return {status: res.status, ...await res.json()}
    }
    const write = async (etag: string, temperature: number) => {
        const res = await d.call('/api/write', {
            method: 'POST', headers: { ...headers, 'content-type': 'application/octet-stream', 'x-if-match': etag },
            body: Buffer.from(encodeRisuSaveLegacy({...seedDb(), temperature})),
        })
        return res.status
    }
    try {
        await d.start()
        await d.login()
        await d.writeDb(seedDb())
        const before = await d.readDb()
        const first = await patch(before, 81)
        expect(first.status).toBe(200)
        expect(first.etag).toMatch(/^rev-/)
        expect(await patch(before, 82)).toMatchObject({ status:409, code:'HASH_MISMATCH', currentEtag:first.etag })
        const legacy = await d.call('/api/read', {headers})
        const bytes = Buffer.from(await legacy.arrayBuffer())
        expect(legacy.headers.get('x-db-etag')).toBe(createHash('md5').update(bytes).digest('hex'))
        expect((await decodeRisuSave(bytes)).temperature).toBe(81)
        const etag = legacy.headers.get('x-db-etag')!
        const revalidate = () => d.call('/api/read', {
            headers: { ...headers, 'x-risu-sync-epoch': '1', 'if-none-match': `"${etag}"` },
        })
        expect(legacy.headers.get('etag')).toBe(`W/"${etag}"`)
        const unchanged = await revalidate()
        expect(unchanged.status).toBe(304)
        expect(unchanged.headers.get('x-db-etag')).toBe(etag)
        expect(unchanged.headers.get('x-risu-sync-epoch')).toMatch(/^\d+$/)
        expect(unchanged.headers.get('cache-control')).toBe('private, no-store')
        expect((await unchanged.arrayBuffer()).byteLength).toBe(0)
        expect(await write(first.etag, 82)).toBe(200)
        const changed = await revalidate()
        expect(changed.status).toBe(200)
        expect(changed.headers.get('x-db-etag')).not.toBe(etag)
        expect((await decodeRisuSave(Buffer.from(await changed.arrayBuffer()))).temperature).toBe(82)
        expect(await write(first.etag, 72)).toBe(409)
        const second = await patch(await d.readDb(), 83)
        const third = await patch(await d.readDb(), 84)
        expect(second.etag).not.toBe(third.etag)
        expect(await write(second.etag, 73)).toBe(409)
        expect((await d.readDb()).temperature).toBe(84)
        await d.stop()
        await d.start()
        await d.login()
        expect(await write(third.etag, 74)).toBe(409)
        const restored = await d.readDb()
        expect(restored.temperature).toBe(84)
        const old = await patch(restored, 85, false)
        expect(old.etag).toMatch(/^[0-9a-f]{32}$/)
        expect(await write(old.etag, 86)).toBe(200)
    } finally {
        await d.stop()
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
}, 120_000)

it.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('rust2'))('transfers only changed message blocks both ways and checks the complete chat', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'risupost-blocks-'))
    const discovery = await freePort()
    const home = new Device('home', mkdtempSync(path.join(root,'home-')), await freePort(), discovery)
    const phone = new Device('phone', mkdtempSync(path.join(root,'phone-')), await freePort(), discovery)
    // Count compressed payload bytes on the wire. This relay has no upstream
    // selection, persistence, external listener or access to an app profile.
    const proxyPort = await freePort()
    const packets: {path:string,up:number,down:number,gzip:boolean}[] = []
    const proxy = createServer((req,res) => {
        const packet = {path:req.url!, up:0, down:0, gzip:req.headers['content-encoding']==='gzip'}
        packets.push(packet)
        const target = request({hostname:'127.0.0.1',port:home.port,path:req.url,method:req.method,headers:req.headers}, reply => {
            res.writeHead(reply.statusCode!, reply.headers)
            reply.on('data', chunk => {packet.down += chunk.length})
            reply.pipe(res)
        })
        req.on('data', chunk => {packet.up += chunk.length})
        req.on('error', () => target.destroy())
        res.on('close', () => target.destroy())
        target.on('error', () => res.destroy())
        req.pipe(target)
    })
    const pulls = () => packets.filter(r => r.path === '/api/sync/entities').reduce((n,r)=>n+r.down,0)
    const turn = (i:number) => ({
        role: i%2 === 0 ? 'char' : 'user', chatId:'long-'+i, time:1700000000000+i,
        data:'회상 단서 🌙 '+i+' '+Array.from({length:7},(_,j)=>sha256('long:'+i+':'+j)).join(' '),
    })
    try {
        await new Promise<void>((resolve,reject)=>proxy.once('error',reject).listen(proxyPort,'127.0.0.1',resolve))
        await Promise.all([home.start(),phone.start()])
        await Promise.all([home.login(),phone.login()])
        const db = seedDb()
        db.characters[0].chats[0].message = Array.from({length:2048},(_,i)=>turn(i))
        await home.writeDb(db)
        const pair = await phone.json('/api/sync/peers', {url:'http://127.0.0.1:'+proxyPort, password:PASSWORD,firstSync:'adopt-remote'})
        expect(pair.status).toBe(200)
        const first = pulls()
        expect(first).toBeGreaterThan(400_000)
        expect((await phone.readChat('alice','a1')).message).toEqual(db.characters[0].chats[0].message)
        const a = await home.readChat('alice','a1')
        a.message[107].data = '중간에 수정'
        a.message.push(turn(2048))
        a.postMemory = {cards:[], budget:400}
        await home.writeChat('alice','a1',a)
        packets.length = 0
        expect((await phone.run()).diverged).toBe(0)
        const pull = pulls()
        expect(pull).toBeGreaterThan(0)
        expect(pull).toBeLessThan(first/8)
        const b = await phone.readChat('alice','a1')
        expect(b).toEqual(a)
        b.message[1302].data = '반대쪽에서도 수정'
        b.message.push(...Array.from({length:77},(_,i)=>turn(i+2049)))
        b.postMemory.budget = 500
        await phone.writeChat('alice','a1',b)
        packets.length = 0
        expect((await phone.run()).diverged).toBe(0)
        const push = packets.find(r => r.path === '/api/sync/apply-blocks')
        expect(push?.gzip).toBe(true)
        expect(push!.up).toBeLessThan(first/8)
        expect(await home.readChat('alice','a1')).toEqual(b)
        const activity = (await home.json('/api/sync/activity')).body
        expect(activity.batches).toContainEqual(expect.objectContaining({
            direction: 'receive', state: 'applied', items: expect.arrayContaining([
                expect.objectContaining({ kind: 'chat', name: b.name, messages: b.message.length }),
            ]),
        }))
        expect(JSON.stringify(activity)).not.toContain('반대쪽에서도 수정')
        console.log('Chat entity bytes after transport compression', {first, pull, push:push!.up})
        b.message.splice(1723)
        await phone.writeChat('alice','a1',b)
        expect((await phone.run()).diverged).toBe(0)
        expect((await home.readChat('alice','a1')).message).toEqual(b.message)
    } finally {
        proxy.close()
        proxy.closeAllConnections()
        await Promise.all([home.stop(),phone.stop()])
        rmSync(root, {recursive:true,force:true,maxRetries:5,retryDelay:200})
    }
}, 120_000)

type InterceptAction = (() => Promise<void>) | 'disconnect' | 'cut-link' | 'gateway' | { during: () => Promise<void> }
type InterceptNext = (url: string, action: InterceptAction) => void
type TestLink = {
    intercept: InterceptNext
    pairBack: () => Promise<void>
    observe: (observer: FileObserver) => void
    policyChecks: () => number
    reconnect: () => void
    linkDown: () => boolean
    cut: (to?: Device) => void
    failedProbes: () => number
}

// Delay one peer response during a competing edit, or lose it after the
// server has already handled the request and may have committed the write.
async function withSyncInterception(test: (home: Device, phone: Device, intercept: InterceptNext, policyChecks: () => number, reconnect: () => void, linkDown: () => boolean) => Promise<void>) {
    await withRoutedPair({}, async (home, phone, link) => {
        await phone.run()
        expect(link.policyChecks()).toBe(0)
        await test(home, phone, link.intercept, link.policyChecks, link.reconnect, link.linkDown)
    })
}

async function withRoutedPair(options: { reciprocal?: boolean | 'deferred', intervalMs?: number, legacyFiles?: boolean, crashTest?: boolean },
    test: (home: Device, phone: Device, link: TestLink) => Promise<void>) {
    const root = mkdtempSync(path.join(tmpdir(), 'risupost-policy-'))
    const discovery = await freePort()
    const env: Record<string, string> = options.intervalMs ? {
        POCKETRISU_SYNC_INTERVAL_MS: String(options.intervalMs),
        POCKETRISU_SYNC_RELOCATE_INTERVAL_MS: '60000',
    } : {}
    const home = new Device('home', mkdtempSync(path.join(root, 'home-')), await freePort(), discovery, env)
    const phone = new Device('phone', mkdtempSync(path.join(root, 'phone-')), await freePort(), discovery, env)
    const port = await freePort()
    let pending: { url: string, action: InterceptAction } | undefined
    let observer: FileObserver | undefined
    let policyChecks = 0
    let failedProbes = 0
    let failed: unknown
    let disconnected: false | 'disconnect' | 'cut-link' = false
    let blocked: Device | undefined
    const cut = (to?: Device) => {
        disconnected = 'cut-link'
        blocked = to
        if (!to || to === home) proxy.closeAllConnections()
        if (!to || to === phone) reverse?.closeAllConnections()
    }
    const route = (to: Device) => createServer((req, res) => {
        const unavailable = () => {
            if (disconnected === 'cut-link') return res.destroy()
            res.writeHead(502, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ error: 'Lost response' }))
        }
        // A watch can start a pass before the manual request. Keep the link
        // down across both passes until the caller observes the interruption.
        if (disconnected && (!blocked || blocked === to)) {
            if (req.url === '/api/sync/hello' || req.url?.startsWith('/api/sync/version')) failedProbes++
            req.resume()
            return unavailable()
        }
        if (pending?.action === 'gateway' && pending.url === req.url) {
            pending = undefined
            req.resume()
            return unavailable()
        }
        if (req.url === '/api/sync/version?automatic=1') policyChecks++
        if (options.legacyFiles) delete req.headers['x-risu-blob-segments']
        if (observer && (req.url === '/api/sync/blobs/read' || req.url === '/api/sync/blobs/write' ||
            (observer.versions && req.url === '/api/sync/version'))) {
            void observeFileRequest(observer, to, req, res).catch(error => { failed ??= error; res.destroy() })
            return
        }
        // A segmented file starts with small head/status messages on the
        // very same URL. Throttle the actual bytes, not that handshake.
        const segment = req.headers['x-risu-blob-segment'] === '1'
        const slow = pending && req.url === pending.url && typeof pending.action === 'object' ? pending.action : null
        const slowWrite = slow && req.url?.endsWith('/write') && (!segment || Number(req.headers['content-length']) > 128 * 1024)
        if (slowWrite) pending = undefined
        const target = request({ hostname: '127.0.0.1', port: to.port, path: req.url, method: req.method, headers: req.headers }, reply => {
            reply.on('error', () => res.destroy())
            if (slow && req.url?.endsWith('/read') && (!segment || Number(reply.headers['content-length']) > 128 * 1024)) {
                pending = undefined
                res.writeHead(reply.statusCode!, reply.headers)
                reply.once('data', chunk => {
                    reply.pause()
                    res.write(chunk)
                    void slow.during().catch(e => { failed = e }).finally(() => reply.pipe(res))
                })
                return
            }
            const forward = () => { res.writeHead(reply.statusCode!, reply.headers); reply.pipe(res) }
            if (slow && segment) return forward()
            if (pending && req.url === pending.url) {
                const { action } = pending
                pending = undefined
                if (action === 'gateway' || typeof action === 'object') return unavailable()
                if (action === 'disconnect' || action === 'cut-link') {
                    if (reply.statusCode !== 200) failed = new Error(`${req.url} returned ${reply.statusCode} before disconnect`)
                    disconnected = action
                    reply.resume()
                    if (action === 'cut-link') cut()
                    return unavailable()
                }
                void action().catch(e => { failed = e }).then(forward)
            } else forward()
        })
        req.on('error', () => target.destroy())
        res.on('close', () => target.destroy())
        target.on('error', () => res.destroy())
        if (slow && slowWrite) {
            req.once('data', chunk => {
                req.pause()
                target.write(chunk)
                void slow.during().catch(e => { failed = e }).finally(() => req.pipe(target))
            })
        } else req.pipe(target)
    })
    const proxy = route(home)
    const reverse = options.reciprocal ? route(phone) : null
    try {
        await new Promise<void>((ok, fail) => proxy.once('error', fail).listen(port, '127.0.0.1', ok))
        await Promise.all([home.start(options.crashTest), phone.start(options.crashTest)])
        await Promise.all([home.login(), phone.login()])
        await home.writeDb(seedDb())
        const pair = await phone.json('/api/sync/peers', { url: 'http://127.0.0.1:' + port, password: PASSWORD, firstSync: 'adopt-remote' })
        expect(pair.status).toBe(200)
        const pairBack = async () => {
            if (!reverse) throw new Error('Test needs a reverse route')
            const backPort = await freePort()
            await new Promise<void>((ok, fail) => reverse.once('error', fail).listen(backPort, '127.0.0.1', ok))
            const back = await home.json('/api/sync/peers', { url: 'http://127.0.0.1:' + backPort, password: PASSWORD, firstSync: 'merge-local' })
            expect(back.status).toBe(200)
            for (const d of [home, phone]) {
                const { peers, inbound } = (await d.json('/api/sync/status')).body
                expect(inbound.map((p: any) => p.id)).toEqual([peers[0].id])
            }
        }
        if (options.reciprocal === true) await pairBack()
        await test(home, phone, {
            pairBack,
            intercept: (url, action) => { pending = { url, action } },
            observe: hooks => { observer = hooks },
            policyChecks: () => policyChecks,
            reconnect: () => {
                expect(disconnected, `Expected to intercept ${pending?.url}`).toBeTruthy()
                disconnected = false
                blocked = undefined
            },
            linkDown: () => !!disconnected, cut, failedProbes: () => failedProbes,
        })
        if (failed) throw failed
        expect(pending).toBeUndefined()
    } catch (error) {
        throw failed ?? error
    } finally {
        proxy.close()
        proxy.closeAllConnections()
        reverse?.close()
        reverse?.closeAllConnections()
        await Promise.all([home.stop(), phone.stop()])
        rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
}

describe.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('rust2'))('automatic sync on ready screens', () => {
    const screens = ['home', 'sync', 'rest'] as const
    type Screen = typeof screens[number]
    const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
    let serial = 0
    async function ready(device: Device, screen: Screen, saved = false) {
        const result = await device.present(screen === 'rest' ? 'home' : screen, undefined,
            { serial: ++serial, flushed: true, resting: screen === 'rest', saved })
        expect(result.canSync, device.name + ' on ' + screen).toBe(true)
    }

    // Write to independent rooms on both devices. Each message names its own
    // asset so a files-only pass, duplicate chat or stale body can't pass.
    async function edit(sender: Device, label: string, payload?: Buffer<ArrayBuffer>) {
        const [cha, id] = sender.name === 'home' ? ['alice', 'a1'] : ['bob', 'b1']
        const chat = await sender.readChat(cha, id)
        const tag = sender.name + '-' + label
        const key = 'assets/' + tag + '.png'
        const bytes = payload ?? Buffer.from('payload for ' + tag)
        chat.message.push({ role: 'user', chatId: tag, data: key })
        await sender.writeKey(key, bytes)
        await sender.writeChat(cha, id, chat)
        return { cha, id, messages: chat.message, key, bytes }
    }
    type Edit = Awaited<ReturnType<typeof edit>>

    async function check(device: Device, expected: Edit) {
        const { cha, id, messages, key, bytes } = expected
        expect((await device.readChat(cha, id)).message, device.name + ' ' + key).toEqual(messages)
        expect((await device.readKey(key)).equals(bytes), device.name + ' ' + key).toBe(true)
        const db = await device.readDb()
        expect(db.characters.find((c: any) => c.chaId === cha).chats.map((c: any) => c.id)).toEqual([id])
    }

    // Only read local data until delivery. In particular, /status can trigger
    // an activation probe and /presence can wake the scheduler.
    async function delivered(device: Device, expected: Edit, ms = 8_000) {
        const end = Date.now() + ms
        while (Date.now() < end) {
            const chat = await device.readChat(expected.cha, expected.id)
            if (chat.message.at(-1)?.chatId === expected.messages.at(-1).chatId &&
                (await device.readKey(expected.key)).equals(expected.bytes)) return check(device, expected)
            await wait(100)
        }
        const { peers, offlineHalted, canSync } = (await device.json('/api/sync/status')).body
        const fileArrived = (await device.readKey(expected.key)).equals(expected.bytes)
        const state = peers.map((p: any) => p.state)
        throw new Error(`${device.name} missed ${expected.key} or its chat after ${ms}ms: ` +
            JSON.stringify({ canSync, offlineHalted, state, fileArrived }))
    }

    describe('resumable file protocol', () => {
        const MiB = 1024 * 1024
        const inspect = async (d: Device) => (await d.json('/api/sync/status')).body
        const idle = async (d: Device) => {
            const s = await inspect(d)
            return !s.syncing && !s.transferActive && !s.progress
        }

        it('protects a starting editor from a late saved heartbeat of the previous document in that tab', () =>
            withRoutedPair({ reciprocal: true }, async (home, phone, link) => {
                await expect.poll(async () => (await idle(home)) && (await idle(phone)), { timeout: 5000 }).toBe(true)
                const sid = 'screen-phone'
                const headers = { 'x-session-id': sid, 'x-risu-boot-id': 'next-page' }
                const report = async (page: string, screen: string, flushed: boolean) => {
                    const result = await phone.call('/api/sync/presence', {
                        method: 'POST',
                        headers: { ...headers, 'x-risu-boot-id': page, 'content-type': 'application/json' },
                        body: JSON.stringify({ screen, serial: ++serial, flushed }),
                    })
                    expect(result.status).toBe(200)
                    return result.json()
                }
                expect((await phone.call('/api/session', { method: 'POST', headers })).status).toBe(200)
                const view = await phone.call('/api/read', { headers: {
                    ...headers, 'file-path': hex('database/database.bin'), 'x-risu-sync-epoch': '1',
                } })
                expect(view.status).toBe(200)
                const initial = Number(view.headers.get('x-risu-sync-epoch'))
                const late = await report('previous-page', 'hidden', true)
                expect(late).toMatchObject({ canSync: false, dataEpoch: initial })
                const responses: boolean[] = []
                link.observe({
                    versions: true,
                    async after({ to, route }, reply) {
                        if (route === 'version' && to === 'phone') responses.push(reply.canSync)
                    },
                })
                const incoming = await edit(home, 'while-loading')
                await ready(home, 'sync', true)
                await expect.poll(() => responses.length, { timeout: 6000 }).toBeGreaterThan(0)
                expect(responses.every(ready => !ready)).toBe(true)
                // Finish decoding the original snapshot and immediately type.
                expect((await decodeRisuSave(Buffer.from(await view.arrayBuffer()))).characters.length).toBeGreaterThan(0)
                expect(await report('next-page', 'other', false)).toMatchObject({ canSync: false, dataEpoch: initial })
                const local = await phone.readChat('bob', 'b1')
                local.message.push({ role: 'user', data: 'typed at startup', chatId: 'startup' })
                const posted = await phone.call('/api/chat-content/bob/0', {
                    method: 'POST', headers: { ...headers, 'x-chat-id': 'b1', 'content-type': 'application/json', 'x-user-active': '1' },
                    body: JSON.stringify(local),
                })
                expect(posted.status).toBe(200)
                expect(await report('next-page', 'home', true)).toMatchObject({ canSync: true })
                await delivered(phone, incoming)
                await expect.poll(async () => (await home.readChat('bob', 'b1')).message, { timeout: 8000 }).toEqual(local.message)
                expect((await phone.readChat('bob', 'b1')).message).toEqual(local.message)
            }), 30_000)

        it('only leaves home for a matching view and never accepts a delayed editor reservation', () =>
            withRoutedPair({ reciprocal: true }, async (home, phone) => {
                const before = (await inspect(phone)).dataEpoch
                const openEditor = async (editEpoch: number, seq = ++serial) => {
                    const r = await phone.call('/api/sync/presence', {
                        method: 'POST', headers: { 'content-type': 'application/json', 'x-session-id': 'screen-phone' },
                        body: JSON.stringify({ screen: 'other', serial: seq, flushed: false, editEpoch }),
                    })
                    expect(r.status).toBe(200)
                    return r.json()
                }
                const change = await edit(home, 'while-clicking')
                await ready(home, 'home', true)
                await delivered(phone, change)
                const after = (await inspect(phone)).dataEpoch
                expect(after).toBeGreaterThan(before)
                expect(await openEditor(before)).toMatchObject({ dataEpoch: after, editReady: false })
                expect((await inspect(phone)).canSync).toBe(true)
                const older = ++serial
                await ready(phone, 'home')
                expect(await openEditor(after, older)).toMatchObject({ editReady: false })
                expect((await inspect(phone)).canSync).toBe(true)
                expect(await openEditor(after)).toMatchObject({ editReady: true, dataEpoch: after })
                expect((await inspect(phone)).canSync).toBe(false)
                // A heartbeat already in flight before the click cannot
                // allow a commit on top of this editor.
                expect((await phone.present('home', undefined, { serial: older, flushed: true })).canSync).toBe(false)
                await ready(phone, 'rest')
            }), 20_000)

        it('persists a completed save before acknowledging readiness even if no file listing can run', () =>
            withRoutedPair({ reciprocal: true, crashTest: true }, async (home, phone, link) => {
                link.cut()
                const [a, b] = await Promise.all([edit(home, 'offline'), edit(phone, 'offline')])
                await Promise.all([ready(home, 'rest', true), ready(phone, 'sync', true)])
                // The checkpoint is the last request before both processes die.
                // Neither a debounced write nor a subsequent peer can rescue it.
                await Promise.all([home.crash(), phone.crash()])
                await Promise.all([home.start(), phone.start()])
                await Promise.all([home.login(), phone.login()])
                await Promise.all([check(home, a), check(phone, b)])
                link.reconnect()
                await Promise.all([delivered(phone, a, 20_000), delivered(home, b, 20_000)])
            }), 45_000)

        it('sends each file exactly once when both devices notice simultaneous saves', () =>
            withRoutedPair({ reciprocal: true }, async (home, phone, link) => {
                await expect.poll(async () => (await idle(home)) && (await idle(phone)), { timeout: 5000 }).toBe(true)
                const gate = () => {
                    let release!: () => void
                    const open = new Promise<void>(resolve => { release = resolve })
                    return { open, release }
                }
                // Cross both probes before forwarding either request. Hold the
                // replies too, so neither side can start a transfer early.
                const requests = new Set<string>()
                const offers = new Map<string, boolean>()
                const probes = gate(), answers = gate()
                const wire: { to: string, route: string, key: string, bytes: Uint8Array }[] = []
                const record = (to: string, route: string, assets: Record<string, Uint8Array>) => {
                    for (const [key, bytes] of Object.entries(assets)) wire.push({ to, route, key, bytes })
                }
                link.observe({
                    versions: true,
                    async before({ to, route, body }) {
                        // Count uploads even if the receiver rejects a duplicate.
                        if (route === 'write') record(to, route, body.assets)
                        if (route !== 'version') return
                        requests.add(to)
                        await probes.open
                    },
                    async after({ to, route }, reply) {
                        if (route === 'version') {
                            if (!offers.has(to)) offers.set(to, reply.peerPass === true)
                            await answers.open
                        }
                        if (route === 'read') record(to, route, reply.assets)
                    },
                })
                let left: Edit, right: Edit
                try {
                    [left, right] = await Promise.all([
                        edit(home, 'crossed', Buffer.alloc(MiB + 103, 0xa1)),
                        edit(phone, 'crossed', Buffer.alloc(MiB + 207, 0xb2)),
                    ])
                    await Promise.all([ready(home, 'rest', true), ready(phone, 'sync', true)])
                    await expect.poll(() => requests.size, { timeout: 5000, interval: 20 }).toBe(2)
                    probes.release()
                    await expect.poll(() => offers.size, { timeout: 3000, interval: 20 }).toBe(2)
                    expect([...offers.values()].sort()).toEqual([false, true])
                } finally {
                    probes.release()
                    answers.release()
                }
                await Promise.all([delivered(phone, left), delivered(home, right)])
                await expect.poll(async () => (await idle(home)) && (await idle(phone)), { timeout: 5000 }).toBe(true)
                expect(wire.map(x => x.key).sort()).toEqual([left.key, right.key].sort())
                expect(wire.map(x => x.route).sort()).toEqual(['read', 'write'])
                for (const { to, key, bytes } of wire) {
                    expect(offers.get(to)).toBe(false)
                    expect((key === left.key ? left : right).bytes.equals(bytes)).toBe(true)
                }
            }), 30_000)

        for (const mode of ['manual', 'initial'] as const) {
            it('reserves the ' + mode + ' exchange while the other device saves automatically', () =>
                withRoutedPair({ reciprocal: mode === 'initial' ? 'deferred' : true }, async (home, phone, link) => {
                    await expect.poll(async () => (await idle(home)) && (await idle(phone)), { timeout: 5000 }).toBe(true)
                    // Hold the owner's first version request. The other device
                    // should see its reservation before any bytes are sent.
                    let release!: () => void
                    const gate = new Promise<void>(resolve => { release = resolve })
                    let started = false
                    // A watch from the first pairing can probe before the reverse
                    // pairing owns the turn. Match replies by request, since an
                    // earlier probe may finish after the owner's call arrives.
                    const reservedProbes = new WeakSet<object>()
                    const offers: boolean[] = []
                    const sent: string[] = []
                    link.observe({
                        versions: true,
                        async before(frame) {
                            const { to, route, body } = frame
                            if (started && route === 'version' && to === 'home') reservedProbes.add(frame)
                            if (route === 'version' && to === 'phone') {
                                started = true
                                await gate
                            }
                            if (route === 'write') sent.push(...Object.keys(body.assets))
                        },
                        async after(frame, reply) {
                            if (reservedProbes.has(frame)) offers.push(reply.peerPass === true)
                            if (frame.route === 'read') sent.push(...Object.keys(reply.assets))
                        },
                    })
                    const owner = mode === 'initial' ? link.pairBack() : home.run()
                    let change: Edit
                    try {
                        await expect.poll(() => started, { timeout: 4000, interval: 20 }).toBe(true)
                        change = await edit(phone, mode, Buffer.alloc(MiB + 18, 0xa3))
                        await ready(phone, 'rest', true)
                        await expect.poll(() => offers.length, { timeout: 5000, interval: 20 }).toBeGreaterThan(0)
                        expect(offers[0]).toBe(true)
                    } finally {
                        release()
                        await owner
                    }
                    if (mode === 'initial') {
                        // The reverse pairing explicitly chose merge-local.
                        // Keep its original and the phone's edit in ONE shared
                        // conflict copy, on both sides, even after a recheck.
                        await phone.run()
                        let copyId: string | undefined
                        for (const side of [home, phone]) {
                            const slots = (await side.readDb()).characters.find((c: any) => c.chaId === change.cha).chats
                            expect(slots).toHaveLength(2)
                            expect(slots[0].id).toBe(change.id)
                            expect(slots[1].id).not.toBe(change.id)
                            copyId ??= slots[1].id
                            expect(slots[1].id).toBe(copyId)
                            expect((await side.readChat(change.cha, change.id)).message).toEqual([])
                            expect((await side.readChat(change.cha, slots[1].id)).message).toEqual(change.messages)
                            expect((await side.readKey(change.key)).equals(change.bytes)).toBe(true)
                        }
                    } else {
                        await delivered(home, change)
                    }
                    await expect.poll(async () => (await idle(home)) && (await idle(phone)), { timeout: 5000 }).toBe(true)
                    expect(sent.filter(key => key === change.key)).toEqual([change.key])
                }), 30_000)
        }

        for (const route of ['write', 'read'] as const) {
            it('resumes an automatic ' + route + ' after both servers crash and preserves the acknowledged chat', () =>
                withRoutedPair({ crashTest: true }, async (home, phone, link) => {
                    const [sender, receiver] = route === 'write' ? [phone, home] : [home, phone]
                    const file = Buffer.alloc(9 * MiB + 317, 0x63)
                    // Make every segment distinct, including the short tail.
                    for (let i = 0; i < file.length - 4; i += 65536) file.writeUInt32LE(i, i)
                    const key = 'assets/' + sender.name + '-restart-' + route + '.png'
                    const states: string[] = []
                    const offsets: number[] = []
                    let rejected = 0, received = 0, commits = 0, restartAt = 0
                    link.observe({
                        before({ body, route: op }) {
                            expect(op).toBe(route)
                            expect(body.segment?.name).toBe(key)
                            const seg = body.segment
                            if (seg.op !== 'chunk') return
                            // Force one resize, then interrupt at the next request.
                            // Both sender and receiver have acknowledged the prefix.
                            if (!rejected) {
                                rejected = seg.data?.length ?? seg.length
                                return 413
                            }
                            if (!restartAt && seg.offset > 0) {
                                restartAt = seg.offset
                                link.cut()
                                return 'cut'
                            }
                        },
                        async during({ state, body }) {
                            const seg = body.segment
                            expect(seg.op).toBe(state === 'verifying' ? 'commit' : 'chunk')
                            for (const [device, direction] of [[sender, 'send'], [receiver, 'receive']] as const) {
                                // The peer has to authenticate the request before publishing its meter.
                                const p = async () => (await inspect(device)).progress
                                await expect.poll(async () => (await p())?.segmentState,
                                    { timeout: 3000, interval: 25, message: device.name + ' ' + state }).toBe(state)
                                const progress = await p()
                                expect(progress).toMatchObject({
                                    phase: 'files', segmented: true, direction, segmentState: state, unit: 'bytes',
                                    total: file.length, files: { done: 0, total: 1 },
                                })
                                expect(progress.done).toBeLessThan(file.length)
                                if (state === 'verifying') expect(progress.done).toBeGreaterThanOrEqual(restartAt)
                                else expect(progress.done).toBe(seg.offset)
                                expect(JSON.stringify(progress)).not.toContain(key)
                            }
                            if (state === 'verifying') expect((await receiver.readKey(key)).length).toBe(0)
                            states.push(state!)
                        },
                        after({ body }, reply) {
                            const seg = body.segment
                            if (seg.op === 'commit') {
                                expect(reply).toMatchObject({ committed: true, written: 1, offset: file.length })
                                commits++
                            }
                            if (seg.op !== 'chunk') return
                            const data: Uint8Array = route === 'write' ? seg.data : reply.data
                            expect(seg.offset).toBe(received)
                            expect(file.subarray(received, received + data.length).equals(data)).toBe(true)
                            if (!received) expect(data.length).toBeLessThan(rejected)
                            offsets.push(seg.offset)
                            received += data.length
                            expect(reply.offset).toBe(route === 'write' ? received : seg.offset)
                        },
                    })
                    const saved = await edit(sender, 'restart-' + route, file)
                    await ready(sender, 'sync', true)
                    await expect.poll(link.linkDown, { timeout: 10_000, interval: 10 }).toBe(true)
                    // No database read, manual flush or graceful stop on the
                    // source between the acknowledged chat POST and power loss.
                    await Promise.all([home.crash(), phone.crash()])
                    expect(restartAt).toBeGreaterThan(0)
                    expect(received).toBe(restartAt)
                    await Promise.all([home.start(), phone.start()])
                    await Promise.all([home.login(), phone.login()])
                    // While disconnected, neither device can mask data loss by
                    // restoring the other's file or last message over the wire.
                    await check(sender, saved)
                    expect((await receiver.readKey(key)).length).toBe(0)
                    expect((await receiver.readChat(saved.cha, saved.id)).message).toEqual(saved.messages.slice(0, -1))
                    link.reconnect()
                    // No run, status poll or second save may kick recovery.
                    await delivered(receiver, saved, 20_000)
                    await check(sender, saved)
                    expect(offsets.slice(0, 2)).toEqual([0, restartAt])
                    expect(received).toBe(file.length)
                    expect(states).toEqual(route === 'write' ? ['retrying', 'resuming', 'verifying'] : ['retrying', 'resuming'])
                    expect(commits).toBe(route === 'write' ? 1 : 0)
                    await expect.poll(async () => (await idle(home)) && (await idle(phone)), { timeout: 5000 }).toBe(true)
                }), 60_000)
        }
    })

    it('merges two simultaneous saves in all nine home, settings and rest combinations and persists both directions', () =>
        withRoutedPair({ reciprocal: true }, async (home, phone, link) => {
            const changes: Edit[] = []
            for (const a of screens) for (const b of screens) {
                const label = a + '-' + b
                await Promise.all([ready(home, a), ready(phone, b)])
                const [left, right] = await Promise.all([edit(home, label), edit(phone, label)])
                if (changes.length) {
                    expect(left.messages.slice(0, -1)).toEqual(changes.at(-2)!.messages)
                    expect(right.messages.slice(0, -1)).toEqual(changes.at(-1)!.messages)
                }
                changes.push(left, right)
                // A completed save is the only signal, without leaving either screen.
                await Promise.all([ready(home, a, true), ready(phone, b, true)])
                await Promise.all([delivered(phone, left), delivered(home, right)])
            }
            // Neither device can repair the other's disk after restart.
            link.cut()
            for (const d of [home, phone]) {
                await d.stop()
                await d.start()
                d.screen = null
                await d.login()
                for (const saved of changes.slice(-2)) await check(d, saved)
                for (const { key, bytes } of changes) expect(await d.readKey(key), d.name + ' ' + key).toEqual(bytes)
            }
        }), 90_000)

    it('exchanges both ways when only one of the two registered devices can initiate connections', () =>
        withRoutedPair({ reciprocal: true }, async (home, phone, link) => {
            // Only one device can dial; the other can still respond to a
            // request. Reverse the restriction on the very same pair.
            for (const blocked of [home, phone]) {
                link.cut(blocked)
                const label = 'blocked-' + blocked.name
                const [left, right] = await Promise.all([edit(home, label), edit(phone, label)])
                await Promise.all([ready(home, 'sync', true), ready(phone, 'rest', true)])
                await Promise.all([delivered(phone, left), delivered(home, right)])
                link.reconnect()
            }
        }), 30_000)

    it('recovers after the fourth retry on both links with no later save, status, manual sync or resume', () =>
        withRoutedPair({ reciprocal: true, intervalMs: 2500 }, async (home, phone, link) => {
            link.cut()
            const [left, right] = await Promise.all([edit(home, 'offline'), edit(phone, 'offline')])
            await Promise.all([ready(home, 'home', true), ready(phone, 'sync', true)])
            // Exhaust all quick retries (~10 s) plus three missed periodic
            // passes. A pair that halts on both sides has no inbound rescuer.
            await wait(21_000)
            expect(link.failedProbes()).toBeGreaterThanOrEqual(4)
            expect(link.failedProbes()).toBeLessThan(120)
            expect((await phone.readKey(left.key)).equals(left.bytes)).toBe(false)
            expect((await home.readKey(right.key)).equals(right.bytes)).toBe(false)
            link.reconnect()
            await Promise.all([delivered(phone, left, 23_000), delivered(home, right, 23_000)])
            for (const d of [home, phone]) {
                expect((await d.json('/api/sync/status')).body.offlineHalted).toBe(false)
            }
        }), 65_000)

    it('rediscovers the only inbound peer after starting offline without an established watch', () =>
        withRoutedPair({ intervalMs: 2500 }, async (home, phone, link) => {
            await phone.stop()
            link.cut()
            const saved = await edit(home, 'while-phone-off')
            await ready(home, 'rest', true)
            await phone.start()
            await phone.login()
            await ready(phone, 'rest')
            await wait(9_000)
            expect(link.failedProbes()).toBeGreaterThan(0)
            expect((await phone.readKey(saved.key)).equals(saved.bytes)).toBe(false)
            link.reconnect()
            await delivered(phone, saved, 23_000)
        }), 55_000)

    it('resumes the accompanying chat when the file reply is lost during a push or pull', () =>
        withRoutedPair({}, async (home, phone, link) => {
            for (const [sender, receiver, route] of [[phone, home, 'write'], [home, phone, 'read']] as const) {
                link.intercept('/api/sync/blobs/' + route, 'cut-link')
                const saved = await edit(sender, 'lost-' + route)
                await ready(sender, 'home', true)
                const deadline = Date.now() + 6_000
                while (!link.linkDown() && Date.now() < deadline) await wait(50)
                expect(link.linkDown(), route).toBe(true)
                const late = await edit(sender, 'after-' + route)
                await ready(sender, 'home', true)
                expect((await receiver.readChat(saved.cha, saved.id)).message).toHaveLength(saved.messages.length - 1)
                link.reconnect()
                await delivered(receiver, late)
                await check(sender, late)
                expect(await receiver.readKey(saved.key)).toEqual(saved.bytes)
            }
        }), 45_000)
})

describe.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('phone=rust2'))('edits during automatic sync', () => {
    it.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('home=rust2'))(
        'shows actual HTTP body progress on both sides of a throttled upload and download', () =>
            withRoutedPair({ legacyFiles: true }, async (home, phone, { intercept }) => {
                await phone.run()
                for (const pull of [false, true]) {
                    const [sender, receiver] = pull ? [home, phone] : [phone, home]
                    const key = 'assets/large-' + sender.name + '.webp'
                    const bytes = Buffer.alloc(12 * 1024 * 1024, pull ? 43 : 87)
                    let inspected = false
                    intercept('/api/sync/blobs/' + (pull ? 'read' : 'write'), { during: async () => {
                        const deadline = Date.now() + 4_000
                        while (Date.now() < deadline) {
                            const [sent, received] = await Promise.all([sender, receiver].map(async d => (await d.json('/api/sync/status')).body))
                            if (sent.progress?.batch?.done && received.progress?.batch?.done) {
                                expect(sent.progress).toMatchObject({ phase: 'files', direction: 'send', total: bytes.length })
                                expect(received.progress).toMatchObject({ phase: 'files', direction: 'receive', total: bytes.length })
                                expect(received.progress.batch.done).toBeLessThan(received.progress.batch.total)
                                expect(received.progress.batch.total).toBeGreaterThanOrEqual(bytes.length)
                                for (const state of [sent, received]) {
                                    expect(JSON.stringify(state.progress)).not.toContain('large-')
                                    expect(state.progress.batch.done).toBeLessThanOrEqual(state.progress.batch.total)
                                }
                                inspected = true
                                break
                            }
                            await new Promise(resolve => setTimeout(resolve, 50))
                        }
                    } })
                    await sender.writeKey(key, bytes)
                    await phone.run()
                    expect(inspected, sender.name + ' to ' + receiver.name).toBe(true)
                    expect((await receiver.readKey(key)).equals(bytes)).toBe(true)
                    expect((await home.json('/api/sync/status')).body.progress).toBeFalsy()
                }
            }), 60_000)

    it.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('rust2'))(
        'distinguishes one segment from the whole file on throttled uploads and downloads', () =>
            withRoutedPair({}, async (home, phone, { intercept }) => {
                for (const pull of [false, true]) {
                    const [sender, receiver] = pull ? [home, phone] : [phone, home]
                    const key = 'assets/segmented-' + sender.name + '.webp'
                    const bytes = Buffer.alloc(12 * 1024 * 1024 + 369, pull ? 43 : 87)
                    let inspected = false
                    intercept('/api/sync/blobs/' + (pull ? 'read' : 'write'), { during: async () => {
                        const deadline = Date.now() + 4_000
                        while (Date.now() < deadline) {
                            const { progress } = (await receiver.json('/api/sync/status')).body
                            if (progress?.batch?.done) {
                                expect(progress).toMatchObject({ phase: 'files', direction: 'receive', total: bytes.length })
                                expect(progress.batch.done).toBeLessThan(progress.batch.total)
                                expect(progress.batch.total).toBeLessThan(bytes.length)
                                expect(progress.done).toBeLessThan(bytes.length)
                                expect(JSON.stringify(progress)).not.toContain(key)
                                inspected = true
                                break
                            }
                            await new Promise(resolve => setTimeout(resolve, 30))
                        }
                    } })
                    await sender.writeKey(key, bytes)
                    await phone.run()
                    expect(inspected, sender.name + ' to ' + receiver.name).toBe(true)
                    expect((await receiver.readKey(key)).equals(bytes)).toBe(true)
                    expect((await receiver.json('/api/sync/status')).body.progress).toBeFalsy()
                }
            }), 60_000)

    it.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('home=rust2'))(
        'syncs in both directions while a resting tab stays passive and rejects delayed pre-rest heartbeats', () =>
            withSyncInterception(async (home, phone) => {
                for (const [sender, receiver, n] of [[phone, home, 0], [home, phone, 30]] as const) {
                    const id = 'screen-' + receiver.name
                    await receiver.present('other', id, { serial: n + 11 })
                    const released = await receiver.call('/api/session/release', {
                        method: 'POST', headers: { 'x-session-id': id, 'x-risu-rest-serial': String(n + 13) },
                    })
                    expect(released.ok).toBe(true)
                    const late = await receiver.present('other', id, { serial: n + 12 })
                    expect(late.canSync).toBe(true)
                    const passive = () => receiver.call('/api/sync/status', { headers: {
                        'x-session-id': id, 'x-risu-resting': '1', 'x-activation-screen': 'must-not-adopt',
                    } }).then(r => r.json())
                    const before = await passive()
                    expect(before.canSync).toBe(true)
                    expect((await receiver.json('/api/sync/status')).body.otherScreens).toBe(0)
                    const room = await sender.readChat('alice', 'a1')
                    room.message.push({ role: 'user', data: 'while ' + receiver.name + ' rests' })
                    await sender.writeChat('alice', 'a1', room)
                    await sender.present('other', undefined, { serial: n + 20, flushed: true, saved: true, sendOnly: true })
                    const deadline = Date.now() + 8_000
                    while (Date.now() < deadline && (await receiver.readChat('alice', 'a1')).message.length !== room.message.length) {
                        await new Promise(resolve => setTimeout(resolve, 75))
                    }
                    expect((await receiver.readChat('alice', 'a1')).message).toEqual(room.message)
                    await phone.run()
                    const status = (await sender.json('/api/sync/status')).body
                    expect((status.peers[0] ?? status.inbound[0]).resting).toBe(true)
                    expect((await passive()).activeDevice).toEqual(before.activeDevice)
                    // A separate live editor still vetoes a write.
                    expect((await receiver.present('other', 'editing-tab', { serial: 1 })).canSync).toBe(false)
                    await receiver.present('hidden', 'editing-tab', { serial: 2, flushed: true })
                    await sender.present('home', undefined, { serial: n + 21, flushed: true })
                }
            }), 60_000)

    it.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('home=rust2'))(
        'recovers automatically when only the data request fails and the watch stays open in either direction', async () => {
            for (const pull of [true, false]) {
                await withSyncInterception(async (home, phone, intercept) => {
                    const [sender, receiver] = pull ? [home, phone] : [phone, home]
                    const room = await sender.readChat('alice', 'a1')
                    await sender.present('other', undefined, { serial: 1 })
                    await phone.run()
                    room.message.push({ role: 'user', data: 'an interrupted private message' })
                    intercept('/api/sync/' + (pull ? 'entities' : 'apply'), 'gateway')
                    await sender.writeChat('alice', 'a1', room)
                    await sender.present('other', undefined, { serial: 2, flushed: true, saved: true, sendOnly: true })
                    let observed = false
                    const deadline = Date.now() + 10_000
                    while (Date.now() < deadline) {
                        const state = (await phone.json('/api/sync/status')).body
                        const peer = state.peers[0]
                        if (peer.reconnecting && peer.stoppedAt) {
                            observed = true
                            expect(peer.stoppedAt.phase).toBe(pull ? 'transfer' : 'apply')
                            expect(peer.retryAttempt).toBeGreaterThan(0)
                            expect(JSON.stringify(state)).not.toContain('an interrupted private message')
                        }
                        if (observed && !state.syncing && !peer.reconnecting && !peer.stoppedAt &&
                            (await receiver.readChat('alice', 'a1')).message.length === room.message.length) break
                        await new Promise(resolve => setTimeout(resolve, 50))
                    }
                    expect(observed, pull ? 'pull retry' : 'push retry').toBe(true)
                    for (const device of [sender, receiver]) {
                        expect((await device.readChat('alice', 'a1')).message).toEqual(room.message)
                        const status = (await device.json('/api/sync/status')).body
                        expect(status.offlineHalted).toBe(false)
                        expect(status.peers[0]?.stoppedAt).toBeFalsy()
                        expect(status.latestTransfer.direction).toBe(device === sender ? 'send' : 'receive')
                        expect(JSON.stringify(status.latestTransfer)).not.toMatch(/private message|alice|items|name/)
                    }
                })
            }
        }, 45_000)

    it.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('home=rust2'))(
        'resumes a burst from an open chat after a dropped apply or acknowledgement without waiting for a periodic sync', async () => {
            for (const origin of ['home', 'phone']) {
                await withSyncInterception(async (home, phone, intercept, _checks, reconnect, linkDown) => {
                    const [sender, receiver] = origin === 'home' ? [home, phone] : [phone, home]
                    const room = await sender.readChat('alice', 'a1')
                    const waitFor = async (check: () => Promise<boolean> | boolean, label: string) => {
                        const deadline = Date.now() + 14_000
                        while (!await check()) {
                            if (Date.now() >= deadline) throw new Error(origin + ' timed out waiting for ' + label)
                            await new Promise(resolve => setTimeout(resolve, 80))
                        }
                    }
                    await sender.present('other', undefined, { serial: 1 })
                    await phone.run()
                    const before = (await sender.json('/api/sync/status')).body.dataEpoch
                    const append = async (serial: number) => {
                        room.message.push({ role: 'user', data: 'saved ' + serial })
                        await sender.writeChat('alice', 'a1', room)
                        const result = await sender.present('other', undefined, { serial, flushed: true, saved: true, sendOnly: true })
                        expect(result.canSync).toBe(false)
                    }
                    intercept('/api/sync/' + (origin === 'home' ? 'base/confirm' : 'apply'), 'cut-link')
                    await append(2)
                    await waitFor(linkDown, 'first write')
                    await waitFor(async () => (await phone.json('/api/sync/status')).body.peers[0].reconnecting === true, 'reconnection notice')
                    for (let serial = 3; serial <= 9; serial++) {
                        await append(serial)
                        await new Promise(resolve => setTimeout(resolve, 110))
                    }
                    expect((await receiver.readChat('alice', 'a1')).message).toEqual(room.message.slice(0, -7))
                    reconnect()
                    await waitFor(async () => (await receiver.readChat('alice', 'a1')).message.length === room.message.length, 'automatic recovery')
                    for (const d of [sender, receiver]) {
                        expect((await d.readChat('alice', 'a1')).message).toEqual(room.message)
                        expect((await d.readDb()).characters.find((c: any) => c.chaId === 'alice').chats).toHaveLength(1)
                    }
                    expect((await sender.json('/api/sync/status')).body.dataEpoch).toBe(before)
                    const status = (await phone.json('/api/sync/status')).body
                    expect(status.offlineHalted).toBe(false)
                    expect(status.peers[0].reconnecting).toBeFalsy()
                })
            }
        }, 75_000)

    it.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('home=rust2'))(
        'converges without duplicate messages or conflict copies after losing fetch, apply or base replies', () =>
            withSyncInterception(async (home, phone, intercept, _policyChecks, reconnect) => {
                const expected = (await home.readChat('alice', 'a1')).message.slice()
                for (const [sender, route] of [[phone, 'apply'], [home, 'entities'], [phone, 'base/confirm']] as const) {
                    const room = await sender.readChat('alice', 'a1')
                    const message = { role: 'user', data: 'reply lost at ' + route }
                    expected.push(message)
                    room.message.push(message)
                    await sender.writeChat('alice', 'a1', room)
                    intercept('/api/sync/' + route, 'disconnect')
                    const interrupted = await phone.json('/api/sync/run', {})
                    expect(interrupted.body.ok, route).toBe(false)
                    expect(Object.values(interrupted.body.failures)).toHaveLength(1)
                    reconnect()
                    expect(await phone.run()).toMatchObject({ conflictCount: 0, uncertain: 0 })
                    expectUnchangedPass(await phone.run())
                    for (const device of [home, phone]) {
                        expect((await device.readChat('alice', 'a1')).message).toEqual(expected)
                        const db = await device.readDb()
                        expect(db.characters.find((c: any) => c.chaId === 'alice').chats).toHaveLength(1)
                    }
                }
            }), 60_000)

    it('reports live direction, names and acknowledged writes without exposing content or plugin keys', () =>
        withSyncInterception(async (home, phone, intercept) => {
            const activity = async (device: Device) => {
                const response = await device.call('/api/sync/activity')
                expect(response.status).toBe(200)
                expect(response.headers.get('cache-control')).toContain('no-store')
                const body = await response.json()
                expect(JSON.stringify(body)).not.toMatch(/private message|private-key|secret-value|made on the server/)
                return body.batches
            }
            const noAuth = await fetch(phone.url + '/api/sync/activity')
            expect(noAuth.status).toBeGreaterThanOrEqual(400)
            const status = (await phone.json('/api/sync/status')).body
            const [peer] = status.peers
            // Names belong to the outline and messages to the lazy chat body.
            const db = await home.readDb()
            db.characters[0].chats[0].name = '새 대화'
            await home.writeDb(db)
            const chat = await home.readChat('alice', 'a1')
            chat.message.push({ role: 'user', data: 'private message' })
            intercept('/api/sync/entities', async () => {
                const live = (await phone.json('/api/sync/status')).body
                expect(live.transferActive).toBe(true)
                expect(live.transferRevision).toBeGreaterThan(status.transferRevision)
                expect(live).not.toHaveProperty('batches')
                expect(await activity(phone)).toContainEqual(expect.objectContaining({
                    direction: 'receive', state: 'fetching', peerId: peer.id,
                    items: expect.arrayContaining([expect.objectContaining({ kind: 'chat', cha: 'alice', chat: 'a1' })]),
                }))
            })
            await home.writeChat('alice', 'a1', chat)
            await phone.run()
            const incoming = await activity(phone)
            expect(incoming).toContainEqual(expect.objectContaining({
                direction: 'receive', state: 'applied',
                items: expect.arrayContaining([expect.objectContaining({ kind: 'chat', name: '새 대화', messages: 2 })]),
            }))
            expect(incoming.some((b: any) => b.state === 'fetching')).toBe(false)
            if (!process.env.RISUPOST_TEST_SERVER_MAP?.includes('home=rust2')) {
                expect(await activity(home)).toContainEqual(expect.objectContaining({ direction: 'send', state: 'provided' }))
            }
            await phone.writePlugin('private-key', 'secret-value')
            await phone.writeKey('assets/test.png', Buffer.from('12345'))
            await phone.run()
            const outgoing = await activity(phone)
            expect(outgoing).toContainEqual(expect.objectContaining({
                direction: 'send', state: 'applied', bytes: 5, written: 1,
                items: [expect.objectContaining({ kind: 'assets', name: 'test.png' })],
            }))
            expect(outgoing).toContainEqual(expect.objectContaining({
                direction: 'send', state: 'applied', items: expect.arrayContaining([expect.objectContaining({ kind: 'pluginData' })]),
            }))
            if (!process.env.RISUPOST_TEST_SERVER_MAP?.includes('home=rust2')) {
                expect(await activity(home)).toContainEqual(expect.objectContaining({ direction: 'receive', state: 'applied', written: 1 }))
            }
            await phone.removePlugin('private-key')
            await phone.run()
            expect(await home.readPlugin('private-key')).toBeNull()
            expect(await activity(phone)).toContainEqual(expect.objectContaining({
                direction: 'send', state: 'applied',
                groups: expect.arrayContaining([{ kind: 'pluginData', count: 1, remove: true }]),
            }))
            expect((await phone.json('/api/sync/status')).body.transferActive).toBe(false)
            await phone.json('/api/sync/peers/' + encodeURIComponent(peer.id), undefined, 'DELETE')
            expect(await activity(phone)).toEqual([])
        }), 60_000)

    it('cancels a read from a forgotten peer and honours a fresh first-sync choice when paired again', () =>
        withSyncInterception(async (home, phone, intercept) => {
            const [peer] = (await phone.json('/api/sync/status')).body.peers
            const db = await home.readDb()
            db.temperature = 63
            intercept('/api/sync/entities', async () => {
                const removed = await phone.json('/api/sync/peers/' + encodeURIComponent(peer.id), undefined, 'DELETE')
                expect(removed.status).toBe(200)
            })
            await home.writeDb(db)
            await phone.run()
            expect((await phone.json('/api/sync/status')).body.peers).toHaveLength(0)
            expect((await phone.readDb()).temperature).toBe(80)
            await phone.writePlugin('only-while-disconnected', 'local')
            const pair = await phone.json('/api/sync/peers', { url: home.url, password: PASSWORD, firstSync: 'adopt-remote' })
            expect(pair.status).toBe(200)
            await phone.run()
            expect((await phone.readDb()).temperature).toBe(63)
            for (const device of [home, phone]) expect(await device.readPlugin('only-while-disconnected')).toBeNull()
        }), 60_000)

    it('checks a second listing before settling files added in transit', () =>
        withSyncInterception(async (home, phone, intercept) => {
            const early = 'assets/first-transfer.png'
            const late = 'assets/added-in-transit.png'
            intercept('/api/sync/blobs/read', async () => {
                await home.writeKey(late, Buffer.from('created after the listing'))
            })
            await home.writeKey(early, Buffer.from('first file'))
            await phone.run()
            expect((await phone.readKey(early)).toString()).toBe('first file')
            expect((await phone.readKey(late)).toString()).toBe('created after the listing')
            expectUnchangedPass(await phone.run())
        }), 60_000)

    it('replans a same-size plugin edit between index and entity reads', () =>
        withSyncInterception(async (home, phone, intercept) => {
            await home.writePlugin('during-read', 'first')
            intercept('/api/sync/index', async () => {
                await home.writePlugin('during-read', 'final')
            })
            await phone.run()
            expect(await phone.readPlugin('during-read')).toBe('final')
            expectUnchangedPass(await phone.run())
        }), 60_000)

    it('asks before applying when the other device changes policy during the read', () =>
        withSyncInterception(async (home, phone, intercept, policyChecks) => {
            const db = await home.readDb()
            db.temperature = 68
            intercept('/api/sync/entities', async () => {
                const result = await home.json('/api/sync/settings', { mode: 'ask' })
                expect(result.status).toBe(200)
                expect(result.body.ask).toBe(true)
            })
            await home.writeDb(db)
            await phone.run()
            expect(policyChecks()).toBe(1)
            expect((await phone.readDb()).temperature).toBe(80)
            expect((await home.readDb()).temperature).toBe(68)
            expect((await phone.json('/api/sync/status')).body.questions[0]).toMatchObject({ role: 'outgoing', counts: {remote: 1} })
        }), 60_000)

    it('does not resurrect a plugin value deleted while another key is being synced', () =>
        withSyncInterception(async (home, phone, intercept) => {
            await home.writePlugin('settings', { theme: 'dark' })
            await phone.writePlugin('with:colon', 'from phone')
            await phone.run()
            expect(await phone.readPlugin('settings')).toEqual({ theme: 'dark' })
            expect(await home.readPlugin('with:colon')).toBe('from phone')
            intercept('/api/sync/version?automatic=1', async () => {
                await home.removePlugin('with:colon')
                expect(await home.readPlugin('with:colon')).toBeNull()
            })
            await phone.writePlugin('settings', { theme: 'light' })
            await phone.run()
            // Reconcile the concurrent edit, then check that another manual pass stays quiet.
            await phone.run()
            expectUnchangedPass(await phone.run())
            for (const device of [home, phone]) {
                expect(await device.readPlugin('settings')).toEqual({ theme: 'light' })
                expect(await device.readPlugin('with:colon')).toBeNull()
            }
        }), 60_000)
})

describe.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('rust2'))('handoff with a blocked watch', () => {
    for (const mode of ['rejected', 'buffered']) it('falls back from a ' + mode + ' long poll with unchanged data', async () => {
        const root = mkdtempSync(path.join(tmpdir(), 'risupost-watch-'))
        const discovery = await freePort()
        const home = new Device('home', mkdtempSync(path.join(root, 'home-')), await freePort(), discovery)
        const phone = new Device('phone', mkdtempSync(path.join(root, 'phone-')), await freePort(), discovery,
            { POCKETRISU_SYNC_QUESTION_POLL_MS: '300' })
        const port = await freePort()
        let watches = 0
        let polls = 0
        const replyKeys: string[][] = []
        const proxy = createServer((req, res) => {
            if (req.url?.startsWith('/api/sync/watch/')) {
                watches++
                if (mode === 'rejected') res.writeHead(404).end()
                return // buffered connections receive neither headers nor body
            }
            const target = request({ hostname: '127.0.0.1', port: home.port, path: req.url, method: req.method,
                headers: req.headers }, reply => {
                if (req.url === '/api/sync/version?revision=1') {
                    polls++
                    const bytes: Buffer[] = []
                    reply.on('data', chunk => bytes.push(chunk))
                    reply.on('end', () => {
                        try { replyKeys.push(Object.keys(JSON.parse(Buffer.concat(bytes).toString())).sort()) }
                        catch { replyKeys.push(['invalid']) }
                    })
                }
                res.writeHead(reply.statusCode!, reply.headers)
                reply.pipe(res)
            })
            req.on('error', () => target.destroy())
            res.on('close', () => target.destroy())
            target.on('error', () => res.destroy())
            req.pipe(target)
        })
        const status = async (d: Device) => (await d.json('/api/sync/status')).body
        const activate = async (d: Device) => (await d.json('/api/sync/pause',
            {paused: false, activate: d.name, awaitSync: true})).body.activeDevice
        const until = async (d: Device, test: (s: any) => boolean) => {
            const end = Date.now() + 6000
            do {
                const s = await status(d)
                if (test(s)) return s
                await new Promise(r => setTimeout(r, 75))
            } while (Date.now() < end)
            throw Error('no handoff progress with ' + mode + ' watch')
        }
        try {
            await new Promise<void>((ok, fail) => proxy.once('error',fail).listen(port, '127.0.0.1', ok))
            await Promise.all([home.start(), phone.start()])
            await Promise.all([home.login(), phone.login()])
            await home.writeDb(seedDb())
            const pair = await phone.json('/api/sync/peers', {url:'http://127.0.0.1:' + port, password:PASSWORD, firstSync:'adopt-remote'})
            expect(pair.status).toBe(200)
            await phone.run()
            // The outgoing peer's versions are settled. An inbound activation
            // still needs a receipt, even if no chat data has changed.
            await phone.present('other')
            const toHome = await activate(home)
            // Only the outgoing device can contact the other end. Neither
            // a manual run nor an on-screen status request may be necessary.
            await until(home, s => s.inbound?.some((peer: any) => peer.standby))
            const standby = await status(phone)
            expect(standby.activeDevice.counter).toBe(toHome.counter)
            expect(standby.peers[0].state).toBe('standby')
            expect((await status(home)).handoffReady).toBe(false)
            await phone.present('home')
            await until(home, s => s.handoffReady && s.activeDevice.counter === toHome.counter)

            // The receiver must poll again when /watch is unavailable. The
            // periodic sync interval is one hour and no manual pass follows.
            await home.present('other')
            const toPhone = await activate(phone)
            await until(phone, s => s.peers[0].state === 'standby')
            await new Promise(r => setTimeout(r, 500))
            expect((await status(phone)).handoffReady).toBe(false)
            await home.present('home')
            const ready = await until(phone, s => s.handoffReady && s.activeDevice.counter === toPhone.counter)
            expect(ready.peers[0].state).toBe('idle')
            expect(watches).toBeGreaterThan(0)

            // An intermediate server can be settled and ready even though
            // the original writer behind it still has an open chat. A watch
            // outage at the receiver must not strand this receipt either.
            const writer = new Device('writer', mkdtempSync(path.join(root, 'writer-')), await freePort(), discovery)
            try {
                await writer.start()
                await writer.login()
                const link = await writer.json('/api/sync/peers', { url: home.url, password: PASSWORD, firstSync: 'adopt-remote' })
                expect(link.status).toBe(200)
                const owned = (await writer.json('/api/sync/pause', { paused: false, activate: writer.name })).body.activeDevice
                await until(home, s => s.activeDevice?.id === owned.id)
                await phone.run()
                await until(phone, s => s.activeDevice?.id === owned.id)
                await writer.present('other')
                const relayed = await activate(phone)
                expect(relayed.from).toBe(owned.id)
                await until(writer, s => s.activeDevice?.counter === relayed.counter)
                await new Promise(r => setTimeout(r, 550))
                expect((await status(phone)).handoffReady).toBe(false)
                const at = Date.now()
                const data = await writer.readDb()
                data.risuPostDevices = { [owned.id]: { chaId: 'alice', chatId: 'a1', at, name: 'Writer' } }
                await writer.writeDb(data)
                await writer.present('hidden', undefined, { flushed: true })
                await until(home, s => s.handoffReady && s.activeDevice.counter === relayed.counter)
                const done = await until(phone, s => s.handoffReady && s.activeDevice.counter === relayed.counter)
                expect(done.devices[owned.id]?.at).toBe(at)
                // Handoff can finish before the buffered watch's 3 s
                // probe times out. Still require the fallback response.
                await until(phone, () => polls > 0 && replyKeys.length > 0)
                expect(polls).toBeGreaterThan(0)
                expect(polls).toBeLessThan(12)
                expect(replyKeys.length).toBeGreaterThan(0)
                for (const keys of replyKeys) expect(keys).toEqual(['protocol', 'watchRevision'])
            } finally {
                await writer.stop()
            }
        } finally {
            proxy.close()
            proxy.closeAllConnections()
            await Promise.all([home.stop(), phone.stop()])
            rmSync(root, {recursive:true,force:true,maxRetries:5,retryDelay:200})
        }
    }, 60_000)
})

// Requires the v1 extensions at both ends. The original protocol 6
// compatibility cases below also run against older packaged servers.
describe.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('rust2'))('confirmed handoff', () => {
    const dirs: string[] = []
    let home: Device, phone: Device
    const state = async (d: Device) => (await d.json('/api/sync/status')).body
    async function until(d: Device, predicate: (s: any) => boolean, label: string) {
        const deadline = Date.now() + 8_000
        while (Date.now() < deadline) {
            const s = await state(d)
            if (predicate(s)) return s
            await new Promise(resolve => setTimeout(resolve, 50))
        }
        throw Error(`${label} timed out: ${JSON.stringify(await state(d))}`)
    }
    const activate = async (d: Device) => {
        const result = await d.json('/api/sync/pause', { paused: false, activate: d.name, awaitSync: true })
        expect(result.status).toBe(200)
        return result.body.activeDevice
    }
    beforeAll(async () => {
        const discovery = await freePort()
        const make = async (name: string) => {
            const dir = mkdtempSync(path.join(tmpdir(), 'risupost-switch-'))
            dirs.push(dir)
            return new Device(name, dir, await freePort(), discovery)
        }
        home = await make('home')
        phone = await make('phone')
        await Promise.all([home.start(), phone.start()])
        await Promise.all([home.login(), phone.login()])
        await home.writeDb(seedDb())
        expect((await phone.json('/api/sync/peers', { url: home.url, password: PASSWORD, firstSync: 'adopt-remote' })).status).toBe(200)
    }, 120_000)
    afterAll(async () => {
        await Promise.all([home?.stop(), phone?.stop()])
        for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }, 60_000)

    it('requires the appropriate credential for each long poll', async () => {
        expect((await fetch(home.url + '/api/sync/events/0')).ok).toBe(false)
        expect((await home.call('/api/sync/watch/0')).ok).toBe(false)
        expect((await home.json('/api/sync/events/0')).body.revision).toBeGreaterThan(0)
    })

    it('diagnoses only the saved routes of a paired device', async () => {
        const peer = (await state(phone)).peers[0]
        const response = await phone.json('/api/sync/peers/' + peer.id + '/urls', { probe: true, url: phone.url })
        expect(response.status).toBe(200)
        expect(response.body.paths).toEqual([expect.objectContaining({url: home.url, ok: true, ms: expect.any(Number)})])
        expect((await state(phone)).peers[0].urls).toEqual(peer.urls)
    })

    it('allows a freshly restarted unattended server to relay only after opting in', async () => {
        const dir = mkdtempSync(path.join(tmpdir(), 'risupost-relay-'))
        dirs.push(dir)
        const relay = new Device('relay', dir, await freePort(), home.discoveryPort)
        relay.screen = null
        try {
            await relay.start()
            await relay.login()
            await relay.writeDb(seedDb())
            expect(await state(relay)).toMatchObject({ screen: 'none', relay: false, canSync: false })
            await relay.json('/api/sync/settings', { mode: 'auto', relay: true })
            await relay.stop()
            await relay.start()
            await relay.login()
            expect(await state(relay)).toMatchObject({ screen: 'none', relay: true, canSync: true })
            await relay.present('other')
            expect((await state(relay)).canSync).toBe(false)
        } finally {
            await relay.stop()
        }
    }, 60_000)

    it('exchanges an opt-in text draft only for the named device, writer and ticket in both directions', async () => {
        const discovery = await freePort()
        const room = async (label: string) => {
            const dir = mkdtempSync(path.join(tmpdir(), 'risupost-draft-'))
            dirs.push(dir)
            return new Device(label, dir, await freePort(), discovery)
        }
        const pc = await room('desk')
        const mobile = await room('mobile')
        const send = (d: Device, route: string, id: string, data?: any) => d.call('/api/' + route, {
            method:'POST', headers: { 'x-session-id': id, 'content-type': 'application/json', 'x-risu-handoff-draft': '1' },
            body: JSON.stringify(data ?? {}),
        })
        const check = async (from: Device, to: Device) => {
            const destination = (await state(to)).deviceId
            const source = (await state(from)).deviceId
            const writer = from.name + '-owner'
            const receiver = to.name + '-recipient'
            const offer = { to: destination, chaId:'alice', chatId:'a1', m: from.name + ' secret', t:'번역', files:['not-transferred'] }
            expect((await send(from, 'session/claim', writer)).status).toBe(200)
            expect((await send(from,'session/release','other',offer)).status).toBe(409)
            expect((await send(from,'session/release',writer,{ ...offer, to:'not-paired' })).status).toBe(409)
            expect((await send(from,'session/release',writer,offer)).status).toBe(200)
            const act = await activate(to)
            expect(act.from).toBe(source)
            await until(to, s => s.handoffReady && s.activeDevice?.counter === act.counter, 'draft handoff')
            expect((await state(to)).incomingDraft).toBeUndefined()
            const header = { 'x-risu-handoff-draft':'1' }
            const status = await to.call('/api/sync/status', {headers:header}).then(r => r.json())
            expect(JSON.stringify(status)).not.toContain(offer.m)
            expect(status.incomingDraft).toMatchObject({chaId:'alice',chatId:'a1'})
            const id = status.incomingDraft.id
            expect((await send(to,'session/claim',receiver)).status).toBe(200)
            expect((await send(to,'sync/handoff-draft','unauthorized',{id})).status).toBe(409)
            expect((await send(to,'sync/handoff-draft',receiver,{id:'old',dismiss:true})).status).toBe(404)
            const preview = await send(to,'sync/handoff-draft',receiver,{id})
            expect(preview.headers.get('cache-control')).toBe('no-store')
            expect(await preview.json()).toEqual({chaId:'alice',chatId:'a1',m:offer.m,t:offer.t})
            expect((await send(to,'sync/handoff-draft',receiver,{id,dismiss:true})).status).toBe(200)
            await mobile.run()
            expect((await send(to,'sync/handoff-draft',receiver,{id})).status).toBe(404)
            expect(JSON.stringify(await to.readDb())).not.toContain(offer.m)
        }
        try {
            await Promise.all([pc.start(), mobile.start()])
            await Promise.all([pc.login(), mobile.login()])
            await pc.writeDb(seedDb())
            expect((await mobile.json('/api/sync/peers', { url: pc.url, password: PASSWORD, firstSync:'adopt-remote' })).status).toBe(200)
            await Promise.all([pc.present('home'),mobile.present('home')])
            await check(mobile,pc)
            await check(pc,mobile)
        } finally {
            await Promise.all([pc.stop(),mobile.stop()])
        }
    }, 90_000)

    it('wakes an inbound-only peer but waits for the actual final save before acknowledging', async () => {
        await phone.present('other')
        const previous = await state(phone)
        const wake = phone.json('/api/sync/events/' + previous.eventRevision)
        const t = await activate(home)
        expect(t.from).toBe(previous.deviceId)
        expect((await wake).body.revision).toBeGreaterThan(previous.eventRevision)
        await until(phone, s => s.activeDevice?.counter === t.counter, 'activation')
        expect((await state(home)).handoffReady).toBe(false)
        await phone.present('hidden', undefined, { serial: 1, flushed: false })
        const db = await phone.readDb()
        db.temperature = 73
        db.risuPostDevices = { [previous.deviceId]: { chaId: 'alice', chatId: 'a1', at: Date.now(), name: 'Phone' } }
        await phone.writeDb(db)
        await phone.run()
        expect((await home.readDb()).temperature).toBe(80)
        expect((await state(home)).handoffReady).toBe(false)
        await phone.present('hidden', undefined, { serial: 2, flushed: true })
        const s = await until(home, s => s.handoffReady, 'home receipt')
        expect(s.devices[previous.deviceId].chatId).toBe('a1')
        expect((await home.readDb()).temperature).toBe(73)
    }, 30_000)

    it('switches back without accepting delayed reports or a receipt from the previous switch', async () => {
        await phone.present('home', undefined, { serial: 3 })
        await home.present('other', undefined, { serial: 8 })
        await home.present('hidden', undefined, { serial: 7, flushed: true })
        expect((await state(home)).canSync).toBe(false)
        const db = await home.readDb()
        db.temperature = 65
        await home.writeDb(db)
        const t = await activate(phone)
        await until(home, s => s.activeDevice?.id === t.id, 'reverse activation')
        await phone.run()
        expect((await state(phone)).handoffReady).toBe(false)
        expect((await phone.readDb()).temperature).toBe(73)
        await home.present('home', undefined, { serial: 9, flushed: true })
        await until(phone, s => s.handoffReady && s.activeDevice?.counter === t.counter, 'phone receipt')
        expect((await phone.readDb()).temperature).toBe(65)
    }, 30_000)

    it('relays a pointer-only handoff through a shared home server after the source flushes', async () => {
        const dir = mkdtempSync(path.join(tmpdir(), 'risupost-switch-tablet-'))
        dirs.push(dir)
        const tablet = new Device('tablet', dir, await freePort(), home.discoveryPort)
        try {
            await tablet.start()
            await tablet.login()
            expect((await tablet.json('/api/sync/peers', { url: home.url, password: PASSWORD, firstSync: 'adopt-remote' })).status).toBe(200)
            const previous = (await state(phone)).deviceId
            await until(tablet, s => s.activeDevice?.id === previous, 'initial owner')
            await home.present('hidden', undefined, { serial: 10, flushed: true })
            await phone.present('other', undefined, { serial: 4 })
            const t = await activate(tablet)
            expect(t.from).toBe(previous)
            await until(phone, s => s.activeDevice?.id === t.id, 'activation via home')
            const before = await state(tablet)
            expect(before.handoffReady).toBe(false)
            const db = await phone.readDb()
            const at = Date.now() + 1
            db.risuPostDevices = { [previous]: { chaId: 'alice', chatId: 'a1', at, name: 'Phone' } }
            await phone.writeDb(db)
            await phone.present('hidden', undefined, { serial: 5, flushed: true })
            const s = await until(tablet, s => s.handoffReady && s.activeDevice?.counter === t.counter, 'receipt via home')
            expect(s.devices[previous].at).toBe(at)
            expect(s.dataEpoch).toBe(before.dataEpoch)
            expect(s.devicesEpoch).toBeGreaterThan(before.devicesEpoch)
        } finally {
            await tablet.stop()
        }
    }, 60_000)
})

describe('two servers', () => {
    let home: Device
    let phone: Device
    const dirs: string[] = []
    let makeDevice: (name: string, env?: Record<string, string>) => Promise<Device>

    beforeAll(async () => {
        const discoveryPort = await freePort()
        makeDevice = async (name: string, env: Record<string, string> = {}) => {
            const dir = mkdtempSync(path.join(tmpdir(), `risupost-sync-${name}-`))
            dirs.push(dir)
            return new Device(name, dir, await freePort(), discoveryPort, env)
        }
        home = await makeDevice('home')
        phone = await makeDevice('phone')
        await Promise.all([home.start(), phone.start()])
        await Promise.all([home.login(), phone.login()])
        // These tests cover the automatic merge: "ask every time" off on both
        // (asking is covered in its own describe below).
        for (const device of [home, phone]) expect((await device.json('/api/sync/settings', { ask: false })).status).toBe(200)
        await home.writeDb(seedDb())
        await home.writeKey('assets/portrait.png', Buffer.from('not really a png'))
    }, 120_000)

    afterAll(async () => {
        await Promise.all([home?.stop(), phone?.stop()])
        for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }, 60_000)

    it('rejects a wrong password when pairing', async () => {
        const result = await phone.json('/api/sync/peers', { url: home.url, password: 'wrong', firstSync: 'adopt-remote' })
        expect(result.status).toBe(502)
        expect(result.body.code).toBe('BAD_PASSWORD')
    })

    it('fills a new device from the one it pairs with', async () => {
        // An overlapping pass must not consume firstSync or the transfer
        // counts that belong to the synchronous pairing response.
        const pairing = phone.json('/api/sync/peers', { url: home.url, password: PASSWORD, firstSync: 'adopt-remote' })
        const competing = process.env.RISUPOST_TEST_SERVER_MAP?.includes('rust2') ? undefined : phone.run()
        const [result] = await Promise.all([pairing, competing])
        expect(result.status).toBe(200)
        expect(result.body.report).toBeTruthy()
        expect(result.body.report.diverged).toBe(0)

        const db = await phone.readDb()
        expect(db.characters.map((c: any) => c.name)).toEqual(['Alice', 'Bob'])
        expect(db.temperature).toBe(80)
        expect((await phone.readChat('alice', 'a1')).message).toEqual([{ role: 'user', data: 'hello' }])
        expect(result.body.report.files).toEqual({ pulled: 1, pushed: 0 })
        expect((await phone.readKey('assets/portrait.png')).toString()).toBe('not really a png')
    }, 60_000)

    it.skipIf(process.env.RISUPOST_TEST_SERVER_MAP?.includes('rust2'))('repairs empty assets in both directions without replacing valid copies', async () => {
        const a = 'assets/repair-on-phone.png'
        const b = 'assets/repair-on-home.png'
        const c = 'assets/valid-on-both.png'
        await home.writeKey(a, Buffer.from('from home'))
        await phone.writeKey(a, Buffer.alloc(0))
        await home.writeKey(b, Buffer.alloc(0))
        await phone.writeKey(b, Buffer.from('from phone'))
        await home.writeKey(c, Buffer.from('home copy'))
        await phone.writeKey(c, Buffer.from('phone copy'))
        expect((await phone.run()).files).toEqual({ pulled: 1, pushed: 1 })
        expect((await phone.readKey(a)).toString()).toBe('from home')
        expect((await home.readKey(b)).toString()).toBe('from phone')
        expect((await home.readKey(c)).toString()).toBe('home copy')
        expect((await phone.readKey(c)).toString()).toBe('phone copy')
        expectUnchangedPass(await phone.run())
    }, 60_000)

    it('merges what both sides changed while the other was switched off', async () => {
        await home.stop()

        // The phone keeps working on its own data.
        const chat = await phone.readChat('alice', 'a1')
        chat.message.push({ role: 'char', data: 'written while home was off' })
        await phone.writeChat('alice', 'a1', chat)
        const offline = await phone.json('/api/sync/run', {})
        expect(offline.status).toBe(200)
        if (!process.env.RISUPOST_TEST_SERVER_MAP?.includes('phone=rust2')) {
            expect(offline.body.ok).toBe(false)
            expect(Object.values(offline.body.failures)).toContainEqual(expect.objectContaining({ state: 'offline' }))
            expect(Object.values(offline.body.reports)).toEqual([null])
        }
        expect((await phone.json('/api/sync/status')).body.peers[0].state).toBe('offline')

        // Home comes back and changes something else before they meet again.
        await home.start()
        await home.login()
        const homeDb = await home.readDb()
        homeDb.characters.find((c: any) => c.chaId === 'bob').desc = 'edited at home'
        await home.writeDb(homeDb)

        const run = await phone.json('/api/sync/run', {})
        const report = Object.values(run.body.reports)[0] as any
        expect(report.diverged).toBe(0)
        expect(report.conflictCount).toBe(0)

        expect((await home.readChat('alice', 'a1')).message.at(-1).data).toBe('written while home was off')
        const phoneDb = await phone.readDb()
        expect(phoneDb.characters.find((c: any) => c.chaId === 'bob').desc).toBe('edited at home')
    }, 120_000)

    it('opens only the sync routes to the local network', async () => {
        const lan = await home.json('/api/sync/lan', { enabled: true, port: 0 })
        expect(lan.status).toBe(200)
        expect(lan.body.enabled).toBe(true)
        const open = `http://127.0.0.1:${lan.body.port}`

        expect((await fetch(`${open}/api/sync/hello`)).status).toBe(200)
        const blocked = { headers: { 'risu-auth': home.token, 'file-path': hex('database/database.bin') } }
        expect((await fetch(`${open}/api/read`, blocked)).status).toBe(404)
        expect((await fetch(`${open}/api/sync/status`, blocked)).status).toBe(404)
        if (!process.env.RISUPOST_TEST_SERVER_MAP?.includes('rust2')) {
            expect((await fetch(`${open}/api/sync/activity`, blocked)).status).toBe(404)
            // Reapplying the current port used to lock the running listener
            // twice. Losing a race to bind a new port must keep the old one.
            const repeated = await Promise.all([1, 2].map(() =>
                home.json('/api/sync/lan', { enabled: true, port: lan.body.port })))
            for (const r of repeated) {
                expect(r.status).toBe(200)
                expect(r.body).toMatchObject({ enabled: true, port: lan.body.port })
            }
            // Windows can bind a wildcard and a loopback-only listener to
            // the same port. Reserve the port with the same kind of listener.
            const other = await phone.json('/api/sync/lan', { enabled: true, port: 0 })
            expect(other.status).toBe(200)
            try {
                const busy = await home.json('/api/sync/lan', { enabled: true, port: other.body.port })
                expect(busy.status).toBe(409)
            } finally {
                await phone.json('/api/sync/lan', { enabled: false })
            }
            expect((await home.json('/api/sync/lan')).body).toMatchObject({ enabled: true, port: lan.body.port })
            expect((await fetch(`${open}/api/sync/hello`)).status).toBe(200)
            expect((await fetch(`${open}/api/sync/watch/0`)).status).toBe(401)
            for (const action of ['question', 'apply-blocks', 'base/confirm']) {
                expect((await fetch(`${open}/api/sync/${action}`, {method:'POST'})).status).toBe(401)
            }
            for (const path of ['events/0', 'peers', 'pause', 'watch/0/nested']) {
                expect((await fetch(`${open}/api/sync/${path}`, blocked)).status).toBe(404)
            }
        }
        expect((await fetch(`${open}/`)).status).toBe(404)
    })

    it('finds a paired device again after its address changed', async () => {
        const first = (await home.json('/api/sync/lan')).body
        const found = await phone.json('/api/sync/discover', {})
        // Which of this machine's addresses the reply comes from is up to the network stack.
        expect(found.body.devices).toEqual([expect.objectContaining({ name: 'home', paired: true })])
        const foundUrl: string = found.body.devices[0].url
        expect(foundUrl.endsWith(`:${first.port}`)).toBe(true)

        // Pair through the network listener, then move that listener.
        const paired = await phone.json('/api/sync/peers', { url: foundUrl, password: PASSWORD, firstSync: 'adopt-remote' })
        expect(paired.status).toBe(200)
        await home.json('/api/sync/lan', { enabled: false })
        const moved = (await home.json('/api/sync/lan', { enabled: true, port: 0 })).body
        expect(moved.port).not.toBe(first.port)

        const homeDb = await home.readDb()
        homeDb.temperature = 33
        await home.writeDb(homeDb)
        await phone.json('/api/sync/run', {})

        expect((await phone.readDb()).temperature).toBe(33)
        // Pairing again kept the first address too; whichever answered is used.
        const peer = (await phone.json('/api/sync/status')).body.peers[0]
        expect(peer.url === home.url || peer.url.endsWith(`:${moved.port}`)).toBe(true)
        expect(peer.urls).toContain(home.url)
        expect(peer.urls.some((url: string) => url.endsWith(`:${moved.port}`))).toBe(true)
    }, 60_000)

    it('syncs plugin storage values both ways, removals included', async () => {
        await home.writePlugin('settings', { theme: 'dark' })
        await phone.writePlugin('with:colon', 'from phone')
        let report = await phone.run()
        expect(report.diverged).toBe(0)
        expect(await phone.readPlugin('settings')).toEqual({ theme: 'dark' })
        expect(await home.readPlugin('with:colon')).toBe('from phone')

        await phone.writePlugin('settings', { theme: 'light' })
        await home.removePlugin('with:colon')
        report = await phone.run()
        expect(report.diverged).toBe(0)
        expect(await home.readPlugin('settings')).toEqual({ theme: 'light' })
        expect(await phone.readPlugin('with:colon')).toBeNull()
        // Rows only: the database object never carries plugin values.
        expect(Object.keys((await home.readDb()).pluginCustomStorage ?? {})).toEqual([])
    }, 60_000)

    it('settles a plugin value changed on both devices on one of the two', async () => {
        await home.writePlugin('settings', 'home')
        await phone.writePlugin('settings', 'phone')
        const report = await phone.run()
        expect(report.conflicts).toContainEqual(expect.objectContaining({ id: 'plugin:settings', kind: 'newest-wins' }))
        const value = await home.readPlugin('settings')
        expect(['home', 'phone']).toContain(value)
        expect(await phone.readPlugin('settings')).toBe(value)
    }, 60_000)

    it('deactivates a character on the other device too, chats included', async () => {
        await home.deactivate('alice')
        const report = await phone.run()
        expect(report.diverged).toBe(0)
        expect(report.removedHere).toBe(0)

        const db = await phone.readDb()
        expect(db.characters.map((c: any) => c.chaId)).not.toContain('alice')
        expect(db.nodeOnlyArchivedCharacters.map((s: any) => s.chaId)).toEqual(['alice'])
        const [alice] = await phone.archivedInline()
        expect(alice.chats.find((c: any) => c.id === 'a1').message.at(-1).data).toBe('written while home was off')
        // Nothing left to do afterwards: both sides' data is as the pass left it.
        expectUnchangedPass(await phone.run())
    }, 60_000)

    it('brings the character back on both devices when the other one activates it', async () => {
        await phone.activate('alice')
        const chat = await phone.readChat('alice', 'a1')
        chat.message.push({ role: 'user', data: 'back on the phone' })
        await phone.writeChat('alice', 'a1', chat)
        const report = await phone.run()
        expect(report.diverged).toBe(0)

        const db = await home.readDb()
        expect(db.characters.map((c: any) => c.chaId)).toContain('alice')
        expect(db.nodeOnlyArchivedCharacters).toEqual([])
        expect((await home.readChat('alice', 'a1')).message.at(-1).data).toBe('back on the phone')
        // And home can work with it as usual: deactivate it again.
        await home.deactivate('alice')
        await home.activate('alice')
        expect((await home.readChat('alice', 'a1')).message.at(-1).data).toBe('back on the phone')
    }, 60_000)

    it('carries a deactivation made while the other device was switched off', async () => {
        await phone.stop()
        await home.deactivate('bob')
        await phone.start()
        await phone.login()

        // The pass the phone starts on its own when it comes up may already
        // have done the work; then this one finds nothing new.
        const report = await phone.run()
        if (report) expect(report.diverged).toBe(0)
        expect((await phone.json('/api/sync/status')).body.peers[0].lastError).toBeNull()
        expect((await phone.readDb()).nodeOnlyArchivedCharacters.map((s: any) => s.chaId)).toEqual(['bob'])

        // Activated where it was deactivated: back on the phone, chats too.
        await home.activate('bob')
        await phone.run()
        const db = await phone.readDb()
        expect(db.characters.map((c: any) => c.chaId)).toContain('bob')
        expect(db.nodeOnlyArchivedCharacters).toEqual([])
        expect((await phone.readChat('bob', 'b1')).id).toBe('b1')
    }, 120_000)

    it('keeps a chat written on one device while the other deactivated its character', async () => {
        // Keep the phone in the chat until its save is complete. Otherwise a
        // /watch wake can legitimately apply the archive to an idle home screen
        // between readChat and writeChat and the fixture never makes the edit.
        await phone.present('other')
        await home.deactivate('bob')
        await phone.run()
        expect((await phone.readDb()).characters.map((c: any) => c.chaId)).toContain('bob')
        const chat = await phone.readChat('bob', 'b1')
        chat.message.push({ role: 'user', data: 'written on the phone meanwhile' })
        await phone.writeChat('bob', 'b1', chat)

        await phone.present('home')
        const report = await phone.run()
        if (report) expect(report.diverged).toBe(0)
        expect((await phone.json('/api/sync/status')).body.peers[0].lastError).toBeNull()
        for (const device of [home, phone]) {
            const db = await device.readDb()
            expect(db.characters.map((c: any) => c.chaId)).not.toContain('bob')
            const bob = (await device.archivedInline()).find((c: any) => c.chaId === 'bob')
            expect(bob.chats[0].message.at(-1).data).toBe('written on the phone meanwhile')
        }
        await home.activate('bob')
        expect((await home.readChat('bob', 'b1')).message.at(-1).data).toBe('written on the phone meanwhile')
    }, 60_000)

    it("keeps each device's own display settings while the rest syncs", async () => {
        await phone.run()
        const homeDb = await home.readDb()
        Object.assign(homeDb, { language: 'ko', zoomsize: 130, temperature: 44 })
        await home.writeDb(homeDb)
        const phoneDb = await phone.readDb()
        Object.assign(phoneDb, { language: 'en', zoomsize: 90 })
        await phone.writeDb(phoneDb)

        expect((await phone.run()).diverged).toBe(0)
        expectUnchangedPass(await phone.run())
        const [h, p] = [await home.readDb(), await phone.readDb()]
        expect([h.language, h.zoomsize, h.temperature]).toEqual(['ko', 130, 44])
        expect([p.language, p.zoomsize, p.temperature]).toEqual(['en', 90, 44])
    }, 60_000)

    it('counts the changes sync makes to each device, across a restart', async () => {
        const epoch = async (device: Device) => (await device.json('/api/sync/status')).body.dataEpoch as number
        const [home0, phone0] = [await epoch(home), await epoch(phone)]
        expect(Number.isInteger(home0) && Number.isInteger(phone0)).toBe(true)

        // Changed on the phone: the pass changes home only.
        const db = await phone.readDb()
        db.temperature = 45
        await phone.writeDb(db)
        await phone.run()
        expect([await epoch(home), await epoch(phone)]).toEqual([home0 + 1, phone0])

        // Changed at home: the phone's pass changes the phone only.
        const homeDb = await home.readDb()
        homeDb.temperature = 46
        await home.writeDb(homeDb)
        await phone.run()
        expect([await epoch(home), await epoch(phone)]).toEqual([home0 + 1, phone0 + 1])

        // Nothing new: nothing counted.
        expectUnchangedPass(await phone.run())
        expect([await epoch(home), await epoch(phone)]).toEqual([home0 + 1, phone0 + 1])
        await phone.stop()
        await phone.start()
        await phone.login()
        expect(await epoch(phone)).toBe(phone0 + 1)
    }, 120_000)

    it('undoes what sync last changed here, once, and passes the undo on', async () => {
        await phone.run()
        await phone.writePlugin('undo-me', 'before')
        await phone.run()
        expect(await home.readPlugin('undo-me')).toBe('before')

        const homeDb = await home.readDb()
        homeDb.temperature = 12
        homeDb.characters.find((c: any) => c.chaId === 'alice').desc = 'changed at home'
        await home.writeDb(homeDb)
        await home.writePlugin('undo-me', 'after')
        const before = Date.now()
        await phone.run()
        expect((await phone.readDb()).temperature).toBe(12)

        const status = (await phone.json('/api/sync/status')).body
        expect(status.undo.available).toBe(true)
        expect(status.undo.at).toBeGreaterThanOrEqual(before)
        const undone = await phone.json('/api/sync/undo', {})
        expect(undone.status).toBe(200)
        expect(undone.body.dataEpoch).toBe(status.dataEpoch + 1)

        const db = await phone.readDb()
        expect(db.temperature).toBe(46)
        expect(db.characters.find((c: any) => c.chaId === 'alice').desc).not.toBe('changed at home')
        expect(await phone.readPlugin('undo-me')).toBe('before')
        expect((await phone.json('/api/sync/status')).body.undo).toEqual({ available: false, at: null })
        expect((await phone.json('/api/sync/undo', {})).status).toBe(409)

        // The restored data is the phone's newest edit: home gets it too.
        expect((await phone.run()).diverged).toBe(0)
        expect((await home.readDb()).temperature).toBe(46)
        expect(await home.readPlugin('undo-me')).toBe('before')
        // That pass changed only home, so the phone has nothing to undo.
        expect((await phone.json('/api/sync/status')).body.undo.available).toBe(false)
        // The undo point is not one of the rotated snapshots.
        expect((await home.json('/api/sync/status')).body.undo.available).toBe(true)
    }, 60_000)

    it('marks the copy kept from a chat changed on both devices', async () => {
        const homeDb = await home.readDb()
        homeDb.characters.push({ chaId: 'carol', name: 'Carol', desc: '', chatPage: 0, chats: [{ id: 'c1', name: 'Chat 1', message: [], note: '', localLore: [] }] })
        await home.writeDb(homeDb)
        await phone.run()

        const onHome = await home.readChat('carol', 'c1')
        onHome.message.push({ role: 'user', data: 'at home' })
        await home.writeChat('carol', 'c1', onHome)
        const onPhone = await phone.readChat('carol', 'c1')
        onPhone.message.push({ role: 'user', data: 'on the phone' })
        await phone.writeChat('carol', 'c1', onPhone)
        const before = Date.now()
        const report = await phone.run()
        expect(report.conflicts).toContainEqual(expect.objectContaining({ id: 'chat:carol:c1', kind: 'chat-copy-kept' }))

        const copyOf = async (device: Device) => {
            const carol = (await device.readDb()).characters.find((c: any) => c.chaId === 'carol')
            const copies = carol.chats.filter((c: any) => c.id !== 'c1')
            expect(copies).toHaveLength(1)
            return device.readChat('carol', copies[0].id)
        }
        const copy = await copyOf(home)
        // In the interface language of the device that ran the pass (the default, English).
        expect(copy.name).toBe('Chat 1 (conflict copy)')
        expect(copy.syncConflict.of).toBe('c1')
        expect(['home', 'phone']).toContain(copy.syncConflict.from)
        expect(copy.syncConflict.at).toBeGreaterThanOrEqual(before)
        expect((await copyOf(phone)).syncConflict).toEqual(copy.syncConflict)

        // Saved and synced again, the marker stays.
        copy.message.push({ role: 'user', data: 'kept going in the copy' })
        await home.writeChat('carol', copy.id, copy)
        await phone.run()
        const synced = await copyOf(phone)
        expect(synced.message.at(-1).data).toBe('kept going in the copy')
        expect(synced.syncConflict).toEqual(copy.syncConflict)
    }, 60_000)

    it('accepts devices on the local network only once a password is set', async () => {
        const shellToken = 'test-shell-token'
        const kiosk = await makeDevice('kiosk', { POCKETRISU_SHELL_TOKEN: shellToken })
        await kiosk.start()
        try {
            const login = await fetch(`${kiosk.url}/api/shell-login`, {
                method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: shellToken }),
            })
            kiosk.token = (await login.json()).token
            expect(kiosk.token).toBeTruthy()
            const status = await kiosk.json('/api/sync/status')
            expect(status.body).toMatchObject({ passwordSet: false, dataEpoch: 0, undo: { available: false, at: null } })
            const refused = await kiosk.json('/api/sync/lan', { enabled: true, port: 0 })
            expect(refused.status).toBe(409)
            expect(refused.body.code).toBe('PASSWORD_REQUIRED')
            expect((await kiosk.json('/api/sync/lan')).body.enabled).toBe(false)
            expect((await home.json('/api/sync/status')).body.passwordSet).toBe(true)
        } finally {
            await kiosk.stop()
        }
    }, 60_000)

    it('refuses sync requests without a paired token', async () => {
        const response = await fetch(`${home.url}/api/sync/index`)
        expect(response.status).toBe(401)
        expect((await fetch(`${home.url}/api/sync/version?revision=1`)).status).toBe(401)
    })

    it('keeps a history of passes and counts the devices that paired here', async () => {
        const homeDb = await home.readDb()
        homeDb.temperature = 61
        await home.writeDb(homeDb)
        await phone.run()

        const history = (await phone.json('/api/sync/history')).body.entries
        expect(history.length).toBeGreaterThan(0)
        expect(history.length).toBeLessThanOrEqual(200)
        expect(history[0]).toMatchObject({ direction: 'outgoing', ok: true, pulled: 1, changed: true, peerName: 'home' })
        expect(typeof history[0].durationMs).toBe('number')
        expect((await fetch(`${phone.url}/api/sync/history`)).status).not.toBe(200)

        const status = (await home.json('/api/sync/status')).body
        expect(status.inboundDevices).toBeGreaterThanOrEqual(1)
        expect(status.progress).toBeNull()
        expect((await home.json('/api/sync/history')).body.entries.some((e: any) => e.direction === 'incoming')).toBe(true)
    }, 60_000)

    it("syncs each device's row of risuPostDevices without overwriting the other's", async () => {
        const homeId = (await home.json('/api/sync/status')).body.deviceId
        const phoneId = (await phone.json('/api/sync/status')).body.deviceId
        const homeDb = await home.readDb()
        homeDb.risuPostDevices = { [homeId]: { chaId: 'alice', chatId: 'a1', at: 1, name: 'home' } }
        await home.writeDb(homeDb)
        const phoneDb = await phone.readDb()
        phoneDb.risuPostDevices = { [phoneId]: { chaId: 'bob', chatId: 'b1', at: 2, name: 'phone' } }
        await phone.writeDb(phoneDb)
        expect((await phone.run()).conflictCount).toBe(0)
        for (const device of [home, phone]) {
            // Its own row in its database; the other's in the sync status (0.6.0).
            const rows = { ...(await device.readDb()).risuPostDevices, ...(await device.json('/api/sync/status')).body.devices }
            expect(rows[homeId].chaId).toBe('alice')
            expect(rows[phoneId].chaId).toBe('bob')
        }
    }, 60_000)

    it('adds another address of a paired device only when that device answers there', async () => {
        const homeId = (await home.json('/api/sync/status')).body.deviceId
        expect((await phone.json(`/api/sync/peers/${homeId}/urls`, { url: home.url })).status).toBe(200)
        expect((await phone.json(`/api/sync/peers/${homeId}/urls`, { url: phone.url })).body.code).toBe('OTHER_DEVICE')
        const lan = (await home.json('/api/sync/lan')).body
        expect(typeof lan.tailscale).toBe('boolean')
        for (const address of lan.addresses) expect(['lan', 'tailscale']).toContain(address.kind)
    }, 60_000)
})

// "Ask every time" (the default) and resting, between two real servers. The
// phone paired with home, so the phone runs the passes; either may answer.
describe('two servers that ask before applying', () => {
    let home: Device
    let phone: Device
    const dirs: string[] = []

    const status = async (device: Device) => (await device.json('/api/sync/status')).body
    const question = async (device: Device) => (await status(device)).questions[0] ?? null
    const answer = (device: Device, q: any, choice: string, picks: Record<string, string> = {}) =>
        device.json('/api/sync/answer', { role: q.role, peerId: q.peerId, signature: q.signature, choice, picks })
    const temperature = async (device: Device) => (await device.readDb()).temperature
    const setTemperature = async (device: Device, value: number) => {
        const db = await device.readDb()
        db.temperature = value
        await device.writeDb(db)
    }
    async function until(check: () => Promise<boolean>, what: string, ms = 15_000) {
        const deadline = Date.now() + ms
        while (!await check()) {
            if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
            await new Promise(resolve => setTimeout(resolve, 200))
        }
    }
    /** A question on both sides about home's temperature differing from the phone's. */
    async function oneSidedChange(value: number) {
        await setTemperature(home, value)
        const report = await phone.run()
        expect(report).toMatchObject({ question: true })
        return { onPhone: await question(phone), onHome: await question(home) }
    }

    beforeAll(async () => {
        const discoveryPort = await freePort()
        const make = async (name: string) => {
            const dir = mkdtempSync(path.join(tmpdir(), `risupost-ask-${name}-`))
            dirs.push(dir)
            // Uses closer than 3 s count as "cannot tell" (2 minutes on real devices).
            return new Device(name, dir, await freePort(), discoveryPort, { POCKETRISU_SYNC_QUESTION_POLL_MS: '300', POCKETRISU_SYNC_RECENT_MARGIN_MS: '3000' })
        }
        home = await make('home')
        phone = await make('phone')
        await Promise.all([home.start(), phone.start()])
        await Promise.all([home.login(), phone.login()])
        // Asking is no longer the default (0.6.0).
        for (const device of [home, phone]) expect((await device.json('/api/sync/settings', { mode: 'ask' })).status).toBe(200)
        await home.writeDb(seedDb())
        // The first sync is its own question (how to pair) and is not asked again.
        const paired = await phone.json('/api/sync/peers', { url: home.url, password: PASSWORD, firstSync: 'adopt-remote' })
        expect(paired.status).toBe(200)
        expect(paired.body.report.diverged).toBe(0)
        expect((await status(phone)).ask).toBe(true)
    }, 120_000)

    afterAll(async () => {
        await Promise.all([home?.stop(), phone?.stop()])
        for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }, 60_000)

    it('asks on both devices and changes neither before an answer', async () => {
        const { onPhone, onHome } = await oneSidedChange(70)
        expect(await temperature(phone)).toBe(80)
        expect(await temperature(home)).toBe(70)
        expect(onPhone).toMatchObject({ role: 'outgoing', peerName: 'home', counts: { local: 0, remote: 1, both: 0 }, kinds: { remote: { setting: 1 } }, snoozed: false })
        // The same question from home's side.
        expect(onHome).toMatchObject({ role: 'incoming', peerName: 'phone', signature: onPhone.signature, counts: { local: 1, remote: 0, both: 0 } })
        expect((await status(phone)).peers[0].state).toBe('waiting')
        // Nothing new: the next pass asks the same and still changes nothing.
        expect(await phone.run()).toMatchObject({ question: true, stale: false, files: { pulled: 0, pushed: 0 } })
        expect((await question(phone)).signature).toBe(onPhone.signature)
        expect((await question(home)).signature).toBe(onHome.signature)
        expect(await temperature(home)).toBe(70)
        expect(await temperature(phone)).toBe(80)
    }, 60_000)

    it('"later" quiets the question on that device only, until a sync by hand', async () => {
        const q = await question(phone)
        expect((await answer(phone, q, 'later')).body.later).toBe(true)
        expect((await question(phone)).snoozed).toBe(true)
        expect((await question(home)).snoozed).toBe(false)
        await phone.run()
        expect((await question(phone)).snoozed).toBe(false)
        expect(await temperature(phone)).toBe(80)
    }, 60_000)

    it('applies the answer given on the device that asked, and the other side\'s question goes', async () => {
        const q = await question(phone)
        const answered = await answer(phone, q, 'merge-local')
        expect(answered.body).toMatchObject({ ok: true, applied: true })
        expect(await temperature(phone)).toBe(70)
        expect(await question(phone)).toBeNull()
        expect(await question(home)).toBeNull()
        expect((await status(phone)).peers[0].state).toBe('idle')
    }, 60_000)

    it('applies an answer given on the other device within seconds', async () => {
        const { onHome } = await oneSidedChange(71)
        // Home: "make the other device (the phone) equal to this one".
        expect((await answer(home, onHome, 'take-local')).body.waiting).toBe('peer')
        await until(async () => await temperature(phone) === 71, 'the phone to apply home\'s answer')
        await until(async () => await question(phone) === null && await question(home) === null, 'both questions to go')
    }, 60_000)

    it('goes with the first answer when both devices answer', async () => {
        const { onPhone, onHome } = await oneSidedChange(72)
        // Home first: keep the phone's data (discard home's change).
        await answer(home, onHome, 'take-remote')
        // "First" is by answer time in clock milliseconds; answers within the
        // same millisecond are simultaneous (see the next test).
        await new Promise(resolve => setTimeout(resolve, 20))
        const late = await answer(phone, onPhone, 'merge-remote')
        expect([200, 409]).toContain(late.status)
        await until(async () => await question(phone) === null, 'the question to go')
        const applied = (await phone.json('/api/sync/history')).body.entries.find((e: any) => e.answer)
        expect(applied.answer).toMatchObject({ choice: 'take-local', here: false })
        expect(await temperature(home)).toBe(71)
        expect(await temperature(phone)).toBe(71)
        // The other answer finds nothing left to answer.
        expect((await answer(phone, onPhone, 'merge-remote')).body.code).toBe('QUESTION_GONE')
    }, 60_000)

    // Answers given at the same moment on both devices: whichever wins, the
    // devices end up equal (1), with one answer applied whole, never half of
    // each (2); the other answer is dropped and both questions close (3);
    // and nothing is lost that neither answer chose (4).
    it('applies exactly one of two answers given at the same moment, and both devices agree', async () => {
        const facts = async (device: Device) => {
            const db = await device.readDb()
            return {
                temperature: db.temperature,
                desc: db.characters.find((c: any) => c.chaId === 'bob').desc,
                characters: db.characters.map((c: any) => c.chaId).sort(),
                chats: db.characters.map((c: any) => `${c.chaId}:${c.chats.length}`).sort(),
            }
        }
        for (let round = 0; round < 4; round++) {
            const [homeTemp, phoneTemp] = [100 + round * 2, 101 + round * 2]
            const before = await facts(home)
            for (const [device, temp, desc] of [[home, homeTemp, `home ${round}`], [phone, phoneTemp, `phone ${round}`]] as const) {
                const db = await device.readDb()
                db.temperature = temp
                db.characters.find((c: any) => c.chaId === 'bob').desc = desc
                await device.writeDb(db)
            }
            expect(await phone.run()).toMatchObject({ question: true })
            await until(async () => await question(home) !== null, 'home to see the question')
            const [onPhone, onHome] = [await question(phone), await question(home)]
            expect(onPhone.signature).toBe(onHome.signature)
            // Each device: "this device first". Applied whole, home's gives
            // home's two values on both devices, the phone's gives the phone's.
            const answers = await Promise.all([answer(home, onHome, 'merge-local'), answer(phone, onPhone, 'merge-local')])
            for (const result of answers) expect([200, 409]).toContain(result.status)
            await until(async () => await question(phone) === null && await question(home) === null, 'both questions to close')
            const [h, p] = [await facts(home), await facts(phone)]
            expect(h).toEqual(p)                                           // (1)
            const homeWon = { temperature: homeTemp, desc: `home ${round}` }
            const phoneWon = { temperature: phoneTemp, desc: `phone ${round}` }
            expect([homeWon, phoneWon]).toContainEqual({ temperature: h.temperature, desc: h.desc }) // (2)
            expect([h.characters, h.chats]).toEqual([before.characters, before.chats])             // (4)
            // (3): the losing answer is gone; answering again finds nothing open.
            expect((await answer(phone, onPhone, 'merge-local')).body.code).toBe('QUESTION_GONE')
            expect((await answer(home, onHome, 'merge-local')).body.code).toBe('QUESTION_GONE')
            expectUnchangedPass(await phone.run())
            expect(await facts(home)).toEqual(h)
        }
    }, 120_000)

    it('lets the user pick per item what both devices changed', async () => {
        await setTemperature(home, 73)
        const homeDb = await home.readDb()
        homeDb.characters.find((c: any) => c.chaId === 'bob').desc = 'home'
        await home.writeDb(homeDb)
        await setTemperature(phone, 74)
        const phoneDb = await phone.readDb()
        phoneDb.characters.find((c: any) => c.chaId === 'bob').desc = 'phone'
        await phone.writeDb(phoneDb)
        expect(await phone.run()).toMatchObject({ question: true })
        const q = await question(phone)
        expect(q.counts.both).toBe(2)
        expect(q.conflicts.map((c: any) => c.id).sort()).toEqual(['char:bob', 'root:temperature'])
        expect(q.conflicts.find((c: any) => c.id === 'char:bob').name).toBe('Bob')
        await answer(phone, q, 'merge-local', { 'char:bob': 'remote' })
        for (const device of [home, phone]) {
            const db = await device.readDb()
            expect(db.temperature).toBe(74)
            expect(db.characters.find((c: any) => c.chaId === 'bob').desc).toBe('home')
        }
    }, 60_000)

    it('asks again instead of applying when the data changed while waiting', async () => {
        const { onPhone } = await oneSidedChange(75)
        await setTemperature(home, 76)
        const answered = await answer(phone, onPhone, 'merge-local')
        expect(answered.body).toMatchObject({ applied: false, asked: true })
        expect(await temperature(phone)).toBe(74)
        const again = await question(phone)
        expect(again.signature).not.toBe(onPhone.signature)
        await answer(phone, again, 'merge-remote')
        expect(await temperature(phone)).toBe(76)
    }, 60_000)

    it('transfers active device both ways without pausing replication', async () => {
        const phoneId = (await status(phone)).deviceId
        const homeId = (await status(home)).deviceId
        expect((await phone.json('/api/sync/pause', { paused: false, activate: 'screen-p' })).status).toBe(200)
        await until(async () => (await status(home)).activeDevice?.id === phoneId, 'phone activation')
        const first = await status(phone)
        expect(first.activeScreen).toBe('screen-p')
        expect((await home.json('/api/sync/pause', { paused: false, activate: 'screen-h' })).status).toBe(200)
        await until(async () => (await status(phone)).activeDevice?.id === homeId, 'home activation', 25000)
        expect((await status(phone)).activeDevice.counter).toBeGreaterThan(first.activeDevice.counter)
        expect((await status(home)).paused).toBeNull()
        expect((await status(phone)).paused).toBeNull()
    }, 60000)

    it('a resting device neither gives nor takes, and is not an error to the other', async () => {
        expect((await home.json('/api/sync/pause', { paused: true })).body.paused).toBeTruthy()
        await setTemperature(phone, 77)
        const epoch = (await status(home)).dataEpoch
        expect(await phone.run()).toBeNull()
        const peer = (await status(phone)).peers[0]
        expect(peer).toMatchObject({ state: 'paused', lastError: null })
        expect(await temperature(home)).toBe(76)
        expect((await status(home)).dataEpoch).toBe(epoch)
        expect((await phone.json('/api/sync/history')).body.entries[0]?.ok).not.toBe(false)
        // Its own data routes refuse the other device too.
        const tokens = await fetch(`${home.url}/api/sync/index`, { headers: { 'x-sync-token': 'nope' } })
        expect(tokens.status).toBe(401)
        // Kept across a restart.
        await home.stop()
        await home.start()
        await home.login()
        expect((await status(home)).paused).toBeTruthy()
        expect((await home.json('/api/sync/run', {})).body.code).toBe('SYNC_PAUSED')

        // Back: what piled up is asked about.
        await home.json('/api/sync/pause', { paused: false })
        expect(await phone.run()).toMatchObject({ question: true })
        const q = await question(phone)
        expect(q.counts).toMatchObject({ local: 1, remote: 0 })
        await answer(phone, q, 'merge-local')
        expect(await temperature(home)).toBe(77)
    }, 120_000)

    it('clears the peer resting badge on resume without a pending answer or edits', async () => {
        expect((await phone.json('/api/sync/pause', { paused: true })).status).toBe(200)
        await until(async () => (await status(home)).inbound.some((d: any) => d.paused), 'a pause marker')
        expect((await phone.json('/api/sync/pause', { paused: false })).status).toBe(200)
        await until(async () => (await status(home)).inbound.some((d: any) => !d.paused), 'an active peer')
        expect(await question(home)).toBeNull()
        expect(await question(phone)).toBeNull()
    }, 60_000)

    it('holds an answer while the device that asked rests, and shows it resting on the other', async () => {
        const { onHome } = await oneSidedChange(78)
        expect((await phone.json('/api/sync/pause', { paused: true })).status).toBe(200)
        await until(async () => (await status(home)).inbound.some((d: any) => d.paused), 'home to see the phone resting')
        expect((await phone.json('/api/sync/run', {})).status).toBe(409)
        // Answered on home: nothing reaches the resting phone.
        await answer(home, onHome, 'take-local')
        await new Promise(resolve => setTimeout(resolve, 1500))
        expect(await temperature(phone)).toBe(77)
        await phone.json('/api/sync/pause', { paused: false })
        await until(async () => await temperature(phone) === 78, 'the held answer to apply once back')
        expect((await status(home)).inbound.some((d: any) => d.paused)).toBe(false)
    }, 60_000)

    it('counts the other screens using this server', async () => {
        const seen = (id: string) => phone.call('/api/sync/status', { headers: { 'x-session-id': id } }).then(r => r.json())
        await seen('screen-a')
        expect((await seen('screen-b')).otherScreens).toBeGreaterThanOrEqual(1)
        expect((await phone.call('/api/session/release', { method: 'POST', headers: { 'x-session-id': 'nobody' } }).then(r => r.json())).released).toBe(false)
    }, 30_000)

    const lastUsed = async (device: Device) => (await status(device)).lastUsedAt as number
    const setDesc = async (device: Device, chaId: string, desc: string) => {
        const db = await device.readDb()
        db.characters.find((c: any) => c.chaId === chaId).desc = desc
        await device.writeDb(db)
    }

    it("dates a use of a device only by a real change made there, not a re-save, moving around, what sync wrote or a restart", async () => {
        // Start from equal data, with both indexes current.
        const settle = async () => {
            const report = await phone.run()
            if (report?.question) await answer(phone, await question(phone), 'merge-local')
        }
        await setDesc(phone, 'bob', `phone was here ${Date.now()}`)
        await settle()
        const phoneBefore = await lastUsed(phone)
        expect(typeof phoneBefore).toBe('number')
        const homeBefore = await lastUsed(home)

        // The same content saved again, the screen moved, and the row of
        // "what this device had open" changed: none of it is a use.
        await home.writeDb(await home.readDb())
        await home.present('other')
        await home.present('home')
        const db = await home.readDb()
        db.risuPostDevices = { ...(db.risuPostDevices ?? {}), 'home-device': { chat: `open ${Date.now()}` } }
        await home.writeDb(db)
        await new Promise(resolve => setTimeout(resolve, 2500))
        await settle()
        expect(await lastUsed(home)).toBe(homeBefore)

        // A real change is dated by when it was saved, not when it was noticed.
        const before = Date.now()
        await setDesc(home, 'alice', 'used at home')
        const savedBy = Date.now()
        await new Promise(resolve => setTimeout(resolve, 2500))
        expect(await phone.run()).toMatchObject({ question: true })
        const homeUsed = await lastUsed(home)
        expect(homeUsed).toBeGreaterThanOrEqual(before - 1000)
        expect(homeUsed).toBeLessThanOrEqual(savedBy + 500)
        await answer(phone, await question(phone), 'merge-local')
        expect((await phone.readDb()).characters.find((c: any) => c.chaId === 'alice').desc).toBe('used at home')
        // The phone took home's change: that is not the phone being used.
        expect(await lastUsed(phone)).toBe(phoneBefore)
        expect(await lastUsed(home)).toBe(homeUsed)
        await phone.stop()
        await phone.start()
        await phone.login()
        expect(await lastUsed(phone)).toBe(phoneBefore)
    }, 90_000)

    for (const [earlier, later] of [['home', 'phone'], ['phone', 'home']] as const) {
        it(`lets the more recently used device win where both changed (${later} used last), as both devices see it`, async () => {
            const devices = { home, phone }
            const [early, late] = later === 'phone' ? [201, 202] : [203, 204]
            await setTemperature(devices[earlier], early)
            await setDesc(devices[earlier], 'alice', `only on ${earlier}`)
            await new Promise(resolve => setTimeout(resolve, 4000))
            await setTemperature(devices[later], late)
            expect(await phone.run()).toMatchObject({ question: true })
            await until(async () => await question(home) !== null, 'home to see the question')
            const [onPhone, onHome] = [await question(phone), await question(home)]
            // Each device names the same device, from its own side.
            expect(onPhone.recent.winner).toBe(later === 'phone' ? 'local' : 'remote')
            expect(onHome.recent.winner).toBe(later === 'home' ? 'local' : 'remote')
            expect(onPhone.recent.reason).toBeNull()
            // Answered on the device that did not ask.
            const result = await answer(home, onHome, 'merge-recent')
            expect(result.body).toMatchObject({ ok: true, via: 'merge-recent', choice: later === 'home' ? 'merge-local' : 'merge-remote' })
            await until(async () => await question(phone) === null, 'the answer to apply')
            for (const device of [home, phone]) {
                const db = await device.readDb()
                expect(db.temperature).toBe(late)
                expect(db.characters.find((c: any) => c.chaId === 'alice').desc).toBe(`only on ${earlier}`)
            }
            const applied = (await phone.json('/api/sync/history')).body.entries.find((e: any) => e.answer)
            expect(applied.answer).toMatchObject({ via: 'merge-recent', here: false, choice: later === 'phone' ? 'merge-local' : 'merge-remote' })
        }, 60_000)
    }

    it('will not pick "recently used first" when the two uses are too close to tell', async () => {
        await setTemperature(home, 211)
        await setTemperature(phone, 212)
        expect(await phone.run()).toMatchObject({ question: true })
        const q = await question(phone)
        expect(q.recent).toMatchObject({ winner: null, reason: 'close' })
        const refused = await answer(phone, q, 'merge-recent')
        expect(refused.status).toBe(409)
        expect(refused.body.code).toBe('RECENT_UNCERTAIN')
        // Nothing changed, the question stays.
        expect(await temperature(phone)).toBe(212)
        expect(await temperature(home)).toBe(211)
        expect((await question(phone)).signature).toBe(q.signature)
        await answer(phone, q, 'merge-local')
        expect(await temperature(home)).toBe(212)
    }, 60_000)

    it('works like before with asking switched off on both', async () => {
        for (const device of [home, phone]) await device.json('/api/sync/settings', { ask: false })
        await setTemperature(home, 79)
        const report = await phone.run()
        expect(report.pulled).toBe(1)
        expect(await temperature(phone)).toBe(79)
        // On one side only, the other side's setting still asks.
        await home.json('/api/sync/settings', { ask: true })
        await setTemperature(home, 80)
        expect(await phone.run()).toMatchObject({ question: true })
        expect(await temperature(phone)).toBe(79)
    }, 60_000)

    it('refuses a device on the previous protocol', async () => {
        const { createServer: createHttp } = await import('node:http')
        const old = createHttp((req, res) => {
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify(req.url === '/api/sync/hello'
                ? { app: 'risupost-sync', protocol: 5, deviceId: 'old', name: 'old' }
                : { error: 'no' }))
        })
        await new Promise<void>(resolve => old.listen(0, '127.0.0.1', () => resolve()))
        try {
            const { port } = old.address() as { port: number }
            const result = await phone.json('/api/sync/peers', { url: `http://127.0.0.1:${port}`, password: PASSWORD, firstSync: 'adopt-remote' })
            expect(result.status).toBe(502)
            expect(result.body.code).toBe('PROTOCOL_MISMATCH')
        } finally {
            old.close()
        }
        // One that pairs but answers its sync routes on 5 (it would apply while
        // the other device is in a chat): the pass stops before any data moves.
        const before = await phone.readDb()
        const mixed = createHttp((req, res) => {
            res.setHeader('content-type', 'application/json')
            const answers: Record<string, unknown> = {
                '/api/sync/hello': { app: 'risupost-sync', protocol: 6, deviceId: 'old2', name: 'old2' },
                '/api/login': { token: 'login' },
                '/api/sync/pair': { token: 'pair', deviceId: 'old2', name: 'old2', addresses: [] },
                '/api/sync/version': { protocol: 5, version: 'v' },
            }
            res.end(JSON.stringify(answers[req.url ?? ''] ?? { error: 'no' }))
        })
        await new Promise<void>(resolve => mixed.listen(0, '127.0.0.1', () => resolve()))
        try {
            const { port } = mixed.address() as { port: number }
            const result = await phone.json('/api/sync/peers', { url: `http://127.0.0.1:${port}`, password: PASSWORD, firstSync: 'adopt-remote' })
            expect(result.status).toBe(502)
            expect(result.body.code).toBe('FIRST_SYNC_FAILED')
            expect(result.body.error).toMatch(/incompatible version/)
            expect(await phone.readDb()).toEqual(before)
            await phone.json('/api/sync/peers/old2', undefined, 'DELETE')
        } finally {
            mixed.close()
        }
    }, 30_000)
})

describe('two servers that sync on their own on the home screen (0.6.0)', () => {
    let home: Device
    let phone: Device
    const dirs: string[] = []

    const status = async (device: Device) => (await device.json('/api/sync/status')).body
    const temperature = async (device: Device) => (await device.readDb()).temperature
    const setTemperature = async (device: Device, value: number) => {
        const db = await device.readDb()
        db.temperature = value
        await device.writeDb(db)
    }
    const setDesc = async (device: Device, chaId: string, desc: string) => {
        const db = await device.readDb()
        db.characters.find((c: any) => c.chaId === chaId).desc = desc
        await device.writeDb(db)
    }
    const desc = async (device: Device, chaId: string) => (await device.readDb()).characters.find((c: any) => c.chaId === chaId).desc
    const lastEntry = async (device: Device) => (await device.json('/api/sync/history')).body.entries[0]

    beforeAll(async () => {
        const discoveryPort = await freePort()
        const make = async (name: string) => {
            const dir = mkdtempSync(path.join(tmpdir(), `risupost-auto-${name}-`))
            dirs.push(dir)
            // Changes closer than 1.5 s cannot be told apart (5 s on real devices).
            return new Device(name, dir, await freePort(), discoveryPort, { POCKETRISU_SYNC_CHANGE_MARGIN_MS: '1500', POCKETRISU_SYNC_QUESTION_POLL_MS: '300' })
        }
        home = await make('home')
        phone = await make('phone')
        await Promise.all([home.start(), phone.start()])
        await Promise.all([home.login(), phone.login()])
        await home.writeDb(seedDb())
        const paired = await phone.json('/api/sync/peers', { url: home.url, password: PASSWORD, firstSync: 'adopt-remote' })
        expect(paired.status).toBe(200)
        // Automatic is the default: nothing was set.
        expect((await status(phone)).mode).toBe('auto')
        expect((await status(phone)).ask).toBe(false)
    }, 120_000)

    afterAll(async () => {
        await Promise.all([home?.stop(), phone?.stop()])
        for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }, 60_000)

    it('changes neither device while one of them is in a chat, and says which one', async () => {
        await home.present('other')
        await setTemperature(home, 71)
        const report = await phone.run()
        expect(report).toMatchObject({ standby: true, screens: { here: 'ready', there: 'busy' } })
        expect(await temperature(phone)).toBe(80)
        expect(await temperature(home)).toBe(71)
        const peer = (await status(phone)).peers[0]
        expect(peer).toMatchObject({ state: 'standby', screens: { here: 'ready', there: 'busy' } })
        expect((await status(home)).screen).toBe('busy')
        // The other side shows the wait too, from its side.
        expect((await status(home)).inbound[0].standby).toEqual({ here: 'busy', there: 'ready' })

        // The same with this device in a chat too.
        await phone.present('other')
        expect(await phone.run()).toMatchObject({ standby: true, screens: { here: 'busy', there: 'busy' } })
        expect(await temperature(phone)).toBe(80)
    }, 60_000)

    it('counts a device with no screen open as not there', async () => {
        await home.present('hidden')
        expect((await status(home)).screen).toBe('none')
        expect(await phone.run()).toMatchObject({ standby: true, screens: { there: 'none' } })
        expect(await temperature(phone)).toBe(80)
    }, 60_000)

    it('makes both devices current without asking once both are on home or sync', async () => {
        await home.present('sync')
        await phone.present('home')
        // Arriving on home starts a pass within seconds; run one now anyway.
        await phone.run()
        expect(await temperature(phone)).toBe(71)
        expect((await status(phone)).questions).toEqual([])
        expect((await status(home)).questions).toEqual([])
        expect((await status(phone)).peers[0].state).toBe('idle')
        // An undo point was kept from before the change.
        expect((await status(phone)).undo.available).toBe(true)
        await home.present('home')
    }, 60_000)

    it('catches up on its own within seconds when the other device comes back home', async () => {
        // Waiting fast only while this device is ready: the home device reports busy.
        await home.present('other')
        await setTemperature(home, 72)
        expect(await phone.run()).toMatchObject({ standby: true })
        await home.present('home')
        const deadline = Date.now() + 15_000
        while (await temperature(phone) !== 72) {
            if (Date.now() > deadline) throw new Error('the phone did not catch up')
            await new Promise(resolve => setTimeout(resolve, 300))
        }
    }, 60_000)

    for (const later of ['home', 'phone'] as const) {
        it(`lets the device that changed an item later win where both changed it (${later} later), on both`, async () => {
            const devices = { home, phone }
            const earlier = later === 'home' ? 'phone' : 'home'
            // Both away from home while they edit, so nothing moves in between.
            await home.present('other')
            await phone.present('other')
            await setDesc(devices[earlier], 'alice', `by ${earlier}, ${later} later`)
            await new Promise(resolve => setTimeout(resolve, 2500))
            await setDesc(devices[later], 'alice', `by ${later}, ${later} later`)
            await home.present('home')
            await phone.present('home')
            const report = await phone.run()
            expect(report.uncertain).toBe(0)
            expect(await desc(home, 'alice')).toBe(`by ${later}, ${later} later`)
            expect(await desc(phone, 'alice')).toBe(`by ${later}, ${later} later`)
            const entry = await lastEntry(phone)
            expect(entry.mode).toBe('auto')
            expect(entry.conflicts).toContainEqual({ id: 'char:alice', kind: 'newest-wins', winner: later === 'phone' ? 'local' : 'remote', name: 'Alice' })
        }, 60_000)
    }

    it('keeps the other version of a chat both devices wrote in as a copy, and names it in the history', async () => {
        await home.present('other')
        await phone.present('other')
        const homeChat = await home.readChat('alice', 'a1')
        homeChat.message.push({ role: 'user', data: 'from home' })
        await home.writeChat('alice', 'a1', homeChat)
        // A chat save is written a few seconds later; moving to another
        // screen dates it now (the server looks for changes right after).
        await home.present('sync')
        await new Promise(resolve => setTimeout(resolve, 4000))
        const phoneChat = await phone.readChat('alice', 'a1')
        phoneChat.message.push({ role: 'user', data: 'from phone' })
        await phone.writeChat('alice', 'a1', phoneChat)
        await home.present('home')
        await phone.present('home')
        const report = await phone.run()
        expect(report.conflictCount).toBe(1)
        for (const device of [home, phone]) {
            expect((await device.readChat('alice', 'a1')).message.at(-1).data).toBe('from phone')
            const chats = (await device.readDb()).characters.find((c: any) => c.chaId === 'alice').chats
            const copies = chats.filter((c: any) => c.id !== 'a1')
            expect(copies).toHaveLength(1)
            const copy = await device.readChat('alice', copies[0].id)
            expect(copy.syncConflict.of).toBe('a1')
            expect(copy.message.at(-1).data).toBe('from home')
        }
        expect((await lastEntry(phone)).conflicts).toContainEqual({ id: 'chat:alice:a1', kind: 'chat-copy-kept', winner: 'local', name: 'Chat 1' })
    }, 60_000)

    it('loses nothing and says so when the two changes are too close to tell apart', async () => {
        await home.present('other')
        await phone.present('other')
        await Promise.all([setDesc(home, 'bob', 'close on home'), setDesc(phone, 'bob', 'close on phone')])
        await home.present('home')
        await phone.present('home')
        const report = await phone.run()
        expect(report.uncertain).toBe(1)
        expect(await desc(home, 'bob')).toBe(await desc(phone, 'bob'))
        expect((await lastEntry(phone)).uncertain).toBe(1)
        expect((await status(phone)).questions).toEqual([])
    }, 60_000)

    it("reloads no screen when only the other device's open-chat row changed, and the card still gets it", async () => {
        const epochs = async (device: Device) => {
            const st = await status(device)
            return { data: st.dataEpoch as number, rows: st.devicesEpoch as number }
        }
        const homeId = (await status(home)).deviceId
        const [homeBefore, phoneBefore] = [await epochs(home), await epochs(phone)]
        const db = await home.readDb()
        db.risuPostDevices = { ...(db.risuPostDevices ?? {}), [homeId]: { chaId: 'alice', chatId: 'a1', at: Date.now(), name: 'home' } }
        await home.writeDb(db)
        const report = await phone.run()
        expect(report).toMatchObject({ pulled: 1, rowsPulled: 1 })
        // Neither device's data changed for its screens: no reload signal.
        expect((await epochs(phone)).data).toBe(phoneBefore.data)
        expect((await epochs(home)).data).toBe(homeBefore.data)
        // The card's value arrived, through the status.
        expect((await epochs(phone)).rows).toBeGreaterThan(phoneBefore.rows)
        expect((await status(phone)).devices[homeId]).toMatchObject({ chaId: 'alice', chatId: 'a1' })
        // Not written into the phone's database itself.
        expect((await phone.readDb()).risuPostDevices?.[homeId]).toBeUndefined()

        // Together with a real change, the screens reload as before.
        const next = await home.readDb()
        next.risuPostDevices = { ...(next.risuPostDevices ?? {}), [homeId]: { chaId: 'bob', chatId: 'b1', at: Date.now(), name: 'home' } }
        next.temperature = 76
        await home.writeDb(next)
        expect(await phone.run()).toMatchObject({ rowsPulled: 1 })
        expect((await epochs(phone)).data).toBeGreaterThan(phoneBefore.data)
        expect((await status(phone)).devices[homeId]).toMatchObject({ chaId: 'bob' })
        expect(await temperature(phone)).toBe(76)
        // The device that only sent wrote nothing of its own.
        expect((await epochs(home)).data).toBe(homeBefore.data)
    }, 60_000)

    it('opening a chat alone reloads nothing; a sent message brings its character up the recent order', async () => {
        const epochs = async () => [(await status(home)).dataEpoch, (await status(phone)).dataEpoch]
        const before = await epochs()
        const opened = await home.readDb()
        opened.characters.find((c: any) => c.chaId === 'alice').lastInteraction = Date.now()
        await home.writeDb(opened)
        await phone.run()
        expect(await epochs()).toEqual(before)
        expect((await phone.readDb()).characters.find((c: any) => c.chaId === 'alice').lastInteraction).toBeUndefined()

        const sentAt = Date.now() + 1000
        const db = await home.readDb()
        db.characters.find((c: any) => c.chaId === 'bob').lastInteraction = sentAt
        await home.writeDb(db)
        const chat = await home.readChat('bob', 'b1')
        chat.message.push({ role: 'user', data: 'sent from home' })
        await home.writeChat('bob', 'b1', chat)
        await phone.run()
        expect((await phone.readChat('bob', 'b1')).message.at(-1).data).toBe('sent from home')
        expect((await phone.readDb()).characters.find((c: any) => c.chaId === 'bob').lastInteraction).toBeGreaterThanOrEqual(sentAt)
    }, 60_000)

    it('needs every screen of a server on home or sync', async () => {
        await phone.present('home', 'second-screen')
        await phone.present('other', 'third-screen')
        await setTemperature(home, 73)
        expect(await phone.run()).toMatchObject({ standby: true, screens: { here: 'busy' } })
        expect(await temperature(phone)).toBe(76)
        await phone.present('sync', 'third-screen')
        await phone.run()
        expect(await temperature(phone)).toBe(73)
        await phone.present('hidden', 'second-screen')
        await phone.present('hidden', 'third-screen')
    }, 60_000)

    it('asks again like before when one of them chose "ask every time"', async () => {
        expect((await home.json('/api/sync/settings', { mode: 'ask' })).body).toMatchObject({ mode: 'ask', ask: true })
        await setTemperature(home, 74)
        expect(await phone.run()).toMatchObject({ question: true })
        expect(await temperature(phone)).toBe(73)
        await home.json('/api/sync/settings', { mode: 'auto' })
        await phone.run()
        expect(await temperature(phone)).toBe(74)
    }, 60_000)

    it('a resting device takes nothing on the home screen either', async () => {
        await phone.json('/api/sync/pause', { paused: true })
        await setTemperature(home, 75)
        await new Promise(resolve => setTimeout(resolve, 2000))
        expect(await temperature(phone)).toBe(74)
        await phone.json('/api/sync/pause', { paused: false })
        const deadline = Date.now() + 15_000
        while (await temperature(phone) !== 75) {
            if (Date.now() > deadline) throw new Error('the phone did not catch up after resting')
            await new Promise(resolve => setTimeout(resolve, 300))
        }
    }, 60_000)
})
