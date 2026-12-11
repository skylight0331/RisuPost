import { beforeEach, describe, expect, test } from 'vitest'
import {
    activeRotationModels, currentTurnIndex, MODEL_ROTATION_TURN_KEY, nextTurnIndex, normalizeModelRotation,
    pickRotationModel, retryOrder, rotationTurn, setRotationTurn, takeRotationTurn, followRotationTurn, refreshRotationTurn,
} from './modelRotation.svelte'

describe('normalizeModelRotation / activeRotationModels', () => {
    test('missing or malformed settings are off', () => {
        expect(normalizeModelRotation(undefined)).toEqual({ enabled: false, models: [], retryOn429: false })
        expect(normalizeModelRotation({ enabled: 'yes', models: 'a', retryOn429: 1 })).toEqual({ enabled: false, models: [], retryOn429: false })
        expect(normalizeModelRotation({ enabled: true, models: ['a', '', 3, 'b'] }).models).toEqual(['a', 'b'])
    })
    test('rotation needs enabled and two or more models', () => {
        expect(activeRotationModels({ enabled: false, models: ['a', 'b'] })).toEqual([])
        expect(activeRotationModels({ enabled: true, models: ['a'] })).toEqual([])
        expect(activeRotationModels({ enabled: true, models: [] })).toEqual([])
        expect(activeRotationModels({ enabled: true, models: ['a', 'b'] })).toEqual(['a', 'b'])
    })
})

describe('turn order', () => {
    test('first send takes the first model, then in order, wrapping', () => {
        const m = ['a', 'b', 'c']
        expect(nextTurnIndex(m, { index: -1 })).toBe(0)
        expect(nextTurnIndex(m, { last: 'a', index: 0 })).toBe(1)
        expect(nextTurnIndex(m, { last: 'c', index: 2 })).toBe(0)
    })
    test('list changed: last model found by id, or its old position goes next', () => {
        // moved
        expect(nextTurnIndex(['c', 'a', 'b'], { last: 'a', index: 0 })).toBe(2)
        // removed: the model now at its old position
        expect(nextTurnIndex(['a', 'c'], { last: 'b', index: 1 })).toBe(1)
        // removed at the end: wraps
        expect(nextTurnIndex(['a', 'b'], { last: 'c', index: 2 })).toBe(0)
        // same model twice: its old position wins
        expect(nextTurnIndex(['a', 'b', 'a'], { last: 'a', index: 2 })).toBe(0)
        expect(nextTurnIndex(['a', 'b', 'a'], { last: 'a', index: 0 })).toBe(1)
    })
    test('current turn', () => {
        expect(currentTurnIndex(['a', 'b'], { index: -1 })).toBe(-1)
        expect(currentTurnIndex(['a', 'b'], { last: 'b', index: 1 })).toBe(1)
        expect(currentTurnIndex(['a', 'b'], { last: 'x', index: 1 })).toBe(-1)
    })
})

describe('pickRotationModel', () => {
    const m = ['a', 'b', 'c']
    test('one model or none: no rotation', () => {
        expect(pickRotationModel(['a'], { index: -1 })).toBeNull()
        expect(pickRotationModel([], { index: -1 })).toBeNull()
    })
    test('a send takes the next model and moves the turn', () => {
        expect(pickRotationModel(m, { last: 'a', index: 0 })).toEqual({ model: 'b', index: 1, advance: true })
    })
    test('a preview takes the next model without moving the turn', () => {
        expect(pickRotationModel(m, { last: 'a', index: 0 }, { preview: true })).toEqual({ model: 'b', index: 1, advance: false })
    })
    test('continue keeps the model of the continued reply', () => {
        expect(pickRotationModel(m, { last: 'c', index: 2 }, { continueIndex: 0 })).toEqual({ model: 'a', index: 0, advance: false })
    })
    test('continue with an unknown model: the current turn, not moved', () => {
        expect(pickRotationModel(m, { last: 'b', index: 1 }, { continueIndex: -1 })).toEqual({ model: 'b', index: 1, advance: false })
        // nothing used yet: the next one, still not moved
        expect(pickRotationModel(m, { index: -1 }, { continueIndex: -1 })).toEqual({ model: 'a', index: 0, advance: false })
    })
})

describe('retryOrder', () => {
    test('one lap after the failed model', () => {
        expect(retryOrder(['a', 'b', 'c'], 1)).toEqual([{ model: 'c', index: 2 }, { model: 'a', index: 0 }])
    })
    test('each model id once', () => {
        expect(retryOrder(['a', 'b', 'a', 'c'], 0)).toEqual([{ model: 'b', index: 1 }, { model: 'c', index: 3 }])
        expect(retryOrder(['a', 'a'], 0)).toEqual([])
    })
})

describe('turn storage (device-local)', () => {
    beforeEach(() => { try { localStorage.removeItem(MODEL_ROTATION_TURN_KEY) } catch { /* none */ } })
    test('setRotationTurn updates the reactive turn and localStorage', () => {
        setRotationTurn('b', 1)
        expect(rotationTurn.last).toBe('b')
        expect(rotationTurn.index).toBe(1)
        if (typeof localStorage !== 'undefined') {
            expect(JSON.parse(localStorage.getItem(MODEL_ROTATION_TURN_KEY)!)).toEqual({ last: 'b', index: 1 })
        }
    })
})

describe('taking turns (two sends, other tabs)', () => {
    beforeEach(() => {
        localStorage.removeItem(MODEL_ROTATION_TURN_KEY)
        refreshRotationTurn()
    })
    test('two sends picked back to back get different models (the turn moves at pick time)', () => {
        const m = ['a', 'b', 'c']
        const first = takeRotationTurn(m)!
        const second = takeRotationTurn(m)!
        expect([first.pick.model, second.pick.model]).toEqual(['a', 'b'])
        expect(rotationTurn.last).toBe('b')
    })
    test('previews and continues take no turn', () => {
        const m = ['a', 'b']
        expect(takeRotationTurn(m, { preview: true })!.set).toBeNull()
        expect(takeRotationTurn(m, { continueIndex: -1 })!.set).toBeNull()
        expect(rotationTurn.last).toBeUndefined()
    })
    test('a 429 move follows only when nobody moved the turn since', () => {
        const m = ['a', 'b', 'c']
        const mine = takeRotationTurn(m)!            // a
        const after = followRotationTurn(mine.set, 'b', 1)
        expect(after).toEqual({ last: 'b', index: 1 })
        expect(rotationTurn.last).toBe('b')
        // Another send takes c meanwhile: my next move leaves it alone (never back).
        takeRotationTurn(m)                          // c
        expect(followRotationTurn(after, 'c', 2)).toBeNull()
        expect(rotationTurn).toMatchObject({ last: 'c', index: 2 })
    })
    test('another tab moved the turn: the pick reads it, and the storage event updates this page', () => {
        const m = ['a', 'b', 'c']
        localStorage.setItem(MODEL_ROTATION_TURN_KEY, JSON.stringify({ last: 'b', index: 1 }))
        window.dispatchEvent(new StorageEvent('storage', { key: MODEL_ROTATION_TURN_KEY }))
        expect(rotationTurn).toMatchObject({ last: 'b', index: 1 })
        localStorage.setItem(MODEL_ROTATION_TURN_KEY, JSON.stringify({ last: 'c', index: 2 }))
        expect(takeRotationTurn(m)!.pick.model).toBe('a')
    })
})
