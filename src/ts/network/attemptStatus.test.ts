import { describe, expect, test } from 'vitest'
import { attemptWasRateLimited, createPluginCallScopes, noteAttemptStatus, watchAttempt } from './attemptStatus'

describe('attempt status by signal', () => {
    test('unwatched signals are ignored', () => {
        const s = new AbortController().signal
        noteAttemptStatus(s, 429)
        expect(attemptWasRateLimited(s)).toBe(false)
        expect(attemptWasRateLimited(undefined)).toBe(false)
    })
    test('the last response decides', () => {
        const s = new AbortController().signal
        watchAttempt(s)
        expect(attemptWasRateLimited(s)).toBe(false)
        noteAttemptStatus(s, 429)
        expect(attemptWasRateLimited(s)).toBe(true)
        noteAttemptStatus(s, 500)
        expect(attemptWasRateLimited(s)).toBe(false)
    })
    test('two attempts at once do not see each other', () => {
        const a = new AbortController().signal
        const b = new AbortController().signal
        watchAttempt(a); watchAttempt(b)
        noteAttemptStatus(a, 429)
        noteAttemptStatus(b, 200)
        expect(attemptWasRateLimited(a)).toBe(true)
        expect(attemptWasRateLimited(b)).toBe(false)
    })
})

describe('plugin provider calls', () => {
    test('a fetch during the only running call belongs to it', () => {
        const scopes = createPluginCallScopes()
        const s = new AbortController().signal
        watchAttempt(s)
        const end = scopes.begin(s)
        scopes.fetchStarted()(429)
        end()
        expect(attemptWasRateLimited(s)).toBe(true)
    })
    test('overlapping calls of one plugin: no call trusts a status', () => {
        const scopes = createPluginCallScopes()
        const a = new AbortController().signal
        const b = new AbortController().signal
        watchAttempt(a); watchAttempt(b)
        const endA = scopes.begin(a)
        const doneA = scopes.fetchStarted()
        const endB = scopes.begin(b)
        scopes.fetchStarted()(429)
        doneA(429)
        endA(); endB()
        expect(attemptWasRateLimited(a)).toBe(false)
        expect(attemptWasRateLimited(b)).toBe(false)
    })
    test('a fetch after the call ended is not attributed', () => {
        const scopes = createPluginCallScopes()
        const s = new AbortController().signal
        watchAttempt(s)
        scopes.begin(s)()
        scopes.fetchStarted()(429)
        expect(attemptWasRateLimited(s)).toBe(false)
    })
    test('calls of different plugins stay apart', () => {
        const p1 = createPluginCallScopes()
        const p2 = createPluginCallScopes()
        const a = new AbortController().signal
        const b = new AbortController().signal
        watchAttempt(a); watchAttempt(b)
        const endA = p1.begin(a)
        const endB = p2.begin(b)
        p1.fetchStarted()(429)
        p2.fetchStarted()(200)
        endA(); endB()
        expect(attemptWasRateLimited(a)).toBe(true)
        expect(attemptWasRateLimited(b)).toBe(false)
    })
})
