import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const selectedCharID = writable(0)
const DBState = { db: { characters: [] as any[], globalChatVariables: {} as Record<string, string> } }

vi.mock('../stores.svelte', () => ({ DBState, selectedCharID }))
vi.mock('../util', () => ({ parseKeyValue: () => [] }))

const pin = await import('./generationPin')
const { runAwaitedPluginHook } = await import('./generationState')
const { getChatVar, setChatVar, getGlobalChatVar } = await import('../parser/chatVar.svelte')

function chat(id: string, vars: Record<string, string> = {}) {
    return { id, message: [], scriptstate: Object.fromEntries(Object.entries(vars).map(([k, v]) => ['$' + k, v])) } as any
}

function char(chaId: string, chats: any[], chatPage = 0) {
    return { chaId, chats, chatPage, defaultVariables: '' } as any
}

beforeEach(() => {
    pin.resetGenerationPins()
    selectedCharID.set(0)
    DBState.db.characters = [
        char('A', [chat('a1', { mood: 'a1' }), chat('a2', { mood: 'a2' })]),
        char('B', [chat('b1', { mood: 'b1' })]),
    ]
    DBState.db.globalChatVariables = { toggle_x: '1' }
})

describe('generation pin', () => {
    test('without a pin, current = the screen', () => {
        selectedCharID.set(1)
        expect(pin.activeCharIndex()).toBe(1)
        expect(pin.activeChatIndexOf(DBState.db.characters[0])).toBe(0)
        expect(getChatVar('mood')).toBe('b1')
    })

    test('a pinned send keeps reading and writing its own chat after the screen moves', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        // The user opens another bot, then another chat of the same bot.
        selectedCharID.set(1)
        expect(pin.activeCharIndex()).toBe(0)
        expect(getChatVar('mood')).toBe('a1')
        setChatVar('mood', 'written')
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('written')
        expect(DBState.db.characters[1].chats[0].scriptstate.$mood).toBe('b1')

        selectedCharID.set(0)
        DBState.db.characters[0].chatPage = 1
        expect(pin.activeChatIndexOf(DBState.db.characters[0])).toBe(0)
        expect(getChatVar('mood')).toBe('written')

        pin.releaseGenerationPin(token)
        expect(getChatVar('mood')).toBe('a2')
    })

    test('follows its chat by id when chats or characters move', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        DBState.db.characters.reverse()
        DBState.db.characters[1].chats.reverse()
        expect(pin.activeCharIndex()).toBe(1)
        expect(pin.activeChatIndexOf(DBState.db.characters[1])).toBe(1)
        expect(getChatVar('mood')).toBe('a1')
        pin.releaseGenerationPin(token)
    })

    test('a deleted pinned character points at nothing, not at the screen', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        DBState.db.characters.splice(0, 1)
        selectedCharID.set(0)
        expect(pin.activeCharIndex()).toBe(-1)
        expect(setChatVar('mood', 'x')).toBe(false)
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('b1')
        pin.releaseGenerationPin(token)
    })

    test('nested pins: the newest wins, each release removes only its own', () => {
        const outer = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        const inner = pin.pinGenerationTarget({ chaId: 'B', chatId: 'b1' }, { charIndex: 1, chatIndex: 0 })
        expect(pin.activeCharIndex()).toBe(1)
        pin.releaseGenerationPin(outer)
        expect(pin.activeCharIndex()).toBe(1)
        pin.releaseGenerationPin(inner)
        expect(pin.hasGenerationPin()).toBe(false)
    })

    test('a synchronous scope reads another character (rendering it) without leaking', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        selectedCharID.set(1)
        expect(pin.withCharacterScope(1, () => getChatVar('mood'))).toBe('b1')
        expect(getChatVar('mood')).toBe('a1')
        expect(() => pin.withCharacterScope(1, () => { throw new Error('x') })).toThrow()
        expect(getChatVar('mood')).toBe('a1')
        pin.releaseGenerationPin(token)
    })

    test('prompt toggles stay as the send started; follow-ups inherit them', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 }, { toggle_x: '1' })
        DBState.db.globalChatVariables.toggle_x = '0' // another chat's toggles applied
        DBState.db.globalChatVariables.other = 'live'
        expect(getGlobalChatVar('toggle_x')).toBe('1')
        expect(getGlobalChatVar('toggle_missing')).toBe('null')
        expect(getGlobalChatVar('other')).toBe('live')
        const follow = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        expect(getGlobalChatVar('toggle_x')).toBe('1')
        pin.releaseGenerationPin(follow)
        pin.releaseGenerationPin(token)
        expect(getGlobalChatVar('toggle_x')).toBe('0')
    })

    test('plugin API: the generating chat only inside a hook the send awaits', async () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        selectedCharID.set(1)
        expect(pin.pluginCharIndex()).toBe(1)
        expect(await runAwaitedPluginHook(() => pin.pluginCharIndex())).toBe(0)
        pin.releaseGenerationPin(token)
    })

    // ── 0.7.2 pin review ──

    test('the screen scope reads the open chat, also another chat of the generating bot', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        // Same bot, other chat on screen.
        DBState.db.characters[0].chatPage = 1
        expect(getChatVar('mood')).toBe('a1')
        expect(pin.withShownScope(() => getChatVar('mood'))).toBe('a2')
        pin.withShownScope(() => setChatVar('mood', 'shown-write'))
        expect(DBState.db.characters[0].chats[1].scriptstate.$mood).toBe('shown-write')
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('a1')
        // Another bot on screen.
        selectedCharID.set(1)
        expect(pin.withShownScope(() => getChatVar('mood'))).toBe('b1')
        expect(getChatVar('mood')).toBe('a1')
        pin.releaseGenerationPin(token)
    })

    test('an explicit chat scope reads that chat; nested scopes keep the outer one', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        expect(pin.withCharacterScope(0, () => getChatVar('mood'), 1)).toBe('a2')
        expect(pin.withCharacterScope(0, () => pin.inCharacterScope(), 1)).toBe(true)
        expect(pin.inCharacterScope()).toBe(false)
        pin.releaseGenerationPin(token)
    })

    test('without a pin the screen scope changes nothing', () => {
        selectedCharID.set(1)
        expect(pin.withShownScope(() => getChatVar('mood'))).toBe('b1')
        expect(pin.inCharacterScope()).toBe(false)
    })

    test('a vanished pinned chat points at nothing, not at the open chat', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        DBState.db.characters[0].chats.splice(0, 1) // a1 deleted elsewhere; a2 is now index 0
        DBState.db.characters[0].chatPage = 0
        expect(pin.activeChatIndexOf(DBState.db.characters[0])).toBe(-1)
        expect(getChatVar('mood')).toBe('null')
        expect(setChatVar('mood', 'x')).toBe(false)
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('a2')
        pin.releaseGenerationPin(token)
    })

    test('a send for another chat conflicts with a live pin; follow-ups of the same chat do not', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        const live = () => true
        expect(pin.conflictingGenerationPin({ chaId: 'A', chatId: 'a1' }, live)).toBeNull()
        expect(pin.conflictingGenerationPin({ chaId: 'B', chatId: 'b1' }, live)).toEqual({ chaId: 'A', chatId: 'a1' })
        expect(pin.conflictingGenerationPin({ chaId: 'A', chatId: 'a2' }, live)).toEqual({ chaId: 'A', chatId: 'a1' })
        // A send stuck after Stop force-released it does not block forever.
        expect(pin.conflictingGenerationPin({ chaId: 'B', chatId: 'b1' }, () => false)).toBeNull()
        pin.releaseGenerationPin(token)
        expect(pin.conflictingGenerationPin({ chaId: 'B', chatId: 'b1' }, live)).toBeNull()
    })

    test('plugin writes go to the character handed back, not the one at the current position', async () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        selectedCharID.set(1)
        // A panel read B before the hook, writes it while the send awaits a hook.
        expect(await runAwaitedPluginHook(() => pin.pluginWriteCharIndex('B'))).toBe(1)
        expect(await runAwaitedPluginHook(() => pin.pluginWriteCharIndex('A'))).toBe(0)
        expect(pin.pluginWriteCharIndex('A')).toBe(0)
        expect(pin.pluginWriteCharIndex(undefined)).toBe(1)
        expect(pin.pluginWriteCharIndex('missing')).toBe(1)
        pin.releaseGenerationPin(token)
    })
})
