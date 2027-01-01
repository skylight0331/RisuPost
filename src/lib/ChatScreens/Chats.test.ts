import { expect, test, vi } from 'vitest'
import { mount, tick, unmount } from 'svelte'
import Chats from './Chats.svelte'
import { applied } from 'src/lib/UI/RenderGuard/__fixtures__/state.svelte'
import { ReloadChatPointer } from 'src/ts/stores.svelte'

vi.mock('./ChatRoot.svelte', async () => ({ default: (await import('src/lib/UI/RenderGuard/__fixtures__/MessageLike.svelte')).default }))
const getImage = vi.hoisted(() => vi.fn(async (_loc: string, _type: string) => ''))
vi.mock('src/ts/characters', () => ({ getCharImage: getImage }))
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
vi.mock('src/ts/gui/offscreenMessages', () => ({ createOffscreenSkipper: () => mockSkipper }))

const observedSkips: Array<{ row: string | null; mountedFar: boolean }> = []
let mockSkipper: any = null

test('new rows resolve a web avatar again after its object URL may have been reclaimed', async () => {
    const target = document.createElement('div')
    const messages = [{ chatId: '1', role: 'user', data: 'first' }]
    const currentCharacter = { image: '', chats: [{ id: 'r' }], chatPage: 0 }
    getImage.mockClear()
    getImage.mockResolvedValueOnce('background: url("blob:old")').mockResolvedValueOnce('background: url("blob:new")')
    const app = mount(Chats, { target, props: { messages, currentCharacter, staged: false, userIcon: 'avatar', loadPages: 30 } as any })
    try {
        await tick()
        expect(getImage).toHaveBeenCalledTimes(1)
        window.dispatchEvent(new Event('pagehide'))
        window.dispatchEvent(new Event('pageshow'))
        messages.push({ chatId: '2', role: 'user', data: 'second' }, { chatId: '3', role: 'user', data: 'third' })
        ReloadChatPointer.set({})
        await tick()
        expect(getImage).toHaveBeenCalledTimes(2)
        expect(getImage).toHaveBeenLastCalledWith('avatar', 'css')
    } finally {
        await unmount(app)
    }
})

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

test('fresh 30-message render mounts newest rows first, marks far staged rows skipped, and settles all 30 in order', async () => {
    observedSkips.length = 0
    mockSkipper = {
        observe(el: HTMLElement, mountedFar = false) {
            observedSkips.push({ row: el.dataset.risuRow ?? null, mountedFar })
        },
        unobserve() {},
        setNewest() {},
        hold: () => () => {},
        heightOf: () => undefined,
        destroy() {},
    }
    const target = document.createElement('div')
    const messages = Array.from({ length: 850 }, (_, i) => ({ chatId: `m-${i}`, role: i % 2 ? 'char' : 'user', data: 'x'.repeat(1000) }))
    const currentCharacter = { image: '', chats: [{ id: 'room-1' }], chatPage: 0 }
    const app = mount(Chats, {
        target,
        props: {
            messages,
            currentCharacter,
            loadPages: 30,
            range: { start: 820, end: 850 },
            userIcon: '',
        } as any,
    })
    const rows = () => Array.from(target.querySelectorAll('.chat-message-container'))
    try {
        await tick()
        // Initial frame mounts only the newest subset, not all 30 at once.
        const initial = rows()
        expect(initial.length).toBeGreaterThanOrEqual(2)
        expect(initial.length).toBeLessThanOrEqual(6)
        expect(initial[0].getAttribute('data-msg-key')).toBe('id:m-849')
        // Newest rows start unskipped so they paint immediately.
        expect(observedSkips[0]).toEqual({ row: '849', mountedFar: false })

        // Remaining older rows mount in subsequent frames without losing order.
        await vi.waitFor(() => expect(rows()).toHaveLength(30), { timeout: 5000 })
        expect(rows().map(el => el.getAttribute('data-msg-key')))
            .toEqual(messages.slice(820, 850).map(m => 'id:' + m.chatId).reverse())
        // Older staged rows beyond the viewport coverage start offscreen-skipped.
        expect(observedSkips.some(s => s.row === '820' && s.mountedFar === true)).toBe(true)
    } finally {
        mockSkipper = null
        await unmount(app)
    }
})

test('jumping range with equal loadPages or shrinking messages mid-staging cancels staging cleanly', async () => {
    const target = document.createElement('div')
    const messages = Array.from({ length: 100 }, (_, i) => ({ chatId: `j-${i}`, role: 'char', data: 'y'.repeat(1000) }))
    const currentCharacter = { image: '', chats: [{ id: 'room-jump' }], chatPage: 0 }
    const props = { messages, currentCharacter, loadPages: 30, range: { start: 70, end: 100 }, userIcon: '' }
    const app = mount(Chats, { target, props: props as any })
    const rows = () => Array.from(target.querySelectorAll('.chat-message-container'))
    try {
        await tick()
        expect(rows().length).toBeLessThan(30)

        // Jump to an overlapping range with the same loadPages (30) while still staging.
        props.range = { start: 60, end: 90 }
        ReloadChatPointer.set({})
        await tick()
        expect(rows().map(el => el.getAttribute('data-msg-key')))
            .toEqual(messages.slice(60, 90).map(m => 'id:' + m.chatId).reverse())

        // Shrink messages below the previous range end and verify clean recovery with no out-of-bounds crash.
        messages.length = 5
        props.range = { start: 0, end: 5 }
        props.loadPages = 5
        ReloadChatPointer.set({})
        await vi.waitFor(() => expect(rows().map(el => el.getAttribute('data-msg-key')))
            .toEqual(messages.map(m => 'id:' + m.chatId).reverse()), { timeout: 5000 })
    } finally {
        await unmount(app)
    }
})

test('ReloadChatPointer updates an existing row in place without remounting its DOM node', async () => {
    const target = document.createElement('div')
    const messages = [
        { chatId: 'm0', role: 'user', data: 'hi' },
        { chatId: 'm1', role: 'char', data: 'toggle-off' },
    ]
    const currentCharacter = { image: '', chats: [{ id: 'room-reload' }], chatPage: 0 }
    const app = mount(Chats, { target, props: { messages, currentCharacter, staged: false, loadPages: 10, userIcon: '' } as any })
    const rows = () => Array.from(target.querySelectorAll('.chat-message-container'))
    try {
        await tick()
        const before = rows()
        expect(before).toHaveLength(2)
        messages[1].data = 'toggle-on'
        ReloadChatPointer.set({ 1: 1 })
        await tick()
        const after = rows()
        expect(after).toHaveLength(2)
        expect(after[0]).toBe(before[0])
        expect(after[1]).toBe(before[1])
    } finally {
        await unmount(app)
    }
})
