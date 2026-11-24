import { describe, expect, it } from 'vitest'
import {
    applyPlanFields,
    changedSetupBundleAreas,
    createSetupBundle,
    duplicateSetupBundle,
    ensureReferenceIds,
    isSetupBundleChanged,
    moveSetupBundle,
    overwriteSetupBundle,
    planSetupBundleApply,
    type SetupBundleDb,
} from './setupBundle'

function sampleDb(): SetupBundleDb {
    return {
        aiModel: 'gpt-a',
        subModel: 'gpt-sub-a',
        currentPluginProvider: '',
        seperateModelsForAxModels: false,
        seperateModels: { memory: '', emotion: '', translate: '', otherAx: '' },
        useModelPresetByDefault: true,
        defaultModelBinding: { main: 'mp1', sub: '@legacy', separateAux: false, aux: { memory: '', emotion: '', translate: '', otherAx: '' } },
        modelPresets: [{ id: 'mp1', name: 'Model one' }, { id: 'mp2', name: 'Model two' }],
        botPresets: [{ id: 'p1', name: 'Preset one' }, { id: 'p2', name: 'Preset two' }],
        botPresetsId: 0,
        memoryPresets: [{ id: 'h1', name: 'Hypa one' }, { id: 'h2', name: 'Hypa two' }],
        memoryPresetId: 'h1',
        personas: [{ id: 'u1', name: 'Me' }, { id: 'u2', name: 'Other me' }],
        selectedPersona: 0,
        modules: [{ id: 'mod1', name: 'Module one' }, { id: 'mod2', name: 'Module two' }],
        enabledModules: ['mod1'],
        plugins: [
            { name: 'plugA', enabled: true, realArg: { key: 'abc', count: 1, hidden_state: 'x' } },
            { name: 'plugB', enabled: false, realArg: {} },
        ],
    }
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

/** Mimics the store: switch preset/persona by index, then write the fields. */
function apply(bundle: ReturnType<typeof createSetupBundle>, db: SetupBundleDb) {
    const plan = planSetupBundleApply(bundle, db)
    if (plan.promptPresetIndex !== undefined) db.botPresetsId = plan.promptPresetIndex
    if (plan.personaIndex !== undefined) db.selectedPersona = plan.personaIndex
    applyPlanFields(plan, db)
    return plan
}

function changeEverything(db: SetupBundleDb) {
    db.aiModel = 'gpt-b'
    db.subModel = 'gpt-sub-b'
    db.seperateModelsForAxModels = true
    db.seperateModels.memory = 'mem-model'
    db.defaultModelBinding = { main: 'mp2', sub: 'mp2', separateAux: true, aux: { memory: 'mp1', emotion: '', translate: '', otherAx: '' } }
    db.useModelPresetByDefault = false
    db.botPresetsId = 1
    db.memoryPresetId = 'off'
    db.selectedPersona = 1
    db.enabledModules = ['mod2']
    db.plugins[0].enabled = false
    db.plugins[0].realArg.key = 'changed'
    db.plugins[0].realArg.hidden_state = 'y'
    db.plugins[1].enabled = true
}

describe('setup bundles', () => {
    it('captures every area, references by id and values by value', () => {
        const db = sampleDb()
        const bundle = createSetupBundle(db, { id: 'b1', name: 'A', now: 1 })
        expect(bundle.areas).toEqual({ model: true, prompt: true, persona: true, module: true, plugin: true })
        expect(bundle.promptPreset).toEqual({ id: 'p1', name: 'Preset one' })
        expect(bundle.memoryPreset).toEqual({ id: 'h1', name: 'Hypa one' })
        expect(bundle.persona).toEqual({ id: 'u1', name: 'Me' })
        expect(bundle.modules).toEqual([{ id: 'mod1', name: 'Module one' }])
        expect(bundle.model.aiModel).toBe('gpt-a')
        expect(bundle.model.defaultModelBinding?.main).toBe('mp1')
        expect(bundle.modelPresetNames).toEqual([{ id: 'mp1', name: 'Model one' }])
        // hidden_* arguments are plugin-internal and stay out.
        expect(bundle.plugins).toEqual([
            { name: 'plugA', enabled: true, args: { key: 'abc', count: 1 } },
            { name: 'plugB', enabled: false, args: {} },
        ])
        expect(isSetupBundleChanged(bundle, db)).toBe(false)
        // The bundle is a copy: later edits do not leak into it.
        db.defaultModelBinding.main = 'mp2'
        expect(bundle.model.defaultModelBinding?.main).toBe('mp1')
    })

    it('restores every area when applied', () => {
        const db = sampleDb()
        const original = clone(db)
        const a = createSetupBundle(db, { id: 'a', name: 'A', now: 1 })
        changeEverything(db)
        const b = createSetupBundle(db, { id: 'b', name: 'B', now: 2 })
        expect(changedSetupBundleAreas(a, db).sort()).toEqual(['model', 'module', 'persona', 'plugin', 'prompt'])

        const plan = apply(a, db)
        expect(plan.skipped).toEqual([])
        expect(plan.pluginsEnabledChanged).toBe(true)
        expect(isSetupBundleChanged(a, db)).toBe(false)
        expect(db.aiModel).toBe(original.aiModel)
        expect(db.subModel).toBe(original.subModel)
        expect(db.seperateModelsForAxModels).toBe(false)
        expect(db.seperateModels).toEqual(original.seperateModels)
        expect(db.defaultModelBinding).toEqual(original.defaultModelBinding)
        expect(db.useModelPresetByDefault).toBe(true)
        expect(db.botPresetsId).toBe(0)
        expect(db.memoryPresetId).toBe('h1')
        expect(db.selectedPersona).toBe(0)
        expect(db.enabledModules).toEqual(['mod1'])
        expect(db.plugins[0]).toMatchObject({ enabled: true, realArg: { key: 'abc', count: 1 } })
        // Plugin-internal data is not touched by a bundle.
        expect(db.plugins[0].realArg.hidden_state).toBe('y')
        expect(db.plugins[1].enabled).toBe(false)
        expect(isSetupBundleChanged(b, db)).toBe(true)

        apply(b, db)
        expect(isSetupBundleChanged(b, db)).toBe(false)
        expect(db.aiModel).toBe('gpt-b')
        expect(db.memoryPresetId).toBe('off')
        expect(db.selectedPersona).toBe(1)
    })

    it('applies and compares only the included areas', () => {
        const db = sampleDb()
        const bundle = createSetupBundle(db, { id: 'a', name: 'A', now: 1, areas: { persona: false, plugin: false } })
        changeEverything(db)
        expect(changedSetupBundleAreas(bundle, db).sort()).toEqual(['model', 'module', 'prompt'])
        const plan = apply(bundle, db)
        expect(plan.personaIndex).toBeUndefined()
        expect(plan.plugins).toBeUndefined()
        expect(db.selectedPersona).toBe(1)
        expect(db.plugins[1].enabled).toBe(true)
        expect(db.botPresetsId).toBe(0)
        expect(db.aiModel).toBe('gpt-a')
        expect(isSetupBundleChanged(bundle, db)).toBe(false)
    })

    it('skips and reports references whose target was deleted', () => {
        const db = sampleDb()
        const bundle = createSetupBundle(db, { id: 'a', name: 'A', now: 1 })
        changeEverything(db)
        db.botPresets = db.botPresets.filter(p => p.id !== 'p1')
        db.botPresetsId = 0
        db.personas = db.personas.filter(p => p.id !== 'u1')
        db.selectedPersona = 0
        db.memoryPresets = db.memoryPresets.filter(p => p.id !== 'h1')
        db.modules = db.modules.filter(m => m.id !== 'mod1')
        db.modelPresets = db.modelPresets.filter(p => p.id !== 'mp1')
        db.plugins = db.plugins.filter(p => p.name !== 'plugA')

        const plan = apply(bundle, db)
        expect(plan.skipped).toEqual(expect.arrayContaining([
            { area: 'prompt', kind: 'promptPreset', name: 'Preset one' },
            { area: 'prompt', kind: 'memoryPreset', name: 'Hypa one' },
            { area: 'persona', kind: 'persona', name: 'Me' },
            { area: 'module', kind: 'module', name: 'Module one' },
            { area: 'model', kind: 'modelPreset', name: 'Model one' },
            { area: 'plugin', kind: 'plugin', name: 'plugA' },
        ]))
        expect(plan.skipped).toHaveLength(6)
        // Skipped items keep their current value; the rest is applied.
        expect(db.botPresetsId).toBe(0)
        expect(db.memoryPresetId).toBe('off')
        expect(db.enabledModules).toEqual([])
        expect(db.defaultModelBinding.main).toBe('mp2')
        expect(db.defaultModelBinding.sub).toBe('@legacy')
        expect(db.aiModel).toBe('gpt-a')
        expect(db.plugins[0]).toMatchObject({ name: 'plugB', enabled: false })
        // What could not be restored does not count as a change.
        expect(isSetupBundleChanged(bundle, db)).toBe(false)
    })

    it('notices a manual change after applying', () => {
        const db = sampleDb()
        const bundle = createSetupBundle(db, { id: 'a', name: 'A', now: 1 })
        db.plugins[0].realArg.key = 'other'
        expect(changedSetupBundleAreas(bundle, db)).toEqual(['plugin'])
        db.plugins[0].realArg.key = 'abc'
        db.plugins[0].realArg.hidden_state = 'changed by the plugin'
        expect(isSetupBundleChanged(bundle, db)).toBe(false)
        db.enabledModules = ['mod1', 'missing-module']
        expect(isSetupBundleChanged(bundle, db)).toBe(false)
        db.enabledModules = ['mod1', 'mod2']
        expect(changedSetupBundleAreas(bundle, db)).toEqual(['module'])
        db.enabledModules = ['mod1']
        db.memoryPresetId = 'h2'
        expect(changedSetupBundleAreas(bundle, db)).toEqual(['prompt'])
        db.memoryPresetId = 'h1'
        db.seperateModels.translate = 'x'
        expect(changedSetupBundleAreas(bundle, db)).toEqual(['model'])
    })

    it('overwrites with the current state but keeps name and areas', () => {
        const db = sampleDb()
        const bundle = createSetupBundle(db, { id: 'a', name: 'A', now: 1, icon: '*', areas: { plugin: false } })
        changeEverything(db)
        const next = overwriteSetupBundle(bundle, db, 5)
        expect(next).toMatchObject({ id: 'a', name: 'A', icon: '*', createdAt: 1, updatedAt: 5 })
        expect(next.areas.plugin).toBe(false)
        expect(next.promptPreset?.id).toBe('p2')
        expect(isSetupBundleChanged(next, db)).toBe(false)
    })

    it('duplicates and reorders', () => {
        const db = sampleDb()
        const a = createSetupBundle(db, { id: 'a', name: 'A', now: 1 })
        const copy = duplicateSetupBundle(a, { id: 'c', name: 'A copy', now: 2 })
        expect(copy).toMatchObject({ id: 'c', name: 'A copy', createdAt: 2 })
        copy.modules.push({ id: 'x', name: 'x' })
        expect(a.modules).toHaveLength(1)
        expect(moveSetupBundle(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
        expect(moveSetupBundle(['a', 'b'], 0, 5)).toEqual(['a', 'b'])
    })

    it('gives the active preset and persona an id before capturing', () => {
        const db = sampleDb()
        delete db.botPresets[0].id
        delete db.personas[0].id
        ensureReferenceIds(db, () => 'new-id')
        const bundle = createSetupBundle(db, { id: 'a', name: 'A', now: 1 })
        expect(bundle.promptPreset?.id).toBe('new-id')
        expect(bundle.persona?.id).toBe('new-id')
    })
})
