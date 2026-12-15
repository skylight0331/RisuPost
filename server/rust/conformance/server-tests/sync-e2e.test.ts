// Moved from server/node/ in 0.9.0 (Node server removed): starts the Rust
// server through launcher.cjs (sync-e2e.mjs runs it per device mix).
// Two real servers, each with its own data directory, syncing over HTTP —
// including the case the whole feature exists for: one of them is switched
// off while both sides keep changing.

import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { REPO, SERVER_ENTRY, freePort } from './helpers'

const require = createRequire(import.meta.url)
const { decodeRisuSave, encodeRisuSaveLegacy } = require('../../../../test/compat/helpers/risusave.cjs')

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

    async start() {
        this.process = spawn(process.execPath, [SERVER_ENTRY], {
            cwd: this.dir,
            env: {
                ...process.env,
                PORT: String(this.port),
                POCKETRISU_HOST: '127.0.0.1',
                POCKETRISU_APP_ROOT: repo,
                POCKETRISU_DEVICE_NAME: this.name,
                // The test drives every pass itself.
                POCKETRISU_SYNC_INTERVAL_MS: '3600000',
                POCKETRISU_SYNC_DISCOVERY_PORT: String(this.discoveryPort),
                POCKETRISU_SYNC_RELOCATE_INTERVAL_MS: '0',
                RISU_UPDATE_CHECK: 'false',
                RISU_TUNNEL_DISABLED: 'true',
                // A screen reported once stays for the whole test.
                POCKETRISU_SYNC_PRESENCE_TTL_MS: '3600000',
                ...this.env,
            },
            stdio: ['ignore', 'pipe', 'pipe'],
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

    async stop() {
        const child = this.process
        if (!child || child.exitCode !== null) return
        // Reading the database flushes pending saves; a killed process on
        // Windows gets no chance to do that itself.
        await this.readDb().catch(() => {})
        await new Promise<void>(resolve => {
            child.once('exit', () => resolve())
            child.kill()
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
    async present(screen: string, id = `screen-${this.name}`) {
        if (id === `screen-${this.name}`) this.screen = screen === 'hidden' ? null : screen
        const result = await this.call('/api/sync/presence', {
            method: 'POST', headers: { 'content-type': 'application/json', 'x-session-id': id }, body: JSON.stringify({ screen }),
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

    /** The database as a page would load it: chats are stubs. */
    async readDb() {
        const response = await this.call('/api/read', { headers: { 'file-path': hex('database/database.bin') } })
        expect(response.status).toBe(200)
        return decodeRisuSave(Buffer.from(await response.arrayBuffer()))
    }

    async writeDb(db: unknown) {
        const response = await this.call('/api/write', {
            method: 'POST',
            headers: { 'file-path': hex('database/database.bin'), 'content-type': 'application/octet-stream' },
            body: Buffer.from(encodeRisuSaveLegacy(db)),
        })
        expect(response.status).toBe(200)
    }

    async writeKey(key: string, value: Buffer) {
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
        const result = await phone.json('/api/sync/peers', { url: home.url, password: PASSWORD, firstSync: 'adopt-remote' })
        expect(result.status).toBe(200)
        expect(result.body.report.diverged).toBe(0)

        const db = await phone.readDb()
        expect(db.characters.map((c: any) => c.name)).toEqual(['Alice', 'Bob'])
        expect(db.temperature).toBe(80)
        expect((await phone.readChat('alice', 'a1')).message).toEqual([{ role: 'user', data: 'hello' }])
        expect(result.body.report.files).toEqual({ pulled: 1, pushed: 0 })
        expect((await phone.readKey('assets/portrait.png')).toString()).toBe('not really a png')
    }, 60_000)

    it('merges what both sides changed while the other was switched off', async () => {
        await home.stop()

        // The phone keeps working on its own data.
        const chat = await phone.readChat('alice', 'a1')
        chat.message.push({ role: 'char', data: 'written while home was off' })
        await phone.writeChat('alice', 'a1', chat)
        const offline = await phone.json('/api/sync/run', {})
        expect(offline.status).toBe(200)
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
        expect(await phone.run()).toBeNull()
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
        await home.deactivate('bob')
        const chat = await phone.readChat('bob', 'b1')
        chat.message.push({ role: 'user', data: 'written on the phone meanwhile' })
        await phone.writeChat('bob', 'b1', chat)

        const report = await phone.run()
        expect(report.diverged).toBe(0)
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
        expect(await phone.run()).toBeNull()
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
        expect(await phone.run()).toBeNull()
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
        expect(await phone.run()).toBeNull()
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
            expect(await phone.run()).toBeNull()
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
