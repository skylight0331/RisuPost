import { yieldTask } from '../../gui/yieldTask'
import type { Chat } from '../../storage/databaseTypes'
import { cleanMemory, sourceOf, type MemoryCard, type Source } from './memoryBook'
import { scanMaskedSources, storyTurn } from './memoryStory'
import { localSuggestions } from './memorySuggestions'
import type { ReviewBatch } from './memoryReview'

type Lines = ReviewBatch['lines']
export type EventTurn = { at: number, id: string }
export type Coverage = { total: number, linked: number, queued: number, gaps: EventTurn[], available: EventTurn[] }
export const eventLimit = 5

/** On-demand audit of replies that have no supporting note. Store only
 * coordinates. This is coverage of citations, not a claim that every reply
 * is important. Do not create placeholders in the notebook or change the
 * forward review cursor. */
export async function eventCoverage(chat: Chat, alive: () => boolean): Promise<Coverage | null> {
    const book = chat.postMemory, messages = chat.message, n = messages.length
    const valid = () => alive() && !chat.isStreaming && book === chat.postMemory && chat.message === messages && messages.length === n
    if (!valid()) return null
    let until = performance.now() + 6
    const task = scanMaskedSources(book)
    let step = task.next()
    while (!step.done) {
        if (performance.now() >= until) {
            await yieldTask()
            if (!valid()) return null
            until = performance.now() + 6
        }
        step = task.next()
    }
    const hidden = step.value
    const saved = new Map<string, Set<string>>(), pending = new Map<string, Set<string>>()
    for (const [cards, refs] of [[book?.cards, saved], [book?.pending, pending]] as const) {
        if (!Array.isArray(cards)) continue
        for (let i = 0; i < cards.length; i++) {
            if (!(i % 64) && performance.now() >= until) {
                await yieldTask()
                if (!valid()) return null
                until = performance.now() + 6
            }
            const c = cards[i]
            if (!Array.isArray(c?.sources)) continue
            for (const s of c.sources) {
                if (!s?.id || !s.hash) continue
                if (!refs.has(s.id)) refs.set(s.id, new Set())
                refs.get(s.id)!.add(s.hash)
            }
        }
    }
    const seen = new Set<string>(), ambiguous = new Set<string>()
    let start = n
    while (start > 0 && messages[start-1]?.disabled !== 'allBefore') {
        if (!(start % 128) && performance.now() >= until) {
            await yieldTask()
            if (!valid()) return null
            until = performance.now() + 6
        }
        const id = messages[--start]?.chatId
        if (!id) continue
        if (seen.has(id)) ambiguous.add(id)
        else seen.add(id)
    }
    const available: EventTurn[] = []
    let total = 0, linked = 0, queued = 0, first = -1, last = -1
    for (let at = start; at < n; at++) {
        if (!(at % 32) && performance.now() >= until) {
            await yieldTask()
            if (!valid()) return null
            until = performance.now() + 6
        }
        const m = messages[at]
        if (m?.role !== 'char' || !storyTurn(messages, at) || hidden.has(m.chatId) || ambiguous.has(m.chatId)) continue
        const id = m.chatId
        total++
        if (saved.get(id)?.has(sourceOf(m).hash)) {
            if (first < 0) first = at
            last = at
            linked++
        } else if (pending.get(id)?.has(sourceOf(m).hash)) queued++
        else available.push({ at, id })
    }
    return valid() ? { total, linked, queued, gaps: available.filter(row => row.at > first && row.at < last), available } : null
}

/** A separate packet per selected reply, never a later turn, the current
 * world state or the entire chat. The UI shows the actual text up front. */
export function eventLine(chat: Chat, turn: EventTurn): Lines[number] | null {
    const m = chat.message[turn.at]
    if (m?.role !== 'char' || m.chatId !== turn.id || !storyTurn(chat.message, turn.at)) return null
    const clean = cleanMemory(m.data)
    if (!clean) return null
    const end = clean.length > 8000 && /[\uD800-\uDBFF]/u.test(clean[7999]) ? 7999 : 8000
    return { at: turn.at, role: m.role, text: clean.slice(0, end), source: sourceOf(m),
        ...(clean.length > end ? { continues: true } : {}) }
}

export function pastEvents(notes: MemoryCard[], source: Source): MemoryCard[] {
    return notes.filter(c => c.sources.length && c.sources.every(s => s.id === source.id && s.hash === source.hash))
        .map(c => {
            const { series: _series, phase, ...note } = c
            return { ...note, kind: 'event', pastEvent: true, state: 'related',
                ...(phase === 'uncertain' ? { phase } : {}) }
        })
}

export function eventPassages(lines: Lines, uuid: () => string) {
    // Use a complete cited sentence even when no predefined keyword fired.
    // The draft still requires review. Do not promote the reply into a rule.
    return lines.slice(0, eventLimit).flatMap(line => {
        if (!line.source) return []
        const notes = localSuggestions([line], [line.source.id], uuid, 1)
        return pastEvents(notes, line.source)
    })
}
