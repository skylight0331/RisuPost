import { tick } from 'svelte'
import { get } from 'svelte/store'
import { getDatabase } from '../storage/databaseAccess.svelte'
import { normalizeImportedTheme } from '../storage/presets'
import { flushSaves, requestImmediateSave, trackImportForSave } from '../storage/saveLoop.svelte'
import { ensureChatHydrated, fetchChatFromServer } from '../storage/chatStorage'
import { verifyImportedChats } from '../storage/transferChats'
import { standaloneWeb } from '../web/standalone'
import { forageStorage } from '../storage/forageStorage'
import { invalidateInlayExplorer, setInlayAsset } from '../process/files/inlays'
import { chatDeselected, selectedCharID, settingsOpen } from '../stores.svelte'
import { screenRest } from '../sync/screenRest.svelte'
import { isAnyGenerating } from '../process/generationState'
import { transferBusy } from '../postTools/activity'
import { readDevice, updateDevice } from '../story/device'
import {
    libraryIndex,
    prepare,
    snapshot,
    targetKey,
    type Choice,
    type Receipt,
    type Context,
    type Plan
} from './prepare'
import { inlayData, type Attachment } from './media'
import { fileDigest } from './pocket'
import { AssetTransfer, indexedLookup } from './assets'
import { insert, removeReceipt, verify, undoScope } from './commit'
import type { Catalog } from './catalog'

const ledger = 'transfer:receipts'
export async function receipts() {
    return (await readDevice<Receipt[]>(ledger)) ?? []
}
function remember(item: Receipt) {
    return updateDevice<Receipt[]>(ledger, (prior = []) => [item, ...prior.filter((v) => v.id !== item.id)])
}
function forget(id: string) {
    return updateDevice<Receipt[]>(ledger, (prior = []) => prior.filter((v) => v.id !== id))
}
function checkDestination(valid: () => boolean) {
    if (screenRest.resting || screenRest.browsing || screenRest.switching || get(isAnyGenerating))
        throw new Error('inactive')
    if (!valid()) throw new Error('target')
}
async function locked<T>(work: () => Promise<T>) {
    const execute = async () => {
        if (get(transferBusy)) throw new Error('busy')
        transferBusy.set(true)
        try {
            return await work()
        } finally {
            transferBusy.set(false)
        }
    }
    if (typeof navigator !== 'undefined' && navigator.locks) {
        return navigator.locks.request('risupost-transfer', { ifAvailable: true }, (lock) => {
            if (!lock) throw new Error('busy')
            return execute()
        })
    }
    return execute()
}
async function lookup(id: string, inlay: boolean) {
    const data = await forageStorage.getItem(inlay ? 'inlay/' + id : id)
    if (!data?.length) return
    return inlay ? (inlayData(data) ?? data) : data
}
export async function review(book: Catalog, choice: Choice, signal: AbortSignal, progress: Context['progress']) {
    return prepare(book, choice, getDatabase(), await receipts(), {
        signal,
        progress,
        theme: normalizeImportedTheme,
        assets: new AssetTransfer(forageStorage, !standaloneWeb),
        lookup: indexedLookup(lookup, () => forageStorage.keys('inlay/'))
    })
}
async function writeInlay(item: Attachment, check: () => void) {
    const existing = await lookup(item.id, item.inlay)
    if (existing) {
        if ((await fileDigest(existing)) !== item.checksum) throw new Error('target')
        return
    }
    if (item.reuse) throw new Error('target')
    check()
    const bytes = await item.read()
    check()
    const data = new Blob([new Uint8Array(bytes)], {
        type: item.type + '/' + (item.ext === 'jpg' ? 'jpeg' : item.ext)
    })
    await setInlayAsset(item.id, { data, name: item.id + '.' + item.ext, type: item.type, ext: item.ext }, item.owner)
    const stored = await lookup(item.id, item.inlay)
    if (!stored || (await fileDigest(stored)) !== item.checksum) throw new Error('copy')
}

async function persist(receipt: Receipt, undo = false) {
    const owners = new Set<string>()
    const chats: [string, string][] = []
    const remaining = undo ? new Set(getDatabase().characters.map((c) => c.chaId)) : null
    for (const line of receipt.lines) {
        if (line.kind === 'characters' && !undo) owners.add(line.id)
        if (line.kind === 'chats') {
            if (!undo) chats.push([line.owner, line.id])
            if (!undo || remaining.has(line.owner)) owners.add(line.owner)
        }
    }
    trackImportForSave(owners, chats)
    await tick()
    requestImmediateSave()
    if (!(await flushSaves())) throw new Error('pending')
}

async function confirm(receipt: Receipt) {
    const db = getDatabase()
    const library = libraryIndex(db)
    const rows = []
    for (const ref of receipt.lines) {
        if (ref.kind !== 'chats') continue
        const card = library.cards.get(ref.owner)
        const index = library.position(ref.owner, ref.id)
        if (index < 0) throw new Error('pending')
        if (card.chats[index]._placeholder && !(await ensureChatHydrated(card.chats, index, ref.owner)))
            throw new Error('pending')
        rows.push({ owner: ref.owner, id: ref.id, index, snapshot: ref.snapshot })
    }
    await verifyImportedChats(
        rows,
        standaloneWeb ? undefined : (url, init) => forageStorage.authFetch(url, init),
        (row) => row.snapshot,
        async (row) => {
            const saved = await fetchChatFromServer(row.owner, row.index, row.id)
            if (!saved || saved.id !== row.id || snapshot('chats', saved) !== row.snapshot) throw new Error('pending')
        }
    )
    if (db !== getDatabase() || !verify(db, receipt)) throw new Error('pending')
    receipt.status = 'saved'
    await remember(receipt)
}

export async function commit(
    book: Catalog,
    plan: Plan,
    signal: AbortSignal,
    progress: (n: number) => void,
    valid: () => boolean
) {
    return locked(async () => {
        const check = () => {
            signal.throwIfAborted()
            checkDestination(valid)
        }
        check()
        if (!plan.additions.length) throw new Error('empty')
        const db = getDatabase()
        if (!(await flushSaves()) || plan.target !== targetKey(db)) throw new Error('target')
        await book.archive.verify?.()
        let done = 0
        const files = [...plan.media.items.values()]
        const assets = new AssetTransfer(forageStorage, !standaloneWeb)
        await assets.write(
            files.filter((f) => !f.inlay),
            check,
            (n) => progress((done += n)),
            signal
        )
        const inlays = files.filter((f) => f.inlay)
        if (inlays.length) {
            try {
                await assets.writeInlays(inlays, check, (n) => progress((done += n)), writeInlay, signal)
            } finally {
                invalidateInlayExplorer()
            }
        }
        if (files.length) await book.archive.verify?.()
        check()
        const receipt = plan.receipt
        receipt.time = Date.now()
        await remember(receipt)
        try {
            check()
            if (db !== getDatabase()) throw new Error('target')
            insert(db, plan)
        } catch (error) {
            await forget(receipt.id)
            throw error
        }
        // After a synchronous insert an offline server can still be saving
        // changes. Keep the pending receipt and retry verification, never insert twice.
        try {
            await persist(receipt)
            await confirm(receipt)
        } catch {
            throw new Error('pending')
        }
        return receipt
    })
}
export async function retryConfirmation(receipt: Receipt) {
    return locked(async () => {
        if (!(await flushSaves())) throw new Error('pending')
        await confirm(receipt)
    })
}
export async function previewUndo(receipt: Receipt, signal: AbortSignal) {
    if (!(await flushSaves())) throw new Error('target')
    const db = getDatabase()
    const library = libraryIndex(db)
    for (const line of receipt.lines) {
        signal.throwIfAborted()
        if (line.kind !== 'chats') continue
        const card = library.cards.get(line.owner)
        const i = library.position(line.owner, line.id)
        if (i >= 0 && !(await ensureChatHydrated(card.chats, i, line.owner))) throw new Error('edited')
    }
    if (getDatabase() !== db) throw new Error('target')
    return undoScope(db, receipt)
}
export async function undoTransfer(receipt: Receipt, approved: Receipt, signal: AbortSignal, valid: () => boolean) {
    return locked(async () => {
        checkDestination(valid)
        const { remove, retained } = await previewUndo(receipt, signal)
        signal.throwIfAborted()
        checkDestination(valid)
        if (
            approved.id !== remove.id ||
            approved.lines.length !== remove.lines.length ||
            approved.lines.some((line, i) => line.id !== remove.lines[i].id)
        )
            throw new Error('edited')
        const db = getDatabase()
        const current = db.characters[get(selectedCharID)]?.chaId
        removeReceipt(db, remove)
        if (current) selectedCharID.set(db.characters.findIndex((c) => c.chaId === current))
        await persist(remove, true)
        if (retained.lines.length) await remember(retained)
        else await forget(receipt.id)
    })
}

export async function openImported(target: Receipt['target']) {
    const db = getDatabase()
    const idx = db.characters.findIndex((c) => c.chaId === target?.owner)
    const card = db.characters[idx]
    const room = card?.chats.findIndex((r) => r.id === target.id) ?? -1
    if (room < 0 || !(await ensureChatHydrated(card.chats, room, card.chaId))) throw new Error('missing')
    card.chatPage = room
    selectedCharID.set(idx)
    chatDeselected.set(false)
    settingsOpen.set(false)
}
