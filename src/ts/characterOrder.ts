/**
 * Pure helpers over `db.characterOrder` — the sidebar rail's mixed sequence of
 * character ids and folders — and over `db.nodeOnlyHiddenCharacterIds`.
 *
 * Every function returns a new array and never mutates its inputs; folder
 * objects are copied with spread so fields other than `data` (color, image,
 * future additive fields) are preserved. Callers assign the result to the DB
 * and run `checkCharOrder()` afterwards.
 */
import type { folder } from './storage/database.svelte'

export type OrderEntry = string | folder

/** A character's position: top level (`folderId` undefined) or inside a folder. */
export interface CharacterPlacement {
    chaId: string
    folderId?: string
}

/** Layout read back from the manager's DOM after a drop. */
export type OrderLayoutItem =
    | { type: 'char'; id: string }
    | { type: 'folder'; id: string; data: string[] }

export function isFolderEntry(entry: OrderEntry | null | undefined): entry is folder {
    return !!entry && typeof entry !== 'string'
}

export function findFolder(order: OrderEntry[], folderId: string): folder | undefined {
    for (const entry of order) {
        if (isFolderEntry(entry) && entry.id === folderId) return entry
    }
    return undefined
}

export function findPlacement(order: OrderEntry[], chaId: string): CharacterPlacement | undefined {
    for (const entry of order) {
        if (isFolderEntry(entry)) {
            if (entry.data.includes(chaId)) return { chaId, folderId: entry.id }
        } else if (entry === chaId) {
            return { chaId }
        }
    }
    return undefined
}

function cloneFolder(entry: folder, data?: string[]): folder {
    return { ...entry, data: data ? [...data] : [...entry.data] }
}

function cloneOrder(order: OrderEntry[]): OrderEntry[] {
    return order.map((entry) => (isFolderEntry(entry) ? cloneFolder(entry) : entry))
}

/** Remove every occurrence of `chaId` (top level and inside folders). */
export function removeCharacter(order: OrderEntry[], chaId: string): OrderEntry[] {
    return order
        .filter((entry) => isFolderEntry(entry) || entry !== chaId)
        .map((entry) => (isFolderEntry(entry) ? cloneFolder(entry, entry.data.filter((id) => id !== chaId)) : entry))
}

/**
 * Rebuild the order from a layout (e.g. the DOM after a drag). Folder objects
 * are looked up by id in the previous order so their other fields survive;
 * layout folders that no longer exist are dropped. Duplicate character ids
 * keep their first occurrence. Characters that were in the old order but are
 * missing from the layout are appended at the end so nothing silently
 * disappears from the rail.
 */
export function rebuildOrder(previous: OrderEntry[], layout: OrderLayoutItem[]): OrderEntry[] {
    const folders = new Map<string, folder>()
    const knownChars = new Set<string>()
    for (const entry of previous) {
        if (isFolderEntry(entry)) {
            folders.set(entry.id, entry)
            for (const id of entry.data) knownChars.add(id)
        } else {
            knownChars.add(entry)
        }
    }
    const seen = new Set<string>()
    const next: OrderEntry[] = []
    for (const item of layout) {
        if (item.type === 'char') {
            if (seen.has(item.id)) continue
            seen.add(item.id)
            next.push(item.id)
        } else {
            const existing = folders.get(item.id)
            if (!existing) continue
            const data: string[] = []
            for (const id of item.data) {
                if (seen.has(id)) continue
                seen.add(id)
                data.push(id)
            }
            next.push(cloneFolder(existing, data))
            folders.delete(item.id)
        }
    }
    for (const id of knownChars) {
        if (!seen.has(id)) {
            seen.add(id)
            next.push(id)
        }
    }
    return next
}

/**
 * Move a character to the end of `folderId` (or to the end of the top level
 * when undefined). Unknown folder → unchanged copy.
 */
export function moveCharacterToFolder(order: OrderEntry[], chaId: string, folderId: string | undefined): OrderEntry[] {
    if (folderId !== undefined && !findFolder(order, folderId)) return cloneOrder(order)
    const next = removeCharacter(order, chaId)
    if (folderId === undefined) {
        next.push(chaId)
        return next
    }
    return next.map((entry) => (isFolderEntry(entry) && entry.id === folderId ? cloneFolder(entry, [...entry.data, chaId]) : entry))
}

/** Move a top-level entry (character id or folder id) by `delta` within the top level. */
export function moveTopLevelEntry(order: OrderEntry[], key: string, delta: -1 | 1): OrderEntry[] {
    const next = cloneOrder(order)
    const from = next.findIndex((entry) => (isFolderEntry(entry) ? entry.id === key : entry === key))
    const to = from + delta
    if (from < 0 || to < 0 || to >= next.length) return next
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    return next
}

/** Move a character by `delta` within its folder. Top-level characters use `moveTopLevelEntry`. */
export function moveCharacterInFolder(order: OrderEntry[], folderId: string, chaId: string, delta: -1 | 1): OrderEntry[] {
    return order.map((entry) => {
        if (!isFolderEntry(entry) || entry.id !== folderId) return entry
        const data = [...entry.data]
        const from = data.indexOf(chaId)
        const to = from + delta
        if (from < 0 || to < 0 || to >= data.length) return cloneFolder(entry)
        data.splice(from, 1)
        data.splice(to, 0, chaId)
        return cloneFolder(entry, data)
    })
}

export function createFolder(order: OrderEntry[], id: string, name: string): OrderEntry[] {
    const next = cloneOrder(order)
    next.push({ id, name, data: [], color: '' })
    return next
}

/** Patch a folder's own fields (name, color, image…) by id. Unknown id → unchanged copy. */
export function updateFolder(order: OrderEntry[], folderId: string, patch: Partial<Omit<folder, 'id' | 'data'>>): OrderEntry[] {
    return order.map((entry) => (isFolderEntry(entry) && entry.id === folderId ? { ...cloneFolder(entry), ...patch } : entry))
}

/** Remove a folder, leaving its characters at the same position on the top level. */
export function removeFolderKeepItems(order: OrderEntry[], folderId: string): OrderEntry[] {
    const next: OrderEntry[] = []
    for (const entry of order) {
        if (isFolderEntry(entry) && entry.id === folderId) {
            next.push(...entry.data)
        } else {
            next.push(isFolderEntry(entry) ? cloneFolder(entry) : entry)
        }
    }
    return next
}

/** Add or remove ids from the hidden list (deduplicated, order preserved). */
export function setHidden(hidden: readonly string[], chaIds: readonly string[], value: boolean): string[] {
    const set = new Set(hidden)
    for (const id of chaIds) {
        if (value) set.add(id)
        else set.delete(id)
    }
    return [...set]
}

/** Drop hidden ids that no longer exist anywhere (`known` = every live, trashed and deactivated chaId). */
export function pruneHiddenCharacterIds(hidden: readonly string[], known: ReadonlySet<string>): string[] {
    const out: string[] = []
    const seen = new Set<string>()
    for (const id of hidden) {
        if (typeof id !== 'string' || seen.has(id) || !known.has(id)) continue
        seen.add(id)
        out.push(id)
    }
    return out
}

/** Move several characters (in the given order) to the end of `folderId`, or of the top level when undefined. */
export function moveCharactersToFolder(order: OrderEntry[], chaIds: readonly string[], folderId: string | undefined): OrderEntry[] {
    let next = cloneOrder(order)
    for (const id of chaIds) next = moveCharacterToFolder(next, id, folderId)
    return next
}

/**
 * Move the given entries (character ids or top-level folder ids) to the top or
 * bottom of the container they are in: top-level entries within the top
 * level, characters inside a folder within that folder. Relative order of the
 * moved entries is kept.
 */
export function moveEntriesToEdge(order: OrderEntry[], keys: readonly string[], edge: 'top' | 'bottom'): OrderEntry[] {
    const set = new Set(keys)
    const keyOf = (entry: OrderEntry) => (isFolderEntry(entry) ? entry.id : entry)
    const arrange = <T>(list: T[], picked: (item: T) => boolean) => {
        const a = list.filter(picked)
        const b = list.filter((item) => !picked(item))
        return edge === 'top' ? [...a, ...b] : [...b, ...a]
    }
    const inner = order.map((entry) => (isFolderEntry(entry) ? cloneFolder(entry, arrange(entry.data, (id) => set.has(id))) : entry))
    return arrange(inner, (entry) => set.has(keyOf(entry)))
}

/** What is being dragged: a character at a raw position of its container (top level or a folder's data), or a whole folder. */
export type OrderDragSource =
    | { kind: 'char'; chaId: string; folderId?: string; index: number }
    | { kind: 'folder'; folderId: string }

/**
 * Where it goes: before raw position `index` of a container (the top level
 * when folderId is undefined; `index` may equal its length = at the end), or
 * at the end of a folder.
 */
export type OrderDropTarget =
    | { kind: 'slot'; folderId?: string; index: number }
    | { kind: 'into'; folderId: string }

/**
 * Whether an entry shows in the list (a character id that resolves and is
 * not hidden; folders always). Moves are judged by what the user sees: a
 * move that changes only where hidden entries sit counts as no move.
 */
export type EntryVisible = (entry: OrderEntry, folderId?: string) => boolean

const allVisible: EntryVisible = () => true

/** What the list shows: visible top-level entries, each folder with its visible characters. */
function visibleShape(order: OrderEntry[], visible: EntryVisible): string {
    return JSON.stringify(order.filter((e) => visible(e)).map((e) => (isFolderEntry(e) ? [e.id, e.data.filter((id) => visible(id, e.id))] : e)))
}

/**
 * Drag-and-drop move in `characterOrder` (the same moves the Classic rail
 * makes: in and out of folders, folders among themselves). A character ends
 * up exactly once where it was dropped: like Classic's "move to folder"
 * (moveCharacterToFolder) every other copy of it goes. Returns the new order,
 * or null when the drop changes nothing the list shows, or is not allowed (a
 * folder into a folder, an unknown folder or character, a bad index).
 */
export function moveOrderEntry(order: OrderEntry[], source: OrderDragSource, target: OrderDropTarget, visible: EntryVisible = allVisible): OrderEntry[] | null {
    if (target.kind === 'slot' && !Number.isFinite(target.index)) return null
    const done = (next: OrderEntry[]) => (visibleShape(next, visible) === visibleShape(order, visible) ? null : next)
    if (source.kind === 'folder') {
        if (target.kind === 'into' || target.folderId !== undefined) return null
        const next = cloneOrder(order)
        const from = next.findIndex((e) => isFolderEntry(e) && e.id === source.folderId)
        if (from < 0) return null
        let to = Math.max(0, Math.min(target.index, next.length))
        if (to === from || to === from + 1) return null
        const [moved] = next.splice(from, 1)
        if (from < to) to--
        next.splice(to, 0, moved)
        return done(next)
    }
    const container = (o: OrderEntry[], folderId: string | undefined): OrderEntry[] | null => {
        if (folderId === undefined) return o
        const f = o.find((e) => isFolderEntry(e) && e.id === folderId) as folder | undefined
        return f ? f.data : null
    }
    const src = container(order, source.folderId)
    if (!src || !src.includes(source.chaId)) return null
    const targetFolderId = target.folderId
    const dst = container(order, targetFolderId)
    if (!dst) return null
    // Position among the entries that stay (every copy of the character leaves).
    const end = target.kind === 'into' ? dst.length : Math.max(0, Math.min(target.index, dst.length))
    let to = 0
    for (let i = 0; i < end; i++) if (dst[i] !== source.chaId) to++
    const next = removeCharacter(order, source.chaId)
    const dstNext = container(next, targetFolderId)!
    dstNext.splice(to, 0, source.chaId)
    return done(next)
}

/** First / last among what the list shows in that container; for "move up / down" items. */
export function edgesInContainer(order: OrderEntry[], key: string, folderId?: string, visible: EntryVisible = allVisible): { first: boolean; last: boolean } {
    const list: OrderEntry[] = folderId === undefined ? order : (findFolder(order, folderId)?.data ?? [])
    const keyOf = (e: OrderEntry) => (isFolderEntry(e) ? e.id : e)
    const i = list.findIndex((e) => keyOf(e) === key)
    if (i < 0) return { first: true, last: true }
    const shown = (e: OrderEntry) => visible(e, folderId)
    return { first: !list.slice(0, i).some(shown), last: !list.slice(i + 1).some(shown) }
}

/**
 * "Move up / down" past the next entry the list shows (hidden ones in
 * between are stepped over and keep their own order). null: already first /
 * last among the shown entries, or not found.
 */
export function moveVisibleStep(order: OrderEntry[], key: string, delta: -1 | 1, folderId?: string, visible: EntryVisible = allVisible): OrderEntry[] | null {
    const next = cloneOrder(order)
    const list: OrderEntry[] | undefined = folderId === undefined ? next : (next.find((e) => isFolderEntry(e) && e.id === folderId) as folder | undefined)?.data
    if (!list) return null
    const keyOf = (e: OrderEntry) => (isFolderEntry(e) ? e.id : e)
    const i = list.findIndex((e) => keyOf(e) === key)
    if (i < 0) return null
    let j = i + delta
    while (j >= 0 && j < list.length && !visible(list[j], folderId)) j += delta
    if (j < 0 || j >= list.length) return null
    const [moved] = list.splice(i, 1)
    // Up: just before the neighbour (its index is unchanged, j < i). Down: just after it (it moved up by one).
    list.splice(j, 0, moved)
    return next
}
