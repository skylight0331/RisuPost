import { beforeEach, describe, expect, it } from 'vitest'
import {
    endAllGenerations,
    generationStates,
    isInAwaitedPluginHook,
    isReplyStreaming,
    raceAbort,
    raceAbortAfterGrace,
    runAwaitedPluginHook,
    setReplyStreaming,
} from './generationState'

beforeEach(() => {
    generationStates.set(new Map())
    endAllGenerations()
})

describe('raceAbort', () => {
    it('settles with the promise when the signal stays quiet', async () => {
        const ac = new AbortController()
        await expect(raceAbort(Promise.resolve(7), ac.signal)).resolves.toBe(7)
        await expect(raceAbort(Promise.reject(new Error('boom')), ac.signal)).rejects.toThrow('boom')
    })

    it('rejects with an AbortError at once when the signal aborts, even if the promise never settles', async () => {
        const ac = new AbortController()
        const never = new Promise(() => {})
        const raced = raceAbort(never, ac.signal)
        ac.abort()
        await expect(raced).rejects.toMatchObject({ name: 'AbortError' })
    })

    it('rejects right away for an already aborted signal', async () => {
        const ac = new AbortController()
        ac.abort()
        await expect(raceAbort(new Promise(() => {}), ac.signal)).rejects.toMatchObject({ name: 'AbortError' })
    })

    it('passes through without a signal', async () => {
        await expect(raceAbort(3, null)).resolves.toBe(3)
    })
})

describe('runAwaitedPluginHook', () => {
    it('marks the hook while it runs, also when it throws', async () => {
        expect(isInAwaitedPluginHook()).toBe(false)
        let inside = false
        await runAwaitedPluginHook(async () => { inside = isInAwaitedPluginHook() })
        expect(inside).toBe(true)
        expect(isInAwaitedPluginHook()).toBe(false)
        await expect(runAwaitedPluginHook(() => { throw new Error('x') })).rejects.toThrow('x')
        expect(isInAwaitedPluginHook()).toBe(false)
    })

    it('nests', async () => {
        await runAwaitedPluginHook(async () => {
            await runAwaitedPluginHook(async () => {})
            expect(isInAwaitedPluginHook()).toBe(true)
        })
        expect(isInAwaitedPluginHook()).toBe(false)
    })
})

describe('setReplyStreaming', () => {
    it('tracks per chat', () => {
        setReplyStreaming('a', true)
        expect(isReplyStreaming('a')).toBe(true)
        expect(isReplyStreaming('b')).toBe(false)
        setReplyStreaming('a', false)
        expect(isReplyStreaming('a')).toBe(false)
    })
})

describe('raceAbortAfterGrace', () => {
    it('lets the promise finish within the grace after Stop', async () => {
        const ac = new AbortController()
        const p = new Promise<number>((r) => setTimeout(() => r(5), 20))
        const raced = raceAbortAfterGrace(p, ac.signal, 200)
        ac.abort()
        await expect(raced).resolves.toBe(5)
    })
    it('gives up after the grace when the promise never settles', async () => {
        const ac = new AbortController()
        const raced = raceAbortAfterGrace(new Promise<number>(() => {}), ac.signal, 30)
        ac.abort()
        await expect(raced).rejects.toMatchObject({ name: 'AbortError' })
    })
    it('does not time out while the signal stays quiet', async () => {
        const ac = new AbortController()
        const p = new Promise<number>((r) => setTimeout(() => r(1), 60))
        await expect(raceAbortAfterGrace(p, ac.signal, 10)).resolves.toBe(1)
    })
})
