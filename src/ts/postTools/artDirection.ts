import { castCards, namedPortrait, type CastMember } from './artCast'
export { maxCast, type CastMember } from './artCast'

export const shots = [
    ['auto', '자동', 'Auto', ''],
    ['face', '얼굴', 'Close-up', 'close-up portrait, expressive eyes'],
    ['half', '상반신', 'Medium', 'medium shot, waist-up composition'],
    ['full', '전신', 'Full body', 'full body in frame, visible feet'],
    ['wide', '배경 중심', 'Wide', 'wide establishing shot, environmental storytelling'],
    ['pov', '시점 샷', 'POV', 'first-person point of view'],
    ['insert', '손 · 사물', 'Insert', 'tight insert of a prop or hands, face outside frame'],
    ['shoulder', '어깨 너머', 'Over shoulder', 'over the shoulder shot, foreground framing'],
    ['overhead', '부감', 'High angle', 'high angle shot, looking down'],
    ['low', '앙각', 'Low angle', 'low angle shot, looking upward'],
    ['tilt', '사선', 'Dutch angle', 'dutch angle, diagonal movement'],
    ['profile', '옆모습', 'Profile', 'side profile, negative space in gaze direction'],
    ['pair', '투 숏', 'Two-shot', 'two-shot, separated silhouettes'],
    ['back', '뒷모습', 'Rear view', 'seen from behind, looking into the distance'],
] as const
export const lighting = [
    ['auto', '자동', 'Auto', ''],
    ['day', '자연광', 'Daylight', 'soft natural daylight, gentle shadows'],
    ['sunset', '석양', 'Sunset', 'warm low sun, golden rim light'],
    ['night', '달빛', 'Moonlight', 'cool moonlight, soft blue shadows'],
    ['neon', '네온', 'Neon', 'pink and teal neon reflections, night lighting'],
    ['studio', '스튜디오', 'Studio', 'diffused studio lighting, softbox catchlights'],
] as const
export const compositions = [
    ['single', '한 장면', 'Single scene', ''],
    ['cover', '표지', 'Cover art', 'illustrated book cover, striking central silhouette, no title or text'],
    ['diptych', '두 컷', 'Diptych', 'comic diptych, two distinct sequential panels, consistent subjects, no text'],
    ['comic', '네 컷', 'Four panels', '2 by 2 comic grid, four sequential panels, consistent characters, thin gutters, no text'],
] as const
export type Direction = {
    shot?: string; light?: string; composition?: string
    format?: 'tags' | 'prose'
    characters?: CastMember[]
    /** Exact, comma-delimited tag substitutions. Never evaluated as regex or code. */
    rules?: string
    steps?: number; guidance?: number
}

export function boundedNumber(value: unknown, min: number, max: number, integer = false) {
    return typeof value === 'number' && Number.isFinite(value) && (!integer || Number.isInteger(value))
        && value >= min && value <= max ? value : undefined
}
const field = (x: unknown, n: number) => typeof x === 'string' ? x.slice(0, n) : ''
const key = (list: readonly (readonly string[])[], value: unknown) => list.find(v => v[0] === value)?.[0] ?? list[0][0]
export function direction(value?: Direction): Direction {
    return {
        shot: key(shots, value?.shot), light: key(lighting, value?.light),
        composition: key(compositions, value?.composition),
        format: value?.format === 'tags' ? 'tags' : 'prose',
        characters: castCards(value?.characters),
        rules: field(value?.rules, 1600),
        steps: boundedNumber(value?.steps, 1, 50, true),
        guidance: boundedNumber(value?.guidance, 0, 30),
    }
}

export function directionPrompt(look: Direction): string[] {
    const d = direction(look)
    const parts = d.characters.map(namedPortrait)
    return [...parts, shots.find(s => s[0] === d.shot)?.[3], lighting.find(l => l[0] === d.light)?.[3],
        compositions.find(c => c[0] === d.composition)?.[3]].filter(Boolean)
}

/** A single pass over the original tag list. A blank replacement removes a
 * whole tag. Replacements cannot recursively match other rules. */
export function replaceTags(input: string, rules: string) {
    const entries = new Map<string, string>()
    for (const line of field(rules, 1600).split(/\r?\n/)) {
        const sep = line.indexOf('=>')
        if (sep === -1) continue
        const tag = line.slice(0, sep).trim().toLowerCase()
        if (tag) entries.set(tag, line.slice(sep + 2).trim())
    }
    if (!entries.size) return input
    return input.split(',').map(raw => entries.get(raw.trim().toLowerCase()) ?? raw.trim()).filter(Boolean).join(', ')
}
