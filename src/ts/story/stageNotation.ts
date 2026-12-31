// Plain data accepted from imported chat logs. Never interpret scripts, CSS,
// arbitrary attributes or asset URLs embedded by the author of a card.
const inlinePattern = /\[\[([a-z]+(?:[ \t]*,[ \t]*[a-z]+){0,5}):([^\[\]\r\n]{1,1500})\]\]/gi
const styles = new Set([
    'red',
    'gold',
    'blue',
    'pink',
    'cyan',
    'tiny',
    'small',
    'big',
    'xl',
    'shake',
    'tremble',
    'wave',
    'bounce',
    'glitch',
    'rainbow',
    'glow',
    'impact'
])
export function styledText(
    raw: string,
    render: (text: string, tokens: string[], start: number, head: number) => string
) {
    if (!raw?.includes('[[')) return raw
    return raw.replace(inlinePattern, (all, group: string, inner: string, offset: number) => {
        const tokens = group
            .toLowerCase()
            .split(',')
            .map((name) => name.trim())
        return tokens.every((key) => styles.has(key)) ? render(inner, tokens, offset, group.length + 3) : all
    })
}
export const directionsPattern =
    /(?:\*{1,2}|<em>)(fx|sfx)(?:[-_:]([a-z0-9_-]{1,50})(?:\|([^*\r\n<>]{1,500}))?)?(?:\*{1,2}|<\/em>)/gi
export const picturePattern =
    /\{\{(emotion|img|image|asset|bg|background)::([^{}<>\r\n]{1,180})\}\}|\x60*<img[ \t]*=[ \t]*["'“]([^"'”{}<>\r\n]{1,180})["'”][ \t]*>\x60*|!\[([^\]\r\n{}<>]{1,180})\]\.(?:webp|png|jpe?g|gif|avif)\b/gi
const meta = /<!--\s*s2d-vn:[a-z0-9_-]+\b[\s\S]*?(?:-->|$)/gi
const place = /<bg>\s*[\p{L}\d _/-]{1,150}\s*<\/bg>/giu

/** The spoken words remain in place when just a performance is suppressed.
 * These transforms only ever run on a copy of a character turn. */
export function stageCopy(raw: string, forUse: 'display' | 'history', toggle: boolean) {
    if (!raw) return raw
    const strip = forUse === 'history' ? toggle : !toggle
    const visual = forUse === 'display' || strip
    const hasMeta = raw.includes('s2d-vn:')
    const hasAngle = raw.includes('<')
    const hasMemo = forUse === 'display' && hasAngle && /<dm[-_]memo/i.test(raw)
    const hasBg = hasAngle && (raw.includes('<bg>') || /<bg>/i.test(raw))
    const hasFx = visual && /(?:fx|sfx)/i.test(raw)
    const hasStyled = visual && raw.includes('[')
    const hasPic = strip && (raw.includes('{{') || raw.includes('<img') || raw.includes('!['))
    const hasJsonScript = raw.includes('"vn') || (/^\s*(?:\x60{3})?\s*(?:\{|\[\s*\{)/.test(raw) && /"(?:text|TEXT|Text|content)"/.test(raw))
    if (!hasMeta && !hasMemo && !hasBg && !hasFx && !hasStyled && !hasPic && !hasJsonScript) return raw

    let content = raw
    if (hasMeta) content = content.replace(meta, '')
    if (hasMemo) content = content.replace(/<dm[-_]memo(?:\s+[^<>]*)?>[\s\S]*?(?:<\/dm[-_]memo\s*>|$)/gi, '')
    if (forUse === 'display' && hasBg) content = content.replace(place, '')
    if (!visual && !content.includes('"vn')) return content
    function filter(line: string) {
        let result = line
        if (visual) {
            if (result.includes('[')) result = styledText(result, (s) => s)
            if (/(?:fx|sfx)/i.test(result)) result = result.replace(directionsPattern, '')
        }
        if (strip) {
            if (result.includes('{{') || result.includes('<img') || result.includes('![')) {
                result = result.replace(picturePattern, (found, kind, name, asset, md) => {
                    const key = String(name ?? asset ?? md).trim()
                    return !key || /^(?:[a-z]+:|\/\/|[\\/])|[\u0000-\u001f]/i.test(key) ? found : ''
                })
            }
            if (result.includes('<')) result = result.replace(place, '')
        }
        return result
    }
    const json = content.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, '')
    // Only edit the explicit dialogue array. Ordinary JSON, tool payloads
    // and non-string fields must survive unchanged.
    if (/^\s*(?:\{|\[\s*\{)/.test(json) && /"(?:vn|text|TEXT|Text|content)/.test(json)) {
        try {
            const parsed = JSON.parse(json)
            const rows = Array.isArray(parsed)
                ? parsed
                : (parsed.Response ?? parsed.response ?? parsed.transcript ?? parsed.dialogue)
            if (!Array.isArray(rows)) return content
            let changed = false
            for (const row of rows) {
                if (!row || typeof row !== 'object' || Array.isArray(row)) continue
                if (/^(?:system|tool|plugin|developer)$/i.test(row.role ?? row.type)) continue
                const key = ['text', 'TEXT', 'Text', 'content'].find((key) => typeof row[key] === 'string')
                if (!key) continue
                const text = filter(row[key])
                if (text !== row[key]) {
                    row[key] = text
                    changed = true
                }
                for (const field of [
                    'vnSpeaker',
                    'vnBackground',
                    'vnScene',
                    'vnTouch',
                    'vnChoices',
                    'vnFx',
                    'vnSfx',
                    'vnEffects'
                ]) {
                    if (Object.hasOwn(row, field)) {
                        delete row[field]
                        changed = true
                    }
                }
                if (strip)
                    for (const field of ['IMAGE', 'Image', 'image', 'background', 'Background', 'expression']) {
                        if (typeof row[field] === 'string' && row[field] !== 'none') {
                            row[field] = 'none'
                            changed = true
                        }
                    }
            }
            return changed ? content.replace(json, () => JSON.stringify(parsed)) : content
        } catch {
            // A broken script must not be reconstructed from a subset of its fields.
            if (/^\s*\{/.test(json)) return content
        }
    }
    const cleaned = filter(content)
    return cleaned === raw
        ? raw
        : cleaned
              .replace(/^[ \t]+$/gm, '')
              .replace(/(?:\r?\n){3,}/g, '\n\n')
              .trim()
}

export function forAssistantHistory(text: string, role: string, strip: boolean) {
    return role === 'char' && (strip || text?.includes('s2d-vn:') || text?.includes('"vn'))
        ? stageCopy(text, 'history', strip)
        : text
}
