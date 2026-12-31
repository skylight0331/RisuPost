import { lineKey } from './evidence'
import type { Passage } from './passages'
import { letter, dialogueLines, type Episode, type Letter } from './edition'

export type Comparison = {
    id: string
    line: Passage
    quote: number
    original: string
    current: string
    panel: number
    balloon?: string
    status: 'same' | 'different' | 'missing' | 'duplicate' | 'omitted'
}

/** Compare original speech, not panel count. A line may span several
 * balloons or be rearranged, and deleting the last panel for it must not
 * make it disappear from this check. */
export function compareScript(work: Episode, index: Map<string, Passage>): Comparison[] {
    const tracked = new Map<string, { letter: Letter; panel: number }[]>()
    const panels = new Map<string, number>()
    const seen = new Set<string>()
    const omitted = new Set(work.omitted)
    const results: Comparison[] = []
    for (const [i, cut] of work.cuts.entries()) {
        for (const s of cut.sources) if (!panels.has(lineKey(s))) panels.set(lineKey(s), i)
        for (const l of cut.letters) {
            if (!l.source) continue
            const key = l.source + '/' + l.quote
            if (!tracked.has(key)) tracked.set(key, [])
            tracked.get(key).push({ letter: l, panel: i })
        }
    }
    for (const spot of work.selected ?? work.cuts.flatMap((c) => c.sources)) {
        const key = lineKey(spot)
        const line = index.get(key)
        if (!line || seen.has(key)) continue
        seen.add(key)
        const words = dialogueLines(line).map((row) => row.text)
        if (!words.length && !work.visualStory) words.push(line.text)
        words.forEach((original, quote) => {
            const id = key + '/' + quote
            const matches = tracked.get(id) ?? []
            const current = matches.map((m) => m.letter.text).join('')
            const status = omitted.has(id)
                ? 'omitted'
                : !current.trim()
                  ? 'missing'
                  : current === original
                    ? 'same'
                    : current.split(original).length > 2
                      ? 'duplicate'
                      : 'different'
            results.push({
                id,
                line,
                quote,
                original,
                current,
                panel: matches[0]?.panel ?? panels.get(key) ?? -1,
                balloon: matches[0]?.letter.id,
                status
            })
        })
    }
    return results
}

export function putBack(work: Episode, row: Comparison, index: number) {
    const cut = work.cuts[index]
    if (!cut || (row.status !== 'missing' && !(row.status === 'omitted' && !row.current))) return
    if (row.status === 'omitted') work.omitted = (work.omitted ?? []).filter((id) => id !== row.id)
    const origin = dialogueLines(row.line)[row.quote]
    let target = cut.letters.find((l) => l.id === row.balloon)
    if (!target) {
        target = letter(
            row.original,
            origin ? 'speech' : 'caption',
            cut.letters.length,
            work.rtl,
            origin?.who ?? row.line.speaker
        )
        target.source = lineKey(row.line)
        target.quote = row.quote
        cut.letters.push(target)
    } else target.text = target.original = row.original
    if (!cut.sources.some((s) => lineKey(s) === target.source)) {
        const source = work.selected?.find((s) => lineKey(s) === target.source)
        if (source) cut.sources.push(source)
    }
    return target.id
}
