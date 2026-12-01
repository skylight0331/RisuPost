/** Lower case (not locale dependent), no white space: how emotion names and the answer are compared. */
export function normalizeEmotionName(s: string): string {
    return s.replace(/\s+/g, '').toLowerCase()
}

/** The answer without reasoning blocks, closed or cut off (the pick allows 30 tokens). */
export function stripThoughts(answer: string): string {
    return answer.replace(/<Thoughts>[\s\S]*?(<\/Thoughts>|$)/gi, '')
}

/**
 * Which emotion the sub model's answer names, as an index into `names`
 * (the character's emotion list), or -1. Reasoning blocks are removed first.
 *
 * 1. a name equal to the answer as it was always cleaned (spaces and line
 *    breaks removed, trimmed, lower case);
 * 2. a name equal to the answer when both are normalized the same way
 *    (lower case, all white space removed);
 * 3. the first name the normalized answer contains (empty names skipped:
 *    an empty name would match any answer);
 * 4. "neutral", compared the same way. An empty answer goes straight here.
 *
 * When every stored name is lower case without spaces, the result is the
 * same as the earlier matching (except for empty names). Names with
 * capitals or spaces become candidates too, so with such names the result
 * can differ (it used to be "no emotion" or another name the answer contained).
 */
export function pickEmotionIndex(answer: string, names: string[]): number {
    const text = stripThoughts(answer)
    const normalizedNames = names.map((n) => normalizeEmotionName(String(n ?? '')))
    const normalizedAnswer = normalizeEmotionName(text)
    if (normalizedAnswer !== '') {
        const cleaned = text.replace(/ |\n/g, '').trim().toLocaleLowerCase()
        let i = cleaned !== '' ? names.indexOf(cleaned) : -1
        if (i !== -1) return i
        i = normalizedNames.indexOf(normalizedAnswer)
        if (i !== -1) return i
        i = normalizedNames.findIndex((n) => n !== '' && normalizedAnswer.includes(n))
        if (i !== -1) return i
    }
    return normalizedNames.indexOf('neutral')
}
