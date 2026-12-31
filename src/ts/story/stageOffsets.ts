import { readableCopy, safeText } from './narrative'
import type { Passage } from './passages'

/** Translate raw offsets with the reader's own whitespace and tag policy.
 * Work in ordered slices, so hundreds of cues in a very long paragraph
 * do not each request another copy of its complete prefix. */
export function stageOffsets(raw: string, allowEnd = false) {
    let visible: string
    let row: Passage,
        from = 0,
        length = 0,
        space = false
    return (line: Passage, at: number) => {
        if (at <= line.start) return 0
        const end = allowEnd ? line.text.length : Math.max(0, line.text.length - 1)
        if (at >= line.end) return end
        if (line.script) return 0
        if (line !== row || at < from) {
            row = line
            from = line.start
            length = 0
            space = false
        }
        visible ??= safeText(raw)
        const part = readableCopy(raw.slice(from, at), visible.slice(from, at))
        from = at
        for (let i = 0; i < part.length; i++) {
            const c = part[i]
            if (!length && /\s/.test(c)) continue
            if (line.guarded && (c === ' ' || c === '\t')) {
                if (!space) length++
                space = true
            } else {
                space = false
                length++
            }
        }
        return Math.min(length, end)
    }
}
