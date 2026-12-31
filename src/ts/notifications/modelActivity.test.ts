import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { get } from 'svelte/store'
import {
    activityAction,
    activityCards,
    beginActivity,
    installActivityCards,
    presetProgress,
    visibleCards
} from './modelActivity'
import { observeModel } from './observeModel'
import { isPluginModel, pluginLegacy, pluginNative } from './pluginActivity'
import type { RequestStatusEntry } from '../status/requestStatus'

let dispose: () => void
const cards = () => get(activityCards)
const ctrl = () => new AbortController()
const on = { enabled: true, ko: true, done: true, failed: true }
const origin = { name: 'Studio', serving: () => false }
const url = 'https://service.example/v1/chat/completions?key=secret'
const api = { body: '{"model":"secret","messages":[]}', headers: { Authorization: 'Bearer secret' } }

beforeEach(() => {
    vi.useFakeTimers()
    dispose = installActivityCards(() => on)
})
afterEach(() => {
    dispose()
    vi.useRealTimers()
})

describe('Transient cards', () => {
    it('leaves a normal send or an opted-out request entirely alone', async () => {
        const ctrl = new AbortController()
        const run = vi.fn(async () => ({ type: 'success' as const, result: 'ok' }))
        await observeModel(undefined, ctrl.signal, run)
        dispose()
        dispose = installActivityCards(() => ({ ...on, enabled: false }))
        await observeModel({ kind: 'vn' }, ctrl.signal, run)
        expect(run.mock.calls).toEqual([[ctrl.signal], [ctrl.signal]])
        expect(cards()).toEqual([])
        expect(vi.getTimerCount()).toBe(0)
    })
    it('counts text without publishing it and routes the active preset attempt only', async () => {
        const card = beginActivity({ kind: 'board', source: 'https://example.org/?token=secret' })
        card.model('Bearer secret', 'old')
        card.text('two secret')
        vi.advanceTimersByTime(180)
        expect(cards()[0]).toMatchObject({ charName: '만화 콘티', model: '', words: 2, phase: 'responding' })
        expect(JSON.stringify(cards())).not.toContain('secret')
        card.attempt()
        card.model('Preset A', 'new')
        const progress = (id: string, n: number) =>
            presetProgress({
                activityId: card.id,
                id,
                phase: 'responding',
                responseTokens: n,
                lastChunkAt: Date.now()
            } as RequestStatusEntry)
        progress('new', 12)
        progress('old', 6)
        vi.advanceTimersByTime(180)
        expect(cards()[0]).toMatchObject({ model: 'Preset A', retryAttempt: 1, outputTokens: 12, receivedChars: 0 })
        card.end('done')
        expect(cards()[0].phase).toBe('done')
        vi.advanceTimersByTime(2600)
        expect(cards()).toEqual([])
        expect(vi.getTimerCount()).toBe(0)
    })
    it('does not abort siblings or the parent when a card is stopped or dismissed', async () => {
        const parent = ctrl()
        const a = beginActivity({ kind: 'comic' }, parent.signal)
        const b = beginActivity({ kind: 'plugin' }, parent.signal)
        activityAction(a.id, 'stop')
        expect(a.signal.aborted).toBe(true)
        expect(b.signal.aborted || parent.signal.aborted).toBe(false)
        activityAction(b.id, 'dismiss')
        expect(b.signal.aborted).toBe(false)
        parent.abort()
        expect(b.signal.aborted).toBe(true)
        expect(cards().map((r) => r.phase)).toEqual(['aborted'])
        vi.advanceTimersByTime(1500)
        expect(cards()).toEqual([])
    })
    it('shows live work first without stacking every stage of a single project', () => {
        beginActivity({ kind: 'beats' }).end('done')
        vi.advanceTimersByTime(1)
        const next = beginActivity({ kind: 'board' })
        expect(visibleCards([], cards(), 3).map((r) => r.activity)).toEqual(['board'])
        next.end('done')
        expect(visibleCards([], cards(), 3).map((r) => r.activity)).toEqual(['board'])
    })
    it('ends stale displays without interrupting a legitimate long operation', () => {
        const card = beginActivity({ kind: 'memory' })
        vi.advanceTimersByTime(181000)
        expect(cards()[0].phase).toBe('silent')
        vi.advanceTimersByTime(1201000)
        expect(cards()).toEqual([])
        expect(card.signal.aborted).toBe(false)
        card.end('done')
        expect(cards()).toEqual([])
    })
    it('never accepts a late unabortable response and never retries a stopped call', async () => {
        const run = vi.fn(async () => {
            activityAction(cards()[0].id, 'stop')
            return { type: 'success' as const, result: 'late answer' }
        })
        expect(await observeModel({ kind: 'vn' }, null, run)).toMatchObject({
            type: 'fail',
            noRetry: true,
            result: 'Aborted'
        })
        expect(run).toHaveBeenCalledTimes(1)
        expect(cards()[0].phase).toBe('aborted')
    })
    it('passes through stream chunks only as consumed and finishes after the last read', async () => {
        let n = 0
        const stream = new ReadableStream<Record<string, string>>(
            {
                pull(c) {
                    if (n === 2) c.close()
                    else c.enqueue({ 0: ++n === 1 ? '안녕' : '안녕 세상', 1: 'other' })
                }
            },
            { highWaterMark: 0 }
        )
        const result = await observeModel({ kind: 'vn' }, null, async () => ({
            type: 'streaming',
            result: stream,
            holdLane: true
        }))
        expect(n).toBe(0)
        expect(result).toMatchObject({ type: 'streaming', holdLane: true })
        if (result.type !== 'streaming') throw Error()
        const reader = result.result.getReader()
        expect((await reader.read()).value).toEqual({ 0: '안녕', 1: 'other' })
        expect((await reader.read()).value[0]).toEqual('안녕 세상')
        expect(cards()[0].phase).not.toBe('done')
        expect((await reader.read()).done).toBe(true)
        expect(cards()[0]).toMatchObject({ receivedChars: 5, words: 2, phase: 'done' })
        expect(stream.locked).toBe(false)
    })
    it('aborts a pending read and forwards cancellation to the provider once', async () => {
        const cancel = vi.fn()
        const stream = new ReadableStream<Record<string, string>>({ cancel })
        const result = await observeModel({ kind: 'vn' }, null, async () => ({ type: 'streaming', result: stream }))
        if (result.type !== 'streaming') throw Error()
        const pending = result.result.getReader().read()
        activityAction(cards()[0].id, 'stop')
        await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
        expect(cancel).toHaveBeenCalledTimes(1)
        expect(cards()[0].phase).toBe('aborted')
    })
    it('propagates a streaming error without displaying the reason', async () => {
        const error = Error('secret')
        const stream = new ReadableStream<Record<string, string>>({
            pull(c) {
                c.error(error)
            }
        })
        const result = await observeModel({ kind: 'repair' }, null, async () => ({ type: 'streaming', result: stream }))
        if (result.type !== 'streaming') throw Error()
        await expect(result.result.getReader().read()).rejects.toBe(error)
        expect(cards()[0].phase).toBe('failed')
        expect(JSON.stringify(cards())).not.toContain('secret')
    })
})

describe('Plugin HTTP inference', () => {
    it('recognizes model routes and custom JSON bodies without flagging ordinary traffic', () => {
        for (const path of [
            '/v1/chat/completions',
            '/v1/responses',
            '/v1/messages',
            '/v1beta/models/abc:streamGenerateContent',
            '/ai/generate-image',
            '/api/generate',
            '/v1/embeddings',
            '/v1/images/generations'
        ])
            expect(isPluginModel(path, { method: 'POST' }), path).toBe(true)
        expect(isPluginModel('/proxy', api)).toBe(true)
        expect(isPluginModel('/proxy', { body: { generationConfig: {}, contents: [{}] } })).toBe(true)
        expect(isPluginModel('/proxy', { body: { id: 'file' } })).toBe(false)
        expect(isPluginModel('/history', { method: 'GET' })).toBe(false)
        expect(isPluginModel('/models?next=/v1/messages', { method: 'POST' })).toBe(false)
        expect(isPluginModel(url, { method: 'GET' })).toBe(false)
    })
    it('counts SSE without sending again or exposing headers, URLs, body or credentials', async () => {
        const data = 'data: {"choices":[{"delta":{"content":"hello secret"}}]}\n\ndata: [DONE]\n\n'
        const response = new Response(data, {
            status: 201,
            statusText: 'Created',
            headers: { 'content-type': 'text/event-stream', 'X-Test': 'yes' }
        })
        const send = vi.fn(async () => response)
        const result = await pluginNative(origin, url, api, send)
        expect(send).toHaveBeenCalledTimes(1)
        expect(cards()[0]).toMatchObject({ activity: 'plugin', charName: '플러그인 · Studio', phase: 'waiting' })
        expect(result.status).toBe(201)
        expect(result.statusText).toBe('Created')
        expect(result.headers.get('X-Test')).toBe('yes')
        expect(await result.text()).toBe(data)
        expect(cards()[0]).toMatchObject({ phase: 'done', words: 2, receivedBytes: data.length })
        expect(JSON.stringify(cards())).not.toContain('secret')
        expect(api).not.toHaveProperty('signal')
    })
    it('does not double-count provider calls and leaves downloads untouched', async () => {
        const response = new Response('raw')
        expect(await pluginNative({ ...origin, serving: () => true }, url, api, async () => response)).toBe(response)
        expect(await pluginNative(origin, '/file.js', { method: 'GET' }, async () => response)).toBe(response)
        expect(cards()).toEqual([])
    })
    it('preserves legacy failures and original results', async () => {
        const result = { ok: false, status: 429, headers: {}, data: 'secret' }
        expect(await pluginLegacy(origin, url, api, async () => result)).toBe(result)
        expect(cards()[0].phase).toBe('failed')
        expect(JSON.stringify(cards())).not.toContain('secret')
    })
})
