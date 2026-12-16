import { yieldTask } from '../../gui/yieldTask'
import type { Chat, Message } from '../../storage/databaseTypes'
import { cleanMemory, memoryTimeline, sourcesCurrent, sourceOf, type MemoryBook, type MemoryCard, type locateSources } from './memoryBook'
import { maskedSources, storyTurn, visibleNote } from './memoryStory'
import { highlight, sceneBoundary, storyDate, type Highlight } from './sceneSignals'

export type Beat = Highlight & { at: number, id: string, text: string, starred: boolean, hash: string }
export type Scene = { from: number, through: number, turns: number, beats: Beat[], notes: MemoryCard[],
    time?: string, place?: string, chapter?: string }
export type Chapter = { scenes: Scene[], title?: string }
export type Outline = { chapters: Chapter[], latest?: Scene, turns: number, count: number }

type Signals = { data: string, boundary: boolean, time?: string, best?: Highlight }
// Only offsets and immutable string references are cached. An in-place swipe
// invalidates them. Never cache the user's viewpoint or the active branch.
const detected = new WeakMap<Message, Signals>()
export function signals(m: Message) {
    const prior = detected.get(m)
    if (prior && m.data === prior.data) return prior
    const text = m.data.length <= 64_000 ? cleanMemory(m.data) : ''
    const next = { data: m.data, boundary: sceneBoundary(text), time: text.slice(0, 300).match(storyDate)?.[0], best: highlight(text) }
    detected.set(m, next)
    return next
}

export function beatCurrent(chat: Chat, beat: Beat) {
    if (!storyTurn(chat.message, beat.at) || chat.isStreaming) return false
    const row = chat.message[beat.at]
    if (row.chatId !== beat.id || sourceOf(row).hash !== beat.hash || maskedSources(chat.postMemory).has(beat.id) ||
        cleanMemory(row.data).slice(beat.start, beat.end) !== beat.text) return false
    for (let i = chat.message.length - 1; i >= 0; i--) {
        const other = chat.message[i]
        if (other.disabled === 'allBefore') return i < beat.at
        if (i !== beat.at && other.chatId === beat.id) return false
    }
    return true
}

type Candidate = Highlight & { at: number, id: string, starred: boolean }
function materialize(list: Candidate[], messages: Message[]) {
    // The final usable line keeps the end of the scene in view. Other
    // places go to diverse turning points and explicit bookmarks.
    const selected: Beat[] = []
    const seen = new Set<string>()
    const add = (c: Candidate) => {
        const row = messages[c.at]
        if (!row || row.chatId !== c.id || detected.get(row)?.data !== row.data) return
        const text = cleanMemory(row.data).slice(c.start, c.end)
        if (!text || seen.has(text)) return
        seen.add(text)
        selected.push({ ...c, text, hash: sourceOf(row).hash })
    }
    if (list.length) add(list.at(-1))
    list.sort((a,b) => b.weight - a.weight || b.at - a.at)
    for (const c of list) {
        if (selected.length >= 3) break
        if (!c.starred && selected.some(s => s.kind === c.kind)) continue
        add(c)
    }
    return selected.sort((a,b) => a.at - b.at)
}

/** Extractive outline, computed from *this* branch. No background payments,
 * saved copies of the conversation, or guesses about the in-world calendar.
 * The overview only parses the tail. Opening the chronology builds all pages. */
export async function outline(chat: Chat, book: MemoryBook, found: ReturnType<typeof locateSources>,
    alive: () => boolean, tail = false): Promise<Outline | undefined> {
    const messages = chat.message, length = messages.length, rawBook = chat.postMemory
    const current = () => alive() && chat.message === messages && messages.length === length &&
        rawBook === chat.postMemory && !chat.isStreaming
    if (!current()) return
    const blocked = maskedSources(rawBook)
    const stars = new Set(chat.bookmarks ?? [])
    const seen = new Set<string>()
    const start = tail ? Math.max(0, length - 64) : 0
    let floor = length, until = performance.now() + 6
    while (floor && messages[floor - 1]?.disabled !== 'allBefore') {
        if (!(floor % 64) && performance.now() >= until) {
            await yieldTask()
            if (!current()) return
            until = performance.now() + 6
        }
        const row = messages[--floor]
        if (!row?.chatId) continue
        if (seen.has(row.chatId)) blocked.add(row.chatId)
        // The overview only needs to disqualify ids in the visible tail.
        // A 50k-message chat should not allocate another 50k-entry set.
        if (floor >= start) seen.add(row.chatId)
    }
    const timeline = memoryTimeline(book.cards)
    const linked = new Map<number, MemoryCard[]>()
    floor = Math.max(start, floor)
    let step = 0
    for (const c of timeline.current.values()) {
        if (++step % 64 === 0 && performance.now() >= until) {
            await yieldTask()
            if (!current()) return
            until = performance.now() + 6
        }
        if (!c.sources.length || !visibleNote(c, book, blocked) || !sourcesCurrent(c, found)) continue
        const at = Math.max(...c.sources.map(s => found.get(s.id).at))
        if (at < floor) continue
        if (!linked.has(at)) linked.set(at, [])
        linked.get(at).push(c)
    }
    const chapters: Chapter[] = []
    let scene: Scene | undefined, candidates: Candidate[] = [], count = 0, turns = 0
    function finish() {
        if (!scene) return
        scene.beats = materialize(candidates, messages)
        candidates = []
        let group = chapters.at(-1)
        if (!group || group.scenes.length >= 6 || scene.chapter && scene.chapter !== group.title) {
            group = { title: scene.chapter, scenes: [] }
            chapters.push(group)
        }
        group.scenes.push(scene)
        count++
        scene = undefined
    }
    for (let at = floor; at < length; at++) {
        if (!(at % 8) && performance.now() >= until) {
            await yieldTask()
            if (!current()) return
            until = performance.now() + 6
        }
        const m = messages[at]
        if (!storyTurn(messages, at) || blocked.has(m.chatId)) continue
        const cards = linked.get(at) ?? []
        const signal = signals(m)
        const chapter = cards.find(c => c.chapter)?.chapter
        const place = cards.find(c => c.place)?.place
        if (scene && (scene.turns >= 16 || signal.boundary || (chapter && chapter !== scene.chapter) ||
            (place && scene.place && place !== scene.place))) finish()
        scene ??= { from: at, through: at, turns: 0, beats: [], notes: [] }
        scene.through = at
        scene.turns++
        turns++
        scene.chapter ??= chapter
        scene.place ??= place
        scene.time = cards.find(c => c.storyTime)?.storyTime || signal.time || scene.time
        for (const c of cards) scene.notes.push(c)
        const cut = signal.best
        if (!cut || timeline.retired.has(m.chatId)) continue
        const starred = stars.has(m.chatId)
        if (m.role === 'char' || starred || cut.weight > 1) {
            candidates.push({ ...cut, at, id: m.chatId, starred, weight: cut.weight + (starred ? 10 : 0) })
        }
    }
    finish()
    if (current()) return { chapters, latest: chapters.at(-1)?.scenes.at(-1), turns, count }
}
