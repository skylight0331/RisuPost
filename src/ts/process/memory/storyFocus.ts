import { storyKey } from './memoryStory'
import type { MemoryCard } from './memoryBook'
import { sentences, type SceneKind } from './sceneSignals'

/** Only use named through-lines when the question is actually about
 * the people. "How did A and B meet?" is different from asking where
 * a key mentioned by A is stored. Names are matched in the same sentence. */
const interest: [SceneKind, RegExp][] = [
    ['cause', /왜|계기|이유|\b(?:why|reason|cause)\b/iu],
    ['relationship', /둘의|사이|관계|화해|결별|친해|사귀|\b(?:relationship|bond|friends|together)\b/iu],
    ['feeling', /마음|기분|감정|심정|느꼈|느꼈던|\b(?:feelings?|felt|emotions?)\b/iu],
    ['promise', /약속|맹세|약조|다짐|\b(?:promise[ds]?|vows?)\b/iu],
]
const particle = /(?:에게서|한테서|이랑|하고|이는|이가|이의|에게|한테|은|는|이|가|을|를|와|과|의|랑|도|야|아)$/u
function namesIn(raw: string) {
    const words = raw.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
    const out = new Set<string>()
    for (const word of words) {
        out.add(word)
        if (word.length > 2) out.add(word.replace(particle, ''))
    }
    return out
}

const generic = /^(?:나는|내가|나와|너와|우리|둘의|둘은|사이|이야기|친구|약속|이유|이름|감정|마음|무엇|어떤|그때|user|assistant|you|me|we|that|they|she|him|her|he|who|everyone|friend)$/iu
const cue = /화해|결별|고백|사랑|약속|이별|헤어|결혼|실종|도망|배신|떠나|떠났|친해|취소|고마|감사|망설|숨기|숨겼|이사|울었|슬퍼|기뻐|도착|출발|돌아오|돌아왔|\b(?:forg[ai]ve|betray|marry|love|leave|left|return|cry|promise|break up)/iu
const clueGroup = [['떠나','떠났'],['숨기','숨겼'],['돌아오','돌아왔'],['leave','left']]

export type NamedArc = { mode: SceneKind, matches: (text: string) => boolean, names: string[], question: string }
export function* namedArc(question: string, cards: MemoryCard[]): Generator<void, NamedArc | undefined> {
    if (!cards.length || !question || question.length > 180) return
    const q = question.normalize('NFKC').toLowerCase()
    const mode = interest.find(([, re]) => re.test(q))?.[0]
    if (!mode || /어디|무엇|뭐였|몇\s*(?:번|시|살|월|일)|장소|날짜|비밀번호|\b(?:where|address|how many|what time|password)\b/iu.test(q)) return
    // A vague "why" can be about any action. Require a stated action
    // that also occurs in the proof, not merely a familiar person's name.
    const clue = mode === 'cause' ? cue.exec(q)?.[0] : undefined
    if (mode === 'cause' && !clue) return
    const choices = clueGroup.find(group => group.includes(clue)) ?? (clue ? [clue] : [])
    const sought = namesIn(q)
    const aliases = new Map<string, Set<string>>()
    const owner = new Map<string, string | null>()
    function add(name: string, alias = name) {
        const key = storyKey(name), term = storyKey(alias)
        if (key.length < 2 || term.length < 2 || generic.test(key) || generic.test(term) ||
            !/^[\p{L}\p{N}]+$/u.test(term)) return
        if (!aliases.has(key)) aliases.set(key, new Set())
        aliases.get(key).add(term)
        owner.set(term, owner.has(term) && owner.get(term) !== key ? null : key)
    }
    for (let i = 0; i < cards.length; i++) {
        if (i && i % 64 === 0) yield
        const c = cards[i]
        if (c.phase === 'uncertain') continue
        if (c.kind === 'person' && c.title) {
            add(c.title)
            for (const label of c.keywords) add(c.title, label)
        }
        for (const name of c.people ?? []) add(name)
    }
    const participants = new Set<string>()
    for (const word of sought) {
        if (owner.get(word) === null) return
        if (owner.get(word)) participants.add(owner.get(word))
    }
    if (!participants.size || participants.size > 2) return
    if (participants.size === 1 && /(?:[가-힣](?:와|과|하고|랑)\s+|\band\s+)[\p{L}]{2,}/iu.test(q)) return
    const groups = [...participants].map(name => [...aliases.get(name)].filter(term => owner.get(term) === name))
    function matches(text: string) {
        const lower = text.normalize('NFKC').toLowerCase()
        if (choices.length && !choices.some(word => lower.includes(word))) return false
        if (groups.some(g => !g.some(word => lower.includes(word)))) return false
        const terms = namesIn(lower)
        return groups.every(group => group.some(word => terms.has(word)))
    }
    return { mode, matches, question, names: [...participants] }
}

export function matchesPassage(target: NamedArc, text: string) {
    for (const part of sentences(text, 3, 480)) {
        if (target.matches(part.text)) return true
    }
    return false
}
