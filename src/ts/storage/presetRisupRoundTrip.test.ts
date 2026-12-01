import { describe, test, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// A .risup written by downloadPreset must come back through importPreset
// (Android bug report 0.8.0: ".risup presets cannot be imported"). The codec
// itself is platform independent; this pins it down so a picker or intent
// problem is not mistaken for a broken file format.

vi.mock('../stores.svelte', () => {
    const state: { db: any } = { db: {} }
    const noopStore = { subscribe: () => () => {}, set: () => {}, update: () => {} }
    return { DBState: state, selectedCharID: noopStore, selIdState: { selId: -1 } }
})

vi.mock('../globalApi.svelte', () => ({
    forageStorage: { realStorage: null },
    downloadFile: () => {},
    saveAsset: () => Promise.resolve(''),
}))

vi.mock('../alert', () => ({
    notifySuccess: () => {},
    notifyWarning: () => {},
    notifyError: () => {},
    alertError: () => {},
}))

vi.mock('../../lang', () => ({
    language: { recoveredPresetName: 'Recovered Preset', unsupportedFileType: 'unsupported' },
    changeLanguage: () => {},
}))

// The real module fetches its byte map by URL; read the same file from disk.
vi.mock('../rpack/rpack_js', () => {
    const map = new Uint8Array(readFileSync(resolve(process.cwd(), 'src/ts/rpack/rpack_map.bin')))
    const apply = (table: Uint8Array) => async (data: Uint8Array) => data.map((b) => table[b])
    return { initRPack: async () => {}, encodeRPack: apply(map.slice(0, 256)), decodeRPack: apply(map.slice(256, 512)) }
})

const { downloadPreset, importPreset } = await import('./database.svelte')
const { DBState } = (await import('../stores.svelte')) as any

beforeEach(() => {
    DBState.db = {
        botPresets: [{
            id: 'id-a',
            name: 'Round trip',
            mainPrompt: 'main prompt text',
            jailbreak: '',
            globalNote: '',
            temperature: 70,
            maxContext: 4000,
            maxResponse: 500,
            frequencyPenalty: 0,
            PresensePenalty: 0,
            formatingOrder: [],
            bias: [],
            promptPreprocess: false,
            openAIKey: 'not-a-real-key',
            promptTemplate: [{ type: 'plain', type2: 'main', text: 'hello', role: 'system' }],
        }],
        // -1: saveCurrentPreset leaves the stored preset as it is
        botPresetsId: -1,
    }
})

describe('.risup round trip', () => {
    test('a preset exported as .risup imports back with its settings', async () => {
        const exported = await downloadPreset(0, 'return')
        expect(exported.buf).toBeInstanceOf(Uint8Array)

        await importPreset({ name: 'Round trip_preset.risup', data: exported.buf! })

        const presets = DBState.db.botPresets
        expect(presets).toHaveLength(2)
        const imported = presets[1]
        expect(imported.name).toBe('Round trip')
        expect(imported.mainPrompt).toBe('main prompt text')
        expect(imported.temperature).toBe(70)
        expect(imported.promptTemplate[0]).toMatchObject({ type: 'plain', text: 'hello' })
        // keys are stripped on export and a new id is issued on import
        expect(imported.openAIKey).toBe('')
        expect(imported.id).not.toBe('id-a')
    })
})
