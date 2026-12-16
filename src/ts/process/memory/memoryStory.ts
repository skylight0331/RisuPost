import type { Message } from '../../storage/databaseTypes'
import type { MemoryBook, MemoryCard } from './memoryBook'

// Explicit story-external turns and a direct reply to such a request must
// not become events, even if that reply mentions a date or a promise.
export const outsideStory = /^\s*(?:[\[(（【*#]+\s*)?(?:ooc\b|out of character\b|오너(?:님)?\s*[:：]|시스템\s*[:：]|system\s*[:：])/iu
export function storyTurn(messages: Message[], at: number) {
    const row = messages[at]
    if (!row?.chatId || row.disabled || row.isComment || !row.data?.trim() || outsideStory.test(row.data)) return false
    if (row.role !== 'char') return row.role === 'user'
    const before = messages[at - 1]
    return !(before?.role === 'user' && !before.disabled && !before.isComment && outsideStory.test(before.data))
}

/** Optional, per-note story annotations. Keywords and aliases stay local.
 * An empty viewpoint only recalls shared facts. Never guess a character's
 * identity from the narrator, a group name, or a substring of a name. */
export const storyPhases = ['open', 'resolved', 'uncertain'] as const
export type StoryPhase = typeof storyPhases[number]
export type StoryFields = {
    people?: string[]
    storyTime?: string
    place?: string
    feeling?: string
    cause?: string
    chapter?: string
    phase?: StoryPhase
    knownBy?: string[]
}

export function phaseName(phase: StoryPhase, ko: boolean) {
    return {
        open: ko ? '진행 중' : 'Open',
        resolved: ko ? '마무리' : 'Resolved',
        uncertain: ko ? '미확인' : 'Unconfirmed',
    }[phase]
}

export function storyLabel(value: unknown, max = 64) {
    if (typeof value !== 'string' || value.length > max) return ''
    const text = value.trim().replace(/\s+/g, ' ')
    return /[<>{}\u0000-\u001f]/u.test(text) ? '' : text
}

export const storyKey = (value: unknown) => storyLabel(value, 160).normalize('NFKC').toLowerCase()

export function storyNames(value: unknown): string[] | null {
    if (!Array.isArray(value) || value.length > 16) return null
    const names = new Map<string, string>()
    for (const part of value) {
        const name = storyLabel(part)
        if (!name) return null
        const key = storyKey(name)
        if (!names.has(key)) names.set(key, name)
    }
    return [...names.values()]
}

export function storyFields(value: StoryFields): StoryFields | null {
    const out: StoryFields = {}
    if (value.phase) {
        if (!storyPhases.includes(value.phase)) return null
        out.phase = value.phase
    }
    for (const key of ['storyTime', 'place', 'feeling', 'cause', 'chapter'] as const) {
        if (value[key] === undefined || value[key] === '') continue
        const label = storyLabel(value[key], key === 'cause' ? 160 : 100)
        if (!label) return null
        out[key] = label
    }
    for (const key of ['people', 'knownBy'] as const) {
        if (value[key] === undefined) continue
        const names = storyNames(value[key])
        if (!names) return null
        if (names.length) out[key] = names
    }
    return out
}

export function inView(c: StoryFields, viewpoint?: string) {
    if (c.knownBy === undefined || (Array.isArray(c.knownBy) && !c.knownBy.length)) return true
    const key = storyKey(viewpoint)
    return !!key && Array.isArray(c.knownBy) && c.knownBy.some(n => storyKey(n) === key)
}

// A note can combine two sources, one of which reveals a secret. Follow
// joint citations as an undirected graph. Each source and group is visited
// once, including cycles and diamonds. No text/name similarity edges.
// Unapproved suggestions cannot change the visibility of a conversation.
export function* scanMaskedSources(book?: MemoryBook): Generator<void, Set<string>> {
    const ids = new Set<string>()
    const cards = Array.isArray(book?.cards) ? book.cards : []
    let joint = false
    for (let i = 0; i < cards.length; i++) {
        if (i && i % 128 === 0) yield
        const c = cards[i]
        if (!Array.isArray(c?.sources)) continue
        if (c.sources.length > 1) joint = true
        if (c.knownBy === undefined || inView(c, book.viewpoint)) continue
        for (const ref of c.sources) if (ref?.id) ids.add(ref.id)
    }
    if (joint && ids.size) {
        const edges = new Map<string, MemoryCard[]>()
        for (let i = 0; i < cards.length; i++) {
            if (i && i % 128 === 0) yield
            const c = cards[i]
            if (!Array.isArray(c?.sources) || c.sources.length < 2) continue
            for (const s of c.sources) {
                if (!s?.id) continue
                const linked = edges.get(s.id)
                if (linked) linked.push(c)
                else edges.set(s.id, [c])
            }
        }
        const visited = new Set<MemoryCard>()
        let steps = 0
        // Set iteration includes items appended while walking the graph.
        for (const id of ids) for (const c of edges.get(id) ?? []) {
            if (++steps % 256 === 0) yield
            if (visited.has(c)) continue
            visited.add(c)
            for (const s of c.sources) if (s?.id) ids.add(s.id)
        }
    }
    // A manual exclusion targets just that message, not every message
    // cited alongside it. A note still requires all its own sources.
    if (Array.isArray(book?.excluded)) for (const id of book.excluded) ids.add(id)
    return ids
}

export function maskedSources(book?: MemoryBook): Set<string> {
    const task = scanMaskedSources(book)
    for (;;) {
        const result = task.next()
        if (result.done) return result.value
    }
}

export function visibleNote(card: MemoryCard, book: MemoryBook, muted: Set<string>) {
    return inView(card, book.viewpoint) && !card.sources.some(s => muted.has(s.id))
}

/** Make status explicit. "Resolved" must not read as another task, and a
 * rumour should never become an objective fact on a later turn. */
export function storyText(card: MemoryCard, text: string) {
    if (!card.pastEvent && !card.phase && !card.storyTime && !card.place && !card.feeling && !card.cause && !card.chapter && !card.knownBy?.length && !card.people?.length) return text
    const tags: string[] = []
    if (card.pastEvent) tags.push('past event, not current state')
    if (card.phase) tags.push(card.phase === 'uncertain' ? 'unconfirmed' : card.phase)
    if (card.chapter) tags.push('chapter ' + card.chapter)
    if (card.storyTime) tags.push(card.storyTime)
    if (card.place) tags.push('at ' + card.place)
    if (card.feeling) tags.push(text.includes(card.feeling) ? 'emotion' : 'feeling ' + card.feeling)
    if (card.cause) tags.push(text.includes(card.cause) ? 'stated reason' : 'reason ' + card.cause)
    if (card.people?.length) tags.push('involving ' + card.people.join(', '))
    if (card.knownBy?.length) tags.push('known only to ' + card.knownBy.join(', '))
    return '[' + tags.join(' · ') + '] ' + text
}

export type RecallIntent = 'past' | 'change' | 'current' | 'threads' | 'verbatim' | 'general'

export function recallIntent(query: string): RecallIntent {
    if (/그대로|토씨|정확히 뭐|원문|직접 한 말|대사|verbatim|exact (?:word|quote)|word for word|原文|台詞/iu.test(query)) return 'verbatim'
    if (/변화|달라졌|달라진|바뀌|바뀐|처음부터|그때부터|예전과|지금까지|어떻게 변|경위|어쩌다|how .{0,40}(?:change|become)|evol(?:ve|ution)|timeline|used to|変化|变化/iu.test(query)) return 'change'
    if (/처음|예전|그때|당시|첫날|옛날|원래|지난번|이전에는|전에는|original(?:ly)?\b|first time|back then|\bearlier\b|以前|最初/iu.test(query)) return 'past'
    if (/미해결|아직.{0,24}(?:못|남|안 |할)|남은.{0,16}(?:일|약속|과제|단서)|해야 할|미완|약속했|unresolved|unfinished|outstanding|pending|loose ends|未解決|残って/iu.test(query)) return 'threads'
    if (/지금|현재|이제|요즘|최근|\b(?:now|currently|latest|today)\b|現在|现在/iu.test(query)) return 'current'
    return 'general'
}

export function intentName(intent: RecallIntent, ko: boolean) {
    return {
        current: ko ? '현재 상황' : 'Current state',
        threads: ko ? '남은 일' : 'Open threads',
        past: ko ? '지난 기록' : 'Earlier events',
        change: ko ? '변화 과정' : 'Changes',
        verbatim: ko ? '원문 확인' : 'Exact wording',
        general: ko ? '관련 내용' : 'Context',
    }[intent]
}

export function reasonName(reason: import('./recall').RecallReason | undefined, ko: boolean) {
    if (!reason) return ko ? '근거' : 'Evidence'
    return {
        pinned: ko ? '고정한 기억' : 'Pinned',
        question: ko ? '직접 연결한 질문' : 'Saved question',
        episode: ko ? '장면 원문' : 'Scene passage',
        throughline: ko ? '이야기 흐름' : 'Story arc',
        connection: ko ? '같은 인물의 단서' : 'Shared participant',
        alias: ko ? '별명 연결' : 'Alias',
        bookmark: ko ? '북마크' : 'Bookmark',
        match: ko ? '단어 일치' : 'Matched words',
        reply: ko ? '이어지는 답변' : 'Following reply',
        thread: ko ? '남은 일' : 'Open thread',
        change: ko ? '변경 전과 현재' : 'Earlier and current',
        source: ko ? '카드 원문' : 'Linked source',
        semantic: ko ? '의미가 비슷함' : 'Related meaning',
    }[reason]
}
