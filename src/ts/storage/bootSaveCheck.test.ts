import { describe, expect, test, vi } from 'vitest'

// Same mocks as chatGuards.test.ts: risuSave's normalizeJSON is pure, its
// module's other imports are not needed here.
vi.mock('./database.svelte', () => ({}))
vi.mock('./chatStorage', () => ({}))
vi.mock('../globalApi.svelte', () => ({ forageStorage: { realStorage: null } }))

const { normalizeJSON } = await import('./risuSave')
const { bootIdBaseline, bootRootBaseline, idChangesSince, rootChangesSince } = await import('./bootSaveCheck')

const clone = <T>(v: T): T => structuredClone(v)

function db() {
    return {
        characters: [
            { chaId: 'a', name: 'A', chats: [{ id: 'a1', _stub: true }, { id: 'a2', _stub: true }] },
            { chaId: 'b', name: 'B', chats: [{ id: 'b1', _stub: true }] },
        ],
        modules: [{ id: 'm1', name: 'M' }],
        botPresets: [{ name: 'P' }],
        plugins: [{ name: 'p', script: 'x', realArg: { n: 1 }, enabled: true }],
        pluginCustomStorage: {},
        language: 'ko',
        personas: [{ id: 'u1', name: 'me' }],
    } as any
}

/** What bootstrap does to every chat before the loop starts (convertStubsToPlaceholders). */
function placeholders(d: any) {
    for (const c of d.characters) c.chats = c.chats.map((ch: any) => ({ id: ch.id, message: [], _placeholder: true }))
    return d
}

describe('idChangesSince', () => {
    test('nothing changed (stubs turned into placeholders) -> nothing', () => {
        const base = db()
        const r = idChangesSince(bootIdBaseline(base), placeholders(clone(base)))
        expect(r).toEqual({ characters: [], modules: false, botPreset: false })
    })
    test('an imported character, a removed one, a new chat with content', () => {
        const base = db()
        const cur = placeholders(clone(base))
        cur.characters.push({ chaId: 'c', chats: [{ id: 'c1', message: [] }] })
        cur.characters = cur.characters.filter((c: any) => c.chaId !== 'b')
        cur.characters[0].chats.push({ id: 'a3', message: [{ role: 'user', data: 'hi' }] })
        expect(idChangesSince(bootIdBaseline(base), cur).characters.sort()).toEqual(['a', 'b', 'c'])
    })
    test('a placeholder with a new id (duplicate id reassigned at boot) is not content', () => {
        const base = db()
        const cur = placeholders(clone(base))
        cur.characters[1].chats[0].id = 'renamed'
        expect(idChangesSince(bootIdBaseline(base), cur).characters).toEqual([])
    })
    test('two baseline entries sharing a chaId: chats of both are known', () => {
        const base = db()
        base.characters.push({ chaId: 'a', chats: [{ id: 'dup1', _stub: true }] })
        const known = bootIdBaseline(base).characters.get('a')
        expect([...known!].sort()).toEqual(['a1', 'a2', 'dup1'])
        const cur = clone(base)
        cur.characters[2].chats[0] = { id: 'dup1', message: [{ role: 'user', data: 'x' }] }
        expect(idChangesSince(bootIdBaseline(base), cur).characters).toEqual([])
    })
    test('module list and preset count', () => {
        const base = db()
        const cur = clone(base)
        cur.modules.push({ id: 'm2' })
        cur.botPresets.push({ name: 'Q' })
        expect(idChangesSince(bootIdBaseline(base), cur)).toMatchObject({ modules: true, botPreset: true })
        const edited = clone(base)
        edited.modules[0].name = 'changed inside'
        expect(idChangesSince(bootIdBaseline(base), edited)).toMatchObject({ modules: false, botPreset: false })
    })
})

describe('rootChangesSince', () => {
    test('same values -> nothing, characters/presets/modules ignored', () => {
        const base = db()
        const cur = placeholders(clone(base))
        cur.modules[0].name = 'x'
        cur.botPresets[0].name = 'y'
        cur.characters[0].name = 'z'
        expect(rootChangesSince(bootRootBaseline(base), cur, normalizeJSON)).toEqual({ root: false, plugins: false })
    })
    test('a plugin argument set during the start', () => {
        const base = db()
        const cur = clone(base)
        cur.plugins[0].realArg.n = 2
        expect(rootChangesSince(bootRootBaseline(base), cur, normalizeJSON)).toEqual({ root: false, plugins: true })
    })
    test('a root setting, an added key, a removed key', () => {
        const base = db()
        for (const edit of [(d: any) => { d.language = 'en' }, (d: any) => { d.newSetting = 1 }, (d: any) => { delete d.personas }]) {
            const cur = clone(base)
            edit(cur)
            expect(rootChangesSince(bootRootBaseline(base), cur, normalizeJSON)).toEqual({ root: true, plugins: false })
        }
    })
    test('key order only (setDatabase rebuilding colorScheme) does not count, as for the patch compare()', () => {
        const base = db()
        base.colorScheme = { bgcolor: '#1', darkbutton: '#2', type: 'dark', primary: '#3' }
        base.nested = { a: [{ x: 1, y: 2 }], b: 2 }
        const cur = clone(base)
        cur.colorScheme = { bgcolor: '#1', darkbutton: '#2', primary: '#3', type: 'dark' }
        cur.nested = { b: 2, a: [{ y: 2, x: 1 }] }
        cur.plugins[0] = { enabled: true, realArg: { n: 1 }, script: 'x', name: 'p' }
        expect(rootChangesSince(bootRootBaseline(base), cur, normalizeJSON)).toEqual({ root: false, plugins: false })
        // array order still counts
        cur.nested.a = [{ x: 1, y: 2 }, { z: 1 }]
        expect(rootChangesSince(bootRootBaseline(base), cur, normalizeJSON)).toEqual({ root: true, plugins: false })
    })
    test('a key only one side has, holding undefined, is no key (a full write drops it)', () => {
        const base = db()
        const cur = clone(base)
        cur.addedButUndefined = undefined
        expect(rootChangesSince(bootRootBaseline(base), cur, normalizeJSON)).toEqual({ root: false, plugins: false })
        const base2 = { ...db(), storedUndefined: undefined }
        expect(rootChangesSince(bootRootBaseline(base2), db(), normalizeJSON)).toEqual({ root: false, plugins: false })
    })
    test('a value written the same way does not count (function-valued key, undefined in an array, undefined vs stored null)', () => {
        const base = db()
        base.list = [1, null]
        base.wasNull = null
        const cur = clone(base)
        cur.notWritten = () => 1
        cur.list = [1, undefined]
        cur.wasNull = undefined
        expect(rootChangesSince(bootRootBaseline(base), cur, normalizeJSON)).toEqual({ root: false, plugins: false })
    })
    test('pluginCustomStorage is never compared', () => {
        const base = db()
        const cur = clone(base)
        cur.pluginCustomStorage = { k: 'v' }
        expect(rootChangesSince(bootRootBaseline(base), cur, normalizeJSON)).toEqual({ root: false, plugins: false })
    })
})
