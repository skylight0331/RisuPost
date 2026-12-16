import { storyKey } from './memoryStory'
import type { MemoryCard } from './memoryBook'
import type { Evidence } from './recall'

// Discard cues from the previous scene at an explicit transition. This
// affects search hints only. The original dialogue is never modified.
export const sceneChange = /^(?:\s|[“"'*[(])*(?:한편(?:[,\s]|$)|장면\s*전환|(?:며칠|몇\s*년|몇\s*달)\s*(?:뒤|후)|다른\s*장소에서|meanwhile\b|cut to\b|(?:days|years) later\b|一方[、，]|场景切换)/iu
export const followUp = /(?:^|[\s“"'[(])(?:그(?:는|가|녀|의|때|거|건|걸|럼|래서|\s*(?:사람|애|아이|친구|이후))|걔|거기|그곳|이어서|계속(?:해|하)|그다음|(?:she|he|they|him|her|his|their|them|it|then|there|continue)\b|彼女|あの人|那个人)/iu

export type Connection = { row: Evidence, card: MemoryCard, clues: string[] }

/** Join only approved cards that already matched. A shared person cannot
 * pull in an arbitrary third fact, grant access or create a new assertion.
 * An ambiguous participant is not resolved by the order of the notes. */
export function connectPeople(candidates: Connection[], previous: Set<string>, follow: boolean) {
    if (candidates.length < 2 || candidates.length > 96) return
    type Group = { clues: Set<string>, members: Connection[] }
    const byPerson = new Map<string, Group>()
    let bestSingle = 0
    for (const item of candidates) {
        bestSingle = Math.max(bestSingle, item.clues.length)
        const names = new Set((item.card.people ?? []).map(storyKey))
        if (item.card.kind === 'person') names.add(storyKey(item.card.title))
        for (const name of names) {
            if (!name || item.clues.includes(name)) continue
            const group = byPerson.get(name) ?? { clues: new Set<string>(), members: [] }
            for (const k of item.clues) group.clues.add(k)
            group.members.push(item)
            byPerson.set(name, group)
        }
    }
    const leaders: Group[] = []
    let high = bestSingle
    for (const group of byPerson.values()) {
        if (group.clues.size <= bestSingle || group.clues.size < high) continue
        if (group.clues.size > high) leaders.length = 0
        leaders.push(group)
        high = group.clues.size
    }
    let linked: Connection[] = []
    if (leaders.length === 1) {
        // Keep the strongest complementary pair. Count each clue once.
        const group = leaders[0]
        const sorted = group.members.sort((a,b) => b.clues.length - a.clues.length || b.row.score - a.row.score)
        const first = sorted[0]
        const next = sorted.find(c => c.clues.some(k => !first.clues.includes(k)))
        if (next) linked = [first, next]
    } else if (follow && !leaders.length) {
        // A short pronoun follow-up can distinguish two matches only if
        // exactly one of their explicit participants was just mentioned.
        const mentioned = [...byPerson].filter(([name]) => previous.has(name))
        if (mentioned.length === 1) linked = mentioned[0][1].members.slice().sort((a,b) => b.row.score-a.row.score).slice(0, 1)
    }
    for (const { row } of linked) {
        row.score += 3
        if (row.reason === 'match') row.reason = 'connection'
    }
}
