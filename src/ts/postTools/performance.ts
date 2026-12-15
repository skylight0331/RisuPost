import type { RisuModule } from '../process/modules'
import type { Chat, character, Database } from '../storage/databaseTypes'
import { getInitialChatLoadPages, getAdditionalChatLoadPages } from '../chatLoadPages'

const count = (value: { length: number } | undefined) => value?.length ?? 0
const title = (s: string) => String(s ?? '').slice(0, 100)

export function selectedModuleIds(db: Database, char?: character, chat?: Chat) {
    return new Set([...(db.enabledModules ?? []), ...(char?.modules ?? []), ...(chat?.modules ?? []),
        ...(db.moduleIntergration?.split(',').map(x => x.trim()).filter(Boolean) ?? [])])
}

/** Entry counts only. Never load a placeholder chat, decode an asset, walk
 * lore text or read plugin arguments for this report. Only the on-device
 * report includes script sizes and measurements from this window. */
export function summarizeLoad(db: Database, char?: character, chat?: Chat, selected?: RisuModule[], local = false) {
    const ids = selectedModuleIds(db, char, chat)
    const active = selected ?? db.modules.filter(m => ids.has(m.id) || (m.namespace && ids.has(m.namespace)))
    const modules = active.map(m => ({
        name: title(m.name), assets: m.assetManifest?.count ?? count(m.assets), lore: count(m.lorebook),
        regex: count(m.regex), triggers: count(m.trigger),
    }))
    const sum = (m: typeof modules[number]) => m.lore + m.assets + m.regex + m.triggers
    const plugins = db.plugins.filter(p => p.enabled !== false)
    return {
        activeModules: modules.length, enabledPlugins: plugins.length,
        moduleAssets: modules.reduce((n,m) => n + m.assets, 0),
        moduleLore: modules.reduce((n,m) => n + m.lore, 0),
        moduleRules: modules.reduce((n,m) => n + m.regex + m.triggers, 0),
        largestByEntries: modules.sort((a,b) => sum(b) - sum(a)).slice(0, 8),
        pluginSizes: local ? plugins.map(p => ({
            name: title(p.displayName || p.name), characters: count(p.script)
        })).sort((a,b) => b.characters - a.characters).slice(0, 8) : undefined,
        currentBot: char ? { assets: char.additionalAssetManifest?.count ?? count(char.additionalAssets),
            lore: count(char.globalLore), scripts: count(char.customscript), triggers: count(char.triggerscript) } : undefined,
        currentChat: chat && !chat._placeholder ? { turns: count(chat.message), cards: count(chat.postMemory?.cards),
            lore: count(chat.localLore), images: count(chat.postArt?.items) } : undefined,
    }
}

export function bootReport() {
    const rows: { key: string, ms: number }[] = []
    for (const key of ['start-to-first-frame', 'db-fetch', 'decode', 'load-plugins', 'set-database', 'convert-stubs']) {
        const entry = globalThis.performance?.getEntriesByName?.('rp:boot:' + key, 'measure')?.at(-1)
        if (entry && Number.isFinite(entry.duration)) rows.push({ key, ms: Math.round(entry.duration) })
    }
    return rows
}

/** An opt-in proposal for smoother scrolling. Never turn off modules,
 * shorten the context sent to a model or raise a user's existing limit. */
export function performancePlan(db: Database, phone: boolean) {
    const changes = []
    const offer = (field: string, value: string | number) => changes.push({ action: 'setting', field, value })
    const initial = phone ? 12 : 20
    const more = phone ? 8 : 12
    if (getInitialChatLoadPages(db) > initial) offer('chatLoadInitialPages', initial)
    if (getAdditionalChatLoadPages(db) > more) offer('chatLoadAdditionalPages', more)
    if (db.streamingDisplayOptimizationMode !== 'strong') offer('streamingDisplayOptimizationMode', 'strong')
    return changes
}
