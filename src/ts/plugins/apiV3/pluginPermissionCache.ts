// Plugin V3 permission decisions, bound to the plugin's code like upstream
// (69a560884, 016d423bb): a decision is stored under `<script hash>_<permission>`,
// so a plugin whose code changes — an update, or a different plugin installed
// under the same name — is asked again, while unchanged code never is.
//
// PocketRisu differences: decisions persist on the server (every device shares
// them and they survive restarts), grants are permanent instead of upstream's
// 3-day reconfirm, denials are remembered as well, and requests are batched:
// every request made within a short window — or while the dialog is open — is
// shown in one dialog that lists them all, grouped by plugin.

export type PluginPermission = 'fetchLogs' | 'db' | 'mainDom' | 'replacer' | 'provider' | 'sendChat' | 'inlay'

export const pluginPermissions: PluginPermission[] = ['fetchLogs', 'db', 'mainDom', 'replacer', 'provider', 'sendChat', 'inlay']

type PluginScriptHasher = (data: Uint8Array) => Promise<string>

export function createPluginScriptHashGetter(script: string, hasher: PluginScriptHasher): () => Promise<string> {
    let scriptHash: Promise<string> | undefined

    return () => {
        scriptHash ??= hasher(new TextEncoder().encode(script))
        return scriptHash
    }
}

export function getPluginPermissionKey(scriptHash: string, permission: PluginPermission): string {
    return `${scriptHash}_${permission}`
}

export type PluginPermissionState = {
    cache: [string, boolean | number][]
    // Written before 1.16, when a decision was also kept per plugin name and
    // carried over to any code under that name. No longer read.
    given?: string[]
    denied?: string[]
}

/** One (code, permission) pair waiting for the user. */
export type PluginPermissionRequestItem = {
    key: string
    pluginName: string
    scriptHash: string
    permission: PluginPermission
}

/**
 * What the dialog is handed. `items()` grows while the dialog is open (requests
 * made meanwhile join it); `subscribe` reports each change. `signal` aborts
 * when the page leaves — the dialog should close, its answer is ignored.
 */
export interface PluginPermissionPrompt {
    items(): PluginPermissionRequestItem[]
    subscribe(listener: (items: PluginPermissionRequestItem[]) => void): () => void
    signal: AbortSignal
}

/**
 * The dialog's answer: an explicit decision per item key it showed, or null
 * when it was closed without one. Keys it does not mention (an item that
 * joined after the click) are asked again in the next dialog; keys that were
 * never requested are ignored, so an answer can never grant extra permissions.
 */
export type PluginPermissionAnswer = Record<string, boolean> | null

export interface PluginPermissionGateDeps {
    read(): Promise<PluginPermissionState | null>
    write(state: PluginPermissionState): Promise<void>
    remove(): Promise<void>
    // Shows one consent dialog for every queued request.
    prompt(prompt: PluginPermissionPrompt): Promise<PluginPermissionAnswer>
    // Runs after denials are saved, before the next dialog is shown. Gets each
    // plugin with a newly remembered denial once.
    onDenied(pluginNames: string[]): Promise<void>
    // How long to collect requests before the dialog opens. Default 150 ms.
    batchDelayMs?: number
}

/** Dialog rows grouped by plugin, in the order the plugins first asked. */
export function groupPermissionItems(items: PluginPermissionRequestItem[]): { pluginName: string, items: PluginPermissionRequestItem[] }[] {
    const groups = new Map<string, PluginPermissionRequestItem[]>()
    for (const item of items) {
        const group = groups.get(item.pluginName)
        if (group) group.push(item)
        else groups.set(item.pluginName, [item])
    }
    return [...groups].map(([pluginName, list]) => ({ pluginName, items: list }))
}

/**
 * The answer for the dialog's buttons, over exactly the rows it shows:
 * 'all' allows every row, 'none' denies every row, 'selected' allows the
 * checked rows (every row not in `unchecked`) and denies the others.
 */
export function buildPermissionAnswer(
    items: PluginPermissionRequestItem[],
    choice: 'all' | 'selected' | 'none',
    unchecked: ReadonlySet<string> = new Set(),
): Record<string, boolean> {
    const answer: Record<string, boolean> = {}
    for (const item of items) {
        answer[item.key] = choice === 'all' || (choice === 'selected' && !unchecked.has(item.key))
    }
    return answer
}

type Waiter = { resolve: (granted: boolean) => void, reject: (error: unknown) => void }
type QueueEntry = { item: PluginPermissionRequestItem, waiters: Waiter[] }

export function createPluginPermissionGate(deps: PluginPermissionGateDeps) {
    const decisions = new Map<string, boolean>()
    // Closing the dialog without an answer denies for this session only, so a
    // plugin retrying in a loop does not reopen it; a reload asks again.
    const dismissed = new Set<string>()
    let loaded: Promise<void> | null = null
    let writing: Promise<void> = Promise.resolve()
    // Requests waiting for the next dialog, and the ones the open dialog shows.
    // Every plugin shares the screen, so there is one dialog at a time and it
    // lists every request — several plugins asking at boot get one dialog.
    let queued = new Map<string, QueueEntry>()
    let shown: { entries: Map<string, QueueEntry>, listeners: Set<(items: PluginPermissionRequestItem[]) => void>, controller: AbortController } | null = null
    let busy = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const batchDelayMs = deps.batchDelayMs ?? 150

    const load = () => loaded ??= (async () => {
        const state = await deps.read()
        for (const [key, value] of state?.cache ?? []) {
            // Decisions are booleans; the numeric `_lastGrantTime` entries of
            // the removed 3-day reconfirm are dropped on the next write.
            if (typeof value === 'boolean') decisions.set(key, value)
        }
    })()

    // Writes run in order and each sends the map as it is when it runs, so the
    // last write always carries every decision.
    const persist = () => {
        writing = writing.catch(() => {}).then(() => deps.write({ cache: [...decisions] }))
        return writing
    }

    async function request(
        pluginName: string,
        scriptHash: string,
        permission: PluginPermission,
        reconfirm: boolean | 'periodically' = false,
    ): Promise<boolean> {
        // `requestPluginPermission` hands plugins this call with any string.
        if (!pluginPermissions.includes(permission)) return false
        await load()
        const key = getPluginPermissionKey(scriptHash, permission)

        // 'periodically' grants are permanent: a (code, permission) pair is
        // asked once, matching the Android/extension model. Upstream's 3-day
        // expiry was removed — it re-asked when nothing changed. Per-plugin
        // reset still clears.
        // Known answers never wait for a dialog.
        if (reconfirm !== true) {
            const early = decisions.get(key) ?? (dismissed.has(key) ? false : undefined)
            if (early !== undefined) return early
        }

        return new Promise<boolean>((resolve, reject) => {
            // A request for a pair already waiting shares its answer; one made
            // while the dialog is open joins that dialog.
            const target = shown?.entries ?? queued
            let entry = target.get(key)
            if (!entry) {
                entry = { item: { key, pluginName, scriptHash, permission }, waiters: [] }
                target.set(key, entry)
            }
            entry.waiters.push({ resolve, reject })
            if (shown && target === shown.entries) {
                const items = itemsOf(shown.entries)
                for (const listener of shown.listeners) listener(items)
            } else {
                schedule()
            }
        })
    }

    const itemsOf = (entries: Map<string, QueueEntry>) => [...entries.values()].map((e) => e.item)

    function schedule() {
        if (busy || timer || queued.size === 0) return
        timer = setTimeout(() => { timer = null; void flush() }, batchDelayMs)
    }

    async function flush() {
        if (busy || queued.size === 0) return
        busy = true
        const current = { entries: queued, listeners: new Set<(items: PluginPermissionRequestItem[]) => void>(), controller: new AbortController() }
        queued = new Map()
        shown = current
        try {
            let answer: PluginPermissionAnswer
            try {
                const signal = current.controller.signal
                // An abort ends the wait even if the dialog never answers.
                const aborted = new Promise<null>((resolve) => signal.addEventListener('abort', () => resolve(null), { once: true }))
                answer = await Promise.race([deps.prompt({
                    items: () => itemsOf(current.entries),
                    subscribe: (listener) => {
                        current.listeners.add(listener)
                        return () => current.listeners.delete(listener)
                    },
                    signal,
                }), aborted])
            } catch (error) {
                if (shown === current) shown = null
                for (const entry of current.entries.values()) for (const w of entry.waiters) w.reject(error)
                return
            }
            // Aborted (page leaving): its waiters were already answered.
            if (shown !== current) return
            shown = null

            const settled: [QueueEntry, boolean][] = []
            const deniedPlugins: string[] = []
            let changed = false
            for (const [key, entry] of current.entries) {
                if (answer === null) {
                    dismissed.add(key)
                    settled.push([entry, false])
                } else if (Object.prototype.hasOwnProperty.call(answer, key) && typeof answer[key] === 'boolean') {
                    const granted = answer[key] === true
                    decisions.set(key, granted)
                    changed = true
                    settled.push([entry, granted])
                    if (!granted && !deniedPlugins.includes(entry.item.pluginName)) deniedPlugins.push(entry.item.pluginName)
                } else {
                    // Not answered (joined after the click): ask in the next dialog.
                    const later = queued.get(key)
                    if (later) later.waiters.push(...entry.waiters)
                    else queued.set(key, entry)
                }
            }
            if (changed) await persist().catch((error) => console.error('Failed to save plugin permissions:', error))
            for (const [entry, granted] of settled) for (const w of entry.waiters) w.resolve(granted)
            if (deniedPlugins.length > 0) await deps.onDenied(deniedPlugins).catch(() => {})
        } finally {
            busy = false
            schedule()
        }
    }

    // The page is leaving: every waiting request is denied for now (nothing is
    // remembered) so no plugin waits forever, and the open dialog closes.
    function cancelAll() {
        if (timer) { clearTimeout(timer); timer = null }
        const entries = [...queued.values(), ...(shown ? shown.entries.values() : [])]
        queued = new Map()
        if (shown) {
            shown.controller.abort()
            shown = null
        }
        for (const entry of entries) for (const w of entry.waiters) w.resolve(false)
    }

    // Clears every decision for one version of a plugin's code.
    async function resetScript(scriptHash: string) {
        await load()
        for (const permission of pluginPermissions) {
            const key = getPluginPermissionKey(scriptHash, permission)
            decisions.delete(key)
            dismissed.delete(key)
        }
        await persist()
    }

    async function resetAll() {
        await load()
        decisions.clear()
        dismissed.clear()
        writing = writing.catch(() => {}).then(() => deps.remove())
        await writing
    }

    return { request, resetScript, resetAll, cancelAll }
}
