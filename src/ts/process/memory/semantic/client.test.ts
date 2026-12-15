import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { get } from 'svelte/store'
import { buildMeaning, enterMeaning, meaningMode, meaningRoom, meaningStatus, pauseMeaning, scheduleMeaning, semanticFor } from './client'
import type { Chat } from '../../../storage/databaseTypes'
import type { Job, WorkerResult } from './protocol'

vi.mock('./modelFiles', () => ({ canUseMeaning: () => true, modelBytes: 100 }))
const room = (id: string) => ({ id, message: [] } as Chat)
const jobs: Job[] = []
let stopped = 0
let block = false
class TestWorker {
    onmessage: (e: { data: WorkerResult }) => void
    terminate() { stopped++ }
    postMessage({ seq, job }: { seq: number, job: Job }) {
        jobs.push(job)
        if (job.type === 'query' && block) return
        this.onmessage({ data: { seq, reply: { count: 0, entries: [], passages: 0,
            hits: [{ key: 'turn', stamp: '', start: 0, end: 5, score: .22 }] } } })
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
