import { describe, expect, test, vi } from 'vitest'
import isEqual from 'lodash/isEqual'
import {
    chatContentFingerprint,
    createPluginChatHydrator,
    isUntouchedPlaceholderBody,
    mergePluginChat,
    mergePluginChats,
    protectGeneratedMessages,
    type ChatMergeContext,
    type PluginChat,
} from './pluginChatHydration'

const placeholder = (id: string, extra: Partial<PluginChat> = {}): PluginChat => ({
    message: [], note: '', name: `chat ${id}`, localLore: [], id, fmIndex: -1, _placeholder: true, ...extra,
})
const msg = (chatId: string, data: string, time = 1000, role = 'char') => ({ role, data, chatId, time })
const body = (id: string, n: number): PluginChat => ({
    message: Array.from({ length: n }, (_, i) => msg(`${id}-m${i}`, `text ${i}`)),
    note: 'n', name: `server name ${id}`, localLore: [{ key: 'k', content: 'lore' }], id, fmIndex: -1, isStreaming: true,
})

function hydratorWith(bodies: Record<string, PluginChat | null>) {
    const load = vi.fn(async (_chaId: string, _index: number, chatId: string) => {
        const b = bodies[chatId]
        return b ? structuredClone(b) : null
    })
    return { load, hydrator: createPluginChatHydrator(load) }
}

function ctx(hydrator: ChatMergeContext['hydrator'], extra: Partial<ChatMergeContext> = {}): ChatMergeContext {
    return { chaId: 'c1', hydrator, equal: isEqual, ...extra }
}

describe('fillChats', () => {
    test('fills placeholders with the server body, keeps local stub fields, clears streaming', async () => {
        const { hydrator, load } = hydratorWith({ a: body('a', 3), b: body('b', 2) })
        const chats = [placeholder('a', { name: 'renamed locally', folderId: 'f1' }), { ...body('open', 1) }, placeholder('b')]
        const result = await hydrator.fillChats(chats, 'c1')
        expect(result).toMatchObject({ filled: 2, left: 0 })
        expect(chats[0].message).toHaveLength(3)
        expect(chats[0]._placeholder).toBeUndefined()
        expect(chats[0].name).toBe('renamed locally')
        expect(chats[0].folderId).toBe('f1')
        expect(chats[0].isStreaming).toBe(false)
        expect(chats[0].localLore).toEqual([{ key: 'k', content: 'lore' }])
        expect(chats[2].message).toHaveLength(2)
        expect(load).toHaveBeenCalledTimes(2)
        // second call: from the cache
        const again = [placeholder('a'), placeholder('b')]
        await hydrator.fillChats(again, 'c1')
        expect(load).toHaveBeenCalledTimes(2)
        expect(again[1].message).toHaveLength(2)
    })

    test('a missing body or a different chat at that index stays a placeholder', async () => {
        const { hydrator } = hydratorWith({ a: null, b: { ...body('b', 1), id: 'other' } })
        const chats = [placeholder('a'), placeholder('b')]
        const result = await hydrator.fillChats(chats, 'c1')
        expect(result).toMatchObject({ filled: 0, left: 2 })
        expect(chats.every((c) => c._placeholder === true)).toBe(true)
    })

    test('load errors leave the placeholder (marked) instead of rejecting', async () => {
        const hydrator = createPluginChatHydrator(async () => { throw new Error('offline') })
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const chats = [placeholder('a')]
        await expect(hydrator.fillChats(chats, 'c1')).resolves.toMatchObject({ left: 1 })
        expect(chats[0]._placeholder).toBe(true)
        warn.mockRestore()
    })

    test('the load budget stops server reads but cached bodies are still filled', async () => {
        const { hydrator, load } = hydratorWith({ a: body('a', 50), b: body('b', 50), c: body('c', 50) })
        await hydrator.fillChats([placeholder('a')], 'c1')
        const chats = [placeholder('a'), placeholder('b'), placeholder('c')]
        const result = await hydrator.fillChats(chats, 'c1', { loadBudgetBytes: 1, concurrency: 1 })
        expect(load).toHaveBeenCalledTimes(2) // a earlier, b now; c over budget
        expect(result).toMatchObject({ filled: 2, left: 1 })
        expect(chats[2]._placeholder).toBe(true)
    })

    test('a sync during a read cannot replace a newer body or fingerprint', async () => {
        let finish: (b: ReturnType<typeof body>) => void
        const slow = new Promise<ReturnType<typeof body>>(resolve => { finish = resolve })
        let calls = 0
        const hydration = createPluginChatHydrator(async () => ++calls === 1 ? slow : body('a', 5))
        const old = hydration.loadChat('c1', 0, placeholder('a'))
        hydration.invalidate('c1', 'a')
        const fresh = await hydration.loadChat('c1', 0, placeholder('a'))
        const fingerprint = hydration.handedOutFingerprint('c1', 'a')
        finish!(body('a', 1))
        expect(await old).toBeNull()
        expect(hydration.handedOutFingerprint('c1', 'a')).toEqual(fingerprint)
        expect(await hydration.loadChat('c1', 0, placeholder('a'))).toEqual(fresh)
        expect(calls).toBe(2)
    })

    test('invalidate drops the cached body', async () => {
        const { hydrator, load } = hydratorWith({ a: body('a', 1) })
        await hydrator.fillChats([placeholder('a')], 'c1')
        hydrator.invalidate('c1', 'a')
        await hydrator.fillChats([placeholder('a')], 'c1')
        expect(load).toHaveBeenCalledTimes(2)
        expect(hydrator.handedOutFingerprint('c1', 'a')).toBeDefined()
    })

    test('cache stays under its byte limit', async () => {
        const bodies: Record<string, PluginChat> = {}
        for (let i = 0; i < 20; i++) bodies[`x${i}`] = body(`x${i}`, 20)
        const hydrator = createPluginChatHydrator(async (_c, _i, id) => structuredClone(bodies[id]), { cacheLimitBytes: 20_000 })
        await hydrator.fillChats(Object.keys(bodies).map((id) => placeholder(id)), 'c1')
        expect(hydrator.stats().bytes).toBeLessThanOrEqual(20_000)
        expect(hydrator.stats().handedOut).toBe(20)
    })
})

describe('mergePluginChat', () => {
    test('a placeholder written back never replaces a loaded chat; its stub fields apply', () => {
        const { hydrator } = hydratorWith({})
        const stored = body('a', 4)
        const { chat, outcome } = mergePluginChat(placeholder('a', { name: 'new name' }), stored, ctx(hydrator))
        expect(outcome).toBe('unchanged')
        expect(chat).toBe(stored)
        expect(chat.message).toHaveLength(4)
        expect(chat.name).toBe('new name')
    })

    test('an unedited filled copy keeps the stored placeholder (no save, no memory growth)', async () => {
        const { hydrator } = hydratorWith({ a: body('a', 3) })
        const copy = [placeholder('a')]
        await hydrator.fillChats(copy, 'c1')
        const stored = placeholder('a')
        const roundTrip = structuredClone(copy[0])
        roundTrip.name = 'renumbered'
        const { chat, outcome } = mergePluginChat(roundTrip, stored, ctx(hydrator))
        expect(outcome).toBe('unchanged')
        expect(chat).toBe(stored)
        expect(chat._placeholder).toBe(true)
        expect(chat.name).toBe('renumbered')
    })

    test('an edited filled copy replaces the placeholder', async () => {
        const { hydrator } = hydratorWith({ a: body('a', 3) })
        const copy = [placeholder('a')]
        await hydrator.fillChats(copy, 'c1')
        const edited = structuredClone(copy[0])
        edited.message.splice(0, 1)
        const { chat, outcome } = mergePluginChat(edited, placeholder('a'), ctx(hydrator))
        expect(outcome).toBe('changed')
        expect(chat.message).toHaveLength(2)
        expect(chat._placeholder).toBeUndefined()
    })

    test('a blind empty write over a placeholder is refused', () => {
        const { hydrator } = hydratorWith({})
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const stored = placeholder('a')
        const { chat, outcome } = mergePluginChat({ id: 'a', name: 'x', message: [], note: '', localLore: [] }, stored, ctx(hydrator))
        expect(outcome).toBe('refused')
        expect(chat).toBe(stored)
        expect(chat._placeholder).toBe(true)
        warn.mockRestore()
    })

    test('a blind write with messages is the plugin building the chat: applied', () => {
        const { hydrator } = hydratorWith({})
        const { outcome } = mergePluginChat({ id: 'a', message: [msg('m', 'hi')] }, placeholder('a'), ctx(hydrator))
        expect(outcome).toBe('changed')
    })

    test('full chats: equal keeps the stored object, different replaces it', () => {
        const { hydrator } = hydratorWith({})
        const stored = body('a', 2)
        expect(mergePluginChat(structuredClone(stored), stored, ctx(hydrator))).toEqual({ chat: stored, outcome: 'unchanged' })
        const edited = structuredClone(stored)
        edited.message[0].data = 'edited'
        expect(mergePluginChat(edited, stored, ctx(hydrator)).outcome).toBe('changed')
    })

    test('a generating chat is deferred unless the write equals it', () => {
        const { hydrator } = hydratorWith({})
        const stored = body('a', 2)
        const c = ctx(hydrator, { isGenerating: (id) => id === 'a' })
        expect(mergePluginChat(structuredClone(stored), stored, c).outcome).toBe('unchanged')
        const stale = structuredClone(stored)
        stale.message.pop()
        expect(mergePluginChat(stale, stored, c)).toEqual({ chat: stored, outcome: 'deferred' })
    })
})

describe('mergePluginChats', () => {
    test('matches by id: removed chats go, new chats come, reordering is kept', async () => {
        const { hydrator } = hydratorWith({ b: body('b', 2) })
        const stored = [body('a', 1), placeholder('b'), placeholder('c')]
        const copy = structuredClone(stored)
        await hydrator.fillChats(copy, 'c1')
        // plugin: drop c (deletes it), put b first, add a new chat
        const incoming = [copy[1], copy[0], { id: 'n', message: [msg('x', 'new')] }]
        const { chats, entries } = mergePluginChats(incoming, stored, ctx(hydrator))
        expect(chats.map((c) => c.id)).toEqual(['b', 'a', 'n'])
        expect(chats[0]).toBe(stored[1]) // unedited filled copy -> stored placeholder
        expect(chats[1]).toBe(stored[0])
        expect(entries.map((e) => e.outcome)).toEqual(['unchanged', 'unchanged', 'new'])
    })

    test('the chat-master case: an untouched placeholder in a write-back keeps its content', () => {
        const { hydrator } = hydratorWith({})
        const stored = [placeholder('a')]
        const { chats } = mergePluginChats([placeholder('a')], stored, ctx(hydrator))
        expect(chats[0]).toBe(stored[0])
    })
})

describe('protectGeneratedMessages', () => {
    const old = [msg('o1', 'old 1', 100, 'user'), msg('o2', 'old 2', 200)]
    test('a copy from before the send gets the user message and the reply back', () => {
        const stored = [...old, msg('u', 'question', 999_990, 'user'), msg('r', 'full reply', 1_000_000)]
        const out = protectGeneratedMessages(structuredClone(old), stored, 1_000_000)
        expect(out.map((m) => m.chatId)).toEqual(['o1', 'o2', 'u', 'r'])
    })
    test('a half-streamed reply in the copy is replaced by the finished one', () => {
        const stored = [...old, msg('r', 'full reply', 1_000_000)]
        const out = protectGeneratedMessages([...structuredClone(old), msg('r', 'full', 1_000_000)], stored, 1_000_000)
        expect(out[2].data).toBe('full reply')
    })
    test('older messages follow the plugin (deletions and edits stay)', () => {
        const stored = [...old, msg('r', 'reply', 1_000_000)]
        const incoming = [{ ...old[1], data: 'edited' }]
        const out = protectGeneratedMessages(incoming, stored, 1_000_000)
        expect(out.map((m) => m.chatId)).toEqual(['o2', 'r'])
        expect(out[0].data).toBe('edited')
    })
})

describe('helpers', () => {
    test('content fingerprint ignores stub metadata only', () => {
        const a = body('a', 2)
        expect(chatContentFingerprint({ ...a, name: 'other', folderId: 'x', lastDate: 5 })).toBe(chatContentFingerprint(a))
        expect(chatContentFingerprint({ ...a, note: 'changed' })).not.toBe(chatContentFingerprint(a))
    })
    test('untouched placeholder body', () => {
        expect(isUntouchedPlaceholderBody(placeholder('a', { name: 'x', folderId: 'f' }))).toBe(true)
        expect(isUntouchedPlaceholderBody(placeholder('a', { note: 'edited' }))).toBe(false)
        expect(isUntouchedPlaceholderBody(placeholder('a', { localLore: [{}] }))).toBe(false)
    })
})
