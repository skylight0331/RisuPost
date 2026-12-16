import type { Chat } from '../../storage/databaseTypes'
import { yieldTask } from '../../gui/yieldTask'
import { hash64 } from '../../storage/chatFingerprint'
import { cleanMemory, sourceOf, type MemoryCard } from './memoryBook'
import { eventCoverage } from './memoryEvents'
import { reviewCurrent } from './memoryReview'
import { enqueueSuggestions, pendingLimit } from './memorySuggestions'
import { storyTurn } from './memoryStory'
import { beatCard } from './storyChapter'
import { signals, type Beat } from './storyOutline'

type Pick = { at: number, id: string, key: string, score: number, starred: boolean }
export type Sweep = { passages: Beat[], checked: number, unlinked: number, skipped: number }
const keyOf = (text: string) => hash64(text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ''))
const now = () => performance.now()

/** A first pass over an imported chat. Sample different periods, downweight
 * repeated boilerplate, and bound working text to the finalists. The scan
 * never enters the paid extraction path or changes the forward cursor. */
export async function sweepArchive(chat: Chat, count: number, alive: () => boolean,
    progress: (done: number, total: number) => void = () => {}): Promise<Sweep | undefined> {
    if (!Number.isInteger(count) || count < 1 || count > 24) return
    const messages = chat.message, book = chat.postMemory, n = messages.length
    const valid = () => alive() && !chat.isStreaming && chat.postMemory === book && chat.message === messages && messages.length === n
    const coverage = await eventCoverage(chat, valid)
    if (!coverage || !valid()) return
    const list = coverage.available
    const size = Math.min(count, list.length, Math.max(0, pendingLimit - (book?.pending?.length ?? 0)))
    const buckets = Array.from({ length:size }, () => [] as Pick[])
    const stars = new Set(chat.bookmarks ?? [])
    const frequencies = new Map<string, number>()
    let until = now() + 5, skipped = 0
    for (const notes of [book?.pending, book?.cards]) {
        if (!Array.isArray(notes)) continue
        for (let i = 0; i < notes.length; i++) {
            if (i % 32 === 0 && now() >= until) {
                await yieldTask()
                if (!valid()) return
                until = now() + 5
            }
            const text = notes[i]?.text
            if (typeof text === 'string' && text.length <= 1600) frequencies.set(keyOf(text), Infinity)
        }
    }
    for (let i = 0; size && i < list.length; i++) {
        if (i % 4 === 0 && now() >= until) {
            progress(i, list.length)
            await yieldTask()
            if (!valid()) return
            until = now() + 5
        }
        const { at, id } = list[i]
        const m = messages[at]
        if (!m || m.chatId !== id || !storyTurn(messages, at)) return
        if (m.data.length > 64000) { skipped++; continue }
        const best = signals(m).best
        const starred = stars.has(id)
        if (!best || !starred && best.kind === 'phrase') continue
        const key = keyOf(cleanMemory(m.data).slice(best.start, best.end))
        const f = frequencies.get(key) ?? 0
        if (f === Infinity) continue
        frequencies.set(key, f + 1)
        const group = buckets[Math.floor(i / list.length * size)]
        const prior = group.find(item => item.key === key)
        if (prior && (!starred || prior.starred)) continue
        if (prior) group.splice(group.indexOf(prior), 1)
        const score = best.weight + (starred ? 10 : 0)
        group.push({ id, at, key, score, starred })
        group.sort((a,b) => b.score - a.score || b.at - a.at)
        if (group.length > 8) group.length = 8
    }
    const selected = new Map<string, Pick>()
    const order = (a: Pick,b: Pick) => b.score - a.score || b.at - a.at
    for (const group of buckets) {
        for (const p of group) p.score -= Math.log2(frequencies.get(p.key)) * 2.5
        const pick = group.sort(order).find(p => !selected.has(p.key) && (p.score > 0 || p.starred))
        if (pick) selected.set(pick.key, pick)
    }
    for (const p of buckets.flat().sort(order)) {
        if (selected.size >= size) break
        if (!selected.has(p.key) && (p.score > 0 || p.starred)) selected.set(p.key, p)
    }
    const passages: Beat[] = []
    for (const p of [...selected.values()].sort((a,b) => a.at - b.at)) {
        const m = messages[p.at]
        if (m?.chatId !== p.id) return
        const b = signals(m).best
        if (!b) return
        const text = cleanMemory(m.data).slice(b.start,b.end)
        if (keyOf(text) !== p.key) return
        passages.push({ ...b, id:p.id, at:p.at, hash:sourceOf(m).hash, text, starred:p.starred })
    }
    if (valid()) return { passages, checked:coverage.total, unlinked:list.length, skipped }
}

export function queueSweep(chat: Chat, passages: Beat[], uuid: () => string) {
    if (chat.isStreaming || !passages.length || passages.length > 24 ||
        passages.length > pendingLimit - (chat.postMemory?.pending?.length ?? 0)) return
    const lines = passages.map(b => ({ at:b.at, role:'char' as const, text:b.text, offset:b.start, source:{id:b.id,hash:b.hash} }))
    if (!reviewCurrent(chat, lines)) return
    const notes: MemoryCard[] = []
    for (const beat of passages) {
        if (cleanMemory(chat.message[beat.at].data).slice(beat.start,beat.end) !== beat.text) return
        notes.push(beatCard(beat, uuid))
    }
    return enqueueSuggestions(chat, notes)
}
