import type { Chat } from '../../storage/databaseTypes'
import type { MemoryCard } from './memoryBook'
import { cleanMemory, normalizeCard, sourceOf } from './memoryBook'
import { extractionPrompt, verifiedSuggestions, uncertainAccount } from './memorySuggestions'
import { reviewCurrent, type ReviewBatch } from './memoryReview'
import { type Beat, type Chapter } from './storyOutline'
import { sceneDetails, toMemoryKind } from './sceneSignals'
import { storyLabel } from './memoryStory'

type Lines = ReviewBatch['lines']

function uniqueText(text: string) {
    return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()
}

/** Never send a deselected passage. Repeated boilerplate consumes a single
 * place, even if several consecutive scenes end with the same sentence. */
export function selectedChapter(chapter: Chapter, omitted: number[] = []): Chapter {
    const skip = new Set(omitted)
    const seen = new Set<string>()
    const scenes = chapter.scenes.map(scene => ({ ...scene, beats: scene.beats.filter(b => {
        if (skip.has(b.at)) return false
        const key = uniqueText(b.text)
        if (seen.has(key)) return false
        seen.add(key)
        return true
    }) }))
    return { ...chapter, scenes }
}

/** Form a chapter from actual highlights instead of leaking intervening lines
 * into a paid request. Recheck the full input before AND after the request. */
export function chapterInput(chat: Chat, chapter: Chapter): Lines {
    const lines: Lines = []
    for (const scene of chapter.scenes) for (const beat of scene.beats) {
        const row = chat.message[beat.at]
        if (!row || row.chatId !== beat.id || sourceOf(row).hash !== beat.hash ||
            cleanMemory(row.data).slice(beat.start, beat.end) !== beat.text) return []
        lines.push({ at: beat.at, role: row.role, text: beat.text, offset: beat.start, source: sourceOf(row) })
    }
    return !chat.isStreaming && lines.length <= 18 && reviewCurrent(chat, lines) ? lines : []
}

function historical(id: string, lines: Lines, title: string): MemoryCard {
    return { id, kind: 'event', title, pastEvent: true, text: lines.map(line => line.text).join('\n'),
        state: 'related', updated: Date.now(), keywords: [], sources: lines.map(line => ({
            ...line.source, span: [line.offset, line.offset + line.text.length],
        })) }
}

export function beatCard(beat: Beat, uuid: () => string, past = true): MemoryCard {
    const c = historical(uuid(), [{ at: beat.at, role: 'char', offset: beat.start, text: beat.text,
        source: { id: beat.id, hash: beat.hash } }], '')
    Object.assign(c, sceneDetails(beat.text))
    if (uncertainAccount(beat.text)) c.phase = 'uncertain'
    if (!past) {
        delete c.pastEvent
        c.kind = toMemoryKind(beat.kind)
    }
    return c
}

export function digestDraft(chat: Chat, chapter: Chapter, name: string, uuid: () => string) {
    const lines = chapterInput(chat, chapter)
    const label = storyLabel(name, 100)
    if (!lines.length || !label) return
    // Preserve whole sentences from distinct scenes and include both ends.
    const picks = chapter.scenes.map(scene => scene.beats.slice().sort((a,b) => b.weight - a.weight)[0]).filter(Boolean)
    const order = [...picks]
    if (order.length > 2) order.splice(1, 0, order.pop())
    const chosen = new Set<number>()
    let length = 0
    for (const p of order) {
        if (length + p.text.length + 1 > 1500) continue
        chosen.add(p.at)
        length += p.text.length + 1
    }
    const parts = lines.filter(l => chosen.has(l.at))
    if (!parts.length) return
    return normalizeCard({ ...historical(uuid(), parts, label), chapter: label })
}

export function digestPrompt(lines: Lines, ko: boolean) {
    const prompt = extractionPrompt(lines, ko)
    prompt[0].content += '\nFor this request return at most ONE historical event note, as a chronological recap of only the quoted moments. ' +
        'Use kind event. Keep separate people and clauses distinct. Preserve important relationship changes, named participants and unfinished threads. ' +
        'Never infer missing events or a cause merely from order. Include up to eight exact quotations, one for every claim. Use [] when unsupported.'
    return prompt
}

export function checkedDigest(chat: Chat, lines: Lines, name: string, value: unknown, uuid: () => string) {
    if (chat.isStreaming || !reviewCurrent(chat, lines)) return
    const label = storyLabel(name, 100)
    if (!Array.isArray(value) || value.length !== 1) return
    const { notes } = verifiedSuggestions(value, lines, uuid)
    const card = notes[0]
    if (!label || !card) return
    return normalizeCard({ ...card, kind: 'event', pastEvent: true, chapter: label,
        phase: card.phase === 'uncertain' ? card.phase : undefined })
}
