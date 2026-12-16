import { cleanMemory } from './memoryBook'
import { highlight, type Highlight, type SceneKind } from './sceneSignals'

// The same filtered, scripted history is assembled on each send. Keep a
// bounded session index for only the current branch. Each entry is validated
// against the entire immutable input and bookmark title, never just a turn id.
// No chat data goes into persistent storage or an embedding service.
type Document = { raw: string, name: string, lower: string, bytes: number, scene?: { kind?: SceneKind, hit?: Highlight } }
type Column = { active: boolean, rows: Uint8Array }
type Index = { docs: Document[], columns: Map<string, Column>, bytes: number }
let owners = new WeakMap<object, Index>()
const LIMIT = 16 * 1024 * 1024
const MAX_ROWS = 24_000
const MAX_KEYS = 64

export function recallIndex(owner: object, cut: number) {
    if (cut < 128) return null
    const hit = owners.get(owner)
    if (hit) {
        if (hit.docs.length > cut) {
            for (let i = cut; i < hit.docs.length; i++) hit.bytes -= hit.docs[i]?.bytes ?? 0
            for (const col of hit.columns.values()) col.rows.fill(0, cut, hit.docs.length)
            hit.docs.length = cut
        }
        return hit
    }
    owners = new WeakMap()
    const index: Index = { docs: [], columns: new Map(), bytes: 0 }
    owners.set(owner, index)
    return index
}

// Adjacent prompts share most search terms. Keep both positive and negative
// Unicode boundary checks by query term. At most 64 * 24000 bytes, with
// 0 = unknown, 1 = absent, 2 = present. A concurrent query can evict a
// column while we yield. Its prior reader then bypasses the invalid slot.
export function matchColumns(index: Index | null, keys: string[], cut: number) {
    if (!index) return null
    const n = Math.min(MAX_ROWS, Math.ceil(cut / 512) * 512)
    return keys.map(key => {
        let column = index.columns.get(key)
        if (column) {
            index.columns.delete(key)
            if (column.rows.length < n) {
                const rows = new Uint8Array(n)
                rows.set(column.rows)
                column.rows = rows
            }
        } else {
            if (index.columns.size >= MAX_KEYS) {
                const oldest = index.columns.keys().next().value!
                index.columns.get(oldest)!.active = false
                index.columns.delete(oldest)
            }
            column = { active: true, rows: new Uint8Array(n) }
        }
        index.columns.set(key, column)
        return column
    })
}

export function recallDocument(index: Index | null, at: number, raw: string, name: string) {
    const cached = index?.docs[at]
    if (cached && cached.raw === raw && cached.name === name) return cached
    const body = raw.includes('<') || raw.includes('{{') || /data:/i.test(raw) ? cleanMemory(raw) : raw
    const normalized = (name ? name + ' ' + body : body).normalize('NFKC').toLowerCase()
    // Most scripts leave the input in normal form. Share that string.
    const lower = normalized === raw ? raw : normalized
    const doc: Document = { raw, name, lower, bytes: 0 }
    if (!index || at >= MAX_ROWS) return doc
    if (cached) {
        index.bytes -= cached.bytes
        for (const col of index.columns.values()) col.rows[at] = 0
        delete index.docs[at]
    }
    const bytes = 160 + (raw.length + name.length + (lower === raw ? 0 : lower.length)) * 2
    if (index.bytes + bytes > LIMIT) return doc
    doc.bytes = bytes
    index.docs[at] = doc
    index.bytes += bytes
    return doc
}

// Keep just offsets for the most recent scene request, inside the same
// per-dialogue memory limit. Recheck the complete scripted value even if
// the row position hasn't changed. Never cache a viewer or a name filter.
export function rememberedHighlight(index: Index | null, at: number, raw: string, kind?: SceneKind) {
    const current = index?.docs[at]
    const doc = current?.raw === raw ? current : recallDocument(index, at, raw, '')
    if (doc.scene && doc.scene.kind === kind) return doc.scene.hit
    const hit = highlight(cleanMemory(raw), kind)
    if (doc.bytes && (doc.scene || index.bytes + 144 <= LIMIT)) {
        if (!doc.scene) { doc.bytes += 144; index.bytes += 144 }
        doc.scene = { kind, hit }
    }
    return hit
}
