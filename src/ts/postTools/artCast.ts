import { readWardrobe, safeCenter, type ArtCenter, type BodyForm } from './artForms'

/** Character cards live inside a look. Shots refer to stable ids, so deleting
 * or reordering a card must not give another character its costume. */
export const maxCast = 22
export const legacyCastLimit = 6
export const maxOutfits = Number.POSITIVE_INFINITY
export const positions = ['auto', 'left', 'center', 'right'] as const
export type Position = (typeof positions)[number]
export type Outfit = { id: string; name: string; tags: string }
export type ActorSex = 'female' | 'male' | 'other'
export type CastMember = {
    id?: string
    name: string
    description: string
    enabled: boolean
    aliases?: string
    prompt?: string
    negative?: string
    position?: Position
    outfits?: Outfit[]
    outfit?: string
    outfitTags?: string
    form?: string
    formName?: string
    forms?: BodyForm[]
    center?: ArtCenter
    persona?: boolean
    action?: string
    sex?: ActorSex
    facing?: string
    interactions?: string[]
}
export type Casting = { id: string; outfit?: string }
export type Portrait = { prompt: string; negative: string; position: Position; center?: ArtCenter }

const field = (x: unknown, n: number) => (typeof x === 'string' ? x.slice(0, n) : '')

/** Older looks have no IDs. Derive deterministic ones until the next save. */
function cardId(input: unknown, seen: Set<string>, index: number) {
    let id = typeof input === 'string' && /^[\w-]{1,80}$/.test(input) ? input : 'card-' + index
    while (seen.has(id)) id = 'card-' + ++index
    seen.add(id)
    return id
}
export function castCards(input: unknown): CastMember[] {
    if (!Array.isArray(input)) return []
    const ids = new Set<string>()
    return input.slice(0, maxCast).map((person, i) => {
        const center = safeCenter(person?.center)
        const sex: ActorSex | undefined =
            person?.sex === 'female' || person?.sex === 'male' || person?.sex === 'other' ? person.sex : undefined
        const interactions = Array.isArray(person?.interactions)
            ? person.interactions
                  .filter((tag: unknown): tag is string => typeof tag === 'string' && !!tag.trim())
                  .map((tag: string) => tag.trim().slice(0, 80))
                  .slice(0, 6)
            : undefined
        return {
            id: cardId(person?.id, ids, i),
            name: field(person?.name, 60),
            enabled: person?.enabled === true,
            aliases: field(person?.aliases, 180),
            position: positions.includes(person?.position) ? person.position : 'auto',
            ...readWardrobe(person),
            ...(field(person?.outfitTags, 320) ? { outfitTags: field(person.outfitTags, 320) } : {}),
            ...(field(person?.action, 320) ? { action: field(person.action, 320) } : {}),
            ...(field(person?.facing, 48) ? { facing: field(person.facing, 48) } : {}),
            ...(sex ? { sex } : {}),
            ...(interactions?.length ? { interactions } : {}),
            ...(center ? { center } : {}),
            ...(person?.persona === true ? { persona: true } : {})
        }
    })
}

/** Undefined means follow the look. An explicit empty list means no cast. */
export function readCasting(value: unknown): Casting[] | undefined {
    if (!Array.isArray(value)) return
    const result: Casting[] = []
    for (const row of value.slice(0, maxCast)) {
        if (typeof row?.id !== 'string' || !/^[\w-]{1,80}$/.test(row.id) || result.some((c) => c.id === row.id))
            continue
        result.push({
            id: row.id,
            outfit: typeof row.outfit === 'string' && /^[\w-]{0,80}$/.test(row.outfit) ? row.outfit : undefined
        })
    }
    return result
}
export function castForScene(cards: CastMember[], casting?: Casting[]): CastMember[] {
    if (!casting) return cards
    return cards.map((card) => {
        const choice = casting.find((pick) => pick.id === card.id)
        const outfit = choice?.outfit ?? card.outfit
        return { ...card, enabled: !!choice, outfit: card.outfits?.some((o) => o.id === outfit) ? outfit : '' }
    })
}

function mentions(text: string, token: string) {
    const name = token.normalize('NFKC').toLowerCase().trim()
    if (!name) return false
    // Preserve particles in names like "서하가". Avoid matching Ann in Joanne.
    for (let i = text.indexOf(name); i !== -1; i = text.indexOf(name, i + 1)) {
        if (/^[a-z0-9]/.test(name) && /[a-z0-9]/.test(text[i - 1] ?? '')) continue
        if (/[a-z0-9]$/.test(name) && /[a-z0-9]/.test(text[i + name.length] ?? '')) continue
        return true
    }
    return false
}

/** Local only. Do not include aliases or inactive outfits in either request. */
export function matchCast(cards: CastMember[], excerpt: string): Casting[] {
    const text = excerpt.slice(0, 20000).normalize('NFKC').toLowerCase()
    return cards
        .filter(
            (c) => c.enabled && [c.name, ...(c.aliases ?? '').split(/[,，、\n]/)].some((name) => mentions(text, name))
        )
        .map((c) => ({ id: c.id }))
}
/** Asset Maid-style gender/count tags for NAI V4/V4.5/V5 base_caption.
 * Only emitted when characters carry explicit `sex` metadata (preserving
 * legacy test fixtures and custom prompts without sex tags). */
export function actorCountTags(people: CastMember[]): string[] {
    const active = people.filter((p) => p?.enabled)
    if (!active.length) return []
    if (!active.some((p) => p.sex)) return []
    let girls = 0
    let boys = 0
    for (const p of active) {
        if (p.sex === 'female') girls++
        else if (p.sex === 'male') boys++
    }
    const tags: string[] = []
    if (girls > 0) tags.push(girls === 1 ? '1girl' : girls + 'girls')
    if (boys > 0) tags.push(boys === 1 ? '1boy' : boys + 'boys')
    if (girls === 1 && boys === 0 && active.length === 1) tags.push('solo')
    else if (boys === 1 && girls === 0 && active.length === 1) tags.push('solo')
    return tags
}

const RATING_TAGS = new Set([
    'sfw',
    'nsfw',
    'rating:general',
    'rating:sensitive',
    'rating:questionable',
    'rating:explicit',
    'rating:safe'
])

/** Split comma-separated prompt tags while keeping NAI weight blocks
 * (`1.2::a, b::`), `[a, b]` de-emphasis, and `{a, b}` emphasis intact. */
export function splitWeightedTags(text: string): string[] {
    const out: string[] = []
    let i = 0
    const len = text.length
    while (i < len) {
        while (i < len && /[\s,]/.test(text[i])) i++
        if (i >= len) break
        const weightStart = /^-?\d+(?:\.\d+)?::/.exec(text.slice(i))
        if (weightStart) {
            const close = text.indexOf('::', i + weightStart[0].length)
            if (close >= 0) {
                const token = text.slice(i, close + 2).trim()
                if (token) out.push(token)
                i = close + 2
                continue
            }
        }
        let depthSquare = 0
        let depthCurly = 0
        let depthParen = 0
        let j = i
        while (j < len) {
            const ch = text[j]
            if (ch === '\\' && j + 1 < len) {
                j += 2
                continue
            }
            if (ch === '[') depthSquare++
            else if (ch === ']' && depthSquare > 0) depthSquare--
            else if (ch === '{') depthCurly++
            else if (ch === '}' && depthCurly > 0) depthCurly--
            else if (ch === '(') depthParen++
            else if (ch === ')' && depthParen > 0) depthParen--
            else if (ch === ',' && depthSquare === 0 && depthCurly === 0 && depthParen === 0) break
            j++
        }
        const token = text.slice(i, j).trim()
        if (token) out.push(token)
        i = j + 1
    }
    return out
}

/** Deduplicate exact repeated tags (case-insensitive) while preserving order
 * and keeping NAI weight/bracket groups intact. */
export function dedupeTags(text: string): string {
    if (!text?.trim()) return ''
    const seen = new Set<string>()
    const kept: string[] = []
    for (const raw of splitWeightedTags(text)) {
        const key = raw.replace(/\s+/g, ' ').trim().toLowerCase()
        if (!key || seen.has(key)) continue
        seen.add(key)
        kept.push(raw)
    }
    return kept.join(', ')
}

/** Strip global rating tags from character captions (matching Asset Maid). */
export function stripCharacterRatingTags(text: string): string {
    if (!text?.trim()) return ''
    const result: string[] = []
    for (const token of splitWeightedTags(text)) {
        const weighted = /^(-?\d+(?:\.\d+)?)::([\s\S]*?)::$/.exec(token)
        if (weighted) {
            const inner = weighted[2]
                .split(',')
                .map((part) => part.trim())
                .filter((part) => part && !RATING_TAGS.has(part.toLowerCase()))
            if (inner.length) result.push(`${weighted[1]}::${inner.join(', ')}::`)
            continue
        }
        if (!RATING_TAGS.has(token.toLowerCase())) result.push(token)
    }
    return result.join(', ')
}

function readableInteraction(tag: string) {
    const match = /^(source|target|mutual)#(.+)$/i.exec(tag.trim())
    if (!match) return tag.trim()
    const [, kind, action] = match
    if (kind.toLowerCase() === 'target') return ''
    return action.trim()
}

export function appearance(person: CastMember, options?: { separate?: boolean }) {
    const separate = options?.separate === true
    const outfit = person.outfitTags?.trim() || person.outfits?.find((o) => o.id === person.outfit)?.tags.trim()
    const dynamicText = [outfit, person.action?.trim()].filter(Boolean).join(', ')
    const removesGlasses = /\b(?:no glasses|without glasses|removed glasses)\b/i.test(dynamicText)
    const cleanStatic = (raw?: string) => {
        const trimmed = raw?.trim() ?? ''
        if (!trimmed || !removesGlasses) return trimmed
        return splitWeightedTags(trimmed)
            .filter((tag) => !/\b(?:glasses|eyeglasses|spectacles)\b/i.test(tag) || /\bno glasses\b/i.test(tag))
            .join(', ')
    }
    const basePrompt = cleanStatic(person.prompt)
    const baseDesc = cleanStatic(person.description)
    const baseText = [basePrompt, baseDesc].filter(Boolean).join(', ')
    const sexTag =
        person.sex === 'female' && !/\b(?:girl|woman|female|1girl)\b/i.test(baseText)
            ? 'girl'
            : person.sex === 'male' && !/\b(?:boy|man|male|1boy)\b/i.test(baseText)
              ? 'boy'
              : ''
    const interactions = (person.interactions ?? [])
        .map((tag) => (separate ? tag.trim() : readableInteraction(tag)))
        .filter(Boolean)
    const joined = [sexTag, basePrompt, baseDesc, outfit, person.facing?.trim(), person.action?.trim(), ...interactions]
        .filter(Boolean)
        .join(', ')
    const deduped = dedupeTags(joined)
    return separate ? stripCharacterRatingTags(deduped) : deduped
}
export function namedPortrait(person: CastMember) {
    const tags = appearance(person, { separate: false })
    if (!person.enabled || !tags) return ''
    const pose = { auto: '', left: 'on the left', center: 'in the center', right: 'on the right' }[
        person.position ?? 'auto'
    ]
    const label = person.name.trim()
    const hideLabel = !label || /^free_\d+$/i.test(label)
    const body = [tags, pose].filter(Boolean).join(', ')
    return hideLabel ? body : [label, body].filter(Boolean).join(': ')
}

export function supportsPortraits(provider: string, model: string) {
    return provider === 'novelai' && /^nai-diffusion-(?:4(?:-5)?|5)-(?:full(?:-medium)?|curated)(?:-preview)?$/.test(model)
}

/** Prevent 3+ character centers from crowding on top of each other when fixed
 * coordinates are enabled, preserving left-to-right ordering. */
function spreadCrowdedCenters(points: { x: number; y: number }[]) {
    if (points.length < 3) return points
    const minDx = points.length >= 4 ? 0.17 : 0.2
    const order = points.map((p, idx) => ({ idx, x: p.x, y: p.y })).sort((a, b) => a.x - b.x)
    let crowded = false
    for (let i = 1; i < order.length; i++) {
        if (order[i].x - order[i - 1].x < minDx && Math.abs(order[i].y - order[i - 1].y) < 0.25) {
            crowded = true
            break
        }
    }
    if (!crowded) return points
    const spread = points.map((p) => ({ ...p }))
    for (let i = 0; i < order.length; i++) {
        const x = Math.round(((i + 0.85) / (order.length + 0.7)) * 100) / 100
        spread[order[i].idx].x = Math.min(0.92, Math.max(0.08, x))
    }
    return spread
}

/** Same order and coordinates in positive and negative captions. */
export function portraitCaptions(
    people: Portrait[],
    limit = legacyCastLimit,
    options?: { forceAutoCoords?: boolean }
) {
    const active = people?.filter((p) => p?.prompt?.trim()).slice(0, Math.min(limit, maxCast)) ?? []
    if (options?.forceAutoCoords) {
        return {
            coords: false,
            positive: active.map((p) => ({ char_caption: p.prompt, centers: [{ x: 0, y: 0 }] })),
            negative: active.map((p) => ({ char_caption: p.negative || '', centers: [{ x: 0, y: 0 }] }))
        }
    }
    const coords = active.some((p) => safeCenter(p.center) || (p.position && p.position !== 'auto'))
    const rawPoints = active.map((p, i) => {
        const point = safeCenter(p.center)
        if (point) return point
        const fixed = { left: 0.2, center: 0.5, right: 0.8 }[p.position]
        const x = fixed ?? (coords ? Math.round((100 * (i + 1)) / (active.length + 1)) / 100 : 0.5)
        return { x, y: 0.5 }
    })
    const points = coords ? spreadCrowdedCenters(rawPoints) : rawPoints
    return {
        coords,
        positive: active.map((p, i) => ({ char_caption: p.prompt, centers: [points[i]] })),
        negative: active.map((p, i) => ({ char_caption: p.negative || '', centers: [points[i]] }))
    }
}
