/** Literal, case-insensitive search. Offsets use UTF-16 like Range and setSelectionRange. */
export interface FindHit<T> {
    ref: T
    text: string
    start: number
    end: number
    occurrence: number
    occurrences: number
}
interface DocumentHits<T> {
    ref: T
    text: string
    offsets: number[]
    base: number
}

export function literalMatcher(term: string) {
    return new RegExp(term.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'), 'giu')
}

export type ChatFindCache = WeakMap<object, { raw: string; plain: string }>
export const MAX_FIND_HITS = 20_000
const lowerCache = new WeakMap<object, { raw: string; lower: string }>()

/** A new match across markup must start with a nonempty prefix of the
 * query immediately followed by a formatting marker. Skip the expensive
 * display pass for all other messages. Bound the pattern for long pastes. */
function splitCandidate(query: string) {
    if (query.length < 2 || /[*_~<>]/.test(query)) return null
    if (query.length > 32) return /[*_~<]/
    const letters = Array.from(query)
    if (letters.length < 2) return null
    const prefixes = letters.slice(1).map((_, i) => literalMatcher(letters.slice(0, i + 1).join('')).source)
    return new RegExp('(?:' + prefixes.join('|') + ')[*_~<]', 'iu')
}

/** Only remove paired inline formatting for a second, display-text search.
 * Never parse templates or generate HTML while walking the history. */
function inlineText(text: string, visit?: (start: number, end: number, open: number, close: number) => void) {
    let removed = 0
    return text.replace(
        /\\[^\r\n]|\x60+[^\x60\r\n]*\x60+|(\*{1,3}|_{1,3}|~~)(?!\s)([^*_\x60~\r\n]+?)\1|<(b|strong|i|em|del|s)>([^<\r\n]+)<\/\3>/gi,
        (whole, marker, inner, tag, content, offset) => {
            if (!marker && !tag) return whole
            const value: string = inner ?? content
            if (marker && (/\s$/.test(value) || (marker[0] === '_' && /[a-z0-9]/i.test(text[offset - 1] ?? ''))))
                return whole
            const open = marker ? marker.length : tag.length + 2
            const close = marker ? open : open + 1
            visit?.(offset - removed, offset - removed + value.length, open, close)
            removed += open + close
            return value
        }
    )
}

/** Selecting only one side of a formatting pair would break it on replacement.
 * Allow a whole formatted phrase, or a selection within the same pair. */
export function originalHit<T>(hit: FindHit<T>, source: string) {
    if (source === hit.text) return hit
    const { start, end } = hit
    let left = start,
        right = end
    let safe = true
    const plain = inlineText(source, (a, b, open, close) => {
        if (start >= b) {
            left += open + close
            right += open + close
        } else if (end <= a) return
        else if (start >= a && end <= b) {
            left += open
            right += open
        } else if (start <= a && end >= b) right += open + close
        else safe = false
    })
    return safe && plain === hit.text ? { ...hit, text: source, start: left, end: right } : null
}

/** Store offsets per matching field only. A large chat with a frequent word must not
 * allocate a snippet, lowercased copy or result component per occurrence. */
export class FindIndex<T> {
    readonly query: string
    private readonly lowerQuery: string
    private readonly useFastLower: boolean
    private readonly matcher: RegExp | null
    private readonly documents: DocumentHits<T>[] = []
    total = 0
    capped = false

    private readonly cache?: ChatFindCache
    private split: RegExp | null | undefined

    constructor(query: string, cache?: ChatFindCache) {
        this.cache = cache
        this.query = query.trim()
        this.lowerQuery = this.query.toLowerCase()
        this.useFastLower = !!this.query && this.lowerQuery.length === this.query.length
        this.matcher = this.query ? literalMatcher(this.query) : null
    }

    private offsets(text: string, message?: object) {
        const offsets: number[] = []
        if (!this.query || this.capped) return offsets
        const remaining = MAX_FIND_HITS - this.total
        if (remaining <= 0) {
            this.capped = true
            return offsets
        }
        if (this.useFastLower) {
            let lower: string
            if (message) {
                const entry = lowerCache.get(message)
                if (entry?.raw === text) {
                    lower = entry.lower
                } else {
                    lower = text.toLowerCase()
                    lowerCache.set(message, { raw: text, lower })
                }
            } else {
                lower = text.toLowerCase()
            }
            if (lower.length === text.length) {
                const step = Math.max(1, this.lowerQuery.length)
                let pos = 0
                while ((pos = lower.indexOf(this.lowerQuery, pos)) !== -1) {
                    offsets.push(pos)
                    if (offsets.length >= remaining) {
                        this.capped = true
                        break
                    }
                    pos += step
                }
                return offsets
            }
        }
        if (this.matcher) {
            this.matcher.lastIndex = 0
            let match: RegExpExecArray | null
            while ((match = this.matcher.exec(text))) {
                offsets.push(match.index)
                if (offsets.length >= remaining) {
                    this.capped = true
                    break
                }
            }
        }
        return offsets
    }

    add(ref: T, text: string, { includeEmpty = false, message }: { includeEmpty?: boolean; message?: object } = {}) {
        if (typeof text !== 'string' || this.capped) return false
        let offsets = this.offsets(text, message)
        if (!this.matcher && includeEmpty) offsets.push(0)
        if (message && this.split === undefined) this.split = splitCandidate(this.query)
        if (message && !this.capped && this.split?.test(text)) {
            const entry = this.cache?.get(message)
            const plain = entry?.raw === text ? entry.plain : inlineText(text)
            if (this.cache && entry?.raw !== text) {
                this.cache.set(message, { raw: text, plain })
            }
            if (plain !== text) {
                const displayed = this.offsets(plain)
                if (displayed.length > offsets.length) {
                    text = plain
                    offsets = displayed
                }
            }
        }
        if (!offsets.length) return false
        this.documents.push({ ref, text, offsets, base: this.total })
        this.total += offsets.length
        return true
    }

    get(cursor: number): FindHit<T> | null {
        if (!Number.isInteger(cursor) || cursor < 0 || cursor >= this.total) return null
        let lo = 0,
            hi = this.documents.length
        while (lo + 1 < hi) {
            const mid = (lo + hi) >>> 1
            if (this.documents[mid].base <= cursor) lo = mid
            else hi = mid
        }
        const { ref, text, offsets, base } = this.documents[lo]
        const occurrence = cursor - base
        const start = offsets[occurrence]
        return { ref, text, start, end: start + this.query.length, occurrence, occurrences: offsets.length }
    }
}

export function lineOf(text: string, offset: number) {
    let line = 1
    for (let i = 0; i < offset; i++) {
        if (text[i] === '\n' || (text[i] === '\r' && text[i + 1] !== '\n')) line++
    }
    return line
}

export function excerpt({ text, start, end }: Pick<FindHit<unknown>, 'text' | 'start' | 'end'>, radius = 27) {
    const flat = (s: string) => s.replace(/\s+/g, ' ')
    const left = Math.max(0, start - radius)
    const right = end + radius * (start === end ? 3 : 2)
    return {
        before: (left ? '…' : '') + flat(text.slice(left, start)),
        match: flat(text.slice(start, Math.min(end, start + 100))) + (end - start > 100 ? '…' : ''),
        after: flat(text.slice(end, right)) + (text.length > right ? '…' : '')
    }
}

export function nextResult(cursor: number, total: number, delta: number) {
    if (!total) return 0
    return (((cursor + delta) % total) + total) % total
}

export function findShortcut(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing || e.altKey) return
    const mod = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    if (mod && !e.shiftKey && (key === 'f' || e.code === 'KeyF')) return 'find'
    if ((!mod && key === 'f3') || (mod && (key === 'g' || e.code === 'KeyG'))) return e.shiftKey ? 'previous' : 'next'
    if (!mod && key === 'escape') return 'escape'
}
