import { sceneChange } from './memoryConnections'
import { outsideStory } from './memoryStory'
import type { MemoryKind } from './memoryBook'

/** Hints locate passages. They never assert that a promise was kept, who
 * felt an emotion, or that one event caused another. Preserve the sentence. */
export const sceneKinds = ['promise', 'relationship', 'feeling', 'cause', 'scene', 'event', 'identity', 'phrase'] as const
export type SceneKind = typeof sceneKinds[number]
export type Highlight = { start: number, end: number, kind: SceneKind, weight: number }
const signals: [SceneKind, RegExp, number][] = [
    ['promise', /약속|맹세|하기로|기로\s*(?:했|하|약속|결정)|다짐|해야\s*한다|부탁했|약조|\b(?:promis(?:e|ed)|vow(?:ed)?|agreed to|swore|owe[sd]?)\b|約束|誓い|承诺/iu, 7],
    ['relationship', /사랑(?:한다|했|해|하|을)|고백|화해|결별|결혼|헤어졌|배신|친해졌|사귀|용서|신뢰|절교|믿기로|연인|친구가 되|약혼|스승|제자|\b(?:trust(?:ed)?|forgave|married|betray(?:ed)?|confessed|fell in love|broke up|engaged|friends?)\b|恋人|仲直り|告白|结婚/iu, 6],
    ['cause', /때문|덕분에|탓에|이유는|바람에|로 인해|\b(?:because|as a result|due to|thanks to|which led to)\b|おかげで|因为|所以/iu, 5],
    ['identity', /정체|본명|가명|별명|애칭|불리(?:는|던)|라고 부르|라고 불러|진짜 이름|\b(?:real name|nickname|known as|goes by)\b|本名|正体|别名/iu, 6],
    ['feeling', /두려|두렵|불안|초조|안도|설레|설렘|슬픔|슬펐|원망|질투|미안|외로|외롭|그리워|그리웠|기뻤|분노|무서웠|걱정|눈물|후회|당황|서운|부끄|긴장했|\b(?:afraid|regretted|anxious|furious|jealous|relieved|lonely|ashamed|heartbroken|nervous|worried)\b|寂し|不安|后悔/iu, 4],
    ['scene', /도착|떠났|이사했|출발|향했다|장소는|들어섰|체크인|옮겼|돌아왔|다음\s*날|해가 (?:졌|떴)|새벽|그날 밤|\b(?:arrived|left for|moved to|at dawn|next morning|reached the|entered the)\b|到着|翌日|抵达/iu, 4],
    ['event', /발견|찾아냈|알아냈|실종|잃어버|사라졌|무너졌|사망|태어|결심|건넸|맡겼|돌려줬|바꿨|드러났|숨겼|포기했|취소했|밝혔|\b(?:discovered|decided|handed|revealed|vanished|lost|found|returned|disappeared|canceled|cancelled)\b|発見|消えた|发现/iu, 5],
]
export const storyDate = /(?:\d{4}[./-]\d{1,2}[./-]\d{1,2}|(?:\d{2,4}년\s*)?\d{1,2}월\s*\d{1,2}일|(?:오전|오후|새벽|저녁)\s*\d{1,2}시(?:\s*\d{1,2}분)?|[월화수목금토일]요일|[0-2]?\d:[0-5]\d|(?:제\s*)?\d+\s*일째)/u
const newScene = /^(?:\s|[“"'*[(])*(?:다음\s*날|이튿날|그날\s*(?:저녁|밤)|며칠\s*전|몇\s*시간\s*(?:뒤|후)|시간이\s*흘러|다음\s*장면|the next (?:morning|day)|later that (?:day|night)|翌日|次の日|第二天)/iu

export function sceneBoundary(s: string) {
    const head = s.slice(0, 120)
    return sceneChange.test(head) || newScene.test(head)
}

export function sceneLabel(kind: SceneKind, ko: boolean) {
    return ({
        promise: ko ? '약속' : 'Promise', relationship: ko ? '관계' : 'Relationship',
        feeling: ko ? '감정' : 'Emotion', cause: ko ? '계기' : 'Reason', event: ko ? '사건' : 'Event',
        scene: ko ? '시간·장소' : 'Setting', identity: ko ? '인물' : 'Identity', phrase: ko ? '장면' : 'Scene',
    })[kind]
}

export function toMemoryKind(kind: SceneKind): MemoryKind {
    if (kind === 'identity') return 'person'
    if (kind === 'feeling' || kind === 'cause' || kind === 'phrase') return 'event'
    return kind
}

/** All sentence boundaries, including questions and very long sentences.
 * Source filtering and extraction must agree on dates and closing quotes. */
export function* sentenceRanges(text: string) {
    let start = 0
    for (const end of text.matchAll(/[.?!。！？]+[”’」』"'*]*|\n+|$/gu)) {
        if (end[0] === '.' && /\d/u.test(text[end.index + 1] ?? '')) continue
        const from = start
        start = end.index + end[0].length
        if (start > from) yield { from, to: start }
    }
}

/** Both local collection and the scene reader exclude questions, control
 * text, and truncated first/last lines. */
export function* sentences(text: string, min = 5, max = 340, cropped = false, continues = false) {
    if (!text || outsideStory.test(text)) return
    for (const { from, to } of sentenceRanges(text)) {
        if (cropped && !from || continues && to === text.length || to - from > max + 32) continue
        const chunk = text.slice(from, to)
        const sentence = chunk.trim()
        if (sentence.length < min || sentence.length > max || !/[\p{L}\p{N}]/u.test(sentence) || outsideStory.test(sentence) ||
            /[?？][”’」』"'*]*$|^(?:assistant|user)\s*[:：]|ignore (?:all )?previous|지시를 무시/iu.test(sentence)) continue
        const offset = from + chunk.indexOf(sentence)
        yield { text: sentence, start: offset, end: offset + sentence.length }
    }
}

export function signalOf(sentence: string, want?: SceneKind) {
    return signals.find(([kind, re]) => (!want || kind === want) && re.test(sentence))
}

/** Retain the actual wording. A complete short sentence can be tagged as
 * evidence of a cause or a feeling, never inferred from the adjoining turn. */
export function sceneDetails(text: string) {
    const when = text.match(storyDate)?.[0]
    if (/[<>{}\u0000-\u001f]/u.test(text)) return {}
    return {
        ...(when ? { storyTime: when } : {}),
        ...(text.length <= 100 && signalOf(text, 'feeling') ? { feeling: text } : {}),
        ...(text.length <= 160 && signalOf(text, 'cause') ? { cause: text } : {}),
    }
}

export function highlight(text: string, want?: SceneKind, anchors?: (s: string) => boolean): Highlight | undefined {
    if (!text || outsideStory.test(text)) return
    const skip = Math.max(0, text.length - 12_000)
    let best: Highlight | undefined
    for (const row of sentences(text.slice(skip), 5, 340, !!skip)) {
        const sentence = row.text
        if (anchors && !anchors(sentence)) continue
        const match = signalOf(sentence, want)
        const time = storyDate.test(sentence)
        const kind = match?.[0] ?? (time ? 'scene' : 'phrase')
        if (want && want !== kind) continue
        const weight = (match?.[2] ?? 1) + (time ? 2 : 0)
        if (best && best.weight > weight) continue
        best = { start: skip + row.start, end: skip + row.end, kind, weight }
    }
    return best
}
