import { addCard, batchRooms, addExtras, extraKinds, isObject, str, type Catalog, type Raw } from './catalog'
import { grouped, seaCollections, seaLore, seaTree, utf16 } from './seaCollections'
import type { ReadDatabase, Row } from './sqlite'

const json = (v: unknown): Raw => (typeof v === 'string' ? JSON.parse(v) : {})

function params(ids: string[]) {
    return '(' + ids.map(() => '?') + ')'
}

// Unknown message counts are bounded even for a very large selection.
// A window that overflows is retried one room at a time by selectedRooms.
async function messagesByRoom(db: ReadDatabase, sql: string, ids: string[]) {
    const rows = await db.rows(sql + (ids.length > 1 ? ' LIMIT 8193' : ''), ...ids)
    if (ids.length > 1 && rows.length > 8192) throw new Error('limit')
    return grouped(rows, 'chat_id')
}

export async function readFastify(book: Catalog, db: ReadDatabase) {
    book.format = 'Risuai Fastify'
    const owners = new Map<string, ReturnType<typeof addCard>>()
    for (const row of await db.rows('SELECT id,data_json FROM characters ORDER BY position')) {
        const data = json(row.data_json)
        if (data.chaId && data.chaId !== row.id) throw new Error('damaged')
        owners.set(row.id, addCard(book, { ...data, chaId: row.id }))
    }
    const register = batchRooms<Raw>(book, async (chats) => {
        if (!db.tables.has('messages')) return (chat) => chat
        const ids = chats.map((chat) => chat.id)
        const rows = await messagesByRoom(
            db,
            'SELECT chat_id,json FROM messages WHERE alternate=0 AND chat_id IN ' +
                params(ids) +
                ' ORDER BY chat_id,seq',
            ids
        )
        return (chat) => {
            const messages = rows.get(chat.id) ?? []
            if (!messages.length && chat.message?.length > 0) throw new Error('ambiguous')
            return { ...chat, _stub: false, message: messages.map((r) => json(r.json)) }
        }
    })
    for (const row of await db.rows('SELECT id,character_id,data_json FROM chats ORDER BY character_id,position')) {
        const card = owners.get(row.character_id)
        if (!card) continue
        const body = json(row.data_json)
        if (body.id && body.id !== row.id) {
            book.missing++
            continue
        }
        const chat = { ...body, id: row.id }
        register(card, chat, chat)
    }
    const [settings] = await db.rows('SELECT * FROM settings WHERE id=1')
    const root: Raw = {}
    if (settings?.data_json) {
        const data = json(settings.data_json)
        for (const key of extraKinds) if (Array.isArray(data?.[key])) root[key] = data[key]
    }
    for (const [key, table] of Object.entries({
        personas: 'personas',
        modules: 'modules',
        loreBook: 'lore_books',
        botPresets: 'bot_presets'
    })) {
        if (!db.tables.has(table)) continue
        const rows = await db.rows('SELECT data_json FROM ' + table + ' ORDER BY position')
        if (rows.length) root[key] = []
        for (const row of rows) {
            try {
                const data = json(row.data_json)
                if (!isObject(data)) throw new Error('damaged')
                root[key].push(data)
            } catch {
                book.missing++
            }
        }
    }
    addExtras(book, root)
    return book
}

// Haejeok also stores non-active branches. Never stitch different paths together.
function activeBranch(rows: Row[], links: Row[], head: string) {
    if (!links.length) return rows
    const parents = new Map(links.map((r) => [r.message_id, r.parent_message_id]))
    const messages = new Map(rows.map((r) => [r.id, r]))
    const seen = new Set<string>()
    const path: Row[] = []
    if (!head && rows.length) throw new Error('ambiguous')
    while (head) {
        if (seen.has(head) || !messages.has(head) || !parents.has(head)) throw new Error('missing')
        path.push(messages.get(head))
        seen.add(head)
        head = parents.get(head)
    }
    return path.reverse()
}

export async function readSea(book: Catalog, db: ReadDatabase, meta: string) {
    const current = meta === 'system__storage_meta'
    const historic = meta === 'storage_meta'
    const chars = current ? 'character__characters' : 'characters'
    const chats = current ? 'chat__chats' : 'chats'
    const messages = current ? 'chat__messages' : 'messages'
    const [info] = await db.rows('SELECT * FROM ' + meta)
    if (!info || info.initialized === 0) throw new Error('incomplete')
    book.format = 'Haejeok · ' + (info.schema_version || meta)
    const characterData =
        db.tables.has('character_extension_nodes') && !current
            ? grouped(
                  await db.rows('SELECT * FROM character_extension_nodes ORDER BY character_id,node_id'),
                  'character_id'
              )
            : null
    const byOwner = new Map<string, ReturnType<typeof addCard>>()
    for (const r of await db.rows('SELECT * FROM ' + chars + ' ORDER BY position')) {
        const nodes = characterData?.get(r.id)
        let data: Raw
        try {
            data = nodes ? seaTree(nodes) : json(r.data_json)
            if (!isObject(data)) throw new Error('damaged')
        } catch {
            book.missing++
            continue
        }
        if (data.chaId && data.chaId !== r.id) throw new Error('damaged')
        const card = addCard(book, {
            ...data,
            chaId: r.id,
            type: r.kind,
            name: r.name,
            image: r.image ?? data.image,
            firstMessage: r.first_message ?? data.firstMessage,
            desc: r.description ?? data.desc,
            notes: r.notes ?? data.notes,
            creatorNotes: r.creator_notes ?? data.creatorNotes,
            exampleMessage: r.example_message ?? data.exampleMessage,
            personality: r.personality ?? data.personality,
            scenario: r.scenario ?? data.scenario,
            chatPage: r.chat_page ?? data.chatPage,
            trashTime: r.trash_time ?? data.trashTime
        })
        if (!card) continue
        byOwner.set(r.id, card)
    }
    if (current) {
        // One scan per child table rather than a query per card and table.
        const fill = async (table: string, field: string, project: (row: Row) => unknown, filter = '') => {
            if (!db.tables.has(table)) return
            const rows = await db.rows('SELECT * FROM ' + table + filter + ' ORDER BY character_id,position')
            for (const card of byOwner.values()) card.raw[field] = []
            for (const row of rows) byOwner.get(row.character_id)?.raw[field].push(project(row))
        }
        await fill('character__emotions', 'emotionImages', (r) => [r.emotion, r.asset])
        await fill(
            'character__assets',
            'additionalAssets',
            (r) => [r.name, r.uri, r.extension],
            " WHERE asset_source='additional'"
        )
        await fill('character__lore_entries', 'globalLore', seaLore)
        await fill('character__modules', 'modules', (r) => r.module_id)
    }
    const register = batchRooms<Raw>(book, async (selected) => {
        const ids = selected.map((r) => r.id)
        const filter = ' WHERE chat_id IN ' + params(ids)
        const bodies = await messagesByRoom(
            db,
            'SELECT * FROM ' + messages + filter + ' ORDER BY chat_id,position',
            ids
        )
        const related = async (table: string, order: string) =>
            db.tables.has(table)
                ? grouped(await db.rows('SELECT * FROM ' + table + filter + order, ...ids), 'chat_id')
                : new Map<string, Row[]>()
        const links = await related(current ? 'chat__message_branch_links' : 'message_branch_links', '')
        const heads = new Map<string, string>()
        if (links.size) {
            const prefix = current ? 'chat__' : 'chat_'
            const branches = await db.rows(
                'SELECT b.chat_id,b.head_message_id FROM ' +
                    prefix +
                    'branches b JOIN ' +
                    prefix +
                    'active_branches a ON a.chat_id=b.chat_id AND a.branch_id=b.id WHERE b.chat_id IN ' +
                    params(ids),
                ...ids
            )
            for (const b of branches) heads.set(b.chat_id, b.head_message_id)
        }
        const notes = current ? await related('chat__bookmarks', ' ORDER BY chat_id,position') : null
        const lore = current ? await related('chat__lore_entries', ' ORDER BY chat_id,position') : null
        const modules = current ? await related('chat__modules', ' ORDER BY chat_id,position') : null
        const details = !current ? await related('chat_extension_nodes', ' ORDER BY chat_id,node_id') : null
        return (meta) => {
            const id = meta.id
            const nodes = details?.get(id)
            const data = nodes ? seaTree(nodes) : meta
            if (!isObject(data) || (data.id && data.id !== id)) throw new Error('damaged')
            const rows = activeBranch(bodies.get(id) ?? [], links.get(id) ?? [], heads.get(id))
            const message = rows.map((m) => {
                const v = historic ? json(m.data_json) : {}
                const binary = m.content_binary ?? m.content_encoded
                const text = m.content_text ?? (binary != null ? utf16(binary) : v.data)
                if (typeof text !== 'string') throw new Error('unsupported')
                return {
                    ...v,
                    chatId: m.id,
                    role: m.role,
                    data: text,
                    time: m.sent_time ?? v.time,
                    name: m.sender_name ?? v.name,
                    saying: m.saying_character_id ?? v.saying,
                    isComment: !!(m.is_comment ?? v.isComment),
                    disabled:
                        m.disabled_scope == null
                            ? v.disabled
                            : m.disabled_scope === 'allBefore'
                              ? 'allBefore'
                              : m.disabled_scope === 'true'
                }
            })
            if (data.message?.length && !message.length) throw new Error('missing')
            const chat: Raw = { ...data, ...meta, message, _stub: false }
            if (current && db.tables.has('chat__bookmarks')) {
                const marks = notes.get(id) ?? []
                chat.bookmarks = marks.map((m) => m.message_id)
                chat.bookmarkNames = Object.fromEntries(
                    marks.filter((m) => str(m.name)).map((m) => [m.message_id, m.name])
                )
            }
            if (current && db.tables.has('chat__lore_entries')) chat.localLore = (lore.get(id) ?? []).map(seaLore)
            if (current && db.tables.has('chat__modules'))
                chat.modules = (modules.get(id) ?? []).map((r) => r.module_id)
            return chat
        }
    })
    for (const r of await db.rows('SELECT * FROM ' + chats + ' ORDER BY character_id,position')) {
        const card = byOwner.get(r.character_id)
        if (!card) continue
        const data = json(r.data_json)
        const meta = {
            ...data,
            id: r.id,
            name: r.name,
            note: r.note ?? data.note,
            ...(r.bound_persona_id != null ? { bindedPersona: r.bound_persona_id } : {}),
            lastDate: r.last_message_time
        }
        const room = register(card, meta, meta)
        if (r.messages_loaded === 0 || (data.id && data.id !== r.id)) room.blocked = 'missing'
    }
    await seaCollections(book, db, current, historic)
    return book
}
