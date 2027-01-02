import type { Chat, Message } from '../storage/databaseTypes'
import { hash64 } from '../storage/chatFingerprint'
import { coverArt } from './artBlocks'
import { hiddenTurns } from '../postTools/hiddenTurns'
import { readableCopy, safeText, scriptRows } from './narrative'
export { safeText } from './narrative'
import { sceneWords, sourceOf } from '../postTools/sceneSources'

export interface Span {
    start: number
    end: number
}
export interface Paragraph extends Span {
    text: string
    guarded: boolean
    speaker?: string
    script?: boolean
    scriptIndex?: number
    category?: string
    image?: string
    background?: string
}
export interface SourceKey {
    id: string
    version: string
    swipe: number
}
export interface Anchor extends SourceKey {
    paragraph: number
    offset: number
    line: string
}
export interface Passage extends Paragraph, Anchor {
    at: number
    role: Message['role']
    speaker: string
}
export interface ReadMark {
    cursor?: Anchor
    partial?: Anchor
    through?: SourceKey & { chain: string; earlier?: [number, string][] }
    updated?: number
    visited?: number
    bookmarks?: { spot: Anchor; name: string }[]
}

export const swipe = (m: Message) => (Number.isSafeInteger(m.swipeId) ? m.swipeId : -1)
export function sourceKey(m: Message): SourceKey {
    return { id: m.chatId, version: sourceOf(m).hash, swipe: swipe(m) }
}
export function sameSource(source: SourceKey | undefined, message: Message | undefined) {
    return (
        !!source &&
        !!message &&
        source.id === message.chatId &&
        source.swipe === swipe(message) &&
        source.version === sourceOf(message).hash
    )
}

// Rechecking a read marker should not run the filter over a whole novel.
// Cache the verdict, never a second copy of the visible story.
const readable = new WeakMap<Message, { data: string; ok: boolean }>()
export function hasProse(m: Message) {
    const old = readable.get(m)
    if (old?.data === m.data) return old.ok
    const ok = !!safeText(m.data).trim()
    readable.set(m, { data: m.data, ok })
    return ok
}

// The art planner deliberately caps excerpts. Editing and reading never use
// that cap; a selection can be thousands of words into a single message.
export function paragraphs(raw: string): Paragraph[] {
    if (!raw?.trim()) return []
    const rows = scriptRows(raw)
    if (rows) return rows
    const safe = safeText(raw)
    const result: Paragraph[] = []
    const split =
        /(?:\r\n|\r|\n)(?:[ \t]*(?:\r\n|\r|\n))+|(?:\r\n|\r|\n)(?=[ \t]*(?:[-+*]\s|\d+[.)]\s|[>"“「『]))|<\/p\s*>|<br\s*\/?>/gi
    const soft = /(?:\r\n|\r|\n)|<\/p\s*>|<br\s*\/?>/gi
    // Projection controls often contain line breaks and nested paragraphs.
    // Only the prose around an illustration defines a paragraph boundary.
    const separated = coverArt(raw)
    const boundaries = /\n[ \t]*\r?\n/.test(separated) ? split : soft
    let from = 0
    function add(to: number) {
        let start = from,
            end = to
        while (start < end && /\s/.test(raw[start])) start++
        while (end > start && /\s/.test(raw[end - 1])) end--
        const part = raw.slice(start, end)
        const text = readableCopy(part, safe.slice(start, end)).trim()
        if (!text) return
        const guarded = part !== safe.slice(start, end) || /(^|\n)\s*(?:\||\$\$|\x60{3}|~{3})|\{\{|\}\}/.test(part)
        result.push({ start, end, text: guarded ? text.replace(/[ \t]+/g, ' ') : text, guarded })
    }
    for (const m of separated.matchAll(boundaries)) {
        add(m.index)
        from = m.index + m[0].length
    }
    add(raw.length)
    return result
}

export function visibleTurns(chat: Chat, end = Infinity) {
    const hidden = hiddenTurns(chat)
    const turns: number[] = []
    let floor = 0
    for (let i = chat.message.length - 1; i >= 0; i--)
        if (chat.message[i]?.disabled === 'allBefore') {
            floor = i + 1
            break
        }
    const seen = new Map<string, number>()
    for (let i = floor; i < chat.message.length; i++) {
        const id = chat.message[i]?.chatId
        if (id) seen.set(id, (seen.get(id) ?? 0) + 1)
    }
    for (let at = floor; at < chat.message.length && at <= end; at++) {
        const m = chat.message[at]
        if (
            !m?.chatId ||
            seen.get(m.chatId) !== 1 ||
            hidden.has(m.chatId) ||
            m.isComment ||
            m.disabled ||
            !['user', 'char'].includes(m.role) ||
            typeof m.data !== 'string' ||
            !m.data.trim() ||
            (chat.isStreaming && at === chat.message.length - 1)
        )
            continue
        // A turn containing only private reasoning, directives or an image has
        // no readable position. It cannot block the next visible paragraph.
        if (!hasProse(m)) continue
        turns.push(at)
    }
    return turns
}

export function storyLines(
    chat: Chat,
    names: { user: string; char: string; members?: ReadonlyMap<string, string> },
    end = Infinity
): Passage[] {
    return linesForTurns(chat, names, visibleTurns(chat, end))
}

// Callers must select indices from visibleTurns, including postTools restrictions.
export function linesForTurns(chat: Chat, names: Parameters<typeof storyLines>[1], turns: number[]): Passage[] {
    const output: Passage[] = []
    for (const at of turns) {
        const message = chat.message[at],
            source = sourceKey(message)
        const speaker = message.name || names.members?.get(message.saying) || names[message.role]
        const list = paragraphs(message.data)
        list.forEach((p, i) =>
            output.push({
                ...p,
                ...source,
                speaker: p.script ? (p.speaker ?? '') : p.speaker || speaker,
                at,
                role: message.role,
                paragraph: i + 1,
                offset: 0,
                line: hash64(p.text)
            })
        )
    }
    return output
}

export const anchor = (p: Passage, offset = 0): Anchor => ({
    id: p.id,
    version: p.version,
    swipe: p.swipe,
    line: p.line,
    paragraph: p.paragraph,
    offset: Math.min(Math.max(0, offset), p.text.length)
})
export function locate(lines: Passage[], spot?: Anchor) {
    if (!spot) return -1
    const same = (p: Passage) => p.id === spot.id && p.swipe === spot.swipe && p.line === spot.line
    const exact = lines.findIndex((p) => same(p) && p.version === spot.version && p.paragraph === spot.paragraph)
    if (exact !== -1) return exact
    // A change elsewhere in the answer is safe only if the surviving text is unique.
    const first = lines.findIndex(same)
    return first >= 0 && lines.findLastIndex(same) === first ? first : -1
}

// Store a few earlier boundaries, not the prose. A replaced swipe near
// the end of a long chat should not invalidate years of earlier reading.
// Hash each prefix only once per page, including pages with many short turns.
const cachedChains = new WeakMap<Message, { from: string; swipe: number; id: string; version: string; chain: string }>()
function proof(chat: Chat, turns: number[]) {
    const chains: string[] = []
    function digest(pos: number) {
        while (chains.length <= pos) {
            const from = chains.at(-1) ?? ''
            const m = chat.message[turns[chains.length]]
            const key = sourceKey(m)
            const known = cachedChains.get(m)
            if (
                known?.from === from &&
                known.id === key.id &&
                known.swipe === key.swipe &&
                known.version === key.version
            ) {
                chains.push(known.chain)
                continue
            }
            const chain = hash64(JSON.stringify([from, key.id, key.swipe, key.version]))
            cachedChains.set(m, { from, ...key, chain })
            chains.push(chain)
        }
        return chains[pos]
    }
    function verified(mark: ReadMark) {
        const past = mark?.through
        if (!past) return -1
        const pos = turns.findIndex((at) => chat.message[at].chatId === past.id)
        if (pos >= 0 && sameSource(past, chat.message[turns[pos]]) && digest(pos) === past.chain) return pos
        if (!Array.isArray(past.earlier)) return -1
        for (const pair of past.earlier.slice(-48).reverse()) {
            if (!Array.isArray(pair)) continue
            const [i, chain] = pair
            if (Number.isSafeInteger(i) && i >= 0 && i < turns.length && (pos < 0 || i < pos) && digest(i) === chain)
                return i
        }
        return -1
    }
    function through(pos: number): ReadMark['through'] {
        if (pos < 0 || pos >= turns.length) return
        const chain = digest(pos)
        // Keep the last 24 in full, plus up to 24 spaced-out checkpoints.
        const earlier: [number, string][] = []
        const stride = Math.max(1, Math.ceil((pos - 24) / 24))
        for (let i = 0; i < pos - 24; i += stride) earlier.push([i, chains[i]])
        for (let i = Math.max(0, pos - 24); i < pos; i++) earlier.push([i, chains[i]])
        return { ...sourceKey(chat.message[turns[pos]]), chain, earlier }
    }
    return { verified, through }
}

export function markThrough(chat: Chat, at: number): ReadMark['through'] {
    const turns = visibleTurns(chat, at)
    return proof(chat, turns).through(turns.indexOf(at))
}
export function readEnd(chat: Chat, mark: ReadMark) {
    if (!mark?.through) return -1
    const turns = visibleTurns(chat)
    return turns[proof(chat, turns).verified(mark)] ?? -1
}

export function markProgress(
    chat: Chat,
    prior: ReadMark,
    p: Passage,
    offset: number,
    complete: boolean,
    now = Date.now()
): ReadMark {
    if (!sameSource(p, chat.message[p.at])) return prior
    let through = prior.through
    if (complete) {
        const turns = visibleTurns(chat)
        const ledger = proof(chat, turns)
        const next = ledger.verified(prior) + 1
        // Jumping to the last page never confers permission for skipped turns.
        if (p.at === turns[next]) through = ledger.through(next)
    }
    return {
        ...prior,
        through,
        partial: through !== prior.through ? undefined : prior.partial,
        cursor: anchor(p, offset),
        updated: now,
        visited: now
    }
}

export type ReadSlice = { p: Passage; start: number; end: number; last: boolean }

// The navigation cursor can jump anywhere. Keep a separate high-water mark
// for *contiguous* text, including page fragments of an exceptionally long turn.
// Reader and VN can pass this mark between devices without storing any prose.
export function readSlices(
    chat: Chat,
    prior: ReadMark,
    slices: ReadSlice[],
    now = Date.now(),
    finished?: Passage[]
): ReadMark {
    if (!slices.length) return prior
    const turns = visibleTurns(chat)
    const ledger = proof(chat, turns)
    let next = ledger.verified(prior) + 1
    let mark = prior
    for (const { p, start, end: to, last } of slices) {
        if (
            next < 0 ||
            p.at !== turns[next] ||
            !sameSource(p, chat.message[p.at]) ||
            start < 0 ||
            start >= to ||
            to > p.text.length
        )
            continue
        const seen = mark.partial
        const match = seen && seen.id === p.id && seen.version === p.version && seen.swipe === p.swipe
        const paragraph = match ? seen.paragraph : 1
        const offset = match ? seen.offset : 0
        if (paragraph !== p.paragraph || start > offset || to <= offset || (offset > 0 && seen.line !== p.line))
            continue
        const full = to === p.text.length
        const done = full && last
        const spot = anchor(p, to)
        if (done) {
            const through = ledger.through(next)
            if (!through) break
            finished?.push(p)
            next++
            mark = { ...mark, through, partial: undefined, cursor: spot, updated: now, visited: now }
        } else {
            mark = {
                ...mark,
                partial: full ? { ...spot, paragraph: paragraph + 1, offset: 0 } : spot,
                cursor: spot,
                updated: now,
                visited: now
            }
        }
    }
    return mark
}

export function matchingParagraphs(parts: Paragraph[], rendered: string) {
    const norm = (s: string) => sceneWords(s).replace(/^(?:>+|\d+[.)]|[-+*#]+)\s+/, '')
    const needle = norm(rendered)
    if (!needle) return []
    return parts.flatMap((p, i) => (norm(p.text) === needle ? [i] : []))
}
