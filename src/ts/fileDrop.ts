/**
 * Files dropped anywhere on the app window (App.svelte's <main>): which ones
 * the global handler takes and when it must not act. Pure; the import itself
 * is in fileDropImport.ts.
 *
 * Drop targets of their own (Settings > Modules, Settings > Plugins) stop the
 * event before it reaches <main>, so they always win over this handler.
 */
import { RISU_APP_INTERNAL_DRAG_TYPE, RISU_SIDEBAR_DRAG_TYPE } from './dragTypes'

/** Character cards: .charx, card PNG, card JSON, and JPEG with a charx appended. */
export const CHARACTER_EXTENSIONS = ['charx', 'png', 'json', 'jpg', 'jpeg'] as const
export const PRESET_EXTENSIONS = ['risup'] as const
export const MODULE_EXTENSIONS = ['risum'] as const
/** Plugins: the same set Settings > Plugins' file picker takes (importPlugin). */
export const PLUGIN_EXTENSIONS = ['js', 'ts'] as const

export function fileExtension(name: string): string {
    const dot = name.lastIndexOf('.')
    return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

export interface DroppedFiles<T> {
    presets: T[]
    modules: T[]
    characters: T[]
    plugins: T[]
    /** Not imported; reported back to the user by name. */
    unsupported: T[]
}

/**
 * `plugins: false` (the lite build, which has no plugin screen) leaves .js/.ts
 * files out like any other unknown file.
 */
export function classifyDroppedFiles<T extends { name: string }>(files: readonly T[], opts: { plugins?: boolean } = {}): DroppedFiles<T> {
    const out: DroppedFiles<T> = { presets: [], modules: [], characters: [], plugins: [], unsupported: [] }
    for (const file of files) {
        const ext = fileExtension(file.name)
        if ((PRESET_EXTENSIONS as readonly string[]).includes(ext)) out.presets.push(file)
        else if ((MODULE_EXTENSIONS as readonly string[]).includes(ext)) out.modules.push(file)
        else if ((CHARACTER_EXTENSIONS as readonly string[]).includes(ext)) out.characters.push(file)
        else if (opts.plugins && (PLUGIN_EXTENSIONS as readonly string[]).includes(ext)) out.plugins.push(file)
        else out.unsupported.push(file)
    }
    return out
}

export interface PluginHeader { name: string, displayName?: string, version?: string }

/**
 * The plugin header lines importPlugin reads (`//@name`, `//@display-name`,
 * `//@version`), for the drop's install question. Null when there is no
 * `//@name`: such a file is not a plugin and importPlugin refuses it with its
 * own error. Reading only; importPlugin still does every check.
 */
export function readPluginHeader(code: string): PluginHeader | null {
    let name = ''
    let displayName: string | undefined
    let version: string | undefined
    for (const raw of code.split(/\r?\n/)) {
        const line = raw.replace(/^\uFEFF/, '')
        // importPlugin keeps the last //@name line it sees
        if (line.startsWith('//@name')) name = line.slice('//@name'.length).trim()
        else if (displayName === undefined && line.startsWith('//@display-name')) displayName = line.slice('//@display-name'.length).trim() || undefined
        else if (version === undefined && line.startsWith('//@version')) version = line.slice('//@version'.length).trim() || undefined
    }
    return name ? { name, displayName, version } : null
}

/**
 * True only for files dragged in from outside the page. Text selections and
 * in-app element drags (character reorder etc.) carry no 'Files' type or
 * carry one of the app's own drag types.
 */
export function isExternalFileDrag(types: readonly string[] | DOMStringList | null | undefined): boolean {
    const list = Array.from(types ?? [])
    if (!list.includes('Files')) return false
    return !list.includes(RISU_APP_INTERNAL_DRAG_TYPE) && !list.includes(RISU_SIDEBAR_DRAG_TYPE)
}

export type DropBlockReason = 'notReady' | 'dialog' | 'importing'

/**
 * Nothing is imported before the database has loaded (or while the account
 * import screen holds the app). Importers drive the shared alert dialog
 * (progress, duplicate and permission prompts), so a drop while any dialog
 * is up, or while an earlier drop is still importing, is refused instead of
 * overwriting that dialog.
 */
export function dropBlockReason(state: { ready: boolean; alertType: string; importing: boolean }): DropBlockReason | null {
    if (!state.ready) return 'notReady'
    if (state.importing) return 'importing'
    if (state.alertType && state.alertType !== 'none') return 'dialog'
    return null
}
