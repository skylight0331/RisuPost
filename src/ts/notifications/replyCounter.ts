// Live word counter for the generation card.
//
// The streaming hooks hand over the whole reply so far (not the delta), and
// some providers rewrite the tail on every chunk (Gemini closes its
// <Thoughts> block each time; a plugin may wrap thinking in a <details>).
// The counter keeps its scan state with checkpoints, finds how much of the
// new text is unchanged (native startsWith checks, no per-char diff) and only
// rescans from the last checkpoint inside the unchanged part. A long reply
// costs the size of its new tail per update, not its whole length.
//
// Words (shown as the card's main number):
//  - a run of non-space characters is one word (Korean: one eojeol);
//  - Han and kana have no spaces between words: each character is one word;
//  - a run with no letter or digit ("---", "**", "…") is not a word;
//  - markup tags and HTML comments are not words (they separate words).
// Thinking is counted apart from the answer: text inside <Thoughts>, <think>,
// <thinking> and the plugin "chain of thought" block
// (<details data-pm-thinking ...>) is thinking.

export interface ReplyCounts {
    /** Words of the answer (outside thinking blocks). */
    bodyWords: number
    /** Words inside thinking blocks. */
    thinkingWords: number
    /** Non-space characters of the answer (growth tells the phase). */
    bodyChars: number
    /** Non-space characters inside thinking blocks. */
    thinkingChars: number
    /** The scan ended inside an open thinking block. */
    thinkingOpen: boolean
}

interface ScanState {
    pos: number
    bodyWords: number
    thinkingWords: number
    bodyChars: number
    thinkingChars: number
    /** Inside a non-space run. */
    inRun: boolean
    /** The current run was already counted (it has a letter or digit). */
    runCounted: boolean
    /** Depth of <Thoughts>/<think>/<thinking>. */
    thinkDepth: number
    /** <details> depth inside a plugin thinking block (0: not in one). */
    detailsDepth: number
}

const CHECKPOINT_EVERY = 4096
/** A '<' with no '>' this far (or a newline first) is plain text. */
const TAG_MAX = 200

function emptyState(): ScanState {
    return { pos: 0, bodyWords: 0, thinkingWords: 0, bodyChars: 0, thinkingChars: 0, inRun: false, runCounted: false, thinkDepth: 0, detailsDepth: 0 }
}

function isSpace(c: number): boolean {
    return c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200b)
        || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff
}

/** Han and kana: one word a character. */
function isCharWord(c: number): boolean {
    return (c >= 0x3040 && c <= 0x30ff) || (c >= 0x3400 && c <= 0x4dbf) || (c >= 0x4e00 && c <= 0x9fff) || (c >= 0xf900 && c <= 0xfaff)
}

/** Letters and digits (any script); punctuation and symbols are not. */
function isWordish(c: number): boolean {
    if (c < 0x80) return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
    if (c <= 0xbf) return false // Latin-1 punctuation
    if (c >= 0x2000 && c <= 0x2bff) return false // punctuation, arrows, math, boxes...
    if (c >= 0x3000 && c <= 0x303f) return false // CJK punctuation
    if (c >= 0xd800 && c <= 0xdfff) return false // surrogates (emoji mostly)
    if (c >= 0xfe30 && c <= 0xfe4f) return false
    if (c >= 0xff00 && c <= 0xff0f) return false
    if (c >= 0xff1a && c <= 0xff20) return false
    if (c >= 0xff3b && c <= 0xff40) return false
    if (c >= 0xff5b && c <= 0xff65) return false
    return true
}

const THINK_OPEN = /^<(?:thoughts|think|thinking)(?:\s[^>]*)?>$/i
const THINK_CLOSE = /^<\/(?:thoughts|think|thinking)\s*>$/i
const DETAILS_OPEN = /^<details(?:\s[^>]*)?>$/i
const DETAILS_CLOSE = /^<\/details\s*>$/i
const PM_THINKING = /data-pm-thinking/i

export class ReplyCounter {
    private text = ''
    private state: ScanState = emptyState()
    private checkpoints: ScanState[] = []

    /** Count the reply so far; cheap when the text only grew or its tail changed. */
    update(text: string, final = false): ReplyCounts {
        if (typeof text !== 'string') text = ''
        if (text !== this.text) {
            this.rewind(text)
            this.text = text
        }
        this.scan(final)
        return this.counts()
    }

    /** The reply is complete: a dangling '<' or comment is settled. */
    finish(text?: string): ReplyCounts {
        return this.update(typeof text === 'string' ? text : this.text, true)
    }

    counts(): ReplyCounts {
        const s = this.state
        return {
            bodyWords: s.bodyWords,
            thinkingWords: s.thinkingWords,
            bodyChars: s.bodyChars,
            thinkingChars: s.thinkingChars,
            thinkingOpen: s.thinkDepth > 0 || s.detailsDepth > 0,
        }
    }

    reset(): void {
        this.text = ''
        this.state = emptyState()
        this.checkpoints = []
    }

    /** Roll the scan back to a point the new text still shares with the old. */
    private rewind(next: string): void {
        const prev = this.text
        const shared = (p: number) => p === 0 || (next.length >= p && next.startsWith(p === prev.length ? prev : prev.substring(0, p)))
        if (shared(this.state.pos)) return
        // Checkpoint positions grow; "shared up to p" holds for every smaller p.
        let lo = 0
        let hi = this.checkpoints.length - 1
        let keep = -1
        while (lo <= hi) {
            const mid = (lo + hi) >> 1
            if (shared(this.checkpoints[mid].pos)) { keep = mid; lo = mid + 1 }
            else hi = mid - 1
        }
        this.checkpoints.length = keep + 1
        this.state = keep >= 0 ? { ...this.checkpoints[keep] } : emptyState()
    }

    private scan(final: boolean): void {
        const text = this.text
        const s = this.state
        const end = text.length
        let nextCheckpoint = (this.checkpoints.length ? this.checkpoints[this.checkpoints.length - 1].pos : 0) + CHECKPOINT_EVERY
        let i = s.pos
        while (i < end) {
            if (i >= nextCheckpoint) {
                s.pos = i
                this.checkpoints.push({ ...s })
                nextCheckpoint = i + CHECKPOINT_EVERY
            }
            const c = text.charCodeAt(i)
            if (c === 60 /* < */) {
                const skip = this.tag(text, i, final)
                if (skip < 0) break // incomplete tag at the end: wait for more
                if (skip > 0) {
                    s.inRun = false
                    i += skip
                    continue
                }
                // plain '<': falls through as a symbol
            }
            if (isSpace(c)) {
                s.inRun = false
                i++
                continue
            }
            const thinking = s.thinkDepth > 0 || s.detailsDepth > 0
            if (thinking) s.thinkingChars++
            else s.bodyChars++
            if (isCharWord(c)) {
                if (thinking) s.thinkingWords++
                else s.bodyWords++
                s.inRun = false
                i++
                continue
            }
            if (!s.inRun) {
                s.inRun = true
                s.runCounted = false
            }
            if (!s.runCounted && isWordish(c)) {
                s.runCounted = true
                if (thinking) s.thinkingWords++
                else s.bodyWords++
            }
            i++
        }
        s.pos = i
    }

    /**
     * At a '<': the length of a tag or comment to skip (>0), 0 when it is a
     * plain '<', or -1 when it may be a tag still arriving.
     */
    private tag(text: string, i: number, final: boolean): number {
        const s = this.state
        if (text.startsWith('<!--', i)) {
            const close = text.indexOf('-->', i + 4)
            if (close >= 0) return close + 3 - i
            return final ? text.length - i : -1
        }
        if (i + 1 >= text.length) return final ? 0 : -1
        if (text.length - i < 4 && '<!--'.startsWith(text.slice(i)) && !final) return -1
        const limit = Math.min(text.length, i + TAG_MAX)
        let j = i + 1
        for (; j < limit; j++) {
            const c = text.charCodeAt(j)
            if (c === 62 /* > */) break
            if (c === 10 || c === 60) return 0
        }
        if (j >= limit) {
            if (limit === text.length && j - i < TAG_MAX && !final) return -1
            return 0
        }
        const raw = text.slice(i, j + 1)
        // Only something tag-like ("<a", "</a", "<!x") is markup; "< 3>" is text.
        const first = raw.charCodeAt(1)
        const tagLike = (first >= 65 && first <= 90) || (first >= 97 && first <= 122) || first === 47 || first === 33
        if (!tagLike) return 0
        if (s.detailsDepth > 0) {
            if (DETAILS_OPEN.test(raw)) s.detailsDepth++
            else if (DETAILS_CLOSE.test(raw)) s.detailsDepth--
        } else if (DETAILS_OPEN.test(raw) && PM_THINKING.test(raw)) {
            s.detailsDepth = 1
        } else if (THINK_OPEN.test(raw)) {
            s.thinkDepth++
        } else if (THINK_CLOSE.test(raw)) {
            if (s.thinkDepth > 0) s.thinkDepth--
        }
        return raw.length
    }
}

/** One-shot count of a complete text (answer and thinking). */
export function countReply(text: unknown): ReplyCounts {
    return new ReplyCounter().finish(typeof text === 'string' ? text : '')
}

export type ReplyPhase = 'waiting' | 'thinking' | 'responding'

/**
 * Phase from what the text did since the last look: the answer grew ->
 * responding; only thinking grew (or a thinking block is open and nothing
 * else came) -> thinking; nothing new -> keep the current phase.
 */
export function phaseFromCounts(prev: ReplyCounts | undefined, next: ReplyCounts, current: ReplyPhase): ReplyPhase {
    const before = prev ?? { bodyChars: 0, thinkingChars: 0 }
    if (next.bodyChars > before.bodyChars) return 'responding'
    if (next.thinkingChars > before.thinkingChars) return 'thinking'
    if (current === 'waiting' && next.thinkingOpen) return 'thinking'
    // Tail rewritten shorter (e.g. a provider re-sent it): trust the totals.
    if (next.bodyChars < before.bodyChars || next.thinkingChars < before.thinkingChars) {
        return next.bodyChars > 0 ? 'responding' : next.thinkingChars > 0 ? 'thinking' : current
    }
    return current
}
