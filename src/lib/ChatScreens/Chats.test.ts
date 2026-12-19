import { expect, test, vi } from 'vitest'
import { mount, tick, unmount } from 'svelte'
import Chats from './Chats.svelte'
import { applied } from 'src/lib/UI/RenderGuard/__fixtures__/state.svelte'
import { ReloadChatPointer } from 'src/ts/stores.svelte'

vi.mock('./ChatRoot.svelte', async () => ({ default: (await import('src/lib/UI/RenderGuard/__fixtures__/MessageLike.svelte')).default }))
vi.mock('src/ts/characters', () => ({ getCharImage: () => '' }))
vi.mock('src/ts/globalApi.svelte', () => ({ chatFoldedStateMessageIndex: { index: -1 } }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { streamingDisplayOptimizationMode: 'raw', plugins: [] } },
        createSimpleCharacter: () => ({}), selectedCharID: writable(-1), ReloadChatPointer: writable({}),
    }
})
vi.mock('src/ts/gui/scrollAnchor', () => ({
    MESSAGE_KEY_ATTR: 'data-msg-key',
    createScrollAnchorKeeper: () => null,
    distanceFromBottom: (scrollTop: number, scrollHeight: number, clientHeight: number) => {
        const max = Math.max(0, scrollHeight - clientHeight)
        if (scrollTop < 0) return -scrollTop
        if (scrollTop > 0) return Math.max(0, max - scrollTop)
        return 0
    },
    isScrollgodPluginActive: () => false,
}))
vi.mock('src/ts/gui/offscreenMessages', () => ({ createOffscreenSkipper: () => null }))

test('a capture mounts every message in a disjoint batch above the initial character budget', async () => {
    const target = document.createElement('div')
    const messages = Array.from({ length: 24 }, (_, i) => ({ chatId: String(i), role: 'char', data: 'x'.repeat(4100) }))
    const currentCharacter = { chats: [{}], chatPage: 0 }
    const props = { messages, currentCharacter, loadPages: 12, staged: false, range: { start: 0, end: 12 } }
    const app = mount(Chats, { target, props: props as any })
    try {
        for (const start of [0, 12, 0]) {
            props.range = { start, end: start + 12 }
            ReloadChatPointer.set({})
            await tick()
            expect(Array.from(target.querySelectorAll('.chat-message-container'), el => el.getAttribute('data-msg-key')))
                .toEqual(messages.slice(start, start + 12).map(m => 'id:' + m.chatId).reverse())
        }
    } finally {
        await unmount(app)
    }
})

test('streaming reuses 500 mounted rows and updates only the last, then handles edits and deletions', async () => {
    const target = document.createElement('div')
    const messages = Array.from({ length: 500 }, (_, i) => ({ chatId: String(i), role: 'char', data: 'Aa' }))
    const currentCharacter = { chats: [{ isStreaming: true }], chatPage: 0 }
    const app = mount(Chats, { target, props: { messages, currentCharacter, loadPages: 500 } as any })
    const refresh = async () => { ReloadChatPointer.set({}); await tick() }
    const rows = () => Array.from(target.querySelectorAll('.chat-message-container'))
    try {
        await tick()
        // Large initial loads now yield between bounded batches even
        // when every line is short.
        expect(rows().length).toBeLessThan(500)
        await vi.waitFor(() => expect(rows()).toHaveLength(500), { timeout: 5000 })
        const first = rows()
        expect(first).toHaveLength(500)
        applied.length = 0
        messages[499].data += 'chunk'
        await refresh()
        expect(rows().every((el, i) => el === first[i])).toBe(true)
        expect(applied.filter(x => x.kind === 'streaming')).toHaveLength(1)
        expect(applied.filter(x => x.kind === 'reroll').length).toBeLessThanOrEqual(1)
        applied.length = 0
        messages[498].data = 'BB' // same rolling hash as Aa — updated in place without remount
        await refresh()
        expect(rows()[1]).toBe(first[1])
        expect(applied.filter(x => x.kind === 'streaming')).toHaveLength(1)
        messages.splice(20, 1)
        await refresh()
        expect(rows().map(el => el.getAttribute('data-msg-key'))).toEqual(messages.map(m => 'id:' + m.chatId).reverse())
    } finally {
        await unmount(app)
    }
})
