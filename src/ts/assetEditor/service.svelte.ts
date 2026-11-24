// Asset editor data layer: one owner (a character or a module) and its asset
// list, the reference scan/rewrite over its card or module text and (for a
// character) every chat, and saving through the app's normal paths.
//
// - Inline lists (`additionalAssets` / `assets`) are replaced on the owner.
// - Manifest lists (`additionalAssetManifest` / `assetManifest`) are edited
//   with the server's positional operations, in batches of 1000.
// - A character is put on the save tracker explicitly (trackCharacterForSave)
//   whether or not it is the selected one; modules are tracked by the app's
//   module effect. Chats in memory go through trackChatForSave; chats not
//   loaded yet are read from the server and written straight back
//   (fetchChatFromServer / saveChatToServer) without loading them into the app.

import { DBState } from '../stores.svelte'
import type { character, Chat } from '../storage/database.svelte'
import type { RisuModule } from '../process/modules'
import type { AssetManifestDescriptor } from '../storage/nodeStorage'
import {
    editAssetManifest, flushSaves, getFileSrc, isAssetManifestConflict, loadAssetManifestItems,
    readImage, saveAsset, trackCharacterForSave, trackChatForSave,
} from '../globalApi.svelte'
import { fetchChatFromServer, saveChatToServer } from '../storage/chatStorage'
import { applyListOps, chunkOps, type ListOp, type Tuple } from './listOps'
import { nameKey } from './names'
import { cardSlots, changedMessageCount, chatSlots, countSlots, moduleSlots, revertSlots, rewriteSlots, type SlotChange, type TextSlot } from './scan'
import type { RefContext } from './refs'

export type OwnerRef =
    | { kind: 'character'; chaId: string }
    | { kind: 'module'; module: RisuModule }

export interface Progress {
    done: number
    total: number
    label?: string
}
export type ProgressFn = (p: Progress) => void

function findCharacter(chaId: string): character | null {
    const c = DBState.db.characters.find((ch) => ch?.chaId === chaId)
    return c && (c as { type?: string }).type !== 'group' ? (c as character) : null
}

function liveModule(mod: RisuModule): RisuModule {
    // Prefer the database's own proxy (the editor may have been handed a copy).
    return DBState.db.modules?.find((m) => m.id === mod.id) ?? mod
}

export function ownerName(ref: OwnerRef): string {
    if (ref.kind === 'character') return findCharacter(ref.chaId)?.name ?? ''
    return liveModule(ref.module).name ?? ''
}

export function ownerKey(ref: OwnerRef): string {
    return ref.kind === 'character' ? `c:${ref.chaId}` : `m:${ref.module.id}`
}

function readOwner(ref: OwnerRef): { inline: Tuple[] | undefined; manifest: AssetManifestDescriptor | undefined } {
    if (ref.kind === 'character') {
        const c = findCharacter(ref.chaId)
        if (!c) throw new Error('character not found')
        return { inline: c.additionalAssets as Tuple[] | undefined, manifest: c.additionalAssetManifest }
    }
    const m = liveModule(ref.module)
    return { inline: m.assets as Tuple[] | undefined, manifest: m.assetManifest }
}

function writeInline(ref: OwnerRef, items: Tuple[]) {
    if (ref.kind === 'character') {
        const c = findCharacter(ref.chaId)
        if (!c) throw new Error('character not found')
        c.additionalAssets = items
    } else {
        liveModule(ref.module).assets = items
    }
}

function writeManifest(ref: OwnerRef, d: AssetManifestDescriptor) {
    if (ref.kind === 'character') {
        const c = findCharacter(ref.chaId)
        if (c) c.additionalAssetManifest = d
    } else {
        liveModule(ref.module).assetManifest = d
    }
}

export function isManifestOwner(ref: OwnerRef): boolean {
    return !!readOwner(ref).manifest
}

/** The whole list, as plain copies. */
export async function loadAssets(ref: OwnerRef): Promise<Tuple[]> {
    const { inline, manifest } = readOwner(ref)
    if (manifest) {
        const items = await loadAssetManifestItems(manifest)
        return items.map((t) => [...t] as Tuple)
    }
    return (inline ?? []).map((t) => [...t] as Tuple)
}

/** Puts the owner on the save tracker and waits for the save. */
export async function saveOwner(ref: OwnerRef): Promise<boolean> {
    if (ref.kind === 'character') trackCharacterForSave(ref.chaId)
    return flushSaves()
}

/**
 * Applies list operations to the owner and returns the new list. `current`
 * is the list the operations were built against (the editor's copy).
 */
export async function applyOps(ref: OwnerRef, current: readonly Tuple[], ops: readonly ListOp[]): Promise<Tuple[]> {
    if (ops.length === 0) return current.map((t) => [...t] as Tuple)
    const { manifest } = readOwner(ref)
    const next = applyListOps(current, ops)
    if (!manifest) {
        writeInline(ref, next.map((t) => [...t] as Tuple))
        await saveOwner(ref)
        return next
    }
    let d = manifest
    for (const chunk of chunkOps(ops)) {
        d = await editAssetManifest(d, chunk)
        writeManifest(ref, d)
    }
    await saveOwner(ref)
    return next
}

export { isAssetManifestConflict }

// ── reference scan / rewrite ────────────────────────────────────────────

function ownerSlots(ref: OwnerRef): TextSlot[] {
    if (ref.kind === 'character') {
        const c = findCharacter(ref.chaId)
        return c ? cardSlots(c) : []
    }
    return moduleSlots(liveModule(ref.module))
}

export interface ChatHit {
    chatId: string
    name: string
    counts: Map<string, number>
}

export interface RefReport {
    /** References per lowercased name in the card / module text. */
    card: Map<string, number>
    /** Card / module text fields that reference any of the names. */
    cardPlaces: number
    chats: ChatHit[]
    /** Chats that could not be read. */
    failedChats: string[]
    totalChats: number
}

export function totalRefs(report: RefReport, key: string): number {
    let n = report.card.get(key) ?? 0
    for (const c of report.chats) n += c.counts.get(key) ?? 0
    return n
}

async function pool<T>(items: readonly T[], width: number, fn: (item: T) => Promise<void>) {
    let next = 0
    const run = async () => {
        while (next < items.length) {
            const item = items[next++]
            await fn(item)
        }
    }
    await Promise.all(Array.from({ length: Math.min(width, items.length) }, run))
}

interface ChatAccess {
    index: number
    id: string
    name: string
    /** The chat to read/edit and how to write it back. */
    load(): Promise<Chat | null>
    store(chat: Chat): Promise<void>
}

function chatAccessors(chaId: string): ChatAccess[] {
    const c = findCharacter(chaId)
    if (!c) return []
    return (c.chats ?? []).map((slot, index) => {
        const id = slot?.id ?? ''
        const name = slot?.name ?? ''
        return {
            index, id, name,
            async load() {
                const live = findCharacter(chaId)
                const cur = live?.chats?.[index]
                if (!cur || cur.id !== id) {
                    // The list moved under us: find the chat by id.
                    const at = live?.chats?.findIndex((ch) => ch?.id === id) ?? -1
                    if (at < 0) return null
                    return loadAt(chaId, at)
                }
                return loadAt(chaId, index)
            },
            async store(chat) {
                const live = findCharacter(chaId)
                const at = live?.chats?.findIndex((ch) => ch?.id === id) ?? -1
                if (!live || at < 0) return
                const slot = live.chats[at]
                if (slot._placeholder) await saveChatToServer(chaId, at, id, chat)
                else trackChatForSave(chaId, id)
            },
        }
    }).filter((a) => !!a.id)
}

async function loadAt(chaId: string, index: number): Promise<Chat | null> {
    const live = findCharacter(chaId)
    const slot = live?.chats?.[index]
    if (!slot) return null
    if (!slot._placeholder) return slot // the live (reactive) chat
    if (!slot.id) return null
    return await fetchChatFromServer(chaId, index, slot.id)
}

/** Scans the card / module text and (character, unless `cardOnly`) every chat for references to `names` (lowercased). */
export async function scanReferences(ref: OwnerRef, names: ReadonlySet<string>, ctx: RefContext, onProgress?: ProgressFn, cardOnly = false): Promise<RefReport> {
    const slots = ownerSlots(ref)
    const card = countSlots(slots, names, ctx)
    let cardPlaces = 0
    for (const s of slots) if (countSlots([s], names, ctx).size > 0) cardPlaces++
    const report: RefReport = { card, cardPlaces, chats: [], failedChats: [], totalChats: 0 }
    if (ref.kind !== 'character' || cardOnly || names.size === 0) return report
    const chats = chatAccessors(ref.chaId)
    report.totalChats = chats.length
    let done = 0
    onProgress?.({ done, total: chats.length })
    await pool(chats, 4, async (access) => {
        try {
            const chat = await access.load()
            if (chat) {
                const counts = countSlots(chatSlots(chat), names, ctx)
                if (counts.size > 0) report.chats.push({ chatId: access.id, name: access.name, counts })
            } else report.failedChats.push(access.name || access.id)
        } catch {
            report.failedChats.push(access.name || access.id)
        }
        onProgress?.({ done: ++done, total: chats.length })
    })
    return report
}

export interface RefChangeRecord {
    card: SlotChange[]
    chats: { chatId: string; changes: SlotChange[] }[]
}

export interface RewriteResult {
    record: RefChangeRecord
    cardPlaces: number
    chatCount: number
    messageCount: number
    refs: number
    failedChats: string[]
}

/**
 * Rewrites references with `map` (lowercased old → new). `chatIds` limits
 * the chats visited (from a scan); undefined visits all.
 */
export async function rewriteReferences(ref: OwnerRef, map: ReadonlyMap<string, string>, ctx: RefContext, opts: { chats: boolean; chatIds?: ReadonlySet<string>; dryRun?: boolean }, onProgress?: ProgressFn): Promise<RewriteResult> {
    const record: RefChangeRecord = { card: [], chats: [] }
    const result: RewriteResult = { record, cardPlaces: 0, chatCount: 0, messageCount: 0, refs: 0, failedChats: [] }
    if (map.size === 0) return result
    const dryRun = !!opts.dryRun
    const card = rewriteSlots(ownerSlots(ref), map, ctx, dryRun)
    record.card = card.changes
    result.cardPlaces = card.changes.length
    result.refs += card.refs
    if (ref.kind === 'character' && opts.chats) {
        const chats = chatAccessors(ref.chaId).filter((a) => !opts.chatIds || opts.chatIds.has(a.id))
        let done = 0
        onProgress?.({ done, total: chats.length })
        await pool(chats, 4, async (access) => {
            try {
                const chat = await access.load()
                if (!chat) { result.failedChats.push(access.name || access.id); return }
                const r = rewriteSlots(chatSlots(chat), map, ctx, dryRun)
                if (r.changes.length > 0) {
                    if (!dryRun) await access.store(chat)
                    record.chats.push({ chatId: access.id, changes: r.changes })
                    result.chatCount++
                    result.messageCount += changedMessageCount(r.changes)
                    result.refs += r.refs
                }
            } catch {
                result.failedChats.push(access.name || access.id)
            } finally {
                onProgress?.({ done: ++done, total: chats.length })
            }
        })
    }
    if (!dryRun) await saveOwner(ref)
    return result
}

/** Undoes a rewrite. Text edited since is left alone. */
export async function revertReferences(ref: OwnerRef, record: RefChangeRecord, onProgress?: ProgressFn): Promise<{ restored: number; skipped: number; failedChats: string[] }> {
    const out = { restored: 0, skipped: 0, failedChats: [] as string[] }
    const card = revertSlots(ownerSlots(ref), record.card)
    out.restored += card.restored
    out.skipped += card.skipped
    if (ref.kind === 'character' && record.chats.length > 0) {
        const byId = new Map(record.chats.map((c) => [c.chatId, c.changes]))
        const chats = chatAccessors(ref.chaId).filter((a) => byId.has(a.id))
        let done = 0
        await pool(chats, 4, async (access) => {
            try {
                const chat = await access.load()
                if (!chat) { out.failedChats.push(access.name || access.id); return }
                const r = revertSlots(chatSlots(chat), byId.get(access.id)!)
                out.restored += r.restored
                out.skipped += r.skipped
                if (r.restored > 0) await access.store(chat)
            } catch {
                out.failedChats.push(access.name || access.id)
            } finally {
                onProgress?.({ done: ++done, total: chats.length })
            }
        })
    }
    await saveOwner(ref)
    return out
}

// ── files ───────────────────────────────────────────────────────────────

export async function assetSrc(path: string): Promise<string> {
    return getFileSrc(path)
}

export async function readAssetBytes(path: string): Promise<Uint8Array> {
    return readImage(path)
}

/** Stores bytes as a new asset file; returns its file key. */
export async function storeAssetFile(data: Uint8Array, ext: string): Promise<string> {
    return saveAsset(data, '', ext || 'png')
}

/** Byte size of a stored asset (HEAD on the asset URL), or null. */
const sizeCache = new Map<string, Promise<number | null>>()
export function assetSize(path: string): Promise<number | null> {
    let p = sizeCache.get(path)
    if (!p) {
        p = (async () => {
            try {
                const url = await getFileSrc(path)
                if (!url || !url.startsWith('/')) return null
                const res = await fetch(url, { method: 'HEAD' })
                if (!res.ok) return null
                const len = Number(res.headers.get('content-length'))
                return Number.isFinite(len) ? len : null
            } catch {
                return null
            }
        })()
        sizeCache.set(path, p)
    }
    return p
}

/** Character `prebuiltAssetExclude` stores file keys: follow a file swap. */
export function followFileSwap(ref: OwnerRef, oldPath: string, newPath: string) {
    if (ref.kind !== 'character') return
    const c = findCharacter(ref.chaId)
    if (!c?.prebuiltAssetExclude?.includes(oldPath)) return
    c.prebuiltAssetExclude = c.prebuiltAssetExclude.map((p) => p === oldPath ? newPath : p)
}

/** Other owners an asset can be copied to. */
export function copyTargets(ref: OwnerRef): { ref: OwnerRef; name: string; kind: 'character' | 'module' }[] {
    const out: { ref: OwnerRef; name: string; kind: 'character' | 'module' }[] = []
    for (const c of DBState.db.characters) {
        if (!c || (c as { type?: string }).type === 'group') continue
        if (ref.kind === 'character' && c.chaId === ref.chaId) continue
        out.push({ ref: { kind: 'character', chaId: c.chaId }, name: c.name || c.chaId, kind: 'character' })
    }
    for (const m of DBState.db.modules ?? []) {
        if (!m || m.mcp) continue
        if (ref.kind === 'module' && m.id === ref.module.id) continue
        out.push({ ref: { kind: 'module', module: m }, name: m.name || m.id, kind: 'module' })
    }
    return out
}

export function namesOf(items: readonly Tuple[]): Set<string> {
    return new Set(items.map((t) => nameKey(t[0])))
}
