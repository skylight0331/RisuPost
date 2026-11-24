// Setup bundles ("세팅 묶음"): a named snapshot of which model, modules,
// plugins, persona and prompt preset are in use, so the whole setup can be
// switched in one step.
//
// This module is pure (no database, store or UI imports) so the capture,
// apply-plan and change-detection rules can be unit tested. The glue that
// reads/writes DBState lives in setupBundleStore.svelte.ts.
//
// What a bundle holds:
//   - by reference (id): prompt preset, long-term memory preset, persona,
//     globally enabled modules, model presets named in the default binding.
//     Their bodies are never copied; a reference whose target was deleted is
//     skipped on apply and reported.
//   - by value: the classic model selection (main/sub/aux/plugin provider),
//     the default model-preset binding for new chats, each plugin's on/off
//     state and its user-facing arguments (`hidden_*` arguments and plugin
//     storage are plugin-internal data and are left out).
// Every area is always captured; `areas` decides which ones are applied and
// compared, so turning an area back on later uses what was captured.

import type { ModelBindingSet } from './preset/types'

export const SETUP_BUNDLE_AREAS = ['model', 'prompt', 'persona', 'module', 'plugin'] as const
export type SetupBundleArea = typeof SETUP_BUNDLE_AREAS[number]

export const MEMORY_OFF = 'off'

const AUX_TASKS = ['memory', 'emotion', 'translate', 'otherAx'] as const
type AuxTask = typeof AUX_TASKS[number]

export interface SetupBundleModel {
    aiModel: string
    subModel: string
    currentPluginProvider: string
    seperateModelsForAxModels: boolean
    seperateModels: Record<AuxTask, string>
    useModelPresetByDefault: boolean
    /** Slots hold ModelPreset ids or '@legacy…' values; null = none set. */
    defaultModelBinding: ModelBindingSet | null
}

export interface SetupBundlePlugin {
    name: string
    enabled: boolean
    args: Record<string, string | number>
}

export interface SetupBundleRef {
    id: string
    /** Name at capture time, only for messages about a missing target. */
    name: string
}

export interface SetupBundle {
    id: string
    name: string
    icon?: string
    areas: Record<SetupBundleArea, boolean>
    createdAt: number
    updatedAt: number
    model: SetupBundleModel
    promptPreset: SetupBundleRef | null
    /** Long-term memory preset id or 'off'; switched together with the prompt preset. */
    memoryPreset: SetupBundleRef | null
    persona: SetupBundleRef | null
    modules: SetupBundleRef[]
    plugins: SetupBundlePlugin[]
    /** Names of the model presets the default binding referred to. */
    modelPresetNames: SetupBundleRef[]
}

/** The subset of the database a bundle reads. */
export interface SetupBundleDb {
    aiModel?: string
    subModel?: string
    currentPluginProvider?: string
    seperateModelsForAxModels?: boolean
    seperateModels?: Partial<Record<AuxTask, string>>
    useModelPresetByDefault?: boolean
    defaultModelBinding?: ModelBindingSet
    modelPresets?: { id: string, name: string }[]
    botPresets?: { id?: string, name: string }[]
    botPresetsId?: number
    memoryPresets?: { id: string, name: string }[]
    memoryPresetId?: string
    personas?: { id?: string, name: string }[]
    selectedPersona?: number
    modules?: { id: string, name: string, namespace?: string }[]
    enabledModules?: string[]
    plugins?: {
        name: string
        displayName?: string
        enabled?: boolean
        realArg?: Record<string, string | number>
        arguments?: Record<string, unknown>
    }[]
}

export type SkippedKind = 'promptPreset' | 'memoryPreset' | 'persona' | 'module' | 'plugin' | 'modelPreset'

export interface SkippedItem {
    area: SetupBundleArea
    kind: SkippedKind
    name: string
}

export interface SetupBundleApplyPlan {
    /** Index in db.botPresets to switch to. */
    promptPresetIndex?: number
    memoryPresetId?: string
    personaIndex?: number
    model?: SetupBundleModel
    enabledModules?: string[]
    /** Per plugin index in db.plugins. */
    plugins?: { index: number, enabled: boolean, args: Record<string, string | number> }[]
    /** True when a plugin's on/off state changes (plugins must be reloaded). */
    pluginsEnabledChanged: boolean
    skipped: SkippedItem[]
}

export function allAreas(on = true): Record<SetupBundleArea, boolean> {
    return { model: on, prompt: on, persona: on, module: on, plugin: on }
}

function clone<T>(value: T): T {
    return value === undefined ? value : JSON.parse(JSON.stringify(value))
}

function isLegacySlot(value: string | undefined): boolean {
    return typeof value === 'string' && value.startsWith('@legacy')
}

function normalizeBinding(binding: ModelBindingSet | undefined | null): ModelBindingSet | null {
    if (!binding || typeof binding !== 'object') return null
    return {
        main: binding.main ?? '',
        sub: binding.sub ?? '',
        separateAux: !!binding.separateAux,
        aux: {
            memory: binding.aux?.memory ?? '',
            emotion: binding.aux?.emotion ?? '',
            translate: binding.aux?.translate ?? '',
            otherAx: binding.aux?.otherAx ?? '',
        },
    }
}

/** Model preset ids named by a binding (legacy slots and blanks excluded). */
function bindingPresetIds(binding: ModelBindingSet | null): string[] {
    if (!binding) return []
    const ids = [binding.main, binding.sub, ...AUX_TASKS.map(t => binding.aux?.[t])]
    return [...new Set(ids.filter((id): id is string => !!id && !isLegacySlot(id)))]
}

function userArgs(plugin: NonNullable<SetupBundleDb['plugins']>[number]): Record<string, string | number> {
    const args: Record<string, string | number> = {}
    for (const [key, value] of Object.entries(plugin.realArg ?? {})) {
        if (key.startsWith('hidden_')) continue
        if (typeof value === 'string' || typeof value === 'number') args[key] = value
    }
    return args
}

function captureModel(db: SetupBundleDb): SetupBundleModel {
    return {
        aiModel: db.aiModel ?? '',
        subModel: db.subModel ?? '',
        currentPluginProvider: db.currentPluginProvider ?? '',
        seperateModelsForAxModels: !!db.seperateModelsForAxModels,
        seperateModels: {
            memory: db.seperateModels?.memory ?? '',
            emotion: db.seperateModels?.emotion ?? '',
            translate: db.seperateModels?.translate ?? '',
            otherAx: db.seperateModels?.otherAx ?? '',
        },
        useModelPresetByDefault: !!db.useModelPresetByDefault,
        defaultModelBinding: normalizeBinding(db.defaultModelBinding),
    }
}

/**
 * The current state as bundle content. Items without an id (old presets or
 * personas) cannot be referenced; the caller assigns ids first
 * (ensureReferenceIds) so nothing is silently left out.
 */
export function captureSetupBundleState(db: SetupBundleDb): Omit<SetupBundle, 'id' | 'name' | 'icon' | 'areas' | 'createdAt' | 'updatedAt'> {
    const model = captureModel(db)
    const preset = db.botPresets?.[db.botPresetsId ?? -1]
    const persona = db.personas?.[db.selectedPersona ?? -1]
    const memoryId = db.memoryPresetId ?? MEMORY_OFF
    const memory = memoryId === MEMORY_OFF ? null : db.memoryPresets?.find(p => p.id === memoryId)
    const enabled = new Set(db.enabledModules ?? [])
    const modules: SetupBundleRef[] = []
    for (const id of enabled) {
        const mod = db.modules?.find(m => m.id === id || (m.namespace && m.namespace === id))
        modules.push({ id, name: mod?.name ?? id })
    }
    return {
        model,
        promptPreset: preset?.id ? { id: preset.id, name: preset.name } : null,
        memoryPreset: memoryId === MEMORY_OFF
            ? { id: MEMORY_OFF, name: MEMORY_OFF }
            : memory ? { id: memory.id, name: memory.name } : null,
        persona: persona?.id ? { id: persona.id, name: persona.name } : null,
        modules,
        plugins: (db.plugins ?? []).filter(p => p?.name).map(p => ({
            name: p.name,
            enabled: !!p.enabled,
            args: userArgs(p),
        })),
        modelPresetNames: bindingPresetIds(model.defaultModelBinding).map(id => ({
            id,
            name: db.modelPresets?.find(p => p.id === id)?.name ?? id,
        })),
    }
}

/** Gives the active prompt preset and persona an id when they lack one. */
export function ensureReferenceIds(db: SetupBundleDb, newId: () => string): void {
    const preset = db.botPresets?.[db.botPresetsId ?? -1]
    if (preset && !preset.id) preset.id = newId()
    const persona = db.personas?.[db.selectedPersona ?? -1]
    if (persona && !persona.id) persona.id = newId()
}

export function createSetupBundle(
    db: SetupBundleDb,
    opts: { id: string, name: string, now: number, icon?: string, areas?: Partial<Record<SetupBundleArea, boolean>> },
): SetupBundle {
    return {
        id: opts.id,
        name: opts.name,
        ...(opts.icon ? { icon: opts.icon } : {}),
        areas: { ...allAreas(), ...(opts.areas ?? {}) },
        createdAt: opts.now,
        updatedAt: opts.now,
        ...captureSetupBundleState(db),
    }
}

/** Same bundle (id, name, icon, areas) with the current state captured again. */
export function overwriteSetupBundle(bundle: SetupBundle, db: SetupBundleDb, now: number): SetupBundle {
    return {
        ...bundle,
        areas: { ...allAreas(), ...(bundle.areas ?? {}) },
        updatedAt: now,
        ...captureSetupBundleState(db),
    }
}

export function duplicateSetupBundle(bundle: SetupBundle, opts: { id: string, name: string, now: number }): SetupBundle {
    return { ...clone(bundle), id: opts.id, name: opts.name, createdAt: opts.now, updatedAt: opts.now }
}

/** Moves the bundle at `from` to `to`; returns a new array. */
export function moveSetupBundle<T>(list: T[], from: number, to: number): T[] {
    if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return list.slice()
    const next = list.slice()
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    return next
}

function moduleExists(db: SetupBundleDb, id: string): boolean {
    return !!db.modules?.some(m => m.id === id || (m.namespace && m.namespace === id))
}

function modelPresetExists(db: SetupBundleDb, id: string): boolean {
    return !!db.modelPresets?.some(p => p.id === id)
}

function refName(bundle: SetupBundle, id: string): string {
    return bundle.modelPresetNames?.find(r => r.id === id)?.name ?? id
}

/**
 * The bundle's model settings with every binding slot that names a deleted
 * model preset replaced by the current value of that slot.
 */
function resolveModel(bundle: SetupBundle, db: SetupBundleDb, skipped: SkippedItem[] | null): SetupBundleModel {
    const model = clone(bundle.model)
    const binding = model.defaultModelBinding
    if (!binding) return model
    const current = normalizeBinding(db.defaultModelBinding)
    const reported = new Set<string>()
    const check = (value: string | undefined, fallback: string | undefined): string => {
        if (!value || isLegacySlot(value) || modelPresetExists(db, value)) return value ?? ''
        if (skipped && !reported.has(value)) {
            reported.add(value)
            skipped.push({ area: 'model', kind: 'modelPreset', name: refName(bundle, value) })
        }
        return fallback ?? ''
    }
    binding.main = check(binding.main, current?.main)
    binding.sub = check(binding.sub, current?.sub)
    for (const task of AUX_TASKS) binding.aux[task] = check(binding.aux[task], current?.aux?.[task])
    return model
}

/** What applying `bundle` to `db` would change, and which references are gone. */
export function planSetupBundleApply(bundle: SetupBundle, db: SetupBundleDb): SetupBundleApplyPlan {
    const areas = { ...allAreas(), ...(bundle.areas ?? {}) }
    const skipped: SkippedItem[] = []
    const plan: SetupBundleApplyPlan = { pluginsEnabledChanged: false, skipped }

    if (areas.prompt) {
        if (bundle.promptPreset) {
            const index = db.botPresets?.findIndex(p => p?.id === bundle.promptPreset.id) ?? -1
            if (index >= 0) plan.promptPresetIndex = index
            else skipped.push({ area: 'prompt', kind: 'promptPreset', name: bundle.promptPreset.name })
        }
        if (bundle.memoryPreset) {
            const id = bundle.memoryPreset.id
            if (id === MEMORY_OFF || db.memoryPresets?.some(p => p.id === id)) plan.memoryPresetId = id
            else skipped.push({ area: 'prompt', kind: 'memoryPreset', name: bundle.memoryPreset.name })
        }
    }

    if (areas.model && bundle.model) {
        plan.model = resolveModel(bundle, db, skipped)
    }

    if (areas.persona && bundle.persona) {
        const index = db.personas?.findIndex(p => p?.id === bundle.persona.id) ?? -1
        if (index >= 0) plan.personaIndex = index
        else skipped.push({ area: 'persona', kind: 'persona', name: bundle.persona.name })
    }

    if (areas.module) {
        const ids: string[] = []
        for (const ref of bundle.modules ?? []) {
            if (moduleExists(db, ref.id)) ids.push(ref.id)
            else skipped.push({ area: 'module', kind: 'module', name: ref.name })
        }
        plan.enabledModules = ids
    }

    if (areas.plugin) {
        plan.plugins = []
        for (const saved of bundle.plugins ?? []) {
            const index = db.plugins?.findIndex(p => p?.name === saved.name) ?? -1
            if (index < 0) {
                skipped.push({ area: 'plugin', kind: 'plugin', name: saved.name })
                continue
            }
            const plugin = db.plugins[index]
            // Only arguments the installed version still has: an update may
            // have removed one or changed it into another setting.
            const known = new Set(Object.keys(plugin.realArg ?? {}))
            const args: Record<string, string | number> = {}
            for (const [key, value] of Object.entries(saved.args ?? {})) {
                if (known.has(key) && !key.startsWith('hidden_')) args[key] = value
            }
            if (!!plugin.enabled !== !!saved.enabled) plan.pluginsEnabledChanged = true
            plan.plugins.push({ index, enabled: !!saved.enabled, args })
        }
    }
    return plan
}

function sameBinding(a: ModelBindingSet | null, b: ModelBindingSet | null, db: SetupBundleDb): boolean {
    if (!a && !b) return true
    const x = normalizeBinding(a) ?? normalizeBinding({ separateAux: false, aux: {} })
    const y = normalizeBinding(b) ?? normalizeBinding({ separateAux: false, aux: {} })
    if (x.separateAux !== y.separateAux) return false
    // A slot naming a deleted preset can never match; it was skipped on apply.
    const slot = (bundled: string, current: string) =>
        bundled === current || (!!bundled && !isLegacySlot(bundled) && !modelPresetExists(db, bundled))
    return slot(x.main, y.main) && slot(x.sub, y.sub) && AUX_TASKS.every(t => slot(x.aux[t], y.aux[t]))
}

function sameModel(bundled: SetupBundleModel, current: SetupBundleModel, db: SetupBundleDb): boolean {
    return bundled.aiModel === current.aiModel
        && bundled.subModel === current.subModel
        && bundled.currentPluginProvider === current.currentPluginProvider
        && bundled.seperateModelsForAxModels === current.seperateModelsForAxModels
        && AUX_TASKS.every(t => (bundled.seperateModels?.[t] ?? '') === (current.seperateModels?.[t] ?? ''))
        && bundled.useModelPresetByDefault === current.useModelPresetByDefault
        && sameBinding(bundled.defaultModelBinding, current.defaultModelBinding, db)
}

/**
 * The included areas in which the current state differs from the bundle.
 * References whose target no longer exists are ignored: applying skipped
 * them, so they cannot be restored and would otherwise flag a change forever.
 */
export function changedSetupBundleAreas(bundle: SetupBundle, db: SetupBundleDb): SetupBundleArea[] {
    const areas = { ...allAreas(), ...(bundle.areas ?? {}) }
    const changed: SetupBundleArea[] = []

    if (areas.model && bundle.model && !sameModel(bundle.model, captureModel(db), db)) changed.push('model')

    if (areas.prompt) {
        let differs = false
        const preset = bundle.promptPreset
        if (preset && db.botPresets?.some(p => p?.id === preset.id)) {
            differs ||= db.botPresets?.[db.botPresetsId ?? -1]?.id !== preset.id
        }
        const memory = bundle.memoryPreset
        if (memory && (memory.id === MEMORY_OFF || db.memoryPresets?.some(p => p.id === memory.id))) {
            differs ||= (db.memoryPresetId ?? MEMORY_OFF) !== memory.id
        }
        if (differs) changed.push('prompt')
    }

    if (areas.persona && bundle.persona && db.personas?.some(p => p?.id === bundle.persona.id)) {
        if (db.personas?.[db.selectedPersona ?? -1]?.id !== bundle.persona.id) changed.push('persona')
    }

    if (areas.module) {
        const want = new Set((bundle.modules ?? []).map(r => r.id).filter(id => moduleExists(db, id)))
        const have = new Set((db.enabledModules ?? []).filter(id => moduleExists(db, id)))
        if (want.size !== have.size || [...want].some(id => !have.has(id))) changed.push('module')
    }

    if (areas.plugin) {
        const differs = (bundle.plugins ?? []).some(saved => {
            const plugin = db.plugins?.find(p => p?.name === saved.name)
            if (!plugin) return false
            if (!!plugin.enabled !== !!saved.enabled) return true
            return Object.entries(saved.args ?? {}).some(([key, value]) =>
                !key.startsWith('hidden_') && plugin.realArg && key in plugin.realArg && plugin.realArg[key] !== value)
        })
        if (differs) changed.push('plugin')
    }
    return changed
}

export function isSetupBundleChanged(bundle: SetupBundle, db: SetupBundleDb): boolean {
    return changedSetupBundleAreas(bundle, db).length > 0
}

/**
 * Applies the parts of a plan that are plain field writes. Switching the
 * prompt preset and persona goes through the app's own functions (they save
 * the outgoing preset/persona first), so the caller runs those before this.
 */
export function applyPlanFields(plan: SetupBundleApplyPlan, db: SetupBundleDb): void {
    if (plan.memoryPresetId !== undefined) db.memoryPresetId = plan.memoryPresetId
    if (plan.model) {
        const m = plan.model
        db.aiModel = m.aiModel
        db.subModel = m.subModel
        db.currentPluginProvider = m.currentPluginProvider
        db.seperateModelsForAxModels = m.seperateModelsForAxModels
        db.seperateModels = { ...(db.seperateModels ?? {}), ...clone(m.seperateModels) }
        db.useModelPresetByDefault = m.useModelPresetByDefault
        if (m.defaultModelBinding) db.defaultModelBinding = clone(m.defaultModelBinding)
        else delete db.defaultModelBinding
    }
    if (plan.enabledModules) db.enabledModules = plan.enabledModules.slice()
    if (plan.plugins && db.plugins) {
        for (const change of plan.plugins) {
            const plugin = db.plugins[change.index]
            if (!plugin) continue
            plugin.enabled = change.enabled
            if (Object.keys(change.args).length > 0) plugin.realArg = { ...(plugin.realArg ?? {}), ...change.args }
        }
    }
}
