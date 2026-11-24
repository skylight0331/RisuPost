// Glue between the pure setup-bundle rules (setupBundle.ts) and the app:
// reads/writes DBState, switches presets and personas through the app's own
// functions, reloads plugins when their on/off state changed, and reports
// what could not be restored.
import { get } from 'svelte/store'
import { v4 } from 'uuid'
import { language } from 'src/lang'
import { DBState } from './stores.svelte'
import { changeToPreset, getCurrentChat } from './storage/database.svelte'
import { changeUserPersona } from './persona'
import { syncMemoryMirror } from './process/memory/memoryPresets'
import { loadPlugins } from './plugins/plugins.svelte'
import { isAnyGenerating } from './process/generationState'
import { requestImmediateSave } from './globalApi.svelte'
import { notifySuccess, notifyWarning } from './alert'
import { getModelInfo } from './model/modellist'
import {
    applyPlanFields,
    changedSetupBundleAreas,
    createSetupBundle,
    duplicateSetupBundle,
    ensureReferenceIds,
    moveSetupBundle,
    overwriteSetupBundle,
    planSetupBundleApply,
    type SetupBundle,
    type SetupBundleArea,
    type SetupBundleDb,
    type SkippedItem,
} from './setupBundle'

function db(): SetupBundleDb & { setupBundles?: SetupBundle[], setupBundleActiveId?: string } {
    return DBState.db as unknown as SetupBundleDb & { setupBundles?: SetupBundle[], setupBundleActiveId?: string }
}

function snapshot<T>(value: T): T {
    return JSON.parse(JSON.stringify($state.snapshot(value)))
}

export function getSetupBundles(): SetupBundle[] {
    return db().setupBundles ?? []
}

export function getSetupBundle(id: string | undefined): SetupBundle | undefined {
    if (!id) return undefined
    return getSetupBundles().find(b => b?.id === id)
}

export function getActiveSetupBundle(): SetupBundle | undefined {
    return getSetupBundle(db().setupBundleActiveId)
}

/** Areas of the active bundle that differ from the current state. */
export function getActiveBundleChanges(): SetupBundleArea[] {
    const bundle = getActiveSetupBundle()
    return bundle ? changedSetupBundleAreas(bundle, db()) : []
}

function setBundles(next: SetupBundle[]) {
    db().setupBundles = next
    void requestImmediateSave()
}

function replaceBundle(bundle: SetupBundle) {
    setBundles(getSetupBundles().map(b => b.id === bundle.id ? bundle : b))
}

function defaultName(): string {
    const used = new Set(getSetupBundles().map(b => b.name))
    let n = getSetupBundles().length + 1
    while (used.has(language.setupBundle.defaultName(n))) n++
    return language.setupBundle.defaultName(n)
}

/** New bundle from the current state; it becomes the active one. */
export function createSetupBundleFromCurrent(name?: string): SetupBundle {
    ensureReferenceIds(db(), v4)
    const bundle = createSetupBundle(snapshot(db()), { id: v4(), name: name?.trim() || defaultName(), now: Date.now() })
    setBundles([...getSetupBundles(), bundle])
    db().setupBundleActiveId = bundle.id
    notifySuccess(language.setupBundle.created(bundle.name))
    return bundle
}

export function overwriteSetupBundleWithCurrent(id: string): void {
    const bundle = getSetupBundle(id)
    if (!bundle) return
    ensureReferenceIds(db(), v4)
    replaceBundle(overwriteSetupBundle(snapshot(bundle), snapshot(db()), Date.now()))
    db().setupBundleActiveId = id
    notifySuccess(language.setupBundle.saved(bundle.name))
}

export function updateSetupBundleInfo(id: string, info: { name?: string, icon?: string }): void {
    const bundle = getSetupBundle(id)
    if (!bundle) return
    const next = { ...snapshot(bundle), updatedAt: Date.now() }
    if (info.name !== undefined) next.name = info.name.trim() || bundle.name
    if (info.icon !== undefined) {
        const icon = info.icon.trim()
        if (icon) next.icon = icon
        else delete next.icon
    }
    replaceBundle(next)
}

export function setSetupBundleArea(id: string, area: SetupBundleArea, on: boolean): void {
    const bundle = getSetupBundle(id)
    if (!bundle) return
    const next = snapshot(bundle)
    next.areas = { ...next.areas, [area]: on }
    next.updatedAt = Date.now()
    replaceBundle(next)
}

export function duplicateSetupBundleById(id: string): void {
    const bundle = getSetupBundle(id)
    if (!bundle) return
    const copy = duplicateSetupBundle(snapshot(bundle), { id: v4(), name: language.setupBundle.copyName(bundle.name), now: Date.now() })
    const list = getSetupBundles()
    const index = list.findIndex(b => b.id === id)
    setBundles([...list.slice(0, index + 1), copy, ...list.slice(index + 1)])
}

export function deleteSetupBundle(id: string): void {
    setBundles(getSetupBundles().filter(b => b.id !== id))
    if (db().setupBundleActiveId === id) db().setupBundleActiveId = undefined
}

export function moveSetupBundleById(id: string, delta: number): void {
    const list = getSetupBundles()
    const from = list.findIndex(b => b.id === id)
    if (from < 0) return
    setBundles(moveSetupBundle(list, from, from + delta))
}

export interface SetupBundleSummaryItem {
    label: string
    missing?: boolean
}

function modelLabel(id: string): string {
    if (!id) return '-'
    try {
        const info = getModelInfo(id)
        return info?.shortName || info?.name || id
    } catch {
        return id
    }
}

/** What each area of a bundle holds, with current names where the target still exists. */
export function summarizeSetupBundle(bundle: SetupBundle): Record<SetupBundleArea, SetupBundleSummaryItem[]> {
    const d = DBState.db
    const missing = language.setupBundle.missing
    const model: SetupBundleSummaryItem[] = [
        { label: `${language.model}: ${modelLabel(bundle.model?.aiModel)}` },
        { label: `${language.submodel}: ${modelLabel(bundle.model?.subModel)}` },
    ]
    const main = bundle.model?.defaultModelBinding?.main
    if (bundle.model?.useModelPresetByDefault && main && !main.startsWith('@legacy')) {
        const preset = d.modelPresets?.find(p => p.id === main)
        const stored = bundle.modelPresetNames?.find(r => r.id === main)?.name ?? main
        model.push({ label: `${language.modelPresetMenu}: ${preset?.name ?? `${stored} ${missing}`}`, missing: !preset })
    }
    const prompt: SetupBundleSummaryItem[] = []
    if (bundle.promptPreset) {
        const preset = d.botPresets.find(p => p.id === bundle.promptPreset.id)
        prompt.push({ label: preset?.name ?? `${bundle.promptPreset.name} ${missing}`, missing: !preset })
    }
    if (bundle.memoryPreset) {
        if (bundle.memoryPreset.id === 'off') prompt.push({ label: language.setupBundle.memoryOff })
        else {
            const memory = d.memoryPresets?.find(p => p.id === bundle.memoryPreset.id)
            prompt.push({ label: `${language.longTermMemory}: ${memory?.name ?? `${bundle.memoryPreset.name} ${missing}`}`, missing: !memory })
        }
    }
    const persona: SetupBundleSummaryItem[] = []
    if (bundle.persona) {
        const p = d.personas.find(x => x.id === bundle.persona.id)
        persona.push({ label: p?.name ?? `${bundle.persona.name} ${missing}`, missing: !p })
    }
    const module = (bundle.modules ?? []).map(ref => {
        const m = d.modules?.find(x => x.id === ref.id || (x.namespace && x.namespace === ref.id))
        return { label: m?.name ?? `${ref.name} ${missing}`, missing: !m }
    })
    const plugin = (bundle.plugins ?? []).map(saved => {
        const p = d.plugins?.find(x => x.name === saved.name)
        const state = saved.enabled ? language.setupBundle.pluginOn : language.setupBundle.pluginOff
        return { label: `${p?.displayName ?? saved.name} (${state})${p ? '' : ` ${missing}`}`, missing: !p }
    })
    return { model, prompt, persona, module, plugin }
}

function skippedLabel(item: SkippedItem): string {
    return `${language.setupBundle.kind[item.kind]}: ${item.name}`
}

export interface SetupBundleApplyResult {
    applied: boolean
    skipped: SkippedItem[]
}

/**
 * Applies a bundle. Refused while a reply is being generated: the running
 * request already read its settings, and switching presets under it would
 * make the saved reply and the visible settings disagree.
 */
export function applySetupBundle(id: string): SetupBundleApplyResult {
    const bundle = getSetupBundle(id)
    if (!bundle) return { applied: false, skipped: [] }
    if (get(isAnyGenerating)) {
        notifyWarning(language.setupBundle.busy)
        return { applied: false, skipped: [] }
    }
    const plan = planSetupBundleApply(snapshot(bundle), db())

    // Through the app's own switches: they save the outgoing preset/persona
    // first and load the incoming one's fields (the preset also carries the
    // classic model, so the model area is written after it).
    if (plan.promptPresetIndex !== undefined && plan.promptPresetIndex !== DBState.db.botPresetsId) {
        changeToPreset(plan.promptPresetIndex)
    }
    if (plan.personaIndex !== undefined && plan.personaIndex !== DBState.db.selectedPersona) {
        changeUserPersona(plan.personaIndex)
    }
    applyPlanFields(plan, db())
    if (plan.memoryPresetId !== undefined) syncMemoryMirror(DBState.db)
    if (plan.pluginsEnabledChanged) void loadPlugins()
    db().setupBundleActiveId = bundle.id
    void requestImmediateSave()

    notifySuccess(language.setupBundle.applied(bundle.name))
    if (plan.skipped.length > 0) {
        notifyWarning(language.setupBundle.skipped, { description: plan.skipped.map(skippedLabel).join('\n') })
    }
    // A chat-level binding still wins over the global choice in this chat.
    const chat = getCurrentChat()
    const areas = bundle.areas
    const boundPreset = areas.prompt && chat?.bindedBotPreset && DBState.db.botPresets.some(p => p.id === chat.bindedBotPreset)
        && chat.bindedBotPreset !== bundle.promptPreset?.id
    const boundPersona = areas.persona && chat?.bindedPersona && DBState.db.personas.some(p => p.id === chat.bindedPersona)
        && chat.bindedPersona !== bundle.persona?.id
    if (boundPreset || boundPersona) notifyWarning(language.setupBundle.chatBound)
    return { applied: true, skipped: plan.skipped }
}
