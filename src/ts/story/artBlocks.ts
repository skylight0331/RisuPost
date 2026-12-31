/** Local illustration carriers from exported messages. Never interpret the
 * HTML, attributes such as src, or the markup inside a projection. */
export type Projection = {
    start: number
    end: number
    source: 'maid' | 'illust'
    label?: string
    row?: number
    slot?: string
}
const possible = /(?:data-(?:am|s2di)-asset|s2di-illust|am-illustration-projection)/i
const divs = /<!--[\s\S]*?(?:-->|$)|<(\/?)div(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/gi
const attributes = /(?:^|\s)([a-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
const entities: Record<string, string> = { amp: '&', quot: '"', apos: "'", '#39': "'", '#x27': "'" }
function read(tag: string) {
    const values = new Map<string, string>()
    for (const attr of tag.matchAll(attributes)) {
        const key = attr[1].toLowerCase()
        if (!values.has(key))
            values.set(
                key,
                (attr[2] ?? attr[3]).replace(/&(amp|quot|apos|#39|#x27);/gi, (_, k) => entities[k.toLowerCase()])
            )
    }
    return values
}
export function artBlocks(text: string) {
    const out: Projection[] = []
    if (!text || !possible.test(text)) return out
    let level = 0,
        active: Projection | undefined
    for (const found of text.matchAll(divs)) {
        const tag = found[0]
        if (tag.startsWith('<!--')) continue
        if (active) {
            if (found[1]) level--
            else if (!/\/\s*>$/.test(tag)) level++
            if (!level) {
                active.end = found.index + tag.length
                out.push(active)
                active = undefined
            }
            continue
        }
        if (found[1] || !possible.test(tag)) continue
        const props = read(tag),
            classes = props.get('class') ?? ''
        const native = /(?:^|\s)(?:x-risu-)?s2di-illust(?=\s|$)/i.test(classes)
        if (!native && !/(?:^|\s)(?:x-risu-)?am-illustration-projection(?=\s|$)/i.test(classes)) continue
        const suffix = native ? 's2di' : 'am'
        const label = props.get('data-' + suffix + '-asset')?.trim()
        const index = native ? props.get('data-s2di-para') : null
        const slot = props.get(native ? 'data-s2di-id' : 'data-am-slot-id')
        active = {
            start: found.index,
            end: text.length,
            source: native || slot?.startsWith('s2di-') ? 'illust' : 'maid',
            label:
                label && label.length <= 256 && !/[\x00-\x1f<>]|^(?:\w+:|\/|\\)|\.\.[\\/]/.test(label)
                    ? label
                    : undefined,
            slot: slot && /^[\w.-]{1,150}$/.test(slot) ? slot : undefined,
            row: index != null && /^\d{1,6}$/.test(index) ? Number(index) : undefined
        }
        if (/\/\s*>$/.test(tag)) {
            active.end = found.index + tag.length
            out.push(active)
            active = undefined
        } else level = 1
    }
    // An interrupted plugin write is private, but is never a usable image.
    if (active) out.push({ ...active, label: undefined })
    return out
}

/** A projection can even be inserted between JSON array items. Keep every
 * original offset stable for cursor marks, paragraph edits and source links. */
export function coverArt(text: string, blocks = artBlocks(text), marker = '') {
    if (!blocks.length) return text
    let at = 0
    const parts: string[] = []
    for (const row of blocks) {
        parts.push(text.slice(at, row.start), marker, ' '.repeat(row.end - row.start - marker.length))
        at = row.end
    }
    return parts.join('') + text.slice(at)
}
