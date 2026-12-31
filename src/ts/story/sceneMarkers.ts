import { sceneFrom, type Scene } from './pixel/catalog'
import { safeText } from './narrative'

export type Marker = { start: number; end: number; scene: Scene }

// Leave offsets intact. A user quoting a tag in a manual or code sample
// isn't directing this scene. Fenced markdown is handled by safeText.
export function sceneProse(raw: string) {
    const prose = safeText(raw)
    if (!/[\x60<]/.test(raw)) return prose
    const ranges = raw.matchAll(
        /<(pre|code)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|(?<!\x60)(\x60{1,2})(?!\x60)[^\x60\n]*\2(?!\x60)/gi
    )
    let pos = 0
    const parts: string[] = []
    for (const { index, 0: match } of ranges) {
        parts.push(prose.slice(pos, index), match.replace(/[^\r\n]/g, ' '))
        pos = index + match.length
    }
    return pos ? parts.join('') + prose.slice(pos) : prose
}

/** Only the three known enum values are consumed. Use same-length markers
 * so the ordinary prose mask rejects tags inside code, hidden notes and
 * macros. Neither a URL nor any active markup can reach the renderer. */
export function sceneMarkers(raw: string) {
    const matches: Marker[] = []
    if (!/<bg\s*>/i.test(raw)) return matches
    const probe = raw.replace(
        /<bg\s*>\s*([a-z0-9_-]+(?:[ \t]*\/[ \t]*[a-z0-9_-]+){2})\s*<\/bg\s*>/gi,
        (all, key, start) => {
            const scene = key.length <= 88 ? sceneFrom(key) : undefined
            if (!scene) return all
            matches.push({ start, end: start + all.length, scene })
            return '\uE043' + ' '.repeat(all.length - 1)
        }
    )
    if (!matches.length) return matches
    const safe = sceneProse(probe)
    return matches.filter(({ start }) => safe[start] === '\uE043')
}

/** Display copy only. Never change the persisted message, editor or model history. */
export function withoutSceneMarkers(raw: string) {
    const matches = sceneMarkers(raw)
    if (!matches.length) return raw
    let from = 0
    const kept: string[] = []
    for (const { start, end } of matches) {
        kept.push(raw.slice(from, start))
        from = end
    }
    return kept.join('') + raw.slice(from)
}
