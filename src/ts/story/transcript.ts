/** Locate direct dialogue fields in a JSON reply without evaluating any code.
 * Values aren't unique. The same sentence may occur in memory, tool data,
 * a previous line and the actual dialogue, so searching for it is unsafe. */
type Field = { value: string; start: number; end: number; row: Record<string, unknown>; scriptIndex: number }
const collections = ['Response', 'response', 'dialogue', 'transcript']
const speech = ['text', 'TEXT', 'Text', 'content']
const firstField = (obj: Record<string, unknown>, names: string[]) => names.find((k) => obj[k] != null)
const metadata =
    /^(?:system|tool|tool_result|developer|plugin|command|status|instruction|ooc|meta(?:data)?|hidden|private|prompt|memory|dm[-_]?memo)$/i
export function hiddenField(v: unknown) {
    return typeof v === 'string' && metadata.test(v.trim())
}

function endOf(text: string, start: number) {
    let quote = false,
        depth = 0
    for (let i = start; i < text.length; i++) {
        const c = text[i]
        if (quote) {
            if (c === '\\') i++
            else if (c === '"') {
                quote = false
                if (!depth) return i + 1
            }
        } else if (c === '"') quote = true
        else if (c === '[' || c === '{') depth++
        else if (c === ']' || c === '}') {
            if (!depth) return i
            if (!--depth) return i + 1
        } else if (!depth && (c === ',' || /\s/.test(c))) return i
    }
    return text.length
}

/** Called only on complete, JSON.parse-validated objects or arrays. Skip
 * nested values in one pass rather than recursing into arbitrary payloads. */
function* fields(text: string, start: number) {
    const named = text[start] === '{'
    const skip = () => {
        while (i < text.length && /\s/.test(text[i])) i++
    }
    let i = start + 1
    skip()
    while (i < text.length && text[i] !== '}' && text[i] !== ']') {
        let key = ''
        if (named) {
            const end = endOf(text, i)
            key = JSON.parse(text.slice(i, end))
            i = end
            skip()
            i++
            skip()
        }
        const end = endOf(text, i)
        if (end <= i) return
        yield { key, start: i, end }
        i = end
        skip()
        if (text[i] !== ',') return
        i++
        skip()
    }
}

function project(text: string, start: number, parsed: Record<string, unknown> | unknown[]) {
    const direct = Array.isArray(parsed)
    const key = direct ? '' : firstField(parsed, collections)
    const rows = direct ? parsed : parsed[key]
    if (!Array.isArray(rows)) return null
    if (!direct && (hiddenField(parsed.role) || hiddenField(parsed.type) || parsed.hidden === true)) return []
    let from = start
    if (!direct) for (const field of fields(text, start)) if (field.key === key) from = field.start
    const words: Field[] = []
    let index = 0
    for (const item of fields(text, from)) {
        const scriptIndex = index++
        const row = rows[scriptIndex]
        if (!row || typeof row !== 'object' || Array.isArray(row) || row.hidden === true) continue
        const name = firstField(row, speech)
        if (!name || typeof row[name] !== 'string') continue
        let hit: Field
        for (const field of fields(text, item.start)) {
            if (field.key === name)
                hit = { row, scriptIndex, value: row[name], start: field.start + 1, end: field.end - 1 }
        }
        if (hit) words.push(hit)
    }
    return words
}

/** Standalone transcript, possibly wrapped in a JSON fence and interleaved
 * with plugin envelopes. A candidate inside a private block cannot escape:
 * its marker must survive the same prose filter as regular text. */
export function transcript(text: string, plain: (source: string) => string): Field[] | null {
    if (!text.includes('{') || !/"(?:text|TEXT|Text|content|Response|response|dialogue|transcript)"\s*:/.test(text))
        return null
    const candidate = /\[\s*(?=\{)|\{(?=\s*")/g
    const marker = '\ue182'
    let found: RegExpExecArray
    while ((found = candidate.exec(text))) {
        const start = found.index,
            end = endOf(text, start)
        candidate.lastIndex = end
        let data: unknown
        try {
            data = JSON.parse(text.slice(start, end))
        } catch {
            continue
        }
        if (!data || typeof data !== 'object') continue
        const lines = project(text, start, data as Record<string, unknown>)
        if (!lines) continue
        let prefix = text.slice(0, start),
            suffix = text.slice(end)
        const left = /(?:^|\n)[ \t]*(\x60{3}|~{3})(?:json)?\s*$/i.exec(prefix)
        if (left) {
            const right = /^\s*(\x60{3}|~{3})[ \t]*(?=\r?\n|$)/.exec(suffix)
            if (!right || left[1] !== right[1]) continue
            prefix = prefix.slice(0, left.index) + '\n'
            suffix = suffix.slice(right[0].length)
        }
        if (!prefix.trim() && !suffix.trim()) return lines
        // Use a single probe for all candidate objects combined, so a chat
        // full of unrelated payloads cannot trigger quadratic masking.
        if (!prefix.includes(marker) && !suffix.includes(marker) && plain(prefix + marker + suffix).trim() === marker)
            return lines
        return null
    }
    return null
}
