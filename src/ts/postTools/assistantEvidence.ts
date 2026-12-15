import type { AssistantSnapshot } from './assistantActions'

/** Keep a valid JSON tree. A hard cut inside an escaped string used to
 * authorize edits to rows that were never included in the model input. */
function pack(input: unknown, room: number): unknown {
    if (input == null || room < 2) return undefined
    if (JSON.stringify(input).length <= room) return input
    if (typeof input === 'string') {
        let lo = 0, hi = Math.min(input.length, room - 2)
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2)
            if (JSON.stringify(input.slice(0, mid)).length <= room) lo = mid
            else hi = mid - 1
        }
        if (lo && /[\uD800-\uDBFF]/.test(input[lo - 1])) lo--
        return lo ? input.slice(0, lo) : undefined
    }
    if (typeof input !== 'object') return undefined
    const entries: [string,unknown][] = []
    const array = Array.isArray(input)
    let left = room - 2
    for (const [key, value] of Object.entries(input)) {
        if (value === undefined) continue
        const overhead = (entries.length ? 1 : 0) + (array ? 0 : JSON.stringify(key).length + 1)
        const next = pack(value, left - overhead)
        if (next === undefined) break
        entries.push([key, next])
        left -= overhead + JSON.stringify(next).length
        if (left < 3) break
    }
    return array ? entries.map(([,v]) => v) : Object.fromEntries(entries)
}

const object = (v: unknown): v is Record<string,unknown> => !!v && typeof v === 'object'
const validIndex = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0

/** Grant access to the actual excerpts after all lookups, filtering and clipping.
 * A model may replace a whole field only if one of those excerpts was complete. */
export function deliverRead(s: AssistantSnapshot, tool: string, raw: unknown, room: number) {
    const result = pack(raw, room) ?? null
    if (!object(result) || 'error' in result) return result
    if (tool === 'character') {
        if (typeof result.field === 'string') s.observe('character.' + result.field, result.value)
        else for (const key of Object.keys(s.profile)) s.observe('character.' + key, result[key])
    }
    if (tool === 'messages' || tool === 'chat') {
        s.observe('chat.name', result.name)
        s.observe('chat.note', result.note)
        if (Array.isArray(result.rows)) {
            for (const row of result.rows) {
                if (object(row) && validIndex(row.index) && typeof row.text === 'string' && row.text)
                    s.rememberTurn(row.index - 1, row.text)
            }
        }
    }
    if ((tool === 'lore' || tool === 'localLore') && Array.isArray(result)) {
        for (const row of result) {
            if (object(row) && validIndex(row.index) && typeof row.value === 'string')
                s.rememberLore(row.index - 1, row.value, tool)
        }
    }
    if (tool === 'greetings' && Array.isArray(result)) {
        for (const row of result) {
            if (object(row) && validIndex(row.index)) s.observe('greeting.' + row.index, row.value)
        }
    }
    return result
}
