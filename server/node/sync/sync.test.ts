import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { decompose, compose, hashValue } = require('./entities.cjs')
const { SyncStore, createMemoryHost } = require('./store.cjs')
const { syncOnce } = require('./session.cjs')
const decide = require('./decide.cjs')

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

function sampleDb() {
    return {
        temperature: 80,
        formatingOrder: ['main', 'chats'],
        botPresetsId: 1,
        botPresets: [{ name: 'Default', temp: 1 }, { name: 'Creative', temp: 2 }],
        modules: [{ id: 'm1', name: 'Module one' }],
        characters: [
            {
                chaId: 'alice', name: 'Alice', desc: 'first', chatPage: 1,
                chats: [
                    { id: 'a1', name: 'Chat 1', message: [{ role: 'user', data: 'hi' }] },
                    { id: 'a2', name: 'Chat 2', message: [] },
                ],
            },
            {
                chaId: 'bob', name: 'Bob', desc: 'second', chatPage: 0,
                chats: [{ id: 'b1', name: 'Chat 1', message: [{ role: 'char', data: 'yo' }] }],
            },
        ],
    }
}

/** A device whose clock only moves when the test says so. */
function device(deviceId: string, db: unknown, clock: { now: number }) {
    const host = createMemoryHost({ deviceId, db: clone(db), now: () => clock.now })
    return { host, store: new SyncStore(host) }
}

const character = (host: any, chaId: string) => host.db.characters.find((c: any) => c.chaId === chaId)
const chat = (host: any, chaId: string, chatId: string) => character(host, chaId)?.chats.find((c: any) => c.id === chatId)
const same = (a: any, b: any) => hashValue(a.host.db) === hashValue(b.host.db)

/** Two devices that have already synced once and hold the sample data. */
async function pairedDevices() {
    const clock = { now: 1000 }
    const a = device('A', sampleDb(), clock)
    const b = device('B', {}, clock)
    await syncOnce(b.store, a.store, { firstSync: 'adopt-remote' })
    expect(same(a, b)).toBe(true)
    return { a, b, clock }
}

describe('entities', () => {
    it('puts a database back together unchanged', () => {
        const db = sampleDb()
        expect(hashValue(compose(decompose(db)))).toBe(hashValue(db))
    })

    it('keeps the selected preset when presets are reordered', () => {
        const entities = decompose(sampleDb())
        entities.set('list:botPresets', { field: 'name', order: ['Creative', 'Default'] })
        const db = compose(entities)
        expect(db.botPresets[db.botPresetsId].name).toBe('Creative')
    })

    it('keeps arrays without unique ids whole instead of dropping items', () => {
        const db = { ...sampleDb(), botPresets: [{ name: 'Same' }, { name: 'Same' }] }
        const entities = decompose(db)
        expect(entities.has('root:botPresets')).toBe(true)
        expect(compose(entities).botPresets).toHaveLength(2)
    })

    it('treats an absent key and an undefined value as the same content', () => {
        expect(hashValue({ a: 1, b: undefined })).toBe(hashValue({ a: 1 }))
    })
})

describe('first sync', () => {
    it('refuses to guess how to combine two devices that never synced', async () => {
        const clock = { now: 1000 }
        const a = device('A', sampleDb(), clock)
        const b = device('B', sampleDb(), clock)
        await expect(syncOnce(a.store, b.store)).rejects.toMatchObject({ code: 'FIRST_SYNC_CHOICE_REQUIRED' })
    })

    it('fills a fresh device from the other one', async () => {
        const clock = { now: 1000 }
        const server = device('S', sampleDb(), clock)
        const phone = device('P', { temperature: 70, characters: [], botPresets: [{ name: 'Default' }], botPresetsId: 0 }, clock)
        const report = await syncOnce(phone.store, server.store, { firstSync: 'adopt-remote' })
        expect(same(phone, server)).toBe(true)
        expect(hashValue(server.host.db)).toBe(hashValue(sampleDb()))
        expect(report.pushed).toBe(0)
        expect(report.diverged).toBe(0)
    })

    it('merges two devices that both hold data, keeping everything', async () => {
        const clock = { now: 1000 }
        const a = device('A', sampleDb(), clock)
        const other = sampleDb()
        other.temperature = 55
        other.characters = [{ chaId: 'carol', name: 'Carol', desc: '', chatPage: 0, chats: [{ id: 'c1', name: 'Chat 1', message: [] }] }]
        const b = device('B', other, clock)
        await syncOnce(a.store, b.store, { firstSync: 'merge-local' })
        expect(same(a, b)).toBe(true)
        expect(a.host.db.characters.map((c: any) => c.chaId).sort()).toEqual(['alice', 'bob', 'carol'])
        expect(a.host.db.temperature).toBe(80)
    })
})

describe('changes made while apart', () => {
    it('does nothing when nothing changed', async () => {
        const { a, b } = await pairedDevices()
        const report = await syncOnce(b.store, a.store)
        expect(report).toMatchObject({ pulled: 0, pushed: 0, removedHere: 0, removedThere: 0, diverged: 0 })
    })

    it('combines edits to different things', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        chat(a.host, 'alice', 'a1').message.push({ role: 'char', data: 'from A' })
        character(b.host, 'bob').desc = 'edited on B'
        b.host.db.characters.push({ chaId: 'dave', name: 'Dave', chatPage: 0, chats: [{ id: 'd1', name: 'Chat 1', message: [] }] })
        b.host.db.botPresets.push({ name: 'Made on B' })
        a.host.db.botPresets.push({ name: 'Made on A' })

        const report = await syncOnce(b.store, a.store)
        expect(same(a, b)).toBe(true)
        expect(report.conflicts.filter((c: any) => c.kind !== 'order-merged')).toEqual([])
        expect(chat(b.host, 'alice', 'a1').message).toHaveLength(2)
        expect(character(a.host, 'bob').desc).toBe('edited on B')
        expect(character(a.host, 'dave')).toBeTruthy()
        expect(a.host.db.botPresets.map((p: any) => p.name).sort()).toEqual(['Creative', 'Default', 'Made on A', 'Made on B'])
        expect(a.host.db.botPresets[a.host.db.botPresetsId].name).toBe('Creative')
    })

    it('keeps both versions of a chat edited on both devices', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        chat(a.host, 'alice', 'a1').message.push({ role: 'user', data: 'older, on A' })
        await a.store.index()
        clock.now = 3000
        chat(b.host, 'alice', 'a1').message.push({ role: 'user', data: 'newer, on B' })
        await b.store.index()

        const report = await syncOnce(b.store, a.store)
        expect(same(a, b)).toBe(true)
        expect(report.conflicts).toContainEqual({ id: 'chat:alice:a1', kind: 'chat-copy-kept', winner: 'local' })
        expect(chat(a.host, 'alice', 'a1').message.at(-1).data).toBe('newer, on B')
        const copies = character(a.host, 'alice').chats.filter((c: any) => c.name.includes('충돌 사본'))
        expect(copies).toHaveLength(1)
        expect(copies[0].message.at(-1).data).toBe('older, on A')
        // The copy is settled: syncing again changes nothing.
        expect(await syncOnce(b.store, a.store)).toMatchObject({ pulled: 0, pushed: 0 })
    })

    it('marks a conflict copy with the chat it came from and the device that lost', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        chat(a.host, 'alice', 'a1').message.push({ role: 'user', data: 'older, on A' })
        await a.store.index()
        clock.now = 3000
        chat(b.host, 'alice', 'a1').message.push({ role: 'user', data: 'newer, on B' })
        await b.store.index()

        await syncOnce(b.store, a.store, { deviceNames: { A: 'Phone', B: 'Desktop' }, now: () => 4242 })
        for (const d of [a, b]) {
            const [copy] = character(d.host, 'alice').chats.filter((c: any) => c.syncConflict)
            expect(copy.name).toBe('Chat 1 (충돌 사본)')
            expect(copy.syncConflict).toEqual({ of: 'a1', from: 'Phone', at: 4242 })
        }
        // Edited and synced again, the copy keeps its marker.
        clock.now = 5000
        character(a.host, 'alice').chats.find((c: any) => c.syncConflict).message.push({ role: 'user', data: 'later' })
        await syncOnce(a.store, b.store)
        const copy = character(b.host, 'alice').chats.find((c: any) => c.syncConflict)
        expect(copy.message.at(-1).data).toBe('later')
        expect(copy.syncConflict).toEqual({ of: 'a1', from: 'Phone', at: 4242 })
    })

    it('names the losing device by id when no name is known', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        chat(a.host, 'alice', 'a1').message.push({ role: 'user', data: 'on A' })
        await a.store.index()
        clock.now = 3000
        chat(b.host, 'alice', 'a1').message.push({ role: 'user', data: 'on B' })
        await b.store.index()
        await syncOnce(b.store, a.store)
        const copy = character(a.host, 'alice').chats.find((c: any) => c.syncConflict)
        expect(copy.syncConflict).toMatchObject({ of: 'a1', from: 'A' })
        expect(typeof copy.syncConflict.at).toBe('number')
    })

    it('carries a deletion to the other device', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        const alice = character(a.host, 'alice')
        alice.chats = alice.chats.filter((c: any) => c.id !== 'a2')
        alice.chatPage = 0
        a.host.db.characters = a.host.db.characters.filter((c: any) => c.chaId !== 'bob')

        await syncOnce(b.store, a.store)
        expect(same(a, b)).toBe(true)
        expect(chat(b.host, 'alice', 'a2')).toBeUndefined()
        expect(character(b.host, 'bob')).toBeUndefined()
    })

    it('keeps a character deleted on one device when the other wrote in it', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        a.host.db.characters = a.host.db.characters.filter((c: any) => c.chaId !== 'alice')
        chat(b.host, 'alice', 'a1').message.push({ role: 'user', data: 'still talking' })

        await syncOnce(b.store, a.store)
        expect(same(a, b)).toBe(true)
        expect(chat(a.host, 'alice', 'a1').message.at(-1).data).toBe('still talking')
        expect(chat(a.host, 'alice', 'a2')).toBeTruthy()
    })

    it('keeps the chats of a character edited on one device and deleted on the other', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        character(a.host, 'alice').desc = 'edited on A'
        b.host.db.characters = b.host.db.characters.filter((c: any) => c.chaId !== 'alice')

        await syncOnce(b.store, a.store)
        expect(same(a, b)).toBe(true)
        expect(character(b.host, 'alice').desc).toBe('edited on A')
        expect(character(b.host, 'alice').chats.map((c: any) => c.id)).toEqual(['a1', 'a2'])
        expect(chat(a.host, 'alice', 'a1').message).toEqual([{ role: 'user', data: 'hi' }])
    })

    it('takes the newer value of a setting changed on both devices', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        a.host.db.temperature = 10
        await a.store.index()
        clock.now = 3000
        b.host.db.temperature = 20
        await b.store.index()

        await syncOnce(a.store, b.store)
        expect(a.host.db.temperature).toBe(20)
        expect(same(a, b)).toBe(true)
    })

    it('settles three devices through one of them', async () => {
        const { a: server, b: phone, clock } = await pairedDevices()
        const tablet = device('T', {}, clock)
        await syncOnce(tablet.store, server.store, { firstSync: 'adopt-remote' })

        clock.now = 2000
        chat(phone.host, 'bob', 'b1').message.push({ role: 'user', data: 'from phone' })
        character(tablet.host, 'alice').desc = 'from tablet'
        await syncOnce(phone.store, server.store)
        await syncOnce(tablet.store, server.store)
        await syncOnce(phone.store, server.store)

        expect(same(phone, server)).toBe(true)
        expect(same(tablet, server)).toBe(true)
        expect(chat(tablet.host, 'bob', 'b1').message.at(-1).data).toBe('from phone')
        expect(character(phone.host, 'alice').desc).toBe('from tablet')
    })
})

describe('applying changes', () => {
    it('refuses when the entity being replaced changed in the meantime', async () => {
        const clock = { now: 1000 }
        const a = device('A', sampleDb(), clock)
        const planned = (await a.store.index()).entries.get('char:bob').h
        character(a.host, 'bob').desc = 'edited after planning'
        const result = await a.store.apply({
            expect: new Map([['char:bob', planned]]),
            upserts: new Map([['char:bob', { v: { body: { chaId: 'bob', name: 'Overwritten' }, selectedChat: 'b1', inlineChats: false } }]]),
        })
        expect(result.ok).toBe(false)
        expect(character(a.host, 'bob').desc).toBe('edited after planning')
    })

    it('is not blocked by an edit to something else', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        character(b.host, 'bob').desc = 'edited on B'
        const realApply = a.store.apply.bind(a.store)
        a.store.apply = async (change: any) => {
            // The user keeps typing in another chat while the pass runs.
            chat(a.host, 'alice', 'a2').message.push({ role: 'user', data: 'typed during sync' })
            return realApply(change)
        }
        const report = await syncOnce(a.store, b.store)
        expect(report.attempts).toBe(1)
        expect(character(a.host, 'bob').desc).toBe('edited on B')
        expect(chat(a.host, 'alice', 'a2').message).toHaveLength(1)
    })
})

describe('per-device rows', () => {
    it('splits the device map into one entity per device', () => {
        const db = { ...sampleDb(), risuPostDevices: { A: { chaId: 'alice', chatId: 'a1', at: 1 }, B: { chaId: 'bob', chatId: 'b1', at: 2 } } }
        const entities = decompose(db)
        expect(entities.get('device:A')).toEqual({ chaId: 'alice', chatId: 'a1', at: 1 })
        expect(entities.has('root:risuPostDevices')).toBe(false)
        expect(hashValue(compose(entities))).toBe(hashValue(db))
    })

    it('keeps both rows when each device changed only its own', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        a.host.db.risuPostDevices = { A: { chaId: 'alice', chatId: 'a2', at: 2000 } }
        b.host.db.risuPostDevices = { B: { chaId: 'bob', chatId: 'b1', at: 2000 } }
        const report = await syncOnce(a.store, b.store)
        expect(report.conflicts).toEqual([])
        expect(a.host.db.risuPostDevices).toEqual({ A: { chaId: 'alice', chatId: 'a2', at: 2000 }, B: { chaId: 'bob', chatId: 'b1', at: 2000 } })
        expect(b.host.db.risuPostDevices).toEqual(a.host.db.risuPostDevices)

        clock.now = 3000
        a.host.db.risuPostDevices.A = { chaId: 'bob', chatId: 'b1', at: 3000 }
        await syncOnce(b.store, a.store)
        expect(b.host.db.risuPostDevices.A.chaId).toBe('bob')
        expect(b.host.db.risuPostDevices.B.chaId).toBe('bob')
    })
})

describe('progress', () => {
    it('reports each step of a pass', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        character(b.host, 'bob').desc = 'edited on B'
        const steps: string[] = []
        await syncOnce(a.store, b.store, { onProgress: (phase: string, done: number, total: number) => steps.push(`${phase} ${done}/${total}`) })
        expect(steps).toEqual(['compare 0/1', 'compare 1/1', 'transfer 0/1', 'transfer 1/1', 'apply 0/2', 'apply 1/2', 'apply 2/2'])
    })

    it('names a conflict copy with the label it is given', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        chat(a.host, 'alice', 'a1').message.push({ role: 'user', data: 'on A' })
        clock.now = 3000
        chat(b.host, 'alice', 'a1').message.push({ role: 'user', data: 'on B' })
        await syncOnce(a.store, b.store, { copyLabel: 'conflict copy' })
        expect(character(a.host, 'alice').chats.map((c: any) => c.name)).toContain('Chat 1 (conflict copy)')
    })
})

// "Ask every time" (decide.cjs): nothing is applied until the user answers,
// and an answer only applies to the data it was given for.
describe('asking before applying', () => {
    /** Paired devices that then each changed things: A edits a chat older, B newer, plus one-sided edits. */
    async function diverged() {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        a.host.db.temperature = 10                                   // both: setting
        chat(a.host, 'alice', 'a1').message.push({ role: 'user', data: 'on A' }) // both: chat
        character(a.host, 'bob').desc = 'only on A'                  // A only
        await a.store.index()
        clock.now = 3000
        b.host.db.temperature = 20
        chat(b.host, 'alice', 'a1').message.push({ role: 'user', data: 'on B' })
        b.host.db.modules.push({ id: 'm2', name: 'Made on B' })      // B only
        await b.store.index()
        return { a, b, clock }
    }
    const snapshot = (d: any) => hashValue(d.host.db)
    const ask = async (a: any, b: any) => {
        const result = await syncOnce(a.store, b.store, { ask: true })
        expect(result.question).toBeTruthy()
        return result.question
    }
    const answer = (a: any, b: any, question: any, choice: string, picks = {}) =>
        syncOnce(a.store, b.store, { decision: { signature: question.signature, choice, picks } })

    it('asks instead of applying, and leaves both devices as they were', async () => {
        const { a, b } = await diverged()
        const [beforeA, beforeB] = [snapshot(a), snapshot(b)]
        const baseBefore = JSON.stringify([...a.store.getBase('B')])
        const question = await ask(a, b)
        expect(snapshot(a)).toBe(beforeA)
        expect(snapshot(b)).toBe(beforeB)
        expect(JSON.stringify([...a.store.getBase('B')])).toBe(baseBefore)
        expect(question.counts).toEqual({ local: 1, remote: 1, both: 2 })
        expect(question.kinds).toEqual({ local: { character: 1 }, remote: { module: 1 }, both: { setting: 1, chat: 1 } })
        expect(question.discard).toEqual({ local: 3, remote: 3 })
        const chatItem = question.conflicts.find((c: any) => c.id === 'chat:alice:a1')
        expect(chatItem).toMatchObject({ kind: 'chat', name: 'Chat 1', parent: 'Alice', choices: ['local', 'remote', 'both'] })
        expect(chatItem.local).toMatchObject({ at: 2000, deleted: false, messages: 2, last: 'on A' })
        expect(chatItem.remote).toMatchObject({ at: 3000, messages: 2, last: 'on B' })
        expect(question.conflicts.find((c: any) => c.id === 'root:temperature')).toMatchObject({ kind: 'setting', name: 'temperature', choices: ['local', 'remote'] })
        // Asking again about the same data is the same question.
        expect((await ask(a, b)).signature).toBe(question.signature)
    })

    it('does not ask when nothing differs', async () => {
        const { a, b } = await pairedDevices()
        const result = await syncOnce(a.store, b.store, { ask: true })
        expect(result.question).toBeUndefined()
        expect(result).toMatchObject({ pulled: 0, pushed: 0 })
    })

    it("neither asks nor applies when only other devices' open-chat rows differ", async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        a.host.db.risuPostDevices = { A: { chaId: 'alice', chatId: 'a1', at: 2000 } }
        const before = snapshot(b)
        const result = await syncOnce(a.store, b.store, { ask: true })
        expect(result).toMatchObject({ quiet: true })
        expect(snapshot(b)).toBe(before)
        // Those rows travel with the next answered pass.
        b.host.db.temperature = 5
        const question = await ask(a, b)
        expect(question.counts).toEqual({ local: 0, remote: 1, both: 0 })
        await answer(a, b, question, 'merge-local')
        expect(b.host.db.risuPostDevices.A.chaId).toBe('alice')
        expect(same(a, b)).toBe(true)
    })

    it('merges with this device first where both changed (chats keep the other as a copy)', async () => {
        const { a, b } = await diverged()
        const report = await answer(a, b, await ask(a, b), 'merge-local')
        expect(report.question).toBeUndefined()
        expect(same(a, b)).toBe(true)
        expect(a.host.db.temperature).toBe(10)
        expect(chat(a.host, 'alice', 'a1').message.at(-1).data).toBe('on A')
        const copy = character(a.host, 'alice').chats.find((c: any) => c.syncConflict)
        expect(copy.message.at(-1).data).toBe('on B')
        expect(character(b.host, 'bob').desc).toBe('only on A')
        expect(a.host.db.modules.map((m: any) => m.id)).toEqual(['m1', 'm2'])
    })

    it('merges with the other device first where both changed', async () => {
        const { a, b } = await diverged()
        await answer(a, b, await ask(a, b), 'merge-remote')
        expect(same(a, b)).toBe(true)
        expect(a.host.db.temperature).toBe(20)
        expect(chat(a.host, 'alice', 'a1').message.at(-1).data).toBe('on B')
        expect(character(a.host, 'alice').chats.find((c: any) => c.syncConflict).message.at(-1).data).toBe('on A')
        expect(character(b.host, 'bob').desc).toBe('only on A')
        expect(a.host.db.modules).toHaveLength(2)
    })

    it("makes this device equal to the other, discarding this device's changes", async () => {
        const { a, b, clock } = await diverged()
        a.host.db.characters.push({ chaId: 'eve', name: 'Eve', chatPage: 0, chats: [{ id: 'e1', name: 'Chat 1', message: [] }] })
        b.host.db.characters = b.host.db.characters.filter((c: any) => c.chaId !== 'bob')
        clock.now = 4000
        const bBefore = snapshot(b)
        const question = await ask(a, b)
        await answer(a, b, question, 'take-remote')
        expect(snapshot(b)).toBe(bBefore)
        expect(same(a, b)).toBe(true)
        expect(character(a.host, 'eve')).toBeUndefined()
        expect(character(a.host, 'bob')).toBeUndefined()
        expect(a.host.db.temperature).toBe(20)
        expect(character(a.host, 'alice').chats).toHaveLength(2)
    })

    it('makes the other device equal to this one, discarding its changes', async () => {
        const { a, b } = await diverged()
        const aBefore = snapshot(a)
        await answer(a, b, await ask(a, b), 'take-local')
        expect(snapshot(a)).toBe(aBefore)
        expect(same(a, b)).toBe(true)
        expect(b.host.db.temperature).toBe(10)
        expect(b.host.db.modules.map((m: any) => m.id)).toEqual(['m1'])
        expect(character(b.host, 'alice').chats.filter((c: any) => c.syncConflict)).toEqual([])
    })

    it('"later" changes nothing and keeps the question', async () => {
        const { a, b } = await diverged()
        const [beforeA, beforeB] = [snapshot(a), snapshot(b)]
        const question = await ask(a, b)
        const result = await answer(a, b, question, 'later')
        expect(result.question.signature).toBe(question.signature)
        expect([snapshot(a), snapshot(b)]).toEqual([beforeA, beforeB])
    })

    it('applies a pick per item over the general rule', async () => {
        const { a, b } = await diverged()
        const question = await ask(a, b)
        // This device first, except the setting, and the chat without a copy.
        await answer(a, b, question, 'merge-local', { 'root:temperature': 'remote', 'chat:alice:a1': 'local' })
        expect(same(a, b)).toBe(true)
        expect(a.host.db.temperature).toBe(20)
        expect(chat(a.host, 'alice', 'a1').message.at(-1).data).toBe('on A')
        expect(character(a.host, 'alice').chats.filter((c: any) => c.syncConflict)).toEqual([])
    })

    it('keeps both versions of a chat when asked to', async () => {
        const { a, b } = await diverged()
        await answer(a, b, await ask(a, b), 'merge-remote', { 'chat:alice:a1': 'both' })
        expect(chat(a.host, 'alice', 'a1').message.at(-1).data).toBe('on B')
        expect(character(b.host, 'alice').chats.find((c: any) => c.syncConflict).message.at(-1).data).toBe('on A')
    })

    it('lets a deletion win when that side is picked', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        b.host.db.modules = []
        a.host.db.modules[0].name = 'Renamed on A'
        const question = await ask(a, b)
        const item = question.conflicts.find((c: any) => c.id === 'item:modules:m1')
        expect(item.remote.deleted).toBe(true)
        expect(item.choices).toEqual(['local', 'remote'])
        await answer(a, b, question, 'merge-local', { 'item:modules:m1': 'remote' })
        expect(a.host.db.modules).toEqual([])
        expect(same(a, b)).toBe(true)
    })

    it('never lets a picked deletion take a character with it', async () => {
        const { a, b, clock } = await pairedDevices()
        clock.now = 2000
        b.host.db.characters = b.host.db.characters.filter((c: any) => c.chaId !== 'bob')
        character(a.host, 'bob').desc = 'edited on A'
        const question = await ask(a, b)
        expect(question.conflicts.find((c: any) => c.id === 'char:bob').choices).toEqual([])
        // A pick the screen never offers is ignored here too (sanitizeDecision drops it first).
        await answer(a, b, question, 'merge-remote', { 'char:bob': 'remote' })
        expect(character(b.host, 'bob').desc).toBe('edited on A')
    })

    it('asks again instead of applying when the data changed after the question', async () => {
        const { a, b, clock } = await diverged()
        const question = await ask(a, b)
        clock.now = 5000
        b.host.db.temperature = 99
        const [beforeA, beforeB] = [snapshot(a), snapshot(b)]
        const result = await answer(a, b, question, 'merge-local')
        expect(result.stale).toBe(true)
        expect(result.question.signature).not.toBe(question.signature)
        expect([snapshot(a), snapshot(b)]).toEqual([beforeA, beforeB])
        // The new question can be answered.
        await answer(a, b, result.question, 'merge-remote')
        expect(a.host.db.temperature).toBe(99)
    })

    it('keeps the same question when only open-chat rows changed meanwhile', async () => {
        const { a, b, clock } = await diverged()
        const question = await ask(a, b)
        clock.now = 5000
        a.host.db.risuPostDevices = { A: { chaId: 'bob', chatId: 'b1', at: 5000 } }
        await answer(a, b, question, 'merge-local')
        expect(same(a, b)).toBe(true)
        expect(b.host.db.risuPostDevices.A.chaId).toBe('bob')
    })

    it('writes nothing once this device goes to rest', async () => {
        const { a, b } = await diverged()
        const [beforeA, beforeB] = [snapshot(a), snapshot(b)]
        const question = await ask(a, b)
        await expect(syncOnce(a.store, b.store, {
            decision: { signature: question.signature, choice: 'merge-local', picks: {} }, stopped: () => true,
        })).rejects.toMatchObject({ code: 'SYNC_PAUSED' })
        expect([snapshot(a), snapshot(b)]).toEqual([beforeA, beforeB])
    })

    it('reads the same question from the other side, and turns its answer back', async () => {
        const { a, b } = await diverged()
        const question = await ask(a, b)
        const seenOnB = decide.flipQuestion(question)
        expect(seenOnB.counts).toEqual({ local: 1, remote: 1, both: 2 })
        expect(seenOnB.kinds.local).toEqual({ module: 1 })
        expect(seenOnB.discard).toEqual({ local: 3, remote: 3 })
        expect(seenOnB.conflicts.find((c: any) => c.id === 'chat:alice:a1').local.last).toBe('on B')
        // On B: "this device (B) first", but the setting from "the other" (A).
        const fromB = decide.sanitizeDecision({ signature: seenOnB.signature, choice: 'merge-local', picks: { 'root:temperature': 'remote' } }, seenOnB)
        const forA = decide.flipDecision(fromB)
        expect(forA).toMatchObject({ choice: 'merge-remote', picks: { 'root:temperature': 'local' } })
        await syncOnce(a.store, b.store, { decision: forA })
        expect(a.host.db.temperature).toBe(10)
        expect(chat(a.host, 'alice', 'a1').message.at(-1).data).toBe('on B')
        for (const [choice, back] of [['take-remote', 'take-local'], ['take-local', 'take-remote'], ['later', 'later']]) {
            expect(decide.flipDecision({ signature: 's', choice, picks: {} }).choice).toBe(back)
        }
    })

    it('drops answers it does not know and picks the item does not offer', () => {
        const question = { conflicts: [{ id: 'chat:x:1', choices: ['local', 'remote', 'both'] }, { id: 'root:t', choices: ['local', 'remote'] }] }
        expect(decide.sanitizeDecision({ signature: 's', choice: 'everything' }, question)).toBeNull()
        expect(decide.sanitizeDecision({ signature: 's', choice: 'merge-local', picks: { 'chat:x:1': 'both', 'root:t': 'both', 'root:u': 'local' } }, question).picks)
            .toEqual({ 'chat:x:1': 'both' })
        expect(decide.sanitizeDecision({ signature: 's', choice: 'take-local', picks: { 'chat:x:1': 'local' } }, question).picks).toEqual({})
    })

    describe('recently used device first', () => {
        const MIN = 60_000
        const clock = (offset = 0, uncertainty = 0) => ({ offset, uncertainty })

        it('picks the device used more recently, either way', () => {
            expect(decide.recentOf({ localAt: 10 * MIN, remoteAt: 2 * MIN, clock: clock() })).toMatchObject({ winner: 'local', reason: null })
            expect(decide.recentOf({ localAt: 2 * MIN, remoteAt: 10 * MIN, clock: clock() })).toMatchObject({ winner: 'remote', reason: null })
        })

        it('cannot tell when a last use is unknown or the two are close', () => {
            expect(decide.recentOf({ localAt: null, remoteAt: 10 * MIN, clock: clock() })).toMatchObject({ winner: null, reason: 'missing' })
            expect(decide.recentOf({ localAt: 10 * MIN, remoteAt: null, clock: clock() })).toMatchObject({ winner: null, reason: 'missing' })
            // No clock reading from the other device: its time cannot be compared.
            expect(decide.recentOf({ localAt: 10 * MIN, remoteAt: 2 * MIN, clock: null })).toMatchObject({ winner: null, reason: 'missing' })
            expect(decide.recentOf({ localAt: 10 * MIN, remoteAt: 9 * MIN, clock: clock() })).toMatchObject({ winner: null, reason: 'close' })
            expect(decide.RECENT_MARGIN_MS).toBe(2 * MIN)
            // A slow round trip widens what counts as close.
            expect(decide.recentOf({ localAt: 10 * MIN, remoteAt: 7 * MIN, clock: clock(0, 2 * MIN) })).toMatchObject({ winner: null, reason: 'close' })
        })

        it('corrects for the other device running its clock differently', () => {
            // The other clock is an hour ahead: its "last used" reading of
            // 60+50 min is 50 min here, earlier than this device's 55.
            const recent = decide.recentOf({ localAt: 55 * MIN, remoteAt: 110 * MIN, clock: clock(60 * MIN) })
            expect(recent).toMatchObject({ local: 55 * MIN, remote: 50 * MIN, winner: 'local' })
        })

        it('turns the answer into "this device first" or "the other first", and refuses when unsure', () => {
            const question = (winner: any) => ({ recent: { winner } })
            expect(decide.resolveRecent({ choice: 'merge-recent' }, question('remote'))).toMatchObject({ choice: 'merge-remote', via: 'merge-recent' })
            expect(decide.resolveRecent({ choice: 'merge-recent', recentWinner: 'local' }, question('local'))).toMatchObject({ choice: 'merge-local' })
            expect(() => decide.resolveRecent({ choice: 'merge-recent' }, question(null))).toThrow(expect.objectContaining({ code: 'RECENT_UNCERTAIN' }))
            expect(() => decide.resolveRecent({ choice: 'merge-recent' }, {})).toThrow(expect.objectContaining({ code: 'RECENT_UNCERTAIN' }))
            expect(() => decide.resolveRecent({ choice: 'merge-recent', recentWinner: 'local' }, question('remote'))).toThrow(expect.objectContaining({ code: 'RECENT_CHANGED' }))
            expect(decide.resolveRecent({ choice: 'take-local' }, question(null))).toEqual({ choice: 'take-local' })
            // Kept through to the record of what was applied.
            expect(decide.sanitizeDecision({ signature: 's', choice: 'merge-local', via: 'merge-recent' }, {}).via).toBe('merge-recent')
        })

        it('comes out the same on both devices', () => {
            const recent = decide.recentOf({ localAt: 20 * MIN, remoteAt: 90 * MIN, clock: clock(60 * MIN) })
            expect(recent.winner).toBe('remote') // the other device's 90 is 30 here
            const onA = { signature: 's', counts: { local: 0, remote: 0, both: 0 }, kinds: { local: {}, remote: {}, both: {} }, discard: { local: 0, remote: 0 }, conflicts: [], recent }
            const onB = decide.flipQuestion(onA)
            // B, in its own clock: itself at 90, A at 20+60.
            expect(onB.recent).toMatchObject({ local: 90 * MIN, remote: 80 * MIN, offset: -60 * MIN, winner: 'local' })
            const resolvedOnA = decide.resolveRecent({ signature: 's', choice: 'merge-recent' }, onA)
            const resolvedOnB = decide.resolveRecent({ signature: 's', choice: 'merge-recent' }, onB)
            expect(resolvedOnA.choice).toBe('merge-remote')
            expect(resolvedOnB.choice).toBe('merge-local')
            expect(decide.flipDecision(decide.sanitizeDecision(resolvedOnB, onB)).choice).toBe(resolvedOnA.choice)
            expect(decide.flipQuestion(onB).recent).toEqual(recent)
        })

        for (const winner of ['local', 'remote'] as const) {
            it(`lets the more recently used device win where both changed, keeping everything else (${winner})`, async () => {
                const { a, b } = await diverged()
                const question = await ask(a, b)
                const { choice } = decide.resolveRecent({ choice: 'merge-recent' }, { ...question, recent: { winner } })
                await answer(a, b, question, choice)
                expect(same(a, b)).toBe(true)
                expect(a.host.db.temperature).toBe(winner === 'local' ? 10 : 20)
                expect(chat(a.host, 'alice', 'a1').message.at(-1).data).toBe(winner === 'local' ? 'on A' : 'on B')
                // Not overlapping: both survive.
                expect(character(a.host, 'bob').desc).toBe('only on A')
                expect(a.host.db.modules.map((m: any) => m.id)).toEqual(['m1', 'm2'])
            })
        }
    })

    it('counts a reorder only when nothing else changed', () => {
        const entries = (pairs: [string, string | null][]) => new Map(pairs.map(([id, h]) => [id, { h, t: 1 }]))
        const base = new Map([['list:characters', 'o1'], ['char:x', 'c1']])
        const reorderOnly = decide.classify(entries([['list:characters', 'o2'], ['char:x', 'c1']]), entries([['list:characters', 'o1'], ['char:x', 'c1']]), base)
        expect(reorderOnly.items).toHaveLength(1)
        expect(decide.kindOf('list:characters')).toBe('order')
        expect(decide.kindOf('item:hypaV3Presets:p')).toBe('memoryPreset')
        expect(decide.kindOf('item:setupBundles:b1')).toBe('setupBundle')
        expect(decide.kindOf('root:setupBundleActiveId')).toBe('setting')
    })
})

describe('when a device was really used (0.6.0)', () => {
    it('dates only real changes made here: not a re-save, a selected chat, a device row, the first look or what sync wrote', async () => {
        const { a, b, clock } = await pairedDevices()
        // Neither has a dated change yet: A's data was there before its first look.
        expect(a.store.lastUsedAt()).toBeNull()
        expect(b.store.lastUsedAt()).toBeNull()

        clock.now = 2000
        a.host.db = clone(a.host.db)
        character(a.host, 'alice').chatPage = 0
        character(a.host, 'alice').lastInteraction = 2000
        a.host.db.risuPostDevices = { A: { chat: 'a1' } }
        let index = await a.store.index()
        expect(a.store.lastUsedAt()).toBeNull()
        expect(index.entries.get('char:alice').m).toBeUndefined()

        clock.now = 3000
        character(a.host, 'alice').desc = 'changed'
        index = await a.store.index()
        expect(index.entries.get('char:alice').m).toBe(3000)
        expect(index.entries.get('chat:alice:a1').m).toBeUndefined()
        expect(a.store.lastUsedAt()).toBe(3000)
        // Nothing that is only kept here travels.
        expect(Object.keys(index.entries.get('char:alice')).sort()).toEqual(['h', 'l', 'm', 't'])

        clock.now = 4000
        await syncOnce(b.store, a.store)
        expect(character(b.host, 'alice').desc).toBe('changed')
        // B holds when it really changed (on A), and taking it is no use of B.
        expect((await b.store.index()).entries.get('char:alice').m).toBe(3000)
        expect(b.store.lastUsedAt()).toBeNull()
        expect(a.store.lastUsedAt()).toBe(3000)
    })

    it('dates a change by when its storage was written, not when it was noticed', async () => {
        const clock = { now: 1000 }
        let written = 0
        const host = createMemoryHost({ deviceId: 'A', db: sampleDb(), now: () => clock.now, changedAt: () => written })
        const store = new SyncStore(host)
        await store.index()
        written = 5000
        host.db = { ...clone(host.db), temperature: 1 }
        clock.now = 9000
        expect((await store.index()).entries.get('root:temperature').m).toBe(5000)
        // Deleting is a change too.
        written = 9500
        host.db = { ...clone(host.db), modules: [] }
        clock.now = 9900
        const index = await store.index()
        expect(index.entries.get('item:modules:m1')).toMatchObject({ h: null, m: 9500 })
        expect(store.lastUsedAt()).toBe(9500)
    })

    it('refuses to write when the guard says no, and changes nothing', async () => {
        const { a, b } = await pairedDevices()
        a.host.db.temperature = 1
        const before = clone(b.host.db)
        await expect(syncOnce(b.store, a.store, { auto: {}, ready: () => false })).rejects.toMatchObject({ code: 'SYNC_NOT_READY', side: 'local' })
        expect(b.host.db).toEqual(before)
        const result = await b.store.apply({ upserts: new Map([['root:temperature', { v: 5 }]]), guard: () => false })
        expect(result).toMatchObject({ ok: false, refused: 'screen' })
        expect(b.host.db).toEqual(before)
    })
})

describe('automatic sync (0.6.0)', () => {
    const dated = (written: { at: number }) => (deviceId: string, db: unknown, clock: { now: number }) => {
        const host = createMemoryHost({ deviceId, db: clone(db), now: () => clock.now, changedAt: () => written.at })
        return { host, store: new SyncStore(host) }
    }
    async function pairedDated() {
        const clock = { now: 1000 }
        const aWritten = { at: 1000 }
        const bWritten = { at: 1000 }
        const a = dated(aWritten)('A', sampleDb(), clock)
        const b = dated(bWritten)('B', {}, clock)
        await syncOnce(b.store, a.store, { firstSync: 'adopt-remote' })
        return { a, b, clock, aWritten, bWritten }
    }

    for (const later of ['A', 'B'] as const) {
        it(`lets the device that changed it later win where both changed (${later} later), even if it was noticed first`, async () => {
            const { a, b, clock, aWritten, bWritten } = await pairedDated()
            const [first, firstWritten, second, secondWritten] = later === 'A' ? [b, bWritten, a, aWritten] : [a, aWritten, b, bWritten]
            // The later change is noticed first; the earlier one only afterwards.
            secondWritten.at = 20_000
            second.host.db.temperature = 2
            clock.now = 21_000
            await second.store.index()
            firstWritten.at = 10_000
            first.host.db.temperature = 1
            clock.now = 30_000
            await first.store.index()
            const report = await syncOnce(b.store, a.store, { auto: {} })
            expect(a.host.db.temperature).toBe(2)
            expect(b.host.db.temperature).toBe(2)
            expect(report.uncertain).toBe(0)
            expect(report.auto).toBe(true)
            expect(report.conflicts).toContainEqual({ id: 'root:temperature', kind: 'newest-wins', winner: later === 'B' ? 'local' : 'remote' })
        })
    }

    it("reads the other device's times in this device's clock", async () => {
        const { a, b, clock, aWritten, bWritten } = await pairedDated()
        // A's clock runs 100 s ahead: its change at 110 000 was at 10 000 here.
        aWritten.at = 110_000
        clock.now = 110_000
        a.host.db.temperature = 1
        await a.store.index()
        bWritten.at = 20_000
        b.host.db.temperature = 2
        clock.now = 25_000
        await b.store.index()
        const report = await syncOnce(b.store, a.store, { auto: {}, clock: { offset: 100_000, uncertainty: 0 } })
        expect(a.host.db.temperature).toBe(2)
        expect(report.uncertain).toBe(0)
        // What A took carries B's time in A's clock.
        expect((await a.store.index()).entries.get('root:temperature').m).toBe(120_000)
    })

    it('keeps everything when it cannot tell which change came later, and says so', async () => {
        const { a, b, clock, aWritten, bWritten } = await pairedDated()
        aWritten.at = 10_000
        bWritten.at = 11_000
        clock.now = 12_000
        a.host.db.temperature = 1
        b.host.db.temperature = 2
        chat(a.host, 'alice', 'a1').message.push({ role: 'user', data: 'on A' })
        chat(b.host, 'alice', 'a1').message.push({ role: 'user', data: 'on B' })
        const report = await syncOnce(b.store, a.store, { auto: {} })
        expect(same(a, b)).toBe(true)
        expect(report.uncertain).toBe(2)
        expect(report.conflicts).toContainEqual(expect.objectContaining({ id: 'chat:alice:a1', kind: 'chat-copy-kept', uncertain: true }))
        const texts = character(a.host, 'alice').chats.map((c: any) => c.message.at(-1)?.data)
        expect(texts).toEqual(expect.arrayContaining(['on A', 'on B']))
        expect(report.names['chat:alice:a1']).toBe('Chat 1')
    })

    it('cannot tell without both times', () => {
        const clock = { offset: 0, uncertainty: 0 }
        expect(decide.changeOrder({ localAt: undefined, remoteAt: 5, clock })).toBeNull()
        expect(decide.changeOrder({ localAt: 5, remoteAt: 5000, clock: null })).toBeNull()
        expect(decide.changeOrder({ localAt: 1, remoteAt: 10_000, clock })).toBe('remote')
        expect(decide.changeOrder({ localAt: 10_000, remoteAt: 1, clock: { offset: 0, uncertainty: 20_000 } })).toBeNull()
        expect(decide.changeOrder({ localAt: 10_000, remoteAt: 1, clock, margin: 0 })).toBe('local')
    })
})

describe("other devices' open-chat rows (0.6.0)", () => {
    function rowsHost(deviceId: string, db: unknown, clock: { now: number }) {
        const host: any = createMemoryHost({ deviceId, db: clone(db), now: () => clock.now })
        host.rows = {} as Record<string, unknown>
        host.writes = 0
        const readFullDb = host.readFullDb
        const replaceFullDb = host.replaceFullDb
        host.readFullDb = async () => {
            const db = await readFullDb()
            return Object.keys(host.rows).length ? { ...db, risuPostDevices: { ...(db.risuPostDevices ?? {}), ...host.rows } } : db
        }
        host.replaceFullDb = async (next: any) => {
            host.writes++
            const { risuPostDevices, ...rest } = next
            host.rows = Object.fromEntries(Object.entries(risuPostDevices ?? {}).filter(([id]) => id !== deviceId))
            const own = risuPostDevices?.[deviceId]
            await replaceFullDb(own === undefined ? rest : { ...rest, risuPostDevices: { [deviceId]: own } })
        }
        host.replaceDeviceRows = (rows: Record<string, unknown>) => { host.rows = { ...host.rows, ...rows } }
        return { host, store: new SyncStore(host) }
    }

    it('writes no database when only another device\'s row changed, and still carries the row', async () => {
        const clock = { now: 1000 }
        const a = rowsHost('A', sampleDb(), clock)
        const b = rowsHost('B', {}, clock)
        await syncOnce(b.store, a.store, { firstSync: 'adopt-remote' })
        const writes = { a: a.host.writes, b: b.host.writes }
        clock.now = 2000
        a.host.db.risuPostDevices = { A: { chaId: 'alice', chatId: 'a1', at: 2000 } }
        const report = await syncOnce(b.store, a.store)
        expect(report).toMatchObject({ pulled: 1, rowsPulled: 1, pushed: 0 })
        expect(b.host.writes).toBe(writes.b)
        expect(a.host.writes).toBe(writes.a)
        expect(b.host.rows).toEqual({ A: { chaId: 'alice', chatId: 'a1', at: 2000 } })
        expect((await syncOnce(b.store, a.store)).pulled).toBe(0)

        // Together with anything else, the database is written as before.
        clock.now = 3000
        a.host.db.risuPostDevices = { A: { chaId: 'bob', chatId: 'b1', at: 3000 } }
        a.host.db.temperature = 5
        expect(await syncOnce(b.store, a.store)).toMatchObject({ pulled: 2, rowsPulled: 1 })
        expect(b.host.writes).toBe(writes.b + 1)
        expect(b.host.db.temperature).toBe(5)
        expect(b.host.db.risuPostDevices).toBeUndefined()
        expect(b.host.rows).toEqual({ A: { chaId: 'bob', chatId: 'b1', at: 3000 } })
    })

    it('writes nothing for values this device already holds', async () => {
        const { b } = await pairedDevices()
        const before = clone(b.host.db)
        const index = await b.store.index()
        const result = await b.store.apply({ expect: new Map([['root:temperature', index.entries.get('root:temperature').h]]), upserts: new Map([['root:temperature', { v: 80, t: 5 }]]) })
        expect(result.ok).toBe(true)
        expect(b.host.db).toEqual(before)
    })
})

describe('lastInteraction (0.6.0): goes along, never syncs alone', () => {
    async function counted() {
        const { a, b, clock } = await pairedDevices()
        const writes = { a: 0, b: 0 }
        for (const [name, d] of [['a', a], ['b', b]] as const) {
            const replace = d.host.replaceFullDb
            d.host.replaceFullDb = async (next: unknown) => { writes[name]++; return replace(next) }
        }
        return { a, b, clock, writes }
    }

    it('opening a chat alone (only lastInteraction changed) moves nothing and writes nothing', async () => {
        const { a, b, writes } = await counted()
        character(a.host, 'alice').lastInteraction = 5000
        const report = await syncOnce(b.store, a.store)
        expect(report).toMatchObject({ pulled: 0, pushed: 0 })
        expect(writes).toEqual({ a: 0, b: 0 })
        expect(character(b.host, 'alice').lastInteraction).toBeUndefined()
    })

    it('a chat that moves takes its character\'s later lastInteraction along, either way', async () => {
        const { a, b } = await counted()
        character(b.host, 'alice').lastInteraction = 3000
        character(a.host, 'alice').lastInteraction = 5000
        chat(a.host, 'alice', 'a1').message.push({ role: 'user', data: 'sent on A' })
        expect((await syncOnce(b.store, a.store)).pulled).toBe(1)
        expect(chat(b.host, 'alice', 'a1').message.at(-1).data).toBe('sent on A')
        expect(character(b.host, 'alice').lastInteraction).toBe(5000)
        // The receiver's own value stays when it is later.
        character(b.host, 'bob').lastInteraction = 9000
        character(a.host, 'bob').lastInteraction = 7000
        chat(a.host, 'bob', 'b1').message.push({ role: 'user', data: 'sent on A' })
        await syncOnce(b.store, a.store)
        expect(character(b.host, 'bob').lastInteraction).toBe(9000)
    })

    it('a character changed on both keeps the later lastInteraction on the side that takes it', async () => {
        const { a, b, clock } = await counted()
        clock.now = 2000
        character(a.host, 'alice').desc = 'A'
        character(a.host, 'alice').lastInteraction = 8000
        await a.store.index()
        clock.now = 3000
        character(b.host, 'alice').desc = 'B'
        character(b.host, 'alice').lastInteraction = 4000
        await b.store.index()
        // B changed it last (t): B's version wins, A takes it and keeps its later time.
        await syncOnce(b.store, a.store)
        expect(character(a.host, 'alice').desc).toBe('B')
        expect(character(a.host, 'alice').lastInteraction).toBe(8000)
    })

    it('characters without lastInteraction (older data) are left as they are', async () => {
        const { a, b } = await counted()
        chat(a.host, 'alice', 'a1').message.push({ role: 'user', data: 'old data' })
        await syncOnce(b.store, a.store)
        expect('lastInteraction' in character(b.host, 'alice')).toBe(false)
        expect('lastInteraction' in character(a.host, 'alice')).toBe(false)
    })
})
