import { yieldTask } from '../gui/yieldTask'
import { v4 as uuid } from 'uuid'
import { canon, hash64 } from '../storage/chatFingerprint'
import type { Database, character, Chat } from '../storage/databaseTypes'
import { array, selectedRooms, str, type Card, type Catalog, type Item, type ItemKind, type Raw } from './catalog'
import { projectCard, projectExtra, projectRoom, type ThemeReader } from './project'
import type { AssetTransfer } from './assets'
import { Attachments, type Lookup } from './media'

export interface Line {
    kind: ItemKind
    source: string
    revision: string
    id: string
    owner?: string
    snapshot: string
    links?: string
}
export interface Receipt {
    id: string
    time: number
    lines: Line[]
    target?: { owner: string; id: string }
    status: 'pending' | 'saved'
}
export interface Choice {
    keys: Set<string>
    attach: Map<string, string>
    copy: boolean
}
export interface Addition {
    line: Line
    data: Raw
}
export interface Plan {
    additions: Addition[]
    held: { name: string; why: string }[]
    reused: Line[]
    revisions: {
        key: string
        name: string
        kind: ItemKind
        changed: boolean
        originalCount?: number
        localCount?: number
        common?: number
    }[]
    media: Attachments
    unlinked: Set<string>
    receipt: Receipt
    excluded: number
    parentMissing: number
    target: string
}
export interface Context {
    lookup: Lookup
    assets?: AssetTransfer
    theme: ThemeReader
    signal: AbortSignal
    progress: (done: number, total: number, files: number) => void
}

export function selectedCard(card: Card, keys: Set<string>) {
    return keys.has(card.key) || card.rooms.some((room) => keys.has(room.key))
}
export function toggleCard(card: Card, keys: Set<string>, checked: boolean) {
    const next = new Set(keys)
    for (const item of [card, ...card.rooms]) {
        if (checked) next.add(item.key)
        else next.delete(item.key)
    }
    return next
}
export function groupKeys(book: Catalog, includeArchive = false) {
    const keys = new Set(book.extras.map((x) => x.key))
    for (const card of book.cards) {
        if (!includeArchive && card.archived) continue
        keys.add(card.key)
        for (const room of card.rooms) keys.add(room.key)
    }
    return keys
}
export function targetKey(db: Database) {
    const ids = db.characters.map((c) => [c.chaId, c.chats.map((room) => room.id)])
    return hash64(
        canon([
            ids,
            db.botPresets?.map((v) => v.id),
            db.personas?.map((v) => v.id),
            db.modules?.map((v) => v.id),
            db.themePresets?.map((v) => v.name),
            db.loreBook?.map((v) => v.name)
        ])
    )
}
/** Short-lived index for a single operation. No stale rows survive a rebase or undo. */
export function libraryIndex(db: Database) {
    const cards = new Map<string, character>()
    for (const card of db.characters) if (!cards.has(card.chaId)) cards.set(card.chaId, card)
    const rooms = new Map<string, Map<string, number>>()
    const extras = new Map<ItemKind, Map<string, Raw>>()
    function position(owner: string, id: string) {
        const card = cards.get(owner)
        if (!card) return -1
        let ids = rooms.get(owner)
        if (!ids) {
            ids = new Map()
            card.chats.forEach((room, i) => {
                if (!ids.has(room.id)) ids.set(room.id, i)
            })
            rooms.set(owner, ids)
        }
        return ids.get(id) ?? -1
    }
    function find(ref: Line): Raw | undefined {
        if (ref.kind === 'characters') return cards.get(ref.id)
        if (ref.kind === 'chats') return cards.get(ref.owner)?.chats[position(ref.owner, ref.id)]
        let rows = extras.get(ref.kind)
        if (!rows) {
            rows = new Map()
            const list = db[ref.kind]
            if (Array.isArray(list)) for (const v of list as Raw[]) if (!rows.has(v.id)) rows.set(v.id, v)
            extras.set(ref.kind, rows)
        }
        return rows.get(ref.id)
    }
    return { cards, position, find }
}
export function membership(card: character, id: string) {
    const branch = card?.chatBranches?.[id]
    return hash64(
        canon([
            !!card?.pinnedChats?.includes(id),
            branch?.parentId ?? '',
            branch?.fromMsgId ?? '',
            branch?.fromIndex ?? -1
        ])
    )
}
export function snapshot(kind: ItemKind, value: Raw) {
    if (kind === 'characters') {
        const {
            chats,
            chatPage,
            lastInteraction,
            modification_date,
            modificationTime,
            creation_date,
            chatBranches,
            ...meta
        } = value
        return hash64(canon(meta))
    }
    // Hydration normalizes a missing streaming flag to false. A live
    // generation still blocks rollback in mayUndo, as does any text edit.
    if (kind === 'chats') {
        const { isStreaming, ...content } = value
        return hash64(canon(content))
    }
    return hash64(canon(value))
}

export async function prepare(
    book: Catalog,
    choice: Choice,
    db: Database,
    history: Receipt[],
    env: Context
): Promise<Plan> {
    const keys = new Set(choice.keys),
        attach = new Map(choice.attach)
    const namespace = hash64(book.archive.name + '\n' + book.format)
    const previous = new Map<string, Line[]>()
    if (!choice.copy)
        for (const entry of history)
            for (const line of entry.lines) {
                const list = previous.get(line.source)
                if (list) list.push(line)
                else previous.set(line.source, [line])
            }
    const library = libraryIndex(db)
    const receipt: Receipt = { id: uuid(), time: Date.now(), lines: [], status: 'pending' }
    let done = 0,
        files = 0
    const total = keys.size + book.cards.filter((card) => selectedCard(card, keys) && !keys.has(card.key)).length
    let lastReport = -Infinity
    let lastYield = performance.now()
    const report = (force = false) => {
        env.signal.throwIfAborted()
        const now = performance.now()
        if (force || now - lastReport >= 40) {
            lastReport = now
            env.progress(done, total, files)
        }
    }
    const pause = async () => {
        await yieldTask()
        env.signal.throwIfAborted()
        lastYield = performance.now()
    }
    const media = new Attachments(
        book,
        env.lookup,
        env.signal,
        (n) => {
            files = n
            report()
        },
        undefined,
        book.archive.fetchKey ? undefined : env.assets
    )
    const plan: Plan = {
        additions: [],
        held: [],
        reused: [],
        revisions: [],
        media,
        unlinked: new Set(),
        receipt,
        excluded: book.excluded,
        parentMissing: 0,
        target: targetKey(db)
    }
    const touched = new Set<string>()
    const lineFor = (item: Item, raw: Raw, owner?: string, sourceOwner?: string) => {
        const source = hash64(canon([namespace, item.kind, sourceOwner, item.id]))
        if (touched.has(source)) throw new Error('ambiguous')
        touched.add(source)
        const revision = hash64(canon(raw))
        const candidates = (previous.get(source) ?? []).filter((line) => line.owner === owner && library.find(line))
        const known = candidates.find((line) => line.revision === revision)
        const earlier = known ?? candidates[0]
        if (earlier) {
            const local = library.find(earlier)
            if (!known || (!local._placeholder && earlier.snapshot !== snapshot(earlier.kind, local))) {
                const original = raw.message,
                    copied = local.message
                let common: number
                if (Array.isArray(original) && Array.isArray(copied) && !local._placeholder) {
                    common = 0
                    while (
                        common < original.length &&
                        common < copied.length &&
                        original[common].role === copied[common].role &&
                        original[common].data === copied[common].data
                    )
                        common++
                }
                plan.revisions.push({
                    key: item.key,
                    name: item.name,
                    kind: item.kind,
                    changed: !known,
                    originalCount: original?.length,
                    localCount: local._placeholder ? undefined : copied?.length,
                    common
                })
            }
        }
        const line: Line = known ?? { kind: item.kind, source, revision, owner, id: uuid(), snapshot: '' }
        return { line, known }
    }
    const add = (line: Line, data: Raw) => {
        plan.additions.push({ line, data })
        receipt.lines.push(line)
    }
    const hold = (name: string, error: any) => {
        if (env.signal.aborted || ['account', 'changed', 'expired', 'access', 'busy'].includes(error?.message))
            throw error
        plan.held.push({ name, why: error?.message || 'missing' })
    }
    const personas = new Map<string, string>()
    const modules = new Set<string>()
    report()
    for (const item of book.extras) {
        if (!keys.has(item.key)) continue
        if (performance.now() - lastYield > 20) await pause()
        try {
            const { line, known } = lineFor(item, item.raw)
            if (known) plan.reused.push(line)
            else {
                const value = projectExtra(item, line.id, env.theme)
                await media.rewrite(value)
                add(line, value)
            }
            if (item.kind === 'personas') personas.set(item.id, line.id)
            if (item.kind === 'modules') modules.add(item.id)
        } catch (e) {
            hold(item.name, e)
        }
        done++
        report()
    }
    const missingLinks = (data: Raw) => {
        for (const mod of array(data.modules)) if (str(mod) && !modules.has(mod)) plan.unlinked.add('m:' + mod)
        if (str(data.bindedPersona) && !personas.has(data.bindedPersona)) plan.unlinked.add('p:' + data.bindedPersona)
        if (str(data.bindedBotPreset)) plan.unlinked.add('b:' + data.bindedBotPreset)
    }
    const loadRoom = selectedRooms(book, keys)
    for (const card of book.cards) {
        if (!selectedCard(card, keys)) continue
        if (performance.now() - lastYield > 20) await pause()
        const {
            chats: _,
            chatPage: __,
            lastInteraction,
            modification_date,
            modificationTime,
            chatBranches,
            pinnedChats,
            ...metadata
        } = card.raw
        const { line, known } = lineFor(card, metadata)
        const explicit = attach.get(card.key)
        const linked = explicit || known?.id
        const dest = linked ? library.cards.get(linked) : null
        if (linked && (!dest || dest.trashTime)) throw new Error('target')
        const owner = linked || line.id
        const picked = card.rooms.filter((r) => keys.has(r.key))
        const fresh: Array<{ line: Line; chat: Chat; map: Map<string, string>; old: string }> = []
        const mapped = new Map<string, string>()
        for (const room of picked) {
            if (performance.now() - lastYield > 20) await pause()
            report()
            try {
                if (room.blocked) throw new Error(room.blocked)
                const raw = await loadRoom(room)
                const record = lineFor(room, raw, owner, card.id)
                if (record.known) plan.reused.push(record.line)
                else {
                    const { chat, map } = projectRoom(raw, record.line.id, owner, card.id, uuid)
                    if (personas.has(raw.bindedPersona)) chat.bindedPersona = personas.get(raw.bindedPersona)
                    missingLinks(raw)
                    await media.rewrite(chat, { charId: owner, chatId: chat.id })
                    await media.art(raw, chat, map, owner)
                    fresh.push({ line: record.line, chat, map, old: room.id })
                }
                mapped.set(room.id, record.line.id)
            } catch (e) {
                hold(card.name + ' · ' + room.name, e)
            }
            done++
            report()
        }
        // Offer the source's active room first when it was selected. Otherwise
        // open the first imported room, not the last one enumerated by the archive.
        const active =
            mapped.get(card.rooms[card.raw.chatPage]?.id) ?? fresh[0]?.chat.id ?? mapped.values().next().value
        if (active && !receipt.target) receipt.target = { owner, id: active }
        let created: character
        if (!linked && (!picked.length || fresh.length)) {
            const value = projectCard(card.raw, owner)
            value.name ||= card.name
            await media.rewrite(value, { charId: owner })
            missingLinks(card.raw)
            value.chats = fresh.map((row) => row.chat)
            if (!value.chats.length) {
                const blank: Chat = { id: uuid(), name: 'Chat 1', message: [], localLore: [], note: '' }
                value.chats.push(blank)
                // Track even an initial empty room, so undo never deletes later replies.
                fresh.push({
                    line: {
                        kind: 'chats',
                        id: blank.id,
                        source: line.source + '-blank',
                        revision: '',
                        owner,
                        snapshot: ''
                    },
                    chat: blank,
                    map: new Map(),
                    old: ''
                })
            }
            value.chatPage = Math.max(
                0,
                value.chats.findIndex((c) => c.id === active)
            )
            value.pinnedChats = array(card.raw.pinnedChats)
                .map((v) => mapped.get(v))
                .filter(Boolean)
            created = value
            add(line, value)
            if (!receipt.target) receipt.target = { owner, id: value.chats[0].id }
        } else if (known && !explicit) plan.reused.push(known)
        const parents = card.raw.chatBranches ? new Map(fresh.map((row) => [row.old, row])) : null
        for (const entry of fresh) {
            const branch = card.raw.chatBranches?.[entry.old]
            if (branch?.parentId) {
                const parent = parents?.get(branch.parentId)
                if (parent && created) {
                    created.chatBranches ??= {}
                    created.chatBranches[entry.chat.id] = {
                        parentId: parent.chat.id,
                        fromMsgId: parent.map.get(branch.fromMsgId),
                        fromIndex: Number.isInteger(branch.fromIndex) ? branch.fromIndex : undefined,
                        createdAt: Number.isFinite(branch.createdAt) ? branch.createdAt : undefined
                    }
                } else plan.parentMissing++
            }
            entry.line.links = membership(dest ?? created, entry.chat.id)
            add(entry.line, entry.chat)
        }
        done++
        report()
    }
    await media.finish()
    for (const { line, data } of plan.additions) {
        if (performance.now() - lastYield > 20) await pause()
        line.snapshot = snapshot(line.kind, data)
    }
    await book.archive.verify?.()
    report(true)
    return plan
}
