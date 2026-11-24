import type { PromptPresetFolder } from './storage/database.svelte'

export interface FolderGroup {
    /** `null` for the uncategorized group. */
    folder: PromptPresetFolder | null
    /** Indexes into the original item array, in original order. */
    indexes: number[]
}

/**
 * Groups item indexes by folder. Items whose folderId points to a missing
 * folder are treated as uncategorized so nothing silently disappears from
 * the UI. Folder order follows `folders`; the uncategorized group is last.
 */
export function groupByFolder(
    itemFolderIds: (string | undefined | null)[],
    folders: PromptPresetFolder[],
): FolderGroup[] {
    const byId = new Map<string, number[]>()
    for (const folder of folders) byId.set(folder.id, [])
    const uncategorized: number[] = []
    itemFolderIds.forEach((folderId, index) => {
        const bucket = folderId ? byId.get(folderId) : undefined
        if (bucket) bucket.push(index)
        else uncategorized.push(index)
    })
    return [
        ...folders.map(folder => ({ folder, indexes: byId.get(folder.id) ?? [] })),
        { folder: null, indexes: uncategorized },
    ]
}

// ─── List organizing (view-only sort, bulk reorder) ─────────────────────────

export type OrganizeSortMode = 'custom' | 'name' | 'recent' | 'created' | 'messages'
export type OrganizeSortDir = 'asc' | 'desc'
export interface OrganizeSort {
    mode: OrganizeSortMode
    dir: OrganizeSortDir
}
export interface OrganizeSortKeys {
    name: string
    recent?: number
    created?: number
    /** Message count (chat lists; src/ts/chatManage). */
    messages?: number
}

export const DEFAULT_ORGANIZE_SORT: OrganizeSort = { mode: 'custom', dir: 'asc' }

/** Natural direction when a mode is picked: names A→Z, dates newest first. */
export function defaultSortDir(mode: OrganizeSortMode): OrganizeSortDir {
    return mode === 'recent' || mode === 'created' || mode === 'messages' ? 'desc' : 'asc'
}

/**
 * Display order for `items` under `sort`. 'custom' keeps the given order.
 * Ties (and missing dates) fall back to name, then to the original order,
 * so the result is stable. Never mutates `items`.
 */
export function sortForView<T>(items: readonly T[], keys: (item: T) => OrganizeSortKeys, sort: OrganizeSort): T[] {
    if (sort.mode === 'custom') return [...items]
    const sign = sort.dir === 'desc' ? -1 : 1
    const decorated = items.map((item, i) => ({ item, i, k: keys(item) }))
    const byName = (a: OrganizeSortKeys, b: OrganizeSortKeys) => (a.name ?? '').localeCompare(b.name ?? '')
    decorated.sort((a, b) => {
        let d = 0
        if (sort.mode === 'name') d = byName(a.k, b.k)
        else {
            const field = sort.mode === 'recent' ? 'recent' : sort.mode === 'messages' ? 'messages' : 'created'
            d = (a.k[field] ?? 0) - (b.k[field] ?? 0)
        }
        if (d !== 0) return d * sign
        return byName(a.k, b.k) || a.i - b.i
    })
    return decorated.map((d) => d.item)
}

export function loadOrganizeSort(storageKey: string, allowed: readonly OrganizeSortMode[]): OrganizeSort {
    try {
        const raw = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
        if (raw && allowed.includes(raw.mode) && (raw.dir === 'asc' || raw.dir === 'desc')) return { mode: raw.mode, dir: raw.dir }
    } catch {}
    return { ...DEFAULT_ORGANIZE_SORT }
}

export function saveOrganizeSort(storageKey: string, sort: OrganizeSort) {
    try { localStorage.setItem(storageKey, JSON.stringify(sort)) } catch {}
}

/** Move the selected entries to the top or bottom, keeping their relative order. */
export function moveToEdge<T>(list: readonly T[], selected: (item: T) => boolean, edge: 'top' | 'bottom'): T[] {
    const picked = list.filter(selected)
    const rest = list.filter((item) => !selected(item))
    return edge === 'top' ? [...picked, ...rest] : [...rest, ...picked]
}

/** Inclusive range between two entries of `visible` (shift-click selection). */
export function rangeBetween<T>(visible: readonly T[], anchor: T, target: T): T[] {
    const a = visible.indexOf(anchor)
    const b = visible.indexOf(target)
    if (a < 0 || b < 0) return b < 0 ? [] : [target]
    return visible.slice(Math.min(a, b), Math.max(a, b) + 1)
}
