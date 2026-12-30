import type { Passage } from './passages'
import type { ReaderLook, TouchAction } from './preferences'

export interface Fragment {
    index: number
    start: number
    end: number
    speaker: boolean
    picture?: number
    pictureIndex?: number
    spoiler?: number
    spoilerIndex?: number
    timeSkip?: number
    timeSkipIndex?: number
}
export type Sheet = Fragment[]

export function spreadStart(page: number, two: boolean) {
    return two && page > 0 ? page - (page % 2 === 0 ? 1 : 0) : Math.max(page, 0)
}
// A cover and an end card never count as text pages or shift saved offsets.
export function spreadSlots(first: number, count: number, two: boolean) {
    const cover = two && first === 0
    const length = Math.min(Math.max(0, count - first), two && !cover ? 2 : 1)
    return { cover, length, end: two && !cover && length === 1 }
}
export function pageFor(pages: Sheet[], index: number, offset = 0) {
    const found = pages.findIndex((page) =>
        page.some((f) => !f.picture && !f.spoiler && !f.timeSkip && f.index === index && f.start <= offset && f.end > offset)
    )
    if (found >= 0) return found
    const text = pages.findLastIndex(page => page.some(f =>
        f.index === index && !f.picture && !f.spoiler && !f.timeSkip))
    if (text >= 0) return text
    return Math.max(0, pages.findIndex(page => page.some(f => f.index === index)))
}
export function tapZones(look: ReaderLook): [number, number, number] {
    const zone = Math.max(35, Math.min(55, look.zone ?? 45))
    const rest = Math.min(20, 70 - zone)
    if (look.hand === 'left') return [zone, 100 - zone - rest, rest]
    if (look.hand === 'right') return [rest, 100 - zone - rest, zone]
    return [25, 50, 25]
}
export function tapAt(look: ReaderLook, ratio: number): TouchAction | null {
    if (look.hand === 'buttons') return null
    const [l, , r] = tapZones(look)
    return look.taps[ratio * 100 < l ? 0 : ratio * 100 > 100 - r ? 2 : 1]
}
const segmenter =
    typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
export function boundaries(text: string) {
    const edges: number[] = [0]
    if (segmenter) for (const s of segmenter.segment(text)) edges.push(s.index + s.segment.length)
    else for (const c of text) edges.push(edges.at(-1) + c.length)
    return edges
}

// 'extent' measures just the requested text with the same loaded font,
// line-height and writing direction as the live page. The algorithm always
// consumes at least one whole grapheme; long lines are never truncated.
export interface Metrics {
    capacity: number
    line: number
    gap: number
    label: number
    picture: (index: number) => number
    pictures?: (index: number) => number[]
    spoilers?: (index: number) => number[]
    timeSkips?: (index: number) => number[]
    extent: (s: string, first: boolean) => number
}
export async function layoutBook(lines: Passage[], look: ReaderLook, metrics: Metrics, signal: AbortSignal) {
    const { line, gap, label, extent } = metrics
    const max = Math.max(line + label, metrics.capacity)
    const pages: Sheet[] = []
    let page: Sheet = [],
        used = 0
    function finish() {
        if (page.length) pages.push(page)
        page = []
        used = 0
    }
    let last = performance.now()
    for (let index = 0; index < lines.length; index++) {
        const p = lines[index]
        if (performance.now() - last > 14) {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
            signal.throwIfAborted()
            last = performance.now()
        }
        const name = look.names === 'always' || (look.names === 'change' && p.speaker !== lines[index - 1]?.speaker)
        let from = 0
        let edges: number[]
        while (from < p.text.length) {
            signal.throwIfAborted()
            const speaker = !!(name && !from)
            let overhead = (page.length ? gap : 0) + (speaker ? label : 0)
            if (used + overhead + line > max) {
                finish()
                overhead = speaker ? label : 0
            }
            const remaining = max - used - overhead
            // Limit probes for extremely long uninterrupted replies. This
            // keeps the cost of fitting each subsequent page independent of
            // the total length of the response.
            let end = p.text.length
            let height = end - from > 8192 ? Infinity : extent(p.text.slice(from), from === 0)
            if (height > remaining) {
                if (page.length && remaining < line * 1.7) {
                    finish()
                    continue
                }
                edges ??= boundaries(p.text)
                const origin = lowerBound(edges, from)
                let lo = origin,
                    hi = Math.min(edges.length - 1, origin + 8192)
                while (lo < hi) {
                    const mid = Math.ceil((lo + hi) / 2)
                    if (extent(p.text.slice(from, edges[mid]), from === 0) <= remaining) lo = mid
                    else hi = mid - 1
                }
                if (lo === origin && page.length) {
                    finish()
                    continue
                }
                lo = Math.max(lo, origin + 1)
                end = edges[lo]
                if (end < p.text.length) {
                    const tail = p.text.slice(Math.max(from, end - 18), end)
                    const word = tail.match(/\s[^\s]{1,14}$/u)
                    if (word && end - from > 32) {
                        const edge = edges[lowerBound(edges, end - word[0].length + 1)]
                        if (edge > from && edge < end) end = edge
                    }
                }
                height = extent(p.text.slice(from, end), from === 0)
            }
            page.push({ index, start: from, end, speaker })
            used += overhead + height
            from = end
            if (from < p.text.length) finish()
        }
        function slot(size: number, extra: Partial<Fragment>) {
            if (!(size > 0)) return
            if (used + (page.length ? gap : 0) + size > max) finish()
            const padding = page.length ? gap : 0
            page.push({ index, start: 0, end: p.text.length, speaker: false, ...extra })
            used += Math.min(size, max) + padding
        }
        const pictures = metrics.pictures?.(index) ?? [metrics.picture(index)]
        pictures.forEach((size, pictureIndex) => slot(size, { picture: Math.min(size, max), pictureIndex }))
        metrics.spoilers?.(index).forEach((size, spoilerIndex) => slot(size, { spoiler: Math.min(size, max), spoilerIndex }))
        metrics.timeSkips?.(index).forEach((size, timeSkipIndex) => slot(size, { timeSkip: Math.min(size, max), timeSkipIndex }))
    }
    finish()
    return pages
}
function lowerBound(ordered: number[], value: number) {
    let l = 0,
        r = ordered.length - 1
    while (l < r) {
        const m = (l + r) >> 1
        if (ordered[m] < value) l = m + 1
        else r = m
    }
    return l
}
export function textMeter(node: HTMLElement, vertical: boolean, indent: ReaderLook['indent']) {
    const cache = new Map<string, number>()
    return (text: string, first: boolean) => {
        const shouldIndent = indent && first
        const key = (shouldIndent ? '1' : '0') + text
        if (cache.has(key)) return cache.get(key)
        node.style.textIndent = shouldIndent ? Number(indent) + 'em' : '0'
        node.textContent = text
        const r = node.getBoundingClientRect()
        const value = vertical ? r.width : r.height
        if (cache.size < 1000 && text.length < 1024) cache.set(key, value)
        return value
    }
}
