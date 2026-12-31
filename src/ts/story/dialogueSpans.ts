/** Source offsets are UTF-16 offsets in the visible paragraph. Quotation
 * punctuation is not rewritten, and soft wraps between beats stay attached
 * to the preceding piece so bookmarks can be shared with the reader. */
type Segment = { from: number; to: number; prose?: boolean }
const closing: Record<string, string> = { '“': '”', '「': '」', '『': '』', '"': '"', '«': '»' }
const end = /[.?!…。？！~—:：)\]]$/u
const clause =
    /(?:[,，—―]|(?:며|면서|더니|다가|채|향해|나지막이|조용히|부드럽게|차갑게|낮게|작게|크게|가|이|은|는|께서)[,，]?)$/u
const trailingLabel = /(?:^|[.!?…。”」』?!]\s+)([\p{L}\p{N}][\p{L}\p{N} ·_-]{0,23}[:：]\s*)$/u
const bookend = /^(?:[“「『"«]|[。！？、,.;:!?…，）)\]»])/u
const description = /^(?:라고|라며|라니|라는|라는지|까지|으로|이라고|이란|이라며|란|뿐|처럼|이야|를|만큼|을|에서)/u
const says =
    /(?:\b(?:asked|said|cried|whispered|muttered|added|replied|wrote)|말했(?:다|지만)|대답했(?:다|지만)|물었(?:다|지만)|되물었(?:다|지만)|외쳤(?:다|지만)|속삭였(?:다|지만)|속삭이듯|답했(?:다|지만)|중얼거렸(?:다|지만)|읊조렸(?:다|지만)|소리쳤(?:다|지만)|투덜거렸(?:다|지만)|덧붙였(?:다|지만)|내뱉었(?:다|지만)|불렀(?:다|지만)|웃었(?:다|지만))[,，]?$/iu

export function* quotePairs(s: string, from = 0, to = s.length) {
    const stack: string[] = []
    let start = 0,
        escaped = false
    for (let i = from; i < to; i++) {
        const c = s[i]
        if (escaped) {
            escaped = false
            continue
        }
        if (c === '\\') {
            escaped = true
            continue
        }
        if (stack[stack.length - 1] === c) {
            stack.pop()
            if (!stack.length && i > start + 1) yield [start, i + 1] as const
        } else if (closing[c] && stack.length < 24) {
            if (!stack.length) start = i
            stack.push(closing[c])
        }
    }
}

export function* dialogueSpans(s: string, from: number, to: number): Generator<Segment> {
    let cursor = from
    for (const [start, stop] of quotePairs(s, from, to)) {
        const prefix = s.slice(Math.max(cursor, start - 64), start)
        const before = prefix.trimEnd()
        const label = prefix.match(trailingLabel)?.[1]
        const lead = label ? start - label.length : start
        const next = s.slice(stop, Math.min(to, stop + 32))
        const inner = s.slice(start + 1, stop - 1).trimEnd()
        const spokenQuote = /[.?!…。？！~—…]$/u.test(inner)
        // Do not turn titles, quoted words or measurements into voices.
        // A bare name before a quote is handled by the ordinary speaker rule.
        if (next && !/^\s/u.test(next) && !bookend.test(next) && !/[。！？!?…]$/u.test(s[stop - 2])) continue
        if (next && description.test(next.trimStart())) continue
        if (!label && before && !end.test(before) && !says.test(before) && !(spokenQuote && clause.test(before)))
            continue
        if (!label && before && /[:：]$/u.test(before)) continue
        if (lead > cursor && s.slice(cursor, lead).trim()) yield { from: cursor, to: lead, prose: true }
        let tail = stop
        while (tail < to && /[.?!…。？！,，;:]/u.test(s[tail])) tail++
        while (tail < to && /\s/u.test(s[tail])) tail++
        yield { from: lead, to: tail }
        cursor = tail
    }
    if (cursor < to) yield { from: cursor, to, prose: cursor > from || undefined }
}
