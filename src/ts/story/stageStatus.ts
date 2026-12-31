import { narrativeText, safeText, validExtraPanelTag } from './narrative'
import type { Beat } from './novel'
import type { Chat, customscript } from '../storage/databaseTypes'

export type Meter = {
    id: string
    label: string
    value: string
    ratio?: number
    before?: string
    difference?: number
}
export type Readout = {
    title: string
    tag: string
    fields: Meter[]
    at: number
    beat: number
    prior?: number
}
type Section = { tag: string; title: string; body: string }
type Block = Section & { start: number; end: number }
export type PanelHint = { tag: string; name: string; from: string }
const standard =
    /^(?:status(?:[-_]?(?:bar|box|hud|panel|window|screen|card))?|hud|statblock|stats|inventory|quest[-_]?log|상태창|상태표|소지품)$/i
const restricted =
    /(?:memo|hidden|scratchpad|prompt|reasoning|instructions?|private|system|thought|memory|command|metadata|tool_call|thinking|secret|internal|analysis|<\||(?:^|[-_])[dg]m[-_]|비밀|메모|생각|명령|지시문|시스템)/i
const visible = '\uE058'
const placeholder = (n: number) => visible + ' '.repeat(n - 1)
const key = (t: string) => t.toLowerCase().trim()
const clean = (s: string) => narrativeText(s).replace(/\s+/g, ' ').trim().slice(0, 220)

export function panelNames(names: string[]) {
    return Array.from(
        new Set(
            names
                .filter((s) => typeof s === 'string')
                .map(key)
                .filter((s) => validExtraPanelTag(s) && !standard.test(s))
        )
    ).slice(0, 12)
}

/** Offer only literal tag names from a character or enabled module's
 * display rules. Never run a pattern, its replacement, a script or CBS. */
export function panelHints(sources: { name: string; rules?: customscript[] }[]) {
    const list = new Map<string, PanelHint>()
    for (const owner of sources)
        for (const rule of owner.rules ?? []) {
            if (rule?.type !== 'editdisplay' || typeof rule.in !== 'string') continue
            const pattern = rule.in.slice(0, 1800).replace(/\\([<>[\]\/])/g, '$1')
            const hit = pattern.match(/[<[]([\p{L}][\p{L}\d_:.-]{1,47})[>\]]/u)
            if (!hit) continue
            const tag = key(hit[1])
            if (!panelNames([tag]).length || list.has(tag) || !pattern.toLowerCase().includes('/' + tag)) continue
            list.set(tag, {
                tag,
                from: clean(owner.name ?? '').slice(0, 48),
                name: clean(rule.comment ?? '').slice(0, 48) || tag
            })
            if (list.size === 48) return [...list.values()]
        }
    return [...list.values()]
}
function panelBlocks(raw: string, extra: Set<string>) {
    const found: Block[] = []
    // No arbitrary custom regular expressions or DOM. Only complete, paired
    // blocks with an explicit status label are eligible.
    const tags =
        /<!--[\s\S]*?(?:-->|$)|<(\/?)([\p{L}][\p{L}\d_:.-]{0,80})(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>|(?:\[{1,2}|【)(\/?)([\p{L}][\p{L}\d_:.-]{0,80})(?:\s+(begin|end|start|stop))?(?:\]{1,2}|】)/giu
    let reading: { start: number; inner: number; label: string; name: string; level: number; kind: string } | undefined
    for (const hit of raw.matchAll(tags)) {
        if (!hit[2] && !hit[4]) continue
        const name = key(hit[2] || hit[4])
        const kind = hit[2] ? '<' : '['
        const close = !!(hit[1] || hit[3] || /^(?:end|stop)$/i.test(hit[5]))
        if (/\/\s*>$/.test(hit[0])) continue
        if (reading) {
            if (name !== reading.name || kind !== reading.kind) continue
            reading.level += close ? -1 : 1
            if (reading.level) continue
            const { start, inner, label } = reading
            reading = undefined
            if (hit.index - inner > 24000) continue
            let body = raw.slice(inner, hit.index),
                title = ''
            if (label === 'details') {
                const head = body.match(/^\s*<summary\b[^>]*>([\s\S]{1,130}?)<\/summary\s*>/i)
                if (!head) continue
                title = clean(head[1])
                if (
                    !/(?:상태|소지품|인벤토리|스탯|정보창|status|inventory|stats|quest log)/i.test(title) ||
                    restricted.test(title)
                )
                    continue
                body = body.slice(head[0].length)
            }
            found.push({ start, end: hit.index + hit[0].length, body, title, tag: label })
            if (found.length >= 32) break
            continue
        }
        if (close || /\bhidden\b|aria-hidden|display\s*:\s*none|visibility\s*:\s*hidden|\bprivate\b/i.test(hit[0]))
            continue
        let label = name
        if (kind === '<' && /^(?:div|section|aside|span)$/.test(name)) {
            label = key(
                hit[0].match(
                    /(?:class|id|data-type)\s*=\s*["'][^"']*\b(status(?:[-_]?(?:bar|box|hud|panel|window|screen|card))?)\b/i
                )?.[1] ?? ''
            )
        }
        if (standard.test(label) || extra.has(label) || (kind === '<' && label === 'details'))
            reading = { name, kind, start: hit.index, inner: hit.index + hit[0].length, level: 1, label }
    }
    if (!found.length) return []
    let at = 0
    const parts: string[] = []
    for (const block of found) {
        parts.push(raw.slice(at, block.start), placeholder(block.end - block.start))
        at = block.end
    }
    const outer = safeText(parts.join('') + raw.slice(at))
    return found.filter((b) => outer[b.start] === visible)
}

function numeric(value: string) {
    const m = /^([+-]?\d+(?:\.\d{1,4})?)\s*(%|\/\s*(\d+(?:\.\d+)?)|[\p{L}]{0,6})$/u.exec(value)
    if (!m) return
    const amount = Number(m[1]),
        max = m[2] === '%' ? 100 : Number(m[3])
    if (!Number.isFinite(amount) || Math.abs(amount) > 1e12) return
    return {
        amount,
        unit: m[2].replace(/\s/g, ''),
        ratio: max > 0 ? Math.max(0, Math.min(1, amount / max)) : undefined
    }
}
function fields(body: string, section: string) {
    const list: Meter[] = []
    function add(name: string, value: string) {
        if (
            list.length >= 30 ||
            !value ||
            restricted.test(name) ||
            /^(?:\/[a-z]|https?:|data:|javascript:)/i.test(value)
        )
            return
        const label = clean(name)
            .replace(/^[*\s•-]+|[*\s]+$/g, '')
            .slice(0, 44)
        const shown = clean(value)
        if (!shown || /[{}]|<\/?\w+|(?:^|\s)(?:\w+_(?:command|prompt)|[a-z]+:\/\/)/i.test(shown)) return
        const id = section + '\n' + (label || '#' + list.length)
        if (list.some((x) => x.id === id)) return
        list.push({ id, label, value: shown, ratio: numeric(shown)?.ratio })
    }
    const trimmed = body.trim()
    if (trimmed.startsWith('{')) {
        let data: unknown
        try {
            data = JSON.parse(trimmed)
        } catch {
            return []
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return []
        for (const [name, value] of Object.entries(data)) {
            if (restricted.test(name)) continue
            if (['string', 'number', 'boolean'].includes(typeof value)) add(name, String(value))
            else if (
                Array.isArray(value) &&
                value.length <= 25 &&
                value.every((v) => typeof v === 'string' || typeof v === 'number')
            )
                add(name, value.join(' · '))
            else if (value && typeof value === 'object' && Number.isFinite(value.current) && Number.isFinite(value.max))
                add(name, value.current + ' / ' + value.max)
        }
    } else {
        const bodyText = narrativeText(
            body
                .replace(/<br\s*\/?>|<\/(?:p|tr|li|div|section|h[1-6])\s*>/gi, '\n')
                .replace(/<\/t[hd]\s*>\s*<t[hd][^>]*>/gi, ' : ')
        )
        for (const part of bodyText.split(/\n|\s*[|｜]\s*/)) {
            const text = part.replace(/^[\s*•]+|\s+$/g, '')
            if (!text || restricted.test(text)) continue
            const pair = text.match(/^(.{1,50}?)(?:\s*[:：=]\s*|\s+(?=[+-]?\d))(.+)$/u)
            if (pair) add(pair[1], pair[2])
            else add('', text)
        }
    }
    return list
}

type Entry = Pick<Readout, 'fields' | 'tag' | 'title'>
function panels(raw: string, extra: Set<string>) {
    return panelBlocks(raw, extra)
        .map<Entry>((block) => {
            const id = (block.title || block.tag).trim().toLowerCase()
            return { tag: block.tag, title: block.title, fields: fields(block.body, id) }
        })
        .filter((v) => v.fields.length)
}

/** Index only the current chat projection and only on demand. An ending
 * status can disclose the outcome of a fight halfway through its first line. */
export function statusHistory(chat: Chat, beats: Beat[], tags: string[]) {
    const extra = new Set(panelNames(tags))
    // Each kind of panel changes independently. Store its last update per
    // reply once so pinned meters and rewinds never scan the entire chat.
    type Point = { value: Readout; order: number }
    const series = new Map<string, Point[]>()
    let order = 0
    for (let i = 0; i < beats.length; i++) {
        const line = beats[i].line
        if (line.role !== 'char' || beats[i + 1]?.line.at === line.at) continue
        const raw = chat.message[line.at]?.data
        if (!raw || !/[<【\[]/.test(raw)) continue
        const items = panels(raw, extra)
        if (!items.length) continue
        const frame = new Map<string, Point>()
        for (const item of items) {
            frame.set(item.title || item.tag, { value: { ...item, at: line.at, beat: i }, order: order++ })
        }
        for (const [id, point] of frame) {
            const history = series.get(id) ?? []
            const prev = history.at(-1)?.value
            if (prev) {
                point.value.prior = prev.at
                for (const row of point.value.fields) {
                    if (!row.label) continue
                    const old = prev.fields.find((f) => f.id === row.id)
                    if (!old || row.value === old.value) continue
                    row.before = old.value
                    const left = numeric(old.value),
                        right = numeric(row.value)
                    if (left && right && left.unit === right.unit)
                        row.difference = Number((right.amount - left.amount).toFixed(4))
                }
            }
            history.push(point)
            series.set(id, history)
        }
    }
    return (through: number) => {
        const shown: Point[] = []
        for (const rows of series.values()) {
            let lo = 0,
                hi = rows.length
            while (lo < hi) {
                const mid = (lo + hi) >>> 1
                if (rows[mid].value.beat <= through) lo = mid + 1
                else hi = mid
            }
            if (lo) shown.push(rows[lo - 1])
        }
        return shown.sort((a, b) => b.order - a.order).map((p) => p.value)
    }
}
