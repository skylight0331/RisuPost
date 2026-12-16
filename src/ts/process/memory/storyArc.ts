import { yieldTask } from '../../gui/yieldTask'
import type { OpenAIChat } from '../index.svelte'
import { cleanMemory } from './memoryBook'
import { outsideStory, recallIntent } from './memoryStory'
import type { Evidence, Marks, prepareNotes } from './recall'
import { recallIndex, rememberedHighlight } from './recallIndex'
import { highlight, type SceneKind } from './sceneSignals'

// Broad catch-up requests don't usually repeat the words in the answer.
// Require an explicit request. A specific question about an unknown entity
// should not acquire a generic story excerpt as a consolation prize.
export function arcRequest(question: string): SceneKind | 'recap' | undefined {
    const q = question.normalize('NFKC').trim()
    if (q.length > 180 || !q || /누구|몇\s*(?:번|시|살|월|일)|(?:에서|중에?)\s+[\p{L}\p{N}]{2,}(?:이|가|는|은|을|를|의)|번호|주소|비밀번호|어디서|\b(?:whose|password|how many|at what time)\b/iu.test(q)) return
    if (/^(?:우리(?:가|의|한테)?\s*)?(?:지금까지|여태(?:까지)?|그동안|지난|이전|전에|여기까지|지금껏|전체)\s*(?:의\s*)?(?:(?:우리|나와 너|이)\s*)?(?:이야기|줄거리|사건|내용|대화|무슨\s*일|어떤\s*일|어디까지|뭐가\s*있었)|^(?:이야기|대화|줄거리)(?:를|를 좀|를 다시)?\s*(?:요약|정리)|^(?:please\s+)?(?:recap (?:the |our )?(?:story|journey|events|conversation)|what happened (?:so far|last time)|where (?:were we|did we leave off))\b|^(?:これまでのあらすじ|前情提要)/iu.test(q)) return 'recap'
    if (/^(?:(?:그동안|처음부터|이제까지)\s*)?(?:우리(?:들|의|가)?|너와 나(?:의)?|나와 너(?:의)?)\s*(?:둘의\s*)?(?:사이|관계)(?:가|는|를|에|의|\s|[?？])|^how (?:has|did) our relationship\b/iu.test(q)) return 'relationship'
    if (/^(?:우리가|우리|내가|네가)\s*(?:했던|해 둔|한|무슨|어떤|마지막으로 한)?\s*약속(?:이|은|을|했|하|[?？])|^what did we promise\b/iu.test(q)) return 'promise'
    if (/^(?:그때|당시|어제|지난번에?)\s*(?:우리|너|나|네|내)(?:가|는|의)?\s*(?:어떤\s*)?(?:감정|마음|기분)|^how did we feel\b/iu.test(q)) return 'feeling'
}

type Prepared = ReturnType<typeof prepareNotes>
type Pick = { at: number, score: number, text: string, kind: SceneKind }

/** Use only dropped, processed dialogue. Pick salient excerpts across the
 * beginning, middle and end rather than spending the whole budget on one
 * scene. These stay quotes and never update the notebook or its facts. */
export async function arcEvidence(history: OpenAIChat[], cut: number, notes: Prepared,
    question: string, alive: () => boolean, summary = '', owner?: Marks): Promise<Evidence[]> {
    if (!cut || notes.snapshot.sceneRecall === false) return []
    const target = notes.named?.question === question ? notes.named : undefined
    const mode = target?.mode ?? arcRequest(question)
    if (!mode) return []
    const intent = recallIntent(question)
    if (intent === 'current' || intent === 'verbatim') return []
    const slots = mode === 'recap' ? 4 : 2
    const best = new Map<number, Pick>()
    const ready = new Set<string>()
    const recent = history.slice(Math.max(cut, history.length - 4))
    for (const card of notes.cards) for (const ref of card.sources) ready.add(ref.id)
    const outline = mode === 'recap'
    const index = owner && !target ? recallIndex(owner, cut) : null
    let until = performance.now() + 5
    for (let at = cut - 1; at >= 0; at--) {
        if (at % 8 === 0 && performance.now() >= until) {
            await yieldTask()
            if (!alive()) return []
            until = performance.now() + 5
        }
        const row = history[at]
        if (!row?.memo || row.role !== 'assistant' || !row.content || row.content.length > 64_000 ||
            row.memo === 'NewChat' || row.memo === 'NewChatExample' || row.memo === 'supaMemory' || row.memo === 'hypaMemory' ||
            notes.muted.has(row.memo) || ready.has(row.memo) || outsideStory.test(row.content)) continue
        if (intent === 'threads' && (notes.eventSources.has(row.memo) || notes.settledSources.has(row.memo))) continue
        const prior = history[at - 1]
        if (prior?.role === 'user' && outsideStory.test(prior.content)) continue
        const kind = mode === 'recap' ? undefined : mode
        const beat = target
            ? highlight(cleanMemory(row.content), kind, target.matches)
            : rememberedHighlight(index, at, row.content, kind)
        if (!beat || beat.kind === 'phrase') continue
        const phrase = cleanMemory(row.content).slice(beat.start, beat.end)
        if (summary.includes(phrase) || recent.some(line => line.content.includes(phrase))) continue
        const pos = Math.floor(at / cut * slots)
        const score = beat.weight + at / cut
        if (score <= (best.get(pos)?.score ?? 0)) continue
        best.set(pos, { at, score, text: phrase, kind: beat.kind })
    }
    const rows: Evidence[] = []
    const seen = new Set<string>()
    const selections = [...best.values()].sort((a,b) => b.at - a.at)
    // Prioritize the endpoints under a small budget. The renderer restores chronology.
    if (selections.length > 2) selections.splice(1, 0, selections.pop())
    for (const pick of selections) {
        const key = pick.text.toLowerCase().replace(/\s+/gu, '')
        if (seen.has(key)) continue
        seen.add(key)
        rows.push({ at: pick.at, role: 'assistant', score: pick.score, text: pick.text, exact: true,
            marked: false, keys: target?.names ?? [], reason: outline ? 'throughline' : 'episode' })
    }
    return rows
}
