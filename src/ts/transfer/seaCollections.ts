import { addExtras, extraKinds, isObject, str, type Catalog, type Raw } from './catalog'
import type { ReadDatabase, Row } from './sqlite'

const utf16Decoder = new TextDecoder('utf-16le', { ignoreBOM: true })

export function utf16(value: unknown): string {
    let bytes: unknown = value
    if (typeof value === 'string') {
        const bin = atob(value)
        const out = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
        bytes = out
    }
    if (!(bytes instanceof Uint8Array) || bytes.length % 2) throw new Error('damaged')
    return utf16Decoder.decode(bytes)
}

function atom(r: Row): any {
    switch (r.value_type) {
        case 'array':
            return []
        case 'object':
            return Object.create(null)
        case 'text':
        case 'encoded-text':
        case 'string':
            return r.encoded_text_value != null ? utf16(r.encoded_text_value) : str(r.text_value)
        case 'number':
            return Number.isFinite(r.number_value) ? r.number_value : null
        case 'boolean':
            return !!r.boolean_value
        case 'undefined':
            return undefined
        case 'null':
            return null
        default:
            throw new Error('unsupported')
    }
}

// Haejeok v3/v4 both number nodes in parent-before-child order. A malformed
// tree must not create cycles, sparse arrays or inherited object properties.
export function seaTree(rows: Row[]) {
    const values = new Map<number, { data: any; depth: number }>()
    let slots = 0
    for (const row of rows) {
        const id = row.node_id
        if (!Number.isSafeInteger(id) || id < 0 || values.has(id)) throw new Error('damaged')
        const data = atom(row)
        if (id === 0 && row.parent_node_id == null) {
            values.set(id, { data, depth: 0 })
            continue
        }
        const parent = values.get(row.parent_node_id)
        if (!parent || parent.depth >= 128) throw new Error('damaged')
        const dest = parent.data
        if (Array.isArray(dest)) {
            const i = row.position ?? row.node_order
            if (!Number.isSafeInteger(i) || i < 0 || i >= rows.length || Object.hasOwn(dest, i))
                throw new Error('damaged')
            slots += Math.max(0, i + 1 - dest.length)
            if (slots > rows.length) throw new Error('damaged')
            dest[i] = data
        } else {
            const encoded = row.encoded_member_key ?? row.object_key_encoded
            const key = encoded != null ? utf16(encoded) : (row.member_key ?? row.object_key)
            if (!isObject(dest) || typeof key !== 'string' || Object.hasOwn(dest, key)) throw new Error('damaged')
            dest[key] = data
        }
        values.set(id, { data, depth: parent.depth + 1 })
    }
    if (!values.has(0)) throw new Error('missing')
    return values.get(0).data
}

export function grouped(rows: Row[], field: string) {
    const groups = new Map<string, Row[]>()
    for (const r of rows) {
        const key = r[field]
        const list = groups.get(key)
        if (list) list.push(r)
        else groups.set(key, [r])
    }
    return groups
}

export function seaLore(r: Row) {
    return {
        id: r.lore_id,
        key: r.primary_key,
        secondkey: r.secondary_key,
        insertorder: r.insert_order,
        comment: r.comment,
        content: r.content,
        mode: r.mode,
        alwaysActive: !!r.always_active,
        selective: !!r.selective,
        activationPercent: r.activation_percent,
        useRegex: !!r.use_regex
    }
}

export async function seaCollections(book: Catalog, db: ReadDatabase, current: boolean, historic: boolean) {
    const root: Raw = {}
    const has = (name: string) => db.tables.has(name)
    // Never load unrelated settings, credentials, plugins or their storage.
    const params = '(' + extraKinds.map(() => '?') + ')'
    const fields = current ? 'system__setting_values' : 'setting_extension_nodes'
    if (historic && has('settings')) {
        const rows = await db.rows('SELECT key,value_json FROM settings WHERE key IN ' + params, ...extraKinds)
        for (const row of rows) {
            try {
                root[row.key] = JSON.parse(row.value_json)
            } catch {
                book.missing++
            }
        }
    } else if (has(fields)) {
        const nodes = await db.rows(
            'SELECT * FROM ' + fields + ' WHERE setting_key IN ' + params + ' ORDER BY setting_key,node_id',
            ...extraKinds
        )
        for (const [key, rows] of grouped(nodes, 'setting_key')) {
            try {
                root[key] = seaTree(rows)
            } catch {
                book.missing++
            }
        }
    }

    // Complete records supersede the secondary search/index tables. Do
    // not double-import projections or resurrect deleted legacy entries.
    const records = current ? 'system__module_records' : 'module_records'
    const nodes = current ? 'system__module_values' : 'module_extension_nodes'
    if (has(records) && has(nodes)) {
        const index = await db.rows('SELECT module_id FROM ' + records + ' ORDER BY position')
        if (index.length) {
            const bodies = grouped(await db.rows('SELECT * FROM ' + nodes + ' ORDER BY module_id,node_id'), 'module_id')
            root.modules = []
            for (const { module_id: id } of index) {
                try {
                    const raw = seaTree(bodies.get(id) ?? [])
                    if (!isObject(raw) || !str(id)) throw new Error('damaged')
                    root.modules.push({ ...raw, id })
                } catch {
                    book.missing++
                }
            }
        }
    } else if (historic && has('modules')) {
        const index = await db.rows('SELECT * FROM modules ORDER BY position')
        if (index.length) root.modules = []
        for (const row of index) {
            try {
                const raw = JSON.parse(row.data_json)
                if (!isObject(raw)) throw new Error('damaged')
                root.modules.push({ ...raw, id: row.module_id, name: raw.name || row.name })
            } catch {
                book.missing++
            }
        }
    }

    const presets = current ? 'system__bot_presets' : 'bot_presets'
    if (has(presets)) {
        const index = await db.rows('SELECT * FROM ' + presets + ' ORDER BY position')
        if (index.length) root.botPresets = []
        for (const row of index) {
            try {
                const raw = JSON.parse(row.data ?? row.data_json)
                if (!isObject(raw)) throw new Error('damaged')
                root.botPresets.push({
                    ...raw,
                    id: row.preset_id,
                    name: raw.name || row.name,
                    image: raw.image || row.image
                })
            } catch {
                book.missing++
            }
        }
    }
    if (current && !Array.isArray(root.personas) && has('system__personas')) {
        root.personas = (await db.rows('SELECT * FROM system__personas ORDER BY position')).map((r) => ({
            id: r.persona_id,
            name: r.name,
            icon: r.icon,
            personaPrompt: r.prompt,
            note: r.note,
            largePortrait: !!r.large_portrait
        }))
    }
    if (current && !Array.isArray(root.modules) && has('system__modules')) {
        root.modules = (await db.rows('SELECT * FROM system__modules ORDER BY position')).map((r) => ({
            id: r.module_id,
            name: r.name,
            description: r.description,
            icon: r.icon
        }))
    }
    if (
        current &&
        !Array.isArray(root.loreBook) &&
        has('system__global_lorebooks') &&
        has('system__global_lore_entries')
    ) {
        const data = grouped(
            await db.rows('SELECT * FROM system__global_lore_entries ORDER BY book_position,position'),
            'book_position'
        )
        root.loreBook = (await db.rows('SELECT * FROM system__global_lorebooks ORDER BY position')).map((row) => ({
            name: row.name,
            data: (data.get(row.position) ?? []).filter((r) => r.setting_key === row.setting_key).map(seaLore)
        }))
    }
    addExtras(book, root)
}
