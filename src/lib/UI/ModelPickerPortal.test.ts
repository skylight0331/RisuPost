import { describe, expect, it, vi, afterEach } from 'vitest'
import { mount, unmount, flushSync } from 'svelte'

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: {
            db: {
                customModels: [],
                modelPresets: [{ id: 'mp-1', name: 'Claude Preset' }],
                modelPresetFolders: [],
            },
        },
        settingsOpen: writable(false),
        SettingsMenuIndex: writable(-1),
    }
})

vi.mock('src/lang', () => ({
    language: {
        model: 'Model',
        none: 'None',
        modelTabBuiltin: 'Built-in',
        modelTabPlugin: 'Plugins',
        customModels: 'Custom',
        showUnrecommended: 'Show all',
        modelBindingTitle: 'Model Binding',
        modelPresetMenu: 'Model Presets',
        modelPresetConfigure: 'Configure',
        modelSlotPresetSection: 'Presets',
        modelSlotLegacySection: 'Legacy',
        modelSlotLegacyGlobal: 'Global setting',
        modelSlotLegacyGlobalShort: 'Global',
        modelSlotLegacyBadge: 'Legacy',
        modelPresetEmpty: 'Empty',
        modelPresetDeleted: 'Deleted',
        modelPresetUnset: 'Unset',
        modelPresetBindedSuccess: 'Bound',
        useDefaultSubModel: 'Default sub',
    },
}))

vi.mock('src/ts/model/modellist', () => ({
    getModelInfo: (id: string) => (id ? { id, name: id, shortName: id, fullName: id } : null),
    getModelList: () => [{ providerName: 'Anthropic', models: [{ id: 'claude-sonnet', name: 'Claude Sonnet' }] }],
}))

vi.mock('src/ts/horde/getModels', () => ({
    getHordeModels: async () => [],
}))

vi.mock('src/ts/alert', () => ({
    notifySuccess: vi.fn(),
}))

import ModelList from './ModelList.svelte'
import ModelPresetList from './ModelPresetList.svelte'

describe('Model pickers portal out of isolated sidebar stacking contexts', () => {
    const cleanups: Array<() => void> = []

    afterEach(() => {
        while (cleanups.length) cleanups.pop()!()
        document.body.innerHTML = ''
    })

    it('ModelList renders its open modal on document.body outside an isolated inspector container', () => {
        const inspector = document.createElement('aside')
        inspector.className = 'nu-inspector'
        inspector.style.position = 'relative'
        inspector.style.zIndex = '0'
        inspector.style.isolation = 'isolate'
        document.body.appendChild(inspector)

        const inst = mount(ModelList, {
            target: inspector,
            props: { compact: true, value: 'claude-sonnet' },
        })
        cleanups.push(() => unmount(inst))
        flushSync()

        const trigger = inspector.querySelector('button')!
        expect(trigger).toBeTruthy()
        trigger.click()
        flushSync()

        // Must NOT be trapped inside `.nu-inspector` (which has z-index: 0 behind `.nu-main` z-index: 1)
        expect(inspector.querySelector('.fixed.inset-0')).toBeNull()
        const modal = document.body.querySelector('.fixed.inset-0.z-50')
        expect(modal).toBeTruthy()
        expect(inspector.contains(modal)).toBe(false)
        expect(modal!.textContent).toContain('Model')

        // Clicking backdrop closes and removes the portal cleanly
        ;(modal as HTMLElement).click()
        flushSync()
        expect(document.body.querySelector('.fixed.inset-0.z-50')).toBeNull()
    })

    it('ModelPresetList renders its open modal on document.body outside an isolated inspector container', () => {
        const inspector = document.createElement('aside')
        inspector.className = 'nu-inspector'
        inspector.style.position = 'relative'
        inspector.style.zIndex = '0'
        inspector.style.isolation = 'isolate'
        document.body.appendChild(inspector)

        const inst = mount(ModelPresetList, {
            target: inspector,
            props: { allowLegacy: true, value: 'mp-1' },
        })
        cleanups.push(() => unmount(inst))
        flushSync()

        const trigger = inspector.querySelector('button')!
        trigger.click()
        flushSync()

        expect(inspector.querySelector('.fixed.inset-0')).toBeNull()
        const modal = document.body.querySelector('.fixed.inset-0.z-50')
        expect(modal).toBeTruthy()
        expect(inspector.contains(modal)).toBe(false)
        expect(modal!.textContent).toContain('Claude Preset')

        ;(modal as HTMLElement).click()
        flushSync()
        expect(document.body.querySelector('.fixed.inset-0.z-50')).toBeNull()
    })
})
