import { describe, test, expect, beforeEach, vi } from 'vitest'

// Mock heavy dependencies so importing database.svelte doesn't drag in the
// full Svelte/forage/globalApi stack. We do NOT mock database.svelte itself —
// these tests exercise the real botPreset id helpers and the active-preset
// stability invariant that PR S3 establishes.

vi.mock('../stores.svelte', () => {
    const state: { db: any } = { db: {} }
    const noopStore = { subscribe: () => () => {}, set: () => {}, update: () => {} }
    return {
        DBState: state,
        selectedCharID: noopStore,
        selIdState: { selId: -1 },
    }
})

vi.mock('../globalApi.svelte', () => ({
    forageStorage: { realStorage: null },
    downloadFile: () => {},
    saveAsset: () => Promise.resolve(''),
}))

vi.mock('../alert', () => ({
    notifySuccess: () => {},
    notifyWarning: vi.fn(),
    alertError: () => {},
}))

vi.mock('../../lang', () => ({
    language: { recoveredPresetName: 'Recovered Preset', recoveredPresetNotice: 'recovered' },
    changeLanguage: () => {},
}))

const databaseModule = await import('./database.svelte')
const storesModule = await import('../stores.svelte')
const { saveCurrentPreset, setPreset } = databaseModule as any
const { DBState } = storesModule as any

// 0.9.4: model rotation is saved with the bot preset and applied with it.

function makePreset(id: string, name: string, extra: Record<string, unknown> = {}): any {
    return { id, name, mainPrompt: '', jailbreak: '', globalNote: '', temperature: 0, maxContext: 0, maxResponse: 0, frequencyPenalty: 0, PresensePenalty: 0, formatingOrder: [], bias: [], promptPreprocess: false, ...extra }
}

beforeEach(() => {
    DBState.db = {
        botPresets: [makePreset('id-a', 'A'), makePreset('id-b', 'B')],
        botPresetsId: 0,
        NAIsettings: {},
        aiModel: 'gpt35',
    }
})

describe('model rotation in bot presets', () => {
    test('never set up: the saved preset has no modelRotation key', () => {
        saveCurrentPreset()
        expect('modelRotation' in DBState.db.botPresets[0]).toBe(false)
    })
    test('saved with the preset (a copy)', () => {
        DBState.db.modelRotation = { enabled: true, models: ['gpt35', 'pluginmodel:::[PM] a'], retryOn429: true }
        saveCurrentPreset()
        const saved = DBState.db.botPresets[0].modelRotation
        expect(saved).toEqual({ enabled: true, models: ['gpt35', 'pluginmodel:::[PM] a'], retryOn429: true })
        DBState.db.modelRotation.models.push('x')
        expect(saved.models).toHaveLength(2)
    })
    test('applied from a preset that has it', () => {
        const pres = makePreset('id-c', 'C', { modelRotation: { enabled: true, models: ['a', 'b'], retryOn429: false } })
        setPreset(DBState.db, pres)
        expect(DBState.db.modelRotation).toEqual({ enabled: true, models: ['a', 'b'], retryOn429: false })
        expect(DBState.db.modelRotation).not.toBe(pres.modelRotation)
    })
    test('a preset without it turns rotation off', () => {
        DBState.db.modelRotation = { enabled: true, models: ['a', 'b'], retryOn429: true }
        setPreset(DBState.db, makePreset('id-c', 'C'))
        expect(DBState.db.modelRotation).toEqual({ enabled: false, models: [], retryOn429: false })
    })
    test('never set up and a preset without it: nothing is written', () => {
        setPreset(DBState.db, makePreset('id-c', 'C'))
        expect('modelRotation' in DBState.db).toBe(false)
    })
})
