import { describe, expect, it } from 'vitest'
import { pluginModelList, missingRegisteredModel } from './pluginModels'

const pm = { id: 'pluginmodel:::[PM] 번역 (그룹)', name: '[PM] 번역 (그룹)', internalID: 'private-id' }
const custom = { id: 'xcustom:::42', name: '개인', url: 'https://private.invalid', key: 'secret', params: 'private' }
const preset = { id: 'same', name: '프리셋', userValues: { apiKey: 'secret' }, profileSnapshot: { url: 'private' } }
const builtin = { id: 'same', name: 'Builtin' }

describe('plugin model catalog', () => {
    it('returns only public labels and dispatch IDs, separating preset and classic namespaces', () => {
        expect(pluginModelList({ customModels: [custom], modelPresets: [preset] }, [pm, pm], [builtin])).toEqual([
            { id: pm.id, name: pm.name, kind: 'plugin' },
            { id: custom.id, name: custom.name, kind: 'custom' },
            { id: preset.id, name: preset.name, kind: 'preset' },
            { id: builtin.id, name: builtin.name, kind: 'builtin' },
        ])
    })
    it('uses live registries without mutating them', () => {
        const plugins = [pm]
        const inputs = Object.freeze([builtin, { id: ' ', name: 'ignored' }])
        const previous = pluginModelList({}, plugins, inputs)
        previous[0].name = 'edited'
        expect(pm.name).toBe('[PM] 번역 (그룹)')
        plugins.length = 0
        expect(pluginModelList({}, plugins, inputs)).toEqual([{ ...builtin, kind: 'builtin' }])
    })
    it('rejects stale named registrations without blocking dynamic slots or classic model IDs', () => {
        expect(missingRegisteredModel(pm.id, {}, [])).toBe(true)
        expect(missingRegisteredModel(custom.id, {}, [])).toBe(true)
        for (const value of [undefined, 'gpt-classic', pm.id, custom.id]) {
            expect(missingRegisteredModel(value, { customModels: [custom] }, [pm])).toBe(false)
        }
    })
})
