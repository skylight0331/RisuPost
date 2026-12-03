import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// 0.8.5 browser check: with two replies generating and neither holding the
// send lock, the screen's module refresh (getModules('shown')) and a trigger
// drawing a message (getModuleTriggers inside runTrigger) read "the current
// chat" and warned that it names no chat in particular. Each must read the
// chat it is about instead: the screen's, or the chat it was handed.

const selectedCharID = writable(0)
const DBState = { db: { characters: [] as any[], modules: [] as any[], personas: [] as any[], enabledModules: [] as string[], globalChatVariables: {} } as any }

vi.mock('../stores.svelte', () => ({
    DBState, selectedCharID,
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), ReloadGUIPointer: writable(0),
}))
vi.mock('src/lang', () => ({ language: {} }))
vi.mock('../alert', () => ({}))
vi.mock('../globalApi.svelte', () => ({}))
vi.mock('../batchImport', () => ({}))
vi.mock('./lorebook.svelte', () => ({}))
vi.mock('../media', () => ({}))
vi.mock('../rpack/rpack_js', () => ({}))
vi.mock('../interchangeability', () => ({}))
vi.mock('../characterCards', () => ({}))
vi.mock('./containerServer', () => ({}))

const pin = await import('./generationPin')

// The real readers, without the rest of database.svelte / util.
vi.mock('../storage/database.svelte', () => ({
    getDatabase: () => DBState.db,
    setDatabase: () => {},
    getCurrentCharacter: () => pin.activeCharacter(),
    getCurrentChat: () => pin.activeChat(),
    getShownCharacter: () => DBState.db.characters[(selectedCharIDValue())],
    getShownChat: () => {
        const c = DBState.db.characters[selectedCharIDValue()]
        return c?.chats?.[c.chatPage]
    },
}))
vi.mock('../util', () => ({
    selectFileByDom: () => {}, sleep: () => {},
    checkPersonaBinded: () => {
        try {
            const character = DBState.db.characters[pin.activeCharIndex()]
            const chat = character.chats[pin.activeChatIndexOf(character)]
            return chat.bindedPersona ? DBState.db.personas.find((p: any) => p.id === chat.bindedPersona) : null
        } catch { return null }
    },
}))

let selected = 0
selectedCharID.subscribe((v) => { selected = v })
function selectedCharIDValue() { return selected }

const { getModules, getModuleTriggers, refreshModules } = await import('./modules')

function mod(id: string) {
    return { id, name: id, description: '', trigger: [{ comment: id, type: 'display', conditions: [], effect: [] }] }
}

let warn: ReturnType<typeof vi.spyOn>
const ambiguous = () => warn.mock.calls.filter((c) => String(c[0]).includes('[generationPin]'))

beforeEach(() => {
    pin.resetGenerationPins()
    refreshModules()
    selectedCharID.set(2)
    DBState.db.modules = [mod('mA'), mod('mB'), mod('mS')]
    DBState.db.personas = [
        { id: 'pA', name: 'pA', embeddedModule: { ...mod('$embedded'), name: 'persona A module' } },
        { id: 'pS', name: 'pS', embeddedModule: { ...mod('$embedded'), name: 'persona S module' } },
    ]
    DBState.db.characters = [
        { chaId: 'A', chatPage: 0, modules: [], chats: [{ id: 'a1', modules: ['mA'], bindedPersona: 'pA' }] },
        { chaId: 'B', chatPage: 0, modules: [], chats: [{ id: 'b1', modules: ['mB'] }] },
        { chaId: 'S', chatPage: 0, modules: [], chats: [{ id: 's1', modules: ['mS'], bindedPersona: 'pS' }] },
    ]
    // Two replies generate (A and B), neither holds the send lock; the screen shows S.
    pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
    pin.pinGenerationTarget({ chaId: 'B', chatId: 'b1' }, { charIndex: 1, chatIndex: 0 })
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    warn.mockRestore()
})

describe('module reads while two replies generate', () => {
    test('control: an unscoped "current chat" read still warns', () => {
        getModules('active')
        expect(ambiguous().length).toBeGreaterThan(0)
    })

    test("getModules('shown') reads the screen's chat and its bound persona, without the ambiguous read", () => {
        const ids = getModules('shown').map((m: any) => m.id)
        expect(ids).toContain('mS')
        expect(ids).not.toContain('mA')
        expect(ids).not.toContain('mB')
        // The bound persona's embedded module is the screen chat's persona's.
        expect(getModules('shown').find((m: any) => m.id === '$embedded')?.name).toBe('persona S module')
        expect(ambiguous()).toEqual([])
    })

    test('withChatScope reads the modules of the chat it is handed, found by id, without the ambiguous read', () => {
        const chars = DBState.db.characters
        // A copy, as runTrigger gets one (safeStructuredClone).
        const copyA = structuredClone(chars[0])
        const fromA = pin.withChatScope(copyA, copyA.chats[0], () => getModuleTriggers()).map((t: any) => t.moduleId)
        expect(fromA).toContain('mA')
        expect(fromA).not.toContain('mB')
        const fromB = pin.withChatScope(chars[1], chars[1].chats[0], () => getModuleTriggers()).map((t: any) => t.moduleId)
        expect(fromB).toEqual(['mB'])
        // A simple character argument (no chaId): the screen's chat.
        const simple = pin.withChatScope({ type: 'simple' } as any, undefined, () => getModuleTriggers()).map((t: any) => t.moduleId)
        expect(simple).toContain('mS')
        expect(ambiguous()).toEqual([])
    })
})
