import { quotePairs } from './dialogueSpans'
import { narrativeText, safeText } from './narrative'
import { displaySpeaker, speaker } from './novel'
import type { Passage } from './passages'

export type SpeechLine = { index: number; text: string; who: string; pos: number }
const clean = (s: string) => (safeText(s) === s ? s : narrativeText(s))
const label = /(?:^|[.!?…。」”』»]\s+|\n)\s*([\p{L}\d](?:[\p{L}\d·_ -]|\.(?!\s)){0,30})\s*[:：]\s*$/u
const plain = /^[ \t]*([\p{L}\d](?:[\p{L}\d·_ -]|\.(?!\s)){0,30})[：:][ \t]*([^\r\n]+)$/gmu

/** Keep the exact source offset even when a word in the narration equals
 * a later quote. A speaker belongs to that quote, not the whole paragraph. */
function voices(text: string, p?: Passage) {
    const result: SpeechLine[] = []
    if (p?.script && p.speaker && !displaySpeaker(p.speaker)) return result
    let last = 0
    const add = (body: string, pos: number, who: string) => {
        const line = clean(body)
        if (line.trim()) result.push({ index: result.length, text: line, who: displaySpeaker(who), pos })
    }
    for (const [start, stop] of quotePairs(text)) {
        const before = text.slice(Math.max(last, start - 75), start)
        const name = before.match(label)?.[1]?.trim()
        const next = text.slice(stop, stop + 10)
        const body = text.slice(start + 1, stop - 1)
        last = stop
        if (!body.trim() || (name && !displaySpeaker(name))) continue
        // Exclude titles or a cited word used as a noun in prose.
        if (!name && !/[.?!。！？…]$/u.test(body) && /^(?:이라는|라는|을|를|이란|란|처럼|으로|에 관한|의 )/.test(next))
            continue
        const tag = name ? name + ': ' : (before.match(/(?:^|\n)[ \t]*([\p{L}\p{N}_·-]{1,20}\s+)$/u)?.[1] ?? '')
        const actor = p ? speaker({ ...p, text: tag + text.slice(start, stop) }).actor : ''
        add(body, start + 1, actor)
    }
    if (result.length) return result
    for (const m of text.matchAll(plain)) {
        const name = m[1].trim()
        if (
            !displaySpeaker(name) ||
            /^(?:https?|ftp|file|\d+|system|assistant|plugin|tool|camera|pose|style|negative|prompt|image|sound|background|instruction)$/i.test(
                name
            )
        )
            continue
        if (!/[가-힣ぁ-んァ-ン一-龥]|[?!…。]|[a-z]{2}\s+[a-z]/iu.test(m[2])) continue
        const who = p ? speaker({ ...p, text: m[0] }).actor : name
        if (who) add(m[2], m.index + m[0].length - m[2].length, who)
    }
    if (!result.length && p?.script && displaySpeaker(p.speaker)) {
        const role = speaker(p)
        if (!role.narration && role.actor) add(p.text, 0, role.actor)
    }
    return result
}

export function quoted(text: string) {
    return voices(text).map((row) => row.text)
}

const memo = new WeakMap<Passage, { text: string; role: string; actor: string; script: boolean; rows: SpeechLine[] }>()
export function dialogueLines(p: Passage) {
    const prior = memo.get(p)
    if (
        prior &&
        prior.text === p.text &&
        prior.role === p.role &&
        prior.actor === p.speaker &&
        prior.script === p.script
    )
        return prior.rows
    const rows = voices(p.text, p)
    memo.set(p, { text: p.text, role: p.role, actor: p.speaker, script: p.script, rows })
    return rows
}
