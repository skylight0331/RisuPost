// Plugin storage and deactivated characters: kept outside the database
// object on each device, synced like the rest of it.

import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { SyncStore, createMemoryHost } = require('./store.cjs')
const { syncOnce } = require('./session.cjs')
const { createMemoryLocalData } = require('./local-data.cjs')

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

function sampleDb() {
    return {
        temperature: 80,
        characters: [
            {
                chaId: 'alice', name: 'Alice', desc: 'first', chatPage: 0,
                chats: [
                    { id: 'a1', name: 'Chat 1', message: [{ role: 'user', data: 'hi' }] },
                    { id: 'a2', name: 'Chat 2', message: [] },
                ],
            },
            { chaId: 'bob', name: 'Bob', desc: '', chatPage: 0, chats: [{ id: 'b1', name: 'Chat 1', message: [] }] },
        ],
    }
}

function device(deviceId: string, db: unknown, clock: { now: number }) {
    const host = createMemoryHost({ deviceId, db: clone(db), now: () => clock.now })
    const local = createMemoryLocalData(host, { now: () => clock.now })
    return { host, plugins: local.plugins, archive: local.archive, store: new SyncStore(local.host) }
}
type Device = ReturnType<typeof device>

async function pairedDevices() {
    const clock = { now: 1000 }
    const a = device('A', sampleDb(), clock)
    a.plugins.set('shared', { n: 1 })
    const b = device('B', {}, clock)
    await syncOnce(b.store, a.store, { firstSync: 'adopt-remote' })
    return { a, b, clock }
}

const active = (d: Device, chaId: string) => d.host.db.characters.find((c: any) => c.chaId === chaId)
const stubOf = (d: Device, chaId: string) => (d.host.db.nodeOnlyArchivedCharacters ?? []).find((s: any) => s.chaId === chaId)
const archived = async (d: Device, chaId: string) => d.archive.read(stubOf(d, chaId))

// What the browser does through /api/characters/:chaId/archive and its save.
async function deactivate(d: Device, chaId: string, extra: object = {}) {
    const stub = await d.archive.write(clone(active(d, chaId)))
    d.host.db.characters = d.host.db.characters.filter((c: any) => c.chaId !== chaId)
    d.host.db.nodeOnlyArchivedCharacters = [...(d.host.db.nodeOnlyArchivedCharacters ?? []), { ...stub, ...extra }]
}

// What the browser does through /api/characters/:chaId/activate and its save.
async function activate(d: Device, chaId: string) {
    d.host.db.characters.push(await archived(d, chaId))
    d.host.db.nodeOnlyArchivedCharacters = d.host.db.nodeOnlyArchivedCharacters.filter((s: any) => s.chaId !== chaId)
}

describe('plugin storage', () => {
    it('carries new and changed values both ways', async () => {
        const { a, b, clock } = await pairedDevices()
        expect(b.plugins.values.get('shared')).toEqual({ n: 1 })

        clock.now = 2000
        a.plugins.set('fromA', 'a')
        b.plugins.set('shared', { n: 2 })
        b.plugins.set('with:colon/and slash', [1])
        await syncOnce(a.store, b.store)
        for (const d of [a, b]) {
            expect(Object.fromEntries(d.plugins.values)).toEqual({ shared: { n: 2 }, fromA: 'a', 'with:colon/and slash': [1] })
        }
    })

    it('removes a key on the other device when one removes it', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        b.plugins.remove('shared')
        const report = await syncOnce(a.store, b.store)
        expect(report.removedHere).toBe(1)
        expect(a.plugins.values.has('shared')).toBe(false)
        expect(b.plugins.values.has('shared')).toBe(false)
    })

    it('keeps the newer value of a key changed on both devices', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        b.plugins.set('shared', 'older, on B')
        await b.store.index()
        clock.now = 3000
        a.plugins.set('shared', 'newer, on A')
        await a.store.index()

        const report = await syncOnce(b.store, a.store)
        expect(report.conflicts).toContainEqual({ id: 'plugin:shared', kind: 'newest-wins', winner: 'remote' })
        expect(a.plugins.values.get('shared')).toBe('newer, on A')
        expect(b.plugins.values.get('shared')).toBe('newer, on A')
    })

    it('never puts plugin values into the database object', async () => {
        const { a, b } = await pairedDevices()
        await syncOnce(a.store, b.store)
        expect(Object.keys(a.host.db)).not.toContain('$pluginStorage')
        expect(Object.keys(b.host.db)).not.toContain('$pluginStorage')
    })
})

describe('deactivated characters', () => {
    it('stay deactivated on the other device, with their chats there too', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        await deactivate(a, 'alice', { trashedAt: 1500 })
        const report = await syncOnce(b.store, a.store)
        expect(report.removedHere).toBe(0)

        expect(active(b, 'alice')).toBeUndefined()
        expect(stubOf(b, 'alice')).toMatchObject({ chaId: 'alice', name: 'Alice', trashedAt: 1500 })
        expect((await archived(b, 'alice')).chats.map((c: any) => c.id)).toEqual(['a1', 'a2'])
        expect((await archived(b, 'alice')).chats[0].message).toEqual([{ role: 'user', data: 'hi' }])

        // Settled: nothing more to do, and no further rows are written.
        expect(await syncOnce(b.store, a.store)).toMatchObject({ pulled: 0, pushed: 0 })
        expect(b.archive.rows.size).toBe(1)
    })

    it('come back with their chats when activated on the other device', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        await deactivate(a, 'alice')
        await syncOnce(b.store, a.store)

        clock.now = 3000
        await activate(b, 'alice')
        active(b, 'alice').chats[0].message.push({ role: 'char', data: 'after coming back' })
        await syncOnce(b.store, a.store)

        expect(stubOf(a, 'alice')).toBeUndefined()
        expect(active(a, 'alice').chats.map((c: any) => c.id)).toEqual(['a1', 'a2'])
        expect(active(a, 'alice').chats[0].message.at(-1).data).toBe('after coming back')
        // The rows stay, as after an ordinary activation.
        expect(a.archive.rows.size).toBe(1)
    })

    it('come back on both devices when activated where they were deactivated', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        await deactivate(a, 'alice')
        await syncOnce(b.store, a.store)
        clock.now = 3000
        await activate(a, 'alice')
        await syncOnce(b.store, a.store)
        expect(stubOf(b, 'alice')).toBeUndefined()
        expect(active(b, 'alice').chats[0].message).toEqual([{ role: 'user', data: 'hi' }])
    })

    it('keep a chat the other device wrote while they were being deactivated', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        await deactivate(a, 'alice')
        active(b, 'alice').chats[0].message.push({ role: 'user', data: 'written on B meanwhile' })

        await syncOnce(b.store, a.store)
        for (const d of [a, b]) {
            expect(active(d, 'alice')).toBeUndefined()
            expect((await archived(d, 'alice')).chats[0].message.at(-1).data).toBe('written on B meanwhile')
        }
        // A stored the merged body in a new row; the one it made before is kept.
        expect(a.archive.rows.size).toBe(2)
        expect(await syncOnce(b.store, a.store)).toMatchObject({ pulled: 0, pushed: 0 })
    })

    it('come back from deletion when the other device deactivated them', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        await deactivate(a, 'alice')
        b.host.db.characters = b.host.db.characters.filter((c: any) => c.chaId !== 'alice')
        await syncOnce(b.store, a.store)
        expect(stubOf(b, 'alice')).toBeTruthy()
        expect((await archived(b, 'alice')).chats).toHaveLength(2)
    })

    it('carry a change to the stub itself, such as leaving the trash', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        await deactivate(a, 'alice', { trashedAt: 1500 })
        await syncOnce(b.store, a.store)
        clock.now = 3000
        delete stubOf(b, 'alice').trashedAt
        await syncOnce(b.store, a.store)
        expect(stubOf(a, 'alice').trashedAt).toBeUndefined()
        expect(a.archive.rows.size).toBe(1)
    })

    it('stop the pass instead of reading an unreadable row as a deletion', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        await deactivate(a, 'alice')
        await syncOnce(b.store, a.store)
        a.archive.rows.clear()
        await expect(syncOnce(b.store, a.store)).rejects.toThrow(/archive row missing/)
        expect(stubOf(b, 'alice')).toBeTruthy()
        expect(b.archive.rows.size).toBe(1)
    })
})

describe('device settings', () => {
    const settings = (d: Device) => ({ language: d.host.db.language, zoomsize: d.host.db.zoomsize, hotkeys: d.host.db.hotkeys })

    it('stay on each device both ways while the rest syncs', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        Object.assign(a.host.db, { language: 'ko', zoomsize: 120, hotkeys: [{ key: 'a' }], temperature: 10 })
        Object.assign(b.host.db, { language: 'en', zoomsize: 90 })
        let report = await syncOnce(b.store, a.store)
        expect(report.diverged).toBe(0)
        expect(settings(a)).toEqual({ language: 'ko', zoomsize: 120, hotkeys: [{ key: 'a' }] })
        expect(settings(b)).toEqual({ language: 'en', zoomsize: 90, hotkeys: undefined })
        expect(b.host.db.temperature).toBe(10)

        // Changed on the other side, and synced in the other direction.
        clock.now = 3000
        b.host.db.language = 'ja'
        delete a.host.db.zoomsize
        report = await syncOnce(a.store, b.store)
        expect(report).toMatchObject({ pulled: 0, pushed: 0, removedHere: 0, removedThere: 0 })
        expect(settings(a)).toEqual({ language: 'ko', zoomsize: undefined, hotkeys: [{ key: 'a' }] })
        expect(settings(b)).toEqual({ language: 'ja', zoomsize: 90, hotkeys: undefined })
    })

    it('stay on a device that adopts the other device on first sync', async () => {
        const clock = { now: 1000 }
        const a = device('A', { ...sampleDb(), language: 'ko', theme: 'waifu' }, clock)
        const b = device('B', { temperature: 1, language: 'en', theme: '', characters: [] }, clock)
        await syncOnce(b.store, a.store, { firstSync: 'adopt-remote' })
        expect([b.host.db.language, b.host.db.theme, b.host.db.temperature]).toEqual(['en', '', 80])
        expect(b.host.db.characters.map((c: any) => c.chaId)).toEqual(['alice', 'bob'])
        expect([a.host.db.language, a.host.db.theme]).toEqual(['ko', 'waifu'])

        const c = device('C', { temperature: 2, language: 'ja' }, clock)
        await syncOnce(c.store, a.store, { firstSync: 'adopt-local' })
        expect([a.host.db.language, a.host.db.temperature]).toEqual(['ko', 2])
        expect(c.host.db.language).toBe('ja')
    })
})

describe('data put back from a snapshot', () => {
    it("reads as this device's own newer edit and reaches the other device", async () => {
        const { a, b, clock } = await pairedDevices()
        const before = clone(b.host.db)
        clock.now = 2000
        a.host.db.temperature = 10
        active(a, 'alice').desc = 'changed on A'
        await syncOnce(b.store, a.store)
        expect(b.host.db.temperature).toBe(10)

        // What /api/sync/undo does on B: the stored data goes back as it was.
        clock.now = 3000
        b.host.db = clone(before)
        const report = await syncOnce(b.store, a.store)
        expect(report.conflicts.filter((c: any) => c.kind !== 'order-merged')).toEqual([])
        for (const d of [a, b]) {
            expect(d.host.db.temperature).toBe(80)
            expect(active(d, 'alice').desc).toBe('first')
        }
    })
})
