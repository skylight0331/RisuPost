import type { Chat, Message } from '../storage/databaseTypes'
import { hash64 } from '../storage/chatFingerprint'
import { hiddenTurns } from '../postTools/hiddenTurns'
import { sceneWords, sourceOf } from '../postTools/sceneSources'

export interface Span {
    start: number
    end: number
}
export interface Paragraph extends Span {
    text: string
    guarded: boolean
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
export interface StoryImageRef {
    key: string
    kind: 'inlay' | 'url'
    id?: string
    url?: string
    scene?: string
    alt?: string
}
export interface StorySpoilerRef {
    id: string
    title: string
    text: string
}
export interface StoryTimeSkipSection {
    heading?: string
    items: string[]
}
export interface StoryTimeSkipRef {
    id: string
    eyebrow: string
    badge?: string
    title?: string
    sections: StoryTimeSkipSection[]
}
export interface Passage extends Paragraph, Anchor {
    images?: StoryImageRef[]
    spoilers?: StorySpoilerRef[]
    timeSkips?: StoryTimeSkipRef[]
    sourceParagraph?: number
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

// Mask with spaces, retaining UTF-16 offsets and all line breaks. No raw HTML,
// macros, private reasoning or code is interpreted in any of the story views.
const mask = (s: string) => s.replace(/[^\n\r]/g, ' ')
const privateTags = new Set([
    'think',
    'thinking',
    'thought',
    'thoughts',
    'analysis',
    'script',
    'style',
    'reasoning',
    'details',
    'hidden',
    'iframe',
    'template',
    'noscript',
    'object',
    'svg'
])
const voidTags = new Set([
    'br',
    'hr',
    'img',
    'input',
    'meta',
    'link',
    'source',
    'embed',
    'area',
    'base',
    'col',
    'param',
    'track',
    'wbr'
])
// Pair nested hidden elements and macros before reading paragraphs. A single
// non-greedy regex resumes in the middle of a nested thought or conditional.
// Incomplete blocks stay masked through the end (also while a reply streams).
function maskRegions(text: string, pattern: RegExp, token: (match: RegExpExecArray, stack: string[]) => void) {
    const result: string[] = []
    const stack: string[] = []
    let start = 0,
        pos = 0
    for (const match of text.matchAll(pattern)) {
        if (!stack.length) start = match.index
        token(match, stack)
        if (stack.length) continue
        const end = match.index + match[0].length
        result.push(text.slice(pos, start), mask(text.slice(start, end)))
        pos = end
    }
    result.push(text.slice(pos, stack.length ? start : text.length))
    if (stack.length) result.push(mask(text.slice(start)))
    return result.join('')
}
function maskMarkup(text: string) {
    if (!text.includes('<')) return text
    // Opening tags may contain a quoted ">" or a multiline attribute.
    const pattern = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-z][\w:.-]*)\b(?:[^<>"']|"[^"]*"|'[^']*')*(?:>|$)|<![^>]*>/gi
    return maskRegions(text, pattern, ([raw, end, tag], stack) => {
        if (!tag) return
        const name = tag.toLowerCase()
        if (end) {
            if (stack.at(-1) === name) stack.pop()
            return
        }
        if (voidTags.has(name) || /\/\s*>$/.test(raw)) return
        if (
            privateTags.has(name) ||
            stack.at(-1) === name ||
            /\shidden(?:\s|>|=)|aria-hidden\s*=\s*["']?true|display\s*:\s*none|visibility\s*:\s*hidden/i.test(raw)
        )
            stack.push(name)
    })
}
function maskMacros(text: string) {
    if (!text.includes('{{')) return text
    return maskRegions(text, /\{\{(?:([#/])([a-z_]+)\b)?|\}\}/gi, ([raw, mark, command], stack) => {
        if (raw === '}}') {
            if (stack.at(-1) === '{') stack.pop()
            return
        }
        const key = command?.toLowerCase()
        if (
            mark === '#' &&
            [
                'if',
                'when',
                'each',
                'unless',
                'pure',
                'func',
                'function',
                'for',
                'if_pure',
                'if_keep',
                'each_pure'
            ].includes(key)
        )
            stack.push(key)
        if (mark === '/' && stack.at(-1) === key) stack.pop()
        stack.push('{')
    })
}
export function safeText(raw: string) {
    const text = raw.replace(/(?:^|\n)[ \t]*(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]*\1[^\n]*|$)/g, mask)
    return maskMacros(maskMarkup(text))
        .replace(/!\[[^\]\n]*\]\([^\n]*?\)|data:\S+/gi, mask)
        .replace(/\[([^\]\n]+)\]\(([^)\n]*)\)/g, (m, label) => ' ' + label + ' '.repeat(m.length - label.length - 1))
}

// The art planner deliberately caps excerpts. Editing and reading never use
// that cap; a selection can be thousands of words into a single message.
export function paragraphs(raw: string): Paragraph[] {
    if (!raw?.trim()) return []
    const safe = safeText(raw)
    const result: Paragraph[] = []
    const split =
        /(?:\r\n|\r|\n)(?:[ \t]*(?:\r\n|\r|\n))+|(?:\r\n|\r|\n)(?=[ \t]*(?:[-+*]\s|\d+[.)]\s|[>"“「『]))|<\/p\s*>|<br\s*\/?>/gi
    const soft = /(?:\r\n|\r|\n)|<\/p\s*>|<br\s*\/?>/gi
    const boundaries = /\n[ \t]*\r?\n/.test(raw) ? split : soft
    let from = 0
    function add(to: number) {
        let start = from,
            end = to
        while (start < end && /\s/.test(raw[start])) start++
        while (end > start && /\s/.test(raw[end - 1])) end--
        const text = safe.slice(start, end).trim()
        if (!text) return
        const part = raw.slice(start, end)
        const guarded = part !== safe.slice(start, end) || /(^|\n)\s*(?:\||\$\$|\x60{3}|~{3})|\{\{|\}\}/.test(part)
        result.push({ start, end, text, guarded })
    }
    for (const m of raw.matchAll(boundaries)) {
        add(m.index)
        from = m.index + m[0].length
    }
    add(raw.length)
    return result
}

// Only the reader can opt in to a recognized time-skip card. Keep ordinary
// unclosed reasoning, hidden turns and streaming replies out of every view.
export function readerCard(raw: string) {
    const value = raw.replace(/^\s*<thoughts\b[^>]*>\s*(?:#@%#@%\s*)?/i, '')
    if (/^\s*(?:\[TIME_SKIP\s*=|@Time\s*Skip@)/i.test(value)) return value
    if (/^\s*<details\b[^>]*\b(?:data-ts2=["']card["']|class=["']ts2["'])[^>]*>[\s\S]*<\/details>\s*$/i.test(value)) return value
}

export function visibleTurns(chat: Chat, end = Infinity, reader = false) {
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
        if (/^[\s]*(?:<|\{\{|\x60{3}|~{3}|!\[|data:)/i.test(m.data) && !safeText(m.data).trim() && !(reader && readerCard(m.data))) continue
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
                speaker,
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
        if (paragraph !== p.paragraph || start > offset || to <= offset) continue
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
