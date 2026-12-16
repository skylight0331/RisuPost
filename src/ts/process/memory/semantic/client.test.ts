import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { get } from 'svelte/store'
import { buildMeaning, enterMeaning, enterMeaningPreview, meaningMode, meaningRoom, meaningStatus, pauseMeaning, scheduleMeaning, semanticFor } from './client'
import type { Chat } from '../../../storage/databaseTypes'
import type { Job, WorkerResult } from './protocol'

vi.mock('./modelFiles', () => ({ canUseMeaning: () => true, modelBytes: 100 }))
const room = (id: string) => ({ id, message: [] } as Chat)
const jobs: Job[] = []
let stopped = 0
let block = false
let score = .26
class TestWorker {
    onmessage: (e: { data: WorkerResult }) => void
    terminate() { stopped++ }
    postMessage({ seq, job }: { seq: number, job: Job }) {
        jobs.push(job)
        if (job.type === 'query' && block) return
        this.onmessage({ data: { seq, reply: { count: 0, entries: [], passages: 0,
            hits: [{ key: 'turn', stamp: '', start: 0, end: 5, score }] } } })
    }
}
const a = room('room-a')
const b = room('room-b')
beforeEach(() => {
    const prefs = new Map()
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => prefs.get(k) ?? null, setItem: (k: string, v: string) => prefs.set(k, v),
    })
    vi.stubGlobal('Worker', TestWorker)
    jobs.length = 0
    stopped = 0
    block = false
    score = .26
})
afterEach(() => {
    pauseMeaning(a)
    pauseMeaning(b)
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

describe('local model lifetime', () => {
    it('starts disabled and does not send preview-only matches to live chat', async () => {
        expect(meaningMode(a)).toBe('off')
        expect(scheduleMeaning(a)).toBeUndefined()
        expect(semanticFor(a, true)).toBeUndefined()
        expect(jobs).toEqual([])
        await buildMeaning(a, 'preview', true)
        expect(get(meaningStatus)).toMatchObject({ state: 'ready', mode: 'preview' })
        expect(semanticFor(a)).toBeUndefined()
        expect((await semanticFor(a, true)('meaning')).hits).toHaveLength(1)
        await buildMeaning(a, 'careful')
        expect((await semanticFor(a)('meaning')).hits).toEqual([])
        expect(jobs.filter(j => j.type === 'open')).toEqual([{ type: 'open', room: meaningRoom(a), install: true }])
        expect(semanticFor(b, true)).toBeUndefined()
    })
    it('reuses the engine only between idle rooms and refuses old requests', async () => {
        await buildMeaning(a, 'wide', true)
        const previous = semanticFor(a)
        await buildMeaning(b, 'preview', true)
        expect(stopped).toBe(0)
        expect(await previous('other')).toEqual({ hits: [], state: 'unavailable' })
        await buildMeaning(a, 'wide')
        expect(jobs.at(-1)).toEqual({ type: 'open', room: meaningRoom(a), install: false })
        expect((await semanticFor(a)('other')).hits).toHaveLength(1)
    })
    it('shows a weak result during rehearsal but omits it from live wide mode', async () => {
        score = .22
        await buildMeaning(a, 'wide', true)
        expect(await semanticFor(a)('other')).toMatchObject({ hits: [], state: 'ready', scope: 'wide' })
        expect((await semanticFor(a, true)('other')).hits).toHaveLength(1)
    })
    it('bounds the live wait and releases the worker after leaving a chat', async () => {
        await buildMeaning(a, 'wide', true)
        vi.useFakeTimers()
        block = true
        const leave = enterMeaning(a)
        const pending = semanticFor(a)('meaning')
        await vi.advanceTimersByTimeAsync(350)
        expect(await pending).toEqual({ state: 'timeout', hits: [] })
        leave()
        await vi.advanceTimersByTimeAsync(20_000)
        expect(stopped).toBe(1)
        expect((await semanticFor(a)('meaning')).state).toBe('unavailable')
    })
    it('defers preview-only startup to the panel and frees idle memory after it closes', async () => {
        await buildMeaning(a, 'preview', true)
        vi.useFakeTimers()
        const close = enterMeaningPreview(a)
        close()
        const leaveChat = enterMeaning(a)
        await vi.advanceTimersByTimeAsync(20_000)
        expect(stopped).toBe(1)
        leaveChat()
        expect(meaningMode(a)).toBe('preview')
        expect(scheduleMeaning(a)).toBeUndefined()
        const leave = enterMeaningPreview(a)
        await vi.advanceTimersByTimeAsync(100)
        expect(jobs.at(-1)).toMatchObject({ type: 'open', install: false })
        expect((await semanticFor(a, true)('test')).state).toBe('ready')
        leave()
        await vi.advanceTimersByTimeAsync(15_000)
        const again = enterMeaningPreview(a)
        await vi.advanceTimersByTimeAsync(6000)
        expect(stopped).toBe(1)
        again()
    })
    it('releases on pagehide without clearing preferences or indexing again after a preview switch', async () => {
        const target = new EventTarget()
        vi.stubGlobal('addEventListener', target.addEventListener.bind(target))
        vi.stubGlobal('removeEventListener', target.removeEventListener.bind(target))
        await buildMeaning(a, 'wide', true)
        vi.useFakeTimers()
        const cancel = scheduleMeaning(a)
        await buildMeaning(a, 'preview')
        target.dispatchEvent(new Event('pagehide'))
        await vi.advanceTimersByTimeAsync(5000)
        expect(meaningMode(a)).toBe('preview')
        expect(semanticFor(a)).toBeUndefined()
        expect((await semanticFor(a, true)('test')).state).toBe('unavailable')
        expect(stopped).toBe(1)
        expect(jobs.filter(j => j.type === 'open')).toHaveLength(1)
        cancel()
    })
    it.each(['preview', 'careful'] as const)('waits for a manual retry after interrupted %s startup', async mode => {
        const target = new EventTarget()
        vi.stubGlobal('addEventListener', target.addEventListener.bind(target))
        vi.stubGlobal('removeEventListener', target.removeEventListener.bind(target))
        let flag = ''
        vi.stubGlobal('sessionStorage', {
            getItem: () => flag, setItem: (_: string, v: string) => { flag = v }, removeItem: () => { flag = '' },
        })
        await buildMeaning(a, mode, true)
        target.dispatchEvent(new Event('pagehide'))
        expect(flag).toBe('')
        // A previous document was killed before its worker could finish.
        flag = '1'
        vi.useFakeTimers()
        const cancel = scheduleMeaning(a)
        const leave = enterMeaningPreview(a)
        await vi.advanceTimersByTimeAsync(8000)
        expect(get(meaningStatus)).toMatchObject({ state: 'error', error: 'interrupted' })
        expect(jobs.filter(j => j.type === 'open')).toHaveLength(1)
        expect(meaningMode(a)).toBe(mode)
        expect((await semanticFor(a, true)('test')).state).toBe('unavailable')
        await buildMeaning(a, 'wide')
        expect(flag).toBe('')
        expect(get(meaningStatus)).toMatchObject({ state: 'ready', mode: 'wide' })
        expect(meaningMode(a)).toBe('wide')
        expect(jobs.at(-1)).toMatchObject({ type: 'open', install: false })
        leave()
        cancel?.()
    })
    it('cancels an in-flight search immediately when paused or switched', async () => {
        await buildMeaning(b, 'wide', true)
        block = true
        const pending = semanticFor(b)('pending')
        pauseMeaning(b)
        expect(stopped).toBe(1)
        expect(await pending).toEqual({ state: 'unavailable', hits: [] })
        expect(meaningMode(b)).toBe('off')
    })
})
