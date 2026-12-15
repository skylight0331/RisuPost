import type { Chat, Message } from '../../storage/databaseTypes'
import { hash64 } from '../../storage/chatFingerprint'

export const memoryKinds = ['fact', 'person', 'relationship', 'scene', 'event', 'promise'] as const
export type MemoryKind = typeof memoryKinds[number]
export type MemoryState = 'related' | 'pinned' | 'archived'
export type Source = { id: string, hash: string }
export type MemoryCard = {
    id: string
    kind: MemoryKind
    title: string
    text: string
    keywords: string[]
    state: MemoryState
    sources: Source[]
    updated: number
    /** First card's id. Later entries in this series supersede it. */
    series?: string
}
export type MemoryBook = {
    cards: MemoryCard[]
    excluded?: string[]
    reviewed?: import('./memoryReview').ReviewCursor
    /** Optional tighter limit. Never raises a model's own limit. */
    budget?: number
}

export const kindName = (kind: MemoryKind, ko: boolean) => ({
    fact: ko ? '설정' : 'Fact',
    person: ko ? '인물' : 'Person',
    relationship: ko ? '관계' : 'Relationship',
    scene: ko ? '장소·시간' : 'Scene',
    event: ko ? '사건' : 'Event',
    promise: ko ? '약속·단서' : 'Thread',
})[kind]

export function cleanMemory(text: string) {
    return text.replace(/<(think|thinking|thoughts?|analysis|script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
        .replace(/<[^>\n]{1,256}>|\{\{[^{}\n]{0,512}\}\}|data:\S+/gi, ' ')
        .replace(/\s+/g, ' ').trim()
}

const sourceHashes = new WeakMap<Message, { role: string, data: string, hash: string }>()
export function sourceOf(msg: Message): Source {
    const { role, data, chatId } = msg
    const cached = sourceHashes.get(msg)
    // Swipes, hand edits and plugins can reuse the same object and id.
    if (cached && cached.role === role && cached.data === data) return { id: chatId, hash: cached.hash }
    const hash = hash64(role + '\n' + data)
    sourceHashes.set(msg, { role, data, hash })
    return { id: chatId, hash }
}

function complete<T>(task: Generator<void, T>): T {
    for (;;) {
        const step = task.next()
        if (step.done) return step.value
    }
}

/** Never trust a persisted position. Swipes keep chatId, so also check
 * the text at that id. A branch can remove the original turn entirely. */
export function locateSources(messages: Message[], cards: MemoryCard[], excluded: string[] = []) {
    return complete(scanSources(messages, cards, excluded))
}

export function* scanSources(messages: Message[], cards: Pick<MemoryCard, 'sources'>[], excluded: string[] = []) {
    const wanted = new Set<string>()
    for (let i = 0; i < cards.length; i++) {
        if (i && i % 128 === 0) yield
        for (const source of cards[i].sources ?? []) wanted.add(source.id)
    }
    const found = new Map<string, { at: number, hash: string }>()
    if (!wanted.size) return found
    const muted = new Set(excluded)
    const seen = new Set<string>()
    for (let i = messages.length - 1; i >= 0; i--) {
        if (i % 128 === 0) yield
        const m = messages[i]
        if (m.disabled === 'allBefore') break
        if (!m.chatId || !wanted.has(m.chatId)) continue
        if (seen.has(m.chatId)) { found.delete(m.chatId); continue }
        seen.add(m.chatId)
        if (m.disabled || m.isComment || muted.has(m.chatId)) continue
        found.set(m.chatId, { at: i, hash: sourceOf(m).hash })
    }
    return found
}

export function sourcesCurrent(card: MemoryCard, found: ReturnType<typeof locateSources>) {
    return card.sources.every(s => found.has(s.id) && found.get(s.id)!.hash === s.hash)
}

/** Shared limits for manual entries, agent proposals and imported chats. */
export function normalizeCard(value: unknown): MemoryCard | null {
    if (!value || typeof value !== 'object') return null
    const c = value as Partial<MemoryCard>
    if (typeof c.id !== 'string' || !c.id || c.id.length > 160 ||
        typeof c.text !== 'string' || !c.text.trim() || c.text.length > 1600 ||
        typeof c.title !== 'string' || c.title.length > 100 ||
        !memoryKinds.includes(c.kind!) || !['related', 'pinned', 'archived'].includes(c.state!) ||
        !Array.isArray(c.sources) || c.sources.length > 24 ||
        c.sources.some(s => !s || typeof s.id !== 'string' || !s.id || s.id.length > 256 || typeof s.hash !== 'string' || !/^[a-f0-9]{16}$/.test(s.hash)) ||
        !Array.isArray(c.keywords) || c.keywords.some(k => typeof k !== 'string')) return null
    const series = typeof c.series === 'string' && c.series.length <= 160 && c.series !== c.id ? c.series : ''
    return {
        ...(series ? { series } : {}),
        id: c.id, kind: c.kind!, title: c.title.trim(), text: c.text.trim(), state: c.state!,
        keywords: [...new Set(c.keywords.map(k => k.trim().slice(0, 64)).filter(Boolean))].slice(0, 16),
        sources: c.sources.map(s => ({ id: s.id, hash: s.hash })),
        updated: Number.isFinite(c.updated) ? c.updated : 0,
    }
}

export function readBook(value?: MemoryBook): MemoryBook {
    return complete(scanBook(value))
}

export function* scanBook(value?: MemoryBook): Generator<void, MemoryBook> {
    const cards: MemoryCard[] = []
    const ids = new Set<string>()
    if (Array.isArray(value?.cards)) for (let i = 0; i < value.cards.length; i++) {
        if (i && i % 64 === 0) yield
        const card = normalizeCard(value.cards[i])
        if (!card || ids.has(card.id)) continue
        ids.add(card.id)
        cards.push(card)
    }
    const excluded = Array.isArray(value?.excluded) ? value.excluded.filter(id => typeof id === 'string') : []
    const budget = Number.isInteger(value?.budget) && value.budget >= 64 ? value.budget : undefined
    const cursor = value?.reviewed
    const reviewed = cursor && typeof cursor.id === 'string' && typeof cursor.hash === 'string' &&
        Number.isSafeInteger(cursor.offset) && cursor.offset >= 0 ? { id: cursor.id, hash: cursor.hash, offset: cursor.offset } : undefined
    return { cards, excluded, ...(budget ? { budget } : {}), ...(reviewed ? { reviewed } : {}) }
}

/** Order comes from explicit revisions, not a device clock. Editing or
 * pinning an older version must not make it current. If a newer source
 * goes stale, require review instead of reviving an obsolete fact. */
export function memoryTimeline(cards: MemoryCard[]) {
    const current = new Map<string, MemoryCard>()
    const groups = new Map<string, MemoryCard[]>()
    for (const card of cards) {
        const id = card.series || card.id
        const versions = groups.get(id)
        if (versions) versions.push(card)
        else groups.set(id, [card])
        if (card.state !== 'archived') current.set(id, card)
    }
    const previous = new Set<string>()
    const retired = new Set<string>()
    for (const c of cards) {
        if (current.get(c.series || c.id) === c) continue
        if (c.state !== 'archived') previous.add(c.id)
        for (const s of c.sources) retired.add(s.id)
    }
    // A shared turn may also be evidence for a current note.
    for (const c of current.values()) for (const s of c.sources) retired.delete(s.id)
    return { previous, retired, groups, current }
}

export function putCard(chat: Chat, value: MemoryCard) {
    const card = normalizeCard(value)
    if (!card) return false
    const book = readBook(chat.postMemory)
    const at = book.cards.findIndex(c => c.id === card.id)
    if (at === -1) book.cards.push(card)
    else book.cards[at] = card
    chat.postMemory = book
    return true
}

// Whether the source may enter a request is independent of the memory
// preset. This helper also supplies the assistant and illustration editor.
export function recentScenes(chat: Chat, end = chat.message.length - 1, limit = 12, maxChars = 8000) {
    const lines: { at: number, role: Message['role'], text: string, source?: Source }[] = []
    const muted = new Set(Array.isArray(chat.postMemory?.excluded) ? chat.postMemory.excluded : [])
    let left = maxChars
    let barrier = -1
    for (let i = chat.message.length - 1; i > end; i--) {
        if (chat.message[i].disabled === 'allBefore') { barrier = i; break }
    }
    for (let i = Math.min(end, chat.message.length - 1); i > barrier && left > 0 && lines.length < limit; i--) {
        const m = chat.message[i]
        if (m.disabled === 'allBefore') break
        if (m.disabled || m.isComment || muted.has(m.chatId)) continue
        const text = cleanMemory(m.data).slice(-Math.min(left, 3000))
        if (!text) continue
        left -= text.length
        lines.push({ at: i, role: m.role, text, source: m.chatId ? sourceOf(m) : undefined })
    }
    return lines.reverse()
}

export function parseCardSuggestions(raw: unknown, scenes: ReturnType<typeof recentScenes>, uuid: () => string) {
    if (!Array.isArray(raw)) return []
    const cards: MemoryCard[] = []
    for (const item of raw.slice(0, 8)) {
        if (!item || typeof item !== 'object' || !Array.isArray(item.turns) || !item.turns.length) continue
        const sources = item.turns.map((turn: unknown) => scenes.find(line => line.at + 1 === turn)?.source)
        if (sources.some((s: Source | undefined) => !s)) continue
        const card = normalizeCard({
            id: uuid(), kind: item.kind, title: item.title, text: item.text, keywords: item.keywords ?? [],
            state: 'related', sources, updated: Date.now(),
        })
        if (card && !cards.some(c => c.text === card.text)) cards.push(card)
    }
    return cards
}
