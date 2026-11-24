// Plugins shipped inside the app and installed once for users who do not have
// them. Rules:
// (a) a plugin with the same name already installed is never touched (its
//     version, settings and storage stay the user's);
// (b) once offered, never offered again: removing the bundled copy is
//     remembered in db.bundledPlugins and it is not reinstalled;
// (c) the installed copy is an ordinary plugin (on/off, delete, update as usual);
// (d) permissions are asked as usual when the plugin requests them;
// (e) the script is installed exactly as shipped.
//
// Yumi Provider Manager carries no license, so it is behind a build switch
// that is off by default (see SOURCE.txt). With the switch off the script is
// not even part of the build output.

export type BundledRecord = { state: 'installed' | 'skipped' | 'removed', at: number, version?: string }
export type BundledRecords = Record<string, BundledRecord>

export type BundledDecision = 'install' | 'skip-existing' | 'mark-removed' | 'none'

/** What to do for one bundled plugin, given the installed plugins and the record. */
export function decideBundledPlugin(name: string, installed: readonly { name: string }[], record: BundledRecord | undefined): BundledDecision {
    const present = installed.some(p => p?.name === name)
    if (!record) return present ? 'skip-existing' : 'install'
    if (record.state === 'installed' && !present) return 'mark-removed'
    return 'none'
}

/** Applies a decision to the records (pure); the install itself is done by the caller. */
export function nextBundledRecords(records: BundledRecords | undefined, name: string, decision: BundledDecision, now: number, version?: string): BundledRecords | undefined {
    const base = records ?? {}
    switch (decision) {
        case 'install': return { ...base, [name]: { state: 'installed', at: now, version } }
        case 'skip-existing': return { ...base, [name]: { state: 'skipped', at: now } }
        case 'mark-removed': return { ...base, [name]: { ...base[name], state: 'removed', at: now } }
        default: return records
    }
}

declare const __RISUPOST_BUNDLE_YUMI__: boolean

/** Build switch: RISUPOST_BUNDLE_YUMI=1 at build time. */
export const BUNDLE_YUMI_PROVIDER: boolean = typeof __RISUPOST_BUNDLE_YUMI__ !== 'undefined' && __RISUPOST_BUNDLE_YUMI__ === true

export const YUMI_PROVIDER_NAME = 'provider-manager'
export const YUMI_PROVIDER_VERSION = '1.20.2'

// The condition is the bare define so the bundler drops the import (and the
// script chunk) entirely when the switch is off.
async function loadYumiProviderScript(): Promise<string | null> {
    if (typeof __RISUPOST_BUNDLE_YUMI__ !== 'undefined' && __RISUPOST_BUNDLE_YUMI__) {
        return (await import('./provider-manager.plugin.txt?raw')).default
    }
    return null
}

let running = false

/** Called once the app has loaded. Never throws. */
export async function installBundledPlugins(): Promise<void> {
    if (!BUNDLE_YUMI_PROVIDER || running) return
    running = true
    try {
        const { getDatabase } = await import('../../storage/database.svelte')
        const db = getDatabase()
        if (!db) return
        const name = YUMI_PROVIDER_NAME
        const decision = decideBundledPlugin(name, db.plugins ?? [], db.bundledPlugins?.[name])
        if (decision === 'none') return
        if (decision === 'install') {
            const code = await loadYumiProviderScript()
            if (!code) return
            const { importPlugin } = await import('../plugins.svelte')
            // Re-check: the user may have installed it meanwhile (rule a).
            if ((db.plugins ?? []).some(p => p.name === name)) {
                db.bundledPlugins = nextBundledRecords(db.bundledPlugins, name, 'skip-existing', Date.now())
                return
            }
            const result = await importPlugin(code)
            if (result !== true) return
        }
        db.bundledPlugins = nextBundledRecords(db.bundledPlugins, name, decision, Date.now(), YUMI_PROVIDER_VERSION)
        const { requestImmediateSave } = await import('../../globalApi.svelte')
        void requestImmediateSave()
    } catch (error) {
        console.warn('[bundled plugins] install skipped:', error)
    } finally {
        running = false
    }
}
