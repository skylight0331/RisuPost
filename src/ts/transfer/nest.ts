import { addCard, batchRooms, addExtras, array, extraKinds, isObject, str, type Catalog, type Raw } from './catalog'
import { bytes, decodeText, MAX_MEDIA } from './files'
import { fileDigest } from './pocket'
import { pairs } from './pairs'
import type { ReadDatabase, Row } from './sqlite'

const json = (v: any) => JSON.parse(v instanceof Uint8Array ? decodeText(v) : v)

export async function readNest(book: Catalog, db: ReadDatabase) {
    const [meta] = await db.rows("SELECT value FROM meta WHERE key='activeGeneration'")
    if (!meta || !str(json(meta.value))) throw new Error('incomplete')
    const gen = json(meta.value)
    const active = (query: string, ...args: (string | number)[]) => db.rows(query, gen, ...args)
    book.format = 'RisuNest'
    // The record index is authoritative for fields split out of a compact document.
    async function details(input: Row[], family: 'character' | 'conversation' | 'preset') {
        const grouped = new Map<Row, Map<string, Row>>()
        const needs = input.filter((r) => r.external_fields && r.external_fields !== '[]')
        if (needs.length && db.tables.has('record_fields')) {
            for (let i = 0; i < needs.length; i += 48) {
                const selected = needs.slice(i, i + 48)
                const read = pairs(db, selected, (r) => [r.character_id ?? r.preset_id, r.conversation_id ?? ''])
                const fields = await read(
                    'f.* FROM pick JOIN record_fields f ON f.key1=pick.owner AND f.key2=pick.room WHERE f.generation=? AND f.family=?',
                    gen,
                    family
                )
                for (const [row, rows] of fields) grouped.set(row, new Map(rows.map((r) => [r.field, r])))
            }
        }
        return async (row: Row): Promise<Raw> => {
            const result = json(row.compact_detail ?? row.detail ?? row.compact_value ?? row.value)
            if (!isObject(result)) throw new Error('damaged')
            for (const field of array(json(row.external_fields || '[]'))) {
                if (typeof field !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(field)) continue
                const data = grouped.get(row)?.get(field)
                if (!data) throw new Error('missing')
                if (data.kind === 0) result[field] = json(data.payload)
                else {
                    const rows = await active(
                        'SELECT entry_key,value FROM record_entries WHERE generation=? AND field_id=? ORDER BY position',
                        data.field_id
                    )
                    if (rows.length !== data.entry_count) throw new Error('missing')
                    result[field] = Object.fromEntries(rows.map((r) => [r.entry_key, json(r.value)]))
                }
            }
            return result
        }
    }
    const byId = new Map<string, ReturnType<typeof addCard>>()
    const cards = await active('SELECT * FROM characters WHERE generation=? ORDER BY configured_index')
    const cardDetails = await details(
        cards.filter((r) => !r.archived_object),
        'character'
    )
    for (const r of cards) {
        if (r.archived_object) {
            book.excluded++
            continue
        }
        try {
            const data = await cardDetails(r)
            if (data.chaId && data.chaId !== r.character_id) throw new Error('damaged')
            byId.set(
                r.character_id,
                addCard(book, {
                    ...data,
                    chaId: r.character_id,
                    type: r.type,
                    name: r.name,
                    image: r.image ?? data.image,
                    trashed: r.trashed
                })
            )
        } catch {
            book.missing++
        }
    }
    const register = batchRooms<Row>(book, async (selected) => {
        const read = pairs(db, selected, (r) => [r.character_id, r.conversation_id])
        const join = ' v ON v.character_id=pick.owner AND v.conversation_id=pick.room WHERE v.generation=?'
        const bodies = await read('v.* FROM pick JOIN conversations' + join, gen)
        const resolve = await details([...bodies.values()].flat(), 'conversation')
        const messages = await read(
            'v.message_index,v.message_id,v.value FROM pick JOIN messages' +
                join +
                ' ORDER BY pick.n,v.message_index' +
                (selected.length > 1 ? ' LIMIT 8193' : ''),
            gen
        )
        if (selected.length > 1 && [...messages.values()].reduce((n, rows) => n + rows.length, 0) > 8192)
            throw new Error('limit')
        const index = db.tables.has('message_page_indexes')
            ? await read(
                  'v.page_start,v.message_count FROM pick JOIN message_page_indexes' +
                      join +
                      ' ORDER BY pick.n,v.page_start',
                  gen
              )
            : null
        return async (r) => {
            const id = r.conversation_id
            const row = bodies.get(r)?.[0]
            if (!row) throw new Error('missing')
            const data = await resolve(row)
            if (data.id && data.id !== id) throw new Error('damaged')
            const rows = messages.get(r) ?? []
            const pages = index?.get(r) ?? []
            let n = 0
            for (const page of pages) {
                if (page.page_start !== n || page.message_count <= 0) throw new Error('missing')
                n += page.message_count
            }
            if (pages.length && rows.length !== n) throw new Error('missing')
            const message = rows.map((m, index) => {
                if (index !== m.message_index) throw new Error('missing')
                const v = json(m.value)
                return { ...v, chatId: v.chatId || m.message_id }
            })
            return { ...data, id, name: r.name, message }
        }
    })
    for (const r of await active(
        'SELECT character_id,conversation_id,name,message_count FROM conversations WHERE generation=? ORDER BY character_id,configured_index'
    )) {
        const owner = byId.get(r.character_id)
        if (owner) register(owner, { id: r.conversation_id, name: r.name }, r, r.message_count)
    }
    let root: Raw = {}
    if (db.tables.has('library_roots')) {
        const [row] = await active('SELECT raw_value FROM library_roots WHERE generation=?')
        if (row?.raw_value != null) root = json(row.raw_value)
        else if (db.tables.has('root_fields')) {
            // In the split layout kind 2 stores only a list of IDs. Members
            // outside that order (deletions, stale generations) are not live.
            const keys = [...extraKinds, 'appearancePresets']
            const fields = await active(
                'SELECT field,kind,value FROM root_fields WHERE generation=? AND field IN (' +
                    keys.map(() => '?') +
                    ')',
                ...keys
            )
            for (const entry of fields) {
                const field = str(entry.field)
                if (!keys.includes(field)) continue
                let value: unknown
                try {
                    value = json(entry.value)
                } catch {
                    book.missing++
                    continue
                }
                if (entry.kind === 0) {
                    root[field] = value
                    continue
                }
                if (entry.kind !== 2 || !Array.isArray(value)) {
                    book.missing++
                    continue
                }
                const list: Raw[] = (root[field] = [])
                const seen = new Set<string>()
                for (let i = 0; i < value.length; i += 400) {
                    const ids = value.slice(i, i + 400).map(str)
                    const rows = db.tables.has('root_members')
                        ? await active(
                              'SELECT member,value FROM root_members WHERE generation=? AND field=? AND member IN (' +
                                  ids.map(() => '?') +
                                  ')',
                              field,
                              ...ids
                          )
                        : []
                    const members = new Map(rows.map((r) => [r.member, r.value]))
                    for (const id of ids) {
                        try {
                            if (!id || seen.has(id) || !members.has(id)) throw new Error('missing')
                            const item = json(members.get(id))
                            if (!isObject(item) || item.id !== id) throw new Error('damaged')
                            seen.add(id)
                            list.push(item)
                        } catch {
                            book.missing++
                        }
                    }
                }
            }
        }
    } else if (db.tables.has('root')) {
        const [row] = await active('SELECT value FROM root WHERE generation=?')
        if (row) root = json(row.value)
    }
    if (!isObject(root)) throw new Error('damaged')
    if (!array(root.themePresets).length) root.themePresets = root.appearancePresets
    if (db.tables.has('bot_presets')) {
        const presets = await active('SELECT * FROM bot_presets WHERE generation=? ORDER BY configured_index')
        if (presets.length) root.botPresets = []
        const presetDetails = await details(presets, 'preset')
        for (const row of presets) {
            try {
                const preset = await presetDetails(row)
                if (!isObject(preset) || (row.preset_id && preset.id && row.preset_id !== preset.id))
                    throw new Error('damaged')
                root.botPresets.push({
                    ...preset,
                    id: row.preset_id ?? preset.id,
                    name: row.name ?? preset.name,
                    image: row.image ?? preset.image
                })
            } catch {
                book.missing++
            }
        }
    }
    addExtras(book, root)
    if (db.tables.has('asset_aliases')) {
        book.media = async (key) => {
            const [asset] = await active(
                'SELECT object_hash,size FROM asset_aliases WHERE generation=? AND logical_key=?',
                key
            )
            const hash = asset?.object_hash
            if (!/^[a-f0-9]{64}$/.test(hash)) return
            const file = book.archive.files.get('assets/objects/' + hash.slice(0, 2) + '/' + hash.slice(2))
            if (!file) return
            const data = await bytes(file, MAX_MEDIA)
            if (data.length !== asset.size || (await fileDigest(data)) !== hash) throw new Error('changed')
            return data
        }
    }
    return book
}
