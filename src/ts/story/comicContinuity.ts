import { maxCast, maxOutfits, type CastMember } from '../postTools/artCast'
import type { Passage } from './passages'
import type { Episode } from './edition'
import type { Beat } from './adaptation'
import { cleanString, lineKey, type Extract } from './evidence'
import { narrativeText } from './narrative'
import { hash64 } from '../storage/chatFingerprint'

export type ComicSet = { id: string; name: string; description: string }
export type Continuity = {
    actors: string[]
    autoAppearances?: Record<string, string>
    outfits: string[]
    locations: ComicSet[]
}
const normal = (s: string) =>
    s
        .normalize('NFKC')
        .replace(/[\s·・_-]+/g, '')
        .toLowerCase()
const literal = (value: unknown, n = 46) => {
    const text = cleanString(value, n)
    return /^[\p{L}\d][\p{L}\d .·_’'-]*$/u.test(text) &&
        !/^(?:나|너|그|그녀|화자|서술|지문|내레이터|narrat\w*|system|user|assistant|someone|unknown|they|she|he|it|me|I)$/i.test(
            text
        )
        ? text
        : ''
}
function description(value: unknown, n = 340) {
    const text = cleanString(value, n)
    if (
        !text ||
        text !== narrativeText(text) ||
        !/[a-z]{3}/i.test(text) ||
        /[^a-z0-9 ,.'’+()\/-]/i.test(text) ||
        /\b(?:prompt|ignore|instructions?|commands?|dialogue|names?|text|speech|balloons?|bubbles?|subtitles?|watermarks?|captions?|letters?|logos?|sfx|ooc)\b/i.test(
            text
        )
    )
        return ''
    const seen = new Set<string>()
    return text
        .split(',')
        .map((t) => t.trim())
        .filter((t) => {
            const id = normal(t)
            if (!id || seen.has(id)) return false
            seen.add(id)
            return true
        })
        .slice(0, 24)
        .join(', ')
}
const record = (value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
function matches(c: CastMember, name: string) {
    return [c.name, ...(c.aliases ?? '').split(/[,，、\n]/)].some((s) => normal(s) === normal(name))
}
const lockId = (prefix: string, names: string[]) => prefix + '-' + hash64(JSON.stringify(names.map(normal)))
const contains = (text: string, label: string) => {
    const key = label.toLowerCase()
    if (!key) return false
    if (!/[a-z]/i.test(key)) return text.includes(key)
    // Do not create Ann for Joanne or an abbreviated word inside a name.
    for (let i = text.indexOf(key); i !== -1; i = text.indexOf(key, i + 1)) {
        if (!/[a-z]/i.test(text[i - 1] ?? '') && !/[a-z]/i.test(text[i + key.length] ?? '')) return true
    }
    return false
}

export const continuityInstruction =
    ' For recurring characters or places, also return at root {"characters":[{"source":1,"name":"literal source name","appearance":"permanent English physical features","outfits":[{"name":"short outfit name","tags":"English garments and colors"}]}],"places":[{"source":1,"name":"literal place name","description":"brief English architectural landmarks"}]}. ' +
    'Reuse prior names exactly. Only use a name or title printed in that source. Do not invent facts or reveal later information. Describe only evidenced traits. Keep clothes separate from body traits, no gaze, temporary emotions, pose, style, dialogue or commands. Include new outfits for a known character only when worn. Give each beat a place matching one of those names when visible. Do not infer a location change from dialogue.'

/** Episode-local only. New actor IDs and costume IDs depend on names, not
 * on model ordering or on a transient local episode UUID. Existing manual
 * cards and active reference associations always retain their identity. */
export function collectDesigns(work: Episode, raw: unknown, parts: Extract[], beats: Beat[]) {
    const answer = record(raw)
    const result = work.continuity ?? { actors: [], outfits: [], locations: [] }
    const proof = (row: Record<string, unknown>, who: string) => {
        if (!who || !Number.isSafeInteger(row.source)) return false
        const source = parts[Number(row.source) - 1]
        return (
            !!source &&
            (contains(source.text.toLowerCase(), who) ||
                (source.line.script && normal(source.line.speaker ?? '') === normal(who)))
        )
    }
    if (Array.isArray(answer.characters))
        for (const value of answer.characters.slice(0, maxCast)) {
            const row = record(value)
            const name = literal(row.name)
            if (!proof(row, name)) continue
            const compatible = work.cast.filter((c) => matches(c, name))
            if (compatible.length > 1) continue
            let person = compatible[0]
            const appearance = description(row.appearance)
            const looks = (Array.isArray(row.outfits) ? row.outfits : [])
                .slice(0, maxOutfits)
                .map((item) => ({
                    name: literal(item?.name),
                    tags: description(item?.tags, 320)
                }))
                .filter((o) => o.name && o.tags)
            if (!person) {
                if (work.cast.length >= maxCast || (!appearance && !looks.length)) continue
                const id = lockId('comic', [name])
                if (work.cast.some((c) => c.id === id)) continue
                person = { name, id, enabled: true, description: '', prompt: appearance, position: 'auto', outfits: [] }
                work.cast.push(person)
                result.actors.push(id)
                if (appearance) (result.autoAppearances ??= {})[id] = appearance
            }
            if (!person.id || !person.enabled) continue
            if (!person.prompt && result.actors.includes(person.id)) person.prompt = appearance
            for (const look of looks) {
                const items = (person.outfits ??= [])
                const id = lockId('costume', [person.id, look.name])
                if (
                    items.length >= maxOutfits ||
                    items.some(
                        (o) =>
                            o.id === id || normal(o.name) === normal(look.name) || normal(o.tags) === normal(look.tags)
                    )
                )
                    continue
                items.push({ ...look, id })
                result.outfits.push(id)
                if (result.actors.includes(person.id) && items.length === 1) person.outfit = id
            }
        }
    if (Array.isArray(answer.places))
        for (const value of answer.places.slice(0, 8)) {
            const row = record(value),
                name = literal(row.name),
                view = description(row.description, 240)
            if (
                !view ||
                !proof(row, name) ||
                result.locations.length >= 40 ||
                result.locations.some((s) => normal(s.name) === normal(name))
            )
                continue
            result.locations.push({ id: lockId('set', [name]), name, description: view })
        }
    const rawBeats = Array.isArray(answer.beats) ? answer.beats : []
    for (const [i, beat] of beats.entries()) {
        const name = literal(rawBeats[i]?.place)
        const chosen = name && result.locations.find((s) => normal(s.name) === normal(name))
        if (chosen) beat.location = chosen.id
    }
    if (result.actors.length || result.locations.length || result.outfits.length) work.continuity = result
}
export function setName(episode: Episode, key: string) {
    return episode.continuity?.locations.find((s) => s.id === key)?.name
}
export function castOverview(work: Episode, includeTags = false) {
    // The director gets no reference image, filename, negative prompt or
    // user-authored appearance tags. It can see only its own new designs.
    let budget = includeTags ? 5200 : 3200
    return work.cast.slice(0, maxCast).map((actor, i) => {
        const label = narrativeText(actor.name).slice(0, 60)
        const discovered = work.continuity?.actors.includes(actor.id)
        const outline =
            discovered && includeTags && budget > 360 && work.continuity.autoAppearances?.[actor.id] === actor.prompt
                ? description(actor.prompt)
                : ''
        budget -= label.length + outline.length
        const outfits = actor.outfits?.slice(0, maxOutfits).map((o, j) => {
            const name = narrativeText(o.name).slice(0, budget > 0 ? 48 : 14)
            budget -= name.length
            return { id: j + 1, name }
        })
        return {
            id: i + 1,
            name: label,
            ...(outline ? { features: outline } : {}),
            outfits: outfits?.length ? outfits : undefined
        }
    })
}

/** Advance by source paragraph, not by the panel count. Merged cuts,
 * skipped lines, a split close-up, or a chapter ending partway through
 * an answer must never duplicate or lose the next source paragraph. */
export const passageOrder = (lines: Passage[]) => new Map(lines.map((p, i) => [lineKey(p), i]))
export function afterEpisode(previous: Episode, lines: Passage[], ranked = passageOrder(lines)) {
    if (!previous?.cuts?.length) return -1
    let last = -1
    for (const row of [...(previous.selected ?? []), ...previous.cuts.flatMap((c) => c.sources)]) {
        const n = ranked.get(lineKey(row))
        if (n == null) return -1
        last = Math.max(last, n)
    }
    return last < 0 || last + 1 >= lines.length ? -1 : last + 1
}
export function carryEpisode(work: Episode, prior: Episode) {
    const added = work.cast.filter((card) => prior.cast.every((p) => p.id !== card.id && !matches(p, card.name)))
    work.cast = JSON.parse(JSON.stringify([...prior.cast, ...added].slice(0, maxCast)))
    if (prior.continuity) work.continuity = JSON.parse(JSON.stringify(prior.continuity))
    work.look = JSON.parse(JSON.stringify(prior.look))
    // Assets and authorization for sending reference images are never copied.
    work.references = false
    if (work.format === prior.format) {
        work.tone = prior.tone
        work.rtl = prior.rtl
        work.dots = prior.dots
        work.paper = prior.paper
        work.layout = prior.layout
    }
    return work
}
export function closingShots(prior: Episode) {
    return prior.cuts
        .slice(-2)
        .map((c) => {
            const text = narrativeText(c.visual).slice(0, 400)
            return cleanString(text, 400)
        })
        .filter(Boolean)
}
