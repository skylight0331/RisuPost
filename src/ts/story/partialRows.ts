/** A provider may run out of tokens. Keep complete objects in the named
 * root array. A malformed last item, wrapper, or embedded array is not a row. */
function completeRows(raw: string, kind: 'scenes' | 'panels') {
    const input = raw
        .trim()
        .replace(
            /^(?:<(?:think|thinking|thoughts?|analysis)\b[^>]*>[\s\S]*?<\/(?:think|thinking|thoughts?|analysis)>\s*)+/i,
            ''
        )
        .replace(/^\x60{3}(?:json)?\s*/i, '')
    const head =
        kind === 'panels'
            ? /^(?:\{\s*"panels"\s*:\s*)?\[\s*/.exec(input)
            : /^(?:\{\s*"scenes"\s*:\s*)?\[\s*/.exec(input)
    if (!head || input.length > 512000) throw Error('format')
    let pos = head[0].length,
        depth = 0,
        start = -1,
        quoted = false
    const rows: unknown[] = []
    for (; pos < input.length && rows.length < 512; pos++) {
        const c = input[pos]
        if (quoted) {
            if (c === '\\') pos++
            else if (c === '"') quoted = false
            continue
        }
        if (!depth && c !== '{' && !/[\s,]/.test(c)) break
        if (c === '"') quoted = true
        else if (c === '{') {
            if (!depth) start = pos
            depth++
        } else if (c === '}' && --depth === 0) {
            try {
                rows.push(JSON.parse(input.slice(start, pos + 1)))
            } catch {
                /* malformed item; never repair its text */
            }
        }
    }
    if (!rows.length) throw Error('format')
    return rows
}

export const partialDirection = (raw: string) => ({ scenes: completeRows(raw, 'scenes') })
export const partialPanels = (raw: string) => ({ panels: completeRows(raw, 'panels') })
