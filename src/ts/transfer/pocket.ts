import { Unpackr } from 'msgpackr/index-no-eval'
import { Sha256 } from '@aws-crypto/sha256-js'
import { DATABASE, decodeText, MAX_DATA, MAX_MEDIA, validKey } from './files'
import { addCard, batchRooms, addExtras, str, type Catalog, type Raw } from './catalog'
import { readRisu } from './risu'
import { pairs } from './pairs'
import type { ReadDatabase } from './sqlite'

export function digest(data: Uint8Array) {
    const hash = new Sha256()
    hash.update(data)
    return Array.from(hash.digestSync(), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Use the browser's native SHA-256 implementation for binary payloads.
 * Small records and non-secure LAN origins keep the same JS digest. */
export async function fileDigest(data: Uint8Array) {
    if (data.length < 4096 || !globalThis.crypto?.subtle) return digest(data)
    const hash = await crypto.subtle.digest('SHA-256', data as BufferSource)
    return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function kv(db: ReadDatabase, key: string) {
    if (!validKey(key) || !db.tables.has('kv')) return
    const max = key === DATABASE || key.startsWith('remotes/') ? MAX_DATA : MAX_MEDIA
    const [row] = await db.rows('SELECT value FROM kv WHERE key=? AND length(value)<=?', key, max)
    if (!(row?.value instanceof Uint8Array)) return
    if (row.value.length !== 13 || decodeText(row.value) !== '\0RISUCHUNKED\0') return row.value as Uint8Array
    if (!db.tables.has('manifest_chunks') || !db.tables.has('chunks')) throw new Error('missing')
    const [summary] = await db.rows(
        'SELECT sum(length(c.data)) n, count(*) pieces FROM manifest_chunks m LEFT JOIN chunks c ON c.hash=m.hash WHERE m.manifest_key=?',
        key
    )
    if (!summary.n || summary.n > max || summary.pieces > 160000) throw new Error(summary.n > max ? 'limit' : 'missing')
    const data = new Uint8Array(summary.n)
    let offset = 0
    for (let i = 0; i < summary.pieces; i += 128) {
        const batch = await db.rows(
            'SELECT m.seq, m.hash, c.data FROM manifest_chunks m LEFT JOIN chunks c ON c.hash=m.hash WHERE m.manifest_key=? AND m.seq>=? ORDER BY m.seq LIMIT 128',
            key,
            i
        )
        if (batch.length !== Math.min(128, summary.pieces - i)) throw new Error('missing')
        for (const [j, item] of batch.entries()) {
            if (!item.data || item.seq !== i + j || (await fileDigest(item.data)) !== item.hash)
                throw new Error('missing')
            data.set(item.data, offset)
            offset += item.data.length
        }
    }
    if (offset !== data.length) throw new Error('missing')
    return data
}

export async function readPocket(book: Catalog, db: ReadDatabase) {
    const local = book.media
    book.media = async (key) =>
        (await local(key)) || (validKey(key) && /^(assets|inlay)\//.test(key) ? kv(db, key) : undefined)
    if (db.tables.has('app_chats') || db.tables.has('data_state') || db.tables.has('app_data_state')) {
        return readKei(book, db)
    }
    book.format = 'PocketRisu · SQLite KV'
    const data = await kv(db, DATABASE)
    if (!data) throw new Error('missing')
    return readRisu(book, data, (k) => kv(db, k))
}

const unpacker = new Unpackr({ int64AsType: 'number', useRecords: false })
const decode = (value: Uint8Array): Raw => unpacker.decode(value)
async function readKei(book: Catalog, db: ReadDatabase) {
    if (db.tables.has('app_chats') && db.tables.has('chats')) throw new Error('ambiguous')
    const prefix = db.tables.has('app_chats') ? 'app_' : ''
    const has = (name: string) => db.tables.has(prefix + name)
    if (!['characters', 'chats', 'messages', 'data_state'].every(has)) throw new Error('incomplete')
    if (!(await db.rows('SELECT initialized FROM ' + prefix + 'data_state LIMIT 1'))[0]?.initialized)
        throw new Error('incomplete')
    book.format = 'PocketRisu-Kei' + (prefix ? ' · legacy' : '')
    const byOwner = new Map<string, ReturnType<typeof addCard>>()
    for (const r of await db.rows('SELECT character_id,payload FROM ' + prefix + 'characters ORDER BY position')) {
        const raw = decode(r.payload)
        if (raw.chaId && raw.chaId !== r.character_id) throw new Error('damaged')
        byOwner.set(r.character_id, addCard(book, { ...raw, chaId: r.character_id }))
    }
    type RoomKey = { owner: string; id: string; stub: Raw }
    const register = batchRooms<RoomKey>(book, async (keys) => {
        const read = pairs(db, keys, (r) => [r.owner, r.id])
        const join = ' v ON v.character_id=pick.owner AND v.chat_id=pick.room'
        const bodies = await read('v.content_payload FROM pick JOIN ' + prefix + 'chats' + join)
        const messages = await read(
            'v.payload FROM pick JOIN ' +
                prefix +
                'messages' +
                join +
                ' ORDER BY pick.n,v.position' +
                (keys.length > 1 ? ' LIMIT 8193' : '')
        )
        if (keys.length > 1 && [...messages.values()].reduce((n, rows) => n + rows.length, 0) > 8192)
            throw new Error('limit')
        const bookmarks = db.tables.has('bookmarks')
            ? await read('v.message_id,v.custom_name FROM pick JOIN bookmarks' + join + ' ORDER BY pick.n,v.sort_order')
            : null
        return (key) => {
            const body = bodies.get(key)?.[0]
            if (!body) throw new Error('missing')
            const chat: Raw = {
                ...decode(body.content_payload),
                ...key.stub,
                id: key.id,
                _stub: false,
                message: (messages.get(key) ?? []).map((r) => decode(r.payload))
            }
            if (bookmarks) {
                const marks = bookmarks.get(key) ?? []
                chat.bookmarks = marks.map((m) => m.message_id)
                chat.bookmarkNames = Object.fromEntries(
                    marks.filter((m) => str(m.custom_name)).map((m) => [m.message_id, m.custom_name])
                )
            }
            return chat
        }
    })
    for (const r of await db.rows(
        'SELECT character_id, chat_id, stub_payload FROM ' + prefix + 'chats ORDER BY character_id, position'
    )) {
        const owner = byOwner.get(r.character_id)
        if (!owner) continue
        const stub = decode(r.stub_payload)
        const id = r.chat_id
        if (stub.id && stub.id !== id) {
            book.missing++
            continue
        }
        register(
            owner,
            { ...stub, id },
            { owner: owner.id, id, stub },
            typeof stub.messageCount === 'number' ? stub.messageCount : undefined
        )
    }
    const root: Raw = {}
    for (const key of ['personas', 'modules'])
        if (has(key))
            root[key] = (await db.rows('SELECT payload FROM ' + prefix + key + ' ORDER BY position')).map((r) =>
                decode(r.payload)
            )
    if (has('presets'))
        for (const [k, col] of [
            ['botPresets', 'bot'],
            ['themePresets', 'theme']
        ]) {
            root[k] = (
                await db.rows('SELECT payload FROM ' + prefix + 'presets WHERE collection=? ORDER BY position', col)
            ).map((r) => decode(r.payload))
        }
    if (has('root_fields')) {
        const keys = ['personas', 'modules', 'loreBook', 'botPresets', 'themePresets']
        const rows = await db.rows(
            'SELECT field_key,payload FROM ' + prefix + 'root_fields WHERE field_key IN (' + keys.map(() => '?') + ')',
            ...keys
        )
        for (const row of rows) {
            if (!root[row.field_key]?.length && row.payload?.length) {
                try {
                    root[row.field_key] = decode(row.payload)
                } catch {
                    book.missing++
                }
            }
        }
    }
    addExtras(book, root)
    return book
}
