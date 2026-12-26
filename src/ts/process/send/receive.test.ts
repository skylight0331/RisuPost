import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { sendReceive } from './receive'
import { captureInitialTurn, getTurnSnapshots, recordTurnScriptState, resetRpgSnapshotMemoryCache } from '../../chatTools/rpgStateSnapshots'
import type { SendContext } from './context'

const mocks = vi.hoisted(() => ({
    db: { streamingDisplayOptimizationMode: 'balanced' },
    listener: vi.fn(), trigger: vi.fn(), output: vi.fn(),
}))
vi.mock('../../stores.svelte', () => ({ DBState: mocks }))
vi.mock('../request/pendingSends', () => ({ clearPendingSend: vi.fn() }))
vi.mock('../request/request', () => ({ isTruncatedFinishReason: () => false }))
vi.mock('../../storage/database.svelte', () => ({ normalizeChat: (c: unknown) => c }))
vi.mock('../generationState', () => ({ setReplyStreaming: vi.fn(), raceAbortAfterGrace: (p: unknown) => p }))
vi.mock('../generationPin', () => ({
    inLane: (_: unknown, f: () => unknown) => f(),
    yieldLane: (_: unknown, f: () => unknown) => f(),
    LaneReleasedError: class extends Error {},
}))
vi.mock('../scripts', () => ({ processScriptFull: mocks.output }))
vi.mock('../../notifications/generationTracker.svelte', () => ({ trackGenerationReceived: vi.fn(), trackGenerationChunk: vi.fn() }))
vi.mock('../../util', () => ({}))
vi.mock('./helpers.svelte', () => ({
    STOP_POSTPROCESS_GRACE_MS: 10,
    findMessageIndexByChatId: (c: any, id: string) => c.message.findIndex((m: any) => m.chatId === id),
    runChatOutputListeners: mocks.listener,
}))
vi.mock('../triggers', () => ({ runTrigger: mocks.trigger }))
vi.mock('../inlayScreen', () => ({ runInlayScreen: (_: unknown, text: string) => ({ text }) }))
vi.mock('../tts', () => ({ sayTTS: vi.fn() }))

beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: vi.fn((key: string, text: string) => { store.set(key, text) }),
    })
    resetRpgSnapshotMemoryCache()
    mocks.listener.mockReset()
    mocks.output.mockReset().mockImplementation(async (_, data) => ({ data, emoChanged: false }))
    mocks.trigger.mockReset().mockImplementation(async (_, _mode, { chat }) => {
        chat.scriptstate.place = 'bookstore'
        return { chat }
    })
})

afterEach(() => vi.unstubAllGlobals())

function reply(mode: string) {
    mocks.db.streamingDisplayOptimizationMode = mode
    const chat = { id: 'test', message: [{ role: 'user', data: 'where?', chatId: 'q' }], scriptstate: { place: 'street' } }
    const char = { chaId: 'bot', chats: [chat] }
    const slot = { char, chat }
    const abort = new AbortController()
    const stream = new ReadableStream({ start(c) {
        c.enqueue({ answer: 'here' })
        c.enqueue({ answer: 'here!' })
        c.close()
    } })
    const ctx = {
        req: mode === 'normal' ? { type: 'success', result: 'here!' } : { type: 'streaming', result: stream },
        currentChar: char, currentChat: chat, selectedChar: 0, selectedChat: 0, genKey: 'test', generationId: 'reply',
        abortSignal: abort.signal, arg: {}, generationInfo: {},
        target: () => slot, ownTarget: () => slot, peekTarget: () => slot, settleTarget: () => slot, superseded: () => false,
        runCurrentChatFunction: (c: unknown) => c, owned: (v: unknown) => v, reformatContent: (s: string) => s,
    } as unknown as SendContext
    return { ctx, abort, chat }
}

it.each(['normal', 'off', 'balanced', 'strong'])('saves the final state exactly once for the actual %s reply', async mode => {
    const { ctx, chat } = reply(mode)
    mocks.listener.mockImplementation(() => {
        chat.scriptstate.place = 'window'
        chat.message.push({ role: 'char', data: 'extra', chatId: 'footer' })
    })
    await sendReceive(ctx)
    expect(chat.message[1].data).toBe('here!')
    expect(mocks.listener).toHaveBeenCalledOnce()
    expect(localStorage.setItem).toHaveBeenCalledOnce()
    resetRpgSnapshotMemoryCache()
    expect(getTurnSnapshots('test')).toMatchObject([{ msgId: 'reply', turnIndex: 1, vars: { place: 'window' } }])
})

it('keeps the starting state for a branch before the first response in the same write', async () => {
    const { ctx, chat } = reply('strong')
    ctx.initialTurn = captureInitialTurn(chat)
    chat.scriptstate.place = 'changed while sending'
    await sendReceive(ctx)
    expect(localStorage.setItem).toHaveBeenCalledOnce()
    expect(getTurnSnapshots('test')).toMatchObject([
        { msgId: 'q', turnIndex: 0, vars: { place: 'street' } },
        { msgId: 'reply', turnIndex: 1, vars: { place: 'bookstore' } },
    ])
    expect(captureInitialTurn(chat)).toBeUndefined()
})

it.each(['normal', 'strong'])('replaces a continued %s snapshot without changing the original message id', async mode => {
    const { ctx, chat } = reply(mode)
    ctx.arg.continue = true
    chat.message.push({ role: 'char', data: 'look ', chatId: 'original' })
    recordTurnScriptState('test', 1, { place: 'street' }, 'original')
    await sendReceive(ctx)
    expect(chat.message[1].data).toBe('look here!')
    expect(getTurnSnapshots('test')).toMatchObject([{ msgId: 'original', turnIndex: 1, vars: { place: 'bookstore' } }])
})

it.each(['abort', 'release', 'delete', 'placeholder'])('does not replace history after %s during output listeners', async reason => {
    const { ctx, abort, chat } = reply('balanced')
    recordTurnScriptState('test', 0, { place: 'street' }, 'q')
    mocks.listener.mockImplementation(() => {
        if (reason === 'abort') abort.abort()
        if (reason === 'release') ctx.ownTarget = () => null
        if (reason === 'delete') chat.message.pop()
        if (reason === 'placeholder') Object.assign(chat, { _placeholder: true })
    })
    await sendReceive(ctx)
    expect(getTurnSnapshots('test')).toMatchObject([{ msgId: 'q', vars: { place: 'street' } }])
})

it('never writes a late chunk to a replacement in the same slot', async () => {
    const { ctx, chat } = reply('off')
    mocks.output.mockImplementation(async () => {
        chat.message[1] = { role: 'user', data: 'keep me', chatId: 'new' }
        return { data: 'late' }
    })
    expect(await sendReceive(ctx)).toBe(false)
    expect(chat.message[1].data).toBe('keep me')
    expect(mocks.trigger).not.toHaveBeenCalled()
    expect(getTurnSnapshots('test')).toEqual([])
})
