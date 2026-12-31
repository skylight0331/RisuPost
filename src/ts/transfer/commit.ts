import type { Database, character, Chat } from '../storage/databaseTypes'
import { extraKinds, type ExtraKind, type Raw } from './catalog'
import { libraryIndex, snapshot, membership, targetKey, type Plan, type Receipt } from './prepare'

const selectionIndexes = {
    botPresets: 'botPresetsId',
    personas: 'selectedPersona',
    loreBook: 'loreBookPage',
    themePresets: 'themePresetsId'
} as const
export function insert(db: Database, plan: Plan) {
    if (targetKey(db) !== plan.target) throw new Error('target')
    const newCards = new Set(plan.additions.filter((a) => a.line.kind === 'characters').map((a) => a.line.id))
    const library = libraryIndex(db)
    const checked = new Set<string>()
    // Validate the entire batch before the first mutation. Do not yield while
    // adding rows so the autosaver only observes a fully linked collection.
    for (const { line } of plan.additions) {
        if (library.find(line)) throw new Error('target')
        if (line.kind !== 'chats' && db[line.kind] != null && !Array.isArray(db[line.kind])) throw new Error('target')
        if (line.kind === 'chats' && !newCards.has(line.owner) && !checked.has(line.owner)) {
            checked.add(line.owner)
            const dest = library.cards.get(line.owner)
            if (!dest || dest.trashTime || dest.chats.some((c) => c.isStreaming)) throw new Error('target')
        }
    }
    db.characterOrder ??= db.characters.map((c) => c.chaId)
    for (const { line, data } of plan.additions) {
        if (line.kind === 'characters') {
            db.characters.push(data as character)
            db.characterOrder.push(line.id)
        } else if (line.kind === 'chats') {
            if (!newCards.has(line.owner)) library.cards.get(line.owner).chats.push(data as Chat)
        } else {
            const list = (db[line.kind] ??= []) as Raw[]
            list.push(data)
        }
    }
}

function intact(library: ReturnType<typeof libraryIndex>, line: Receipt['lines'][number]) {
    const row = library.find(line)
    if (!row || row._placeholder || row.isStreaming || snapshot(line.kind, row) !== line.snapshot) return false
    if (line.kind === 'chats' && line.links != null) {
        const owner = library.cards.get(line.owner)
        if (!owner || membership(owner, line.id) !== line.links) return false
    }
    return true
}
export function verify(db: Database, receipt: Receipt) {
    const library = libraryIndex(db)
    return receipt.lines.every((line) => intact(library, line))
}

/** Compute a subset, never an unconditional undo. Keep edited conversations,
 * parents of retained branches, and all data those conversations depend on.
 * The caller checks this again with hydrated chats right before committing. */
export function undoScope(db: Database, receipt: Receipt) {
    const library = libraryIndex(db)
    const candidates = new Set(receipt.lines.filter((l) => intact(library, l)))
    const byId = new Map([...candidates].map((l) => [l.id, l]))
    const keep = (id: string) => candidates.delete(byId.get(id))
    const eligible = (id: string) => candidates.has(byId.get(id))
    for (const [kind, key] of Object.entries(selectionIndexes)) {
        const current = (db[kind] as Raw[])?.[db[key]]
        if (current) keep(current.id)
    }
    for (const id of db.enabledModules ?? []) keep(id)
    const order = new Set(db.characterOrder)
    for (const c of db.characters) {
        if (!order.has(c.chaId)) keep(c.chaId)
        for (const id of c.modules ?? []) keep(id)
        for (const room of c.chats) {
            const line = byId.get(room.id)
            if (line?.owner !== c.chaId || room.isStreaming || room._placeholder) keep(room.id)
        }
    }
    // Branches can be nested. Propagate retention to all ancestors once.
    for (const c of db.characters) {
        const keepRoom = (id: string) => {
            while (id) {
                keep(id)
                const parent = c.chatBranches?.[id]?.parentId
                if (!parent || !eligible(parent)) break
                id = parent
            }
        }
        for (const room of c.chats) if (!eligible(room.id)) keepRoom(room.id)
        if (c.chats.some((r) => !eligible(r.id))) keep(c.chaId)
        if (!eligible(c.chaId) && c.chats.length && c.chats.every((r) => eligible(r.id))) {
            keepRoom((c.chats[c.chatPage] ?? c.chats[0]).id)
        }
        for (const room of c.chats) {
            if (eligible(room.id)) continue
            keep(room.bindedPersona)
            keep(room.bindedBotPreset)
            for (const id of room.modules ?? []) keep(id)
        }
    }
    const remove = { ...receipt, lines: receipt.lines.filter((l) => candidates.has(l)) }
    const remaining = receipt.lines.filter((l) => !candidates.has(l) && !!library.find(l))
    const target =
        remaining.find((l) => l.kind === 'chats' && l.id === receipt.target?.id) ??
        remaining.find((l) => l.kind === 'chats')
    const retained = {
        ...receipt,
        lines: remaining,
        target: target ? { owner: target.owner, id: target.id } : undefined
    }
    if (!mayUndo(db, remove)) throw new Error('edited')
    return { remove, retained }
}

export function mayUndo(db: Database, receipt: Receipt) {
    if (!receipt.lines.length || !verify(db, receipt)) return false
    const ids = (kind: string) => new Set(receipt.lines.filter((l) => l.kind === kind).map((l) => l.id))
    const cards = ids('characters'),
        rooms = ids('chats'),
        personas = ids('personas'),
        modules = ids('modules'),
        presets = ids('botPresets')
    const order = new Set(db.characterOrder)
    const owners = new Map(receipt.lines.filter((l) => l.kind === 'chats').map((l) => [l.id, l.owner]))
    for (const c of db.characters) {
        if (cards.has(c.chaId)) {
            // A newly written greeting, new room, move into a folder or a later
            // import into this character must not disappear along with this batch.
            if (c.chats.some((room) => !rooms.has(room.id)) || !order.has(c.chaId)) return false
        } else if (c.chats.every((room) => rooms.has(room.id)) && c.chats.length) return false
        {
            if (c.modules?.some((v) => modules.has(v))) return false
            if (Object.entries(c.chatBranches || {}).some(([id, b]) => !rooms.has(id) && rooms.has(b.parentId)))
                return false
        }
        for (const room of c.chats) {
            if (rooms.has(room.id)) {
                if (owners.get(room.id) !== c.chaId || room.isStreaming || room._placeholder) return false
                continue
            }
            if (
                personas.has(room.bindedPersona) ||
                room.modules?.some((v) => modules.has(v)) ||
                presets.has(room.bindedBotPreset)
            )
                return false
        }
    }
    if (db.enabledModules?.some((v) => modules.has(v))) return false
    for (const [kind, key] of Object.entries(selectionIndexes)) {
        const row = (db[kind] as Raw[])?.[db[key]]
        if (row && ids(kind).has(row.id)) return false
    }
    return true
}

/** Removes only intact inserted objects. Content-addressed files are shared
 * across rooms. Use the normal unreferenced-file cleanup for those files. */
export function removeReceipt(db: Database, receipt: Receipt) {
    if (!mayUndo(db, receipt)) throw new Error('edited')
    const cards = new Set(receipt.lines.filter((r) => r.kind === 'characters').map((r) => r.id))
    const rooms = new Set(receipt.lines.filter((r) => r.kind === 'chats').map((r) => r.id))
    for (let i = db.characters.length - 1; i >= 0; i--) {
        const c = db.characters[i]
        if (cards.has(c.chaId)) {
            db.characters.splice(i, 1)
            db.characterOrder.splice(db.characterOrder.indexOf(c.chaId), 1)
        } else if (c.chats.some((room) => rooms.has(room.id))) {
            const current = c.chats[c.chatPage]?.id
            c.chats = c.chats.filter((room) => !rooms.has(room.id))
            c.chatPage = Math.max(
                0,
                c.chats.findIndex((room) => room.id === current)
            )
            {
                if (c.pinnedChats) c.pinnedChats = c.pinnedChats.filter((id) => !rooms.has(id))
                if (c.chatBranches) for (const id of rooms) delete c.chatBranches[id]
            }
        }
    }
    for (const kind of extraKinds) {
        const remove = new Set(receipt.lines.filter((r) => r.kind === kind).map((r) => r.id))
        if (!remove.size) continue
        const list = db[kind] as Raw[]
        const index = selectionIndexes[kind as Exclude<ExtraKind, 'modules'>]
        for (let i = list.length - 1; i >= 0; i--) {
            if (!remove.has(list[i].id)) continue
            list.splice(i, 1)
            if (index && db[index] > i) db[index]--
        }
    }
}
