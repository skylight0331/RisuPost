import type { ModelInput } from './assist'
import type { StageOverride, Zone } from './novel'
import type { Costume } from './vnCast'
import { narrativeText } from './narrative'
import { zoneNames } from './touchRegions'

export type Reply = { first?: string; again?: string; face?: string }
export type ResponseSet = Partial<Record<Zone, Reply>>
export type ActorResponses = { name: string; values: ResponseSet }
export const replyZones = Object.keys(zoneNames) as Zone[]
export const maxReaction = 112

function text(value: unknown, limit = maxReaction) {
    if (typeof value !== 'string') return ''
    const line = narrativeText(value.slice(0, limit * 8))
        .replace(/\s+/g, ' ')
        .trim()
    return Array.from(line).slice(0, limit).join('')
}

/** A line's direction can change speakers after the reaction editor has
 * closed. Keep these overrides attached to the person, even in a group. */
export function reactionsFor(cue: StageOverride, name: string, lead: boolean): ResponseSet {
    const replies: ResponseSet = {}
    const edits = cue.responses?.find((entry) => entry.name === name)
    for (const zone of replyZones) {
        const reply = edits?.values?.[zone]
        if (reply) replies[zone] = { ...reply }
        else if (lead && (cue.touch?.[zone] || cue.touchAgain?.[zone] || cue.touchFace?.[zone])) {
            replies[zone] = { first: cue.touch?.[zone], again: cue.touchAgain?.[zone], face: cue.touchFace?.[zone] }
        }
    }
    return replies
}

export function editResponses(
    cue: StageOverride | undefined,
    name: string,
    replies: ResponseSet,
    zones: Zone[]
): StageOverride {
    const next = { ...cue }
    if (!name) return next
    const keep = next.responses?.filter((entry) => entry.name !== name) ?? []
    const values = { ...next.responses?.find((entry) => entry.name === name)?.values }
    for (const zone of zones) {
        if (!replyZones.includes(zone)) continue
        const reply = replies[zone]
        if (reply) values[zone] = { first: text(reply.first), again: text(reply.again), face: reply.face || undefined }
        else delete values[zone]
    }
    if (Object.keys(values).length) keep.push({ name, values })
    if (keep.length) next.responses = keep
    else delete next.responses
    return next
}

export interface ResponsePlan {
    request: ModelInput
    zones: Zone[]
    images: Costume[]
}

export function reactionPlan(
    name: string,
    requested: Zone[],
    previous: string[],
    faces: Costume[],
    note = ''
): ResponsePlan {
    const zones = replyZones.filter((zone) => requested.includes(zone))
    const images = faces
        .filter((c) => c.set === 'face' && c.owner === name && text(c.name, 65) && !/[\\/:]/.test(c.name))
        .slice(0, 36)
    if (!text(name, 64) || !zones.length) throw Error('format')
    const request: ModelInput = {
        system: 'Write tap reactions for ONE visible actor on an existing visual novel stage. Do not rewrite dialogue, choose shots, add events to the plot, or reveal anything not yet read. Each requested part gets a brief in-character line for a first tap and a different one for another tap, in the language of the passage. Use only the supplied part names and numeric expression IDs, or omit the expression. Keep it conversational, nonsexual and appropriate for the scene. Return {"replies":[{"zone":"head","first":"…","again":"…","face":1}]}.',
        payload: {
            actor: text(name, 64),
            parts: zones,
            recent: previous
                .slice(-5)
                .map((s) => text(s, 240))
                .filter(Boolean),
            expressions: images.map((c, i) => ({ id: i + 1, name: text(c.name, 65) })),
            preferences: text(note, 520) || undefined
        },
        tokens: 280 + zones.length * 155
    }
    return { request, zones, images }
}

export function decodeResponses(raw: unknown, plan: ResponsePlan): ResponseSet {
    const replies = (raw as { replies?: unknown })?.replies
    if (!Array.isArray(replies)) throw Error('format')
    const result: ResponseSet = {}
    for (const item of replies.slice(0, 16)) {
        const zone = item?.zone as Zone
        if (!plan.zones.includes(zone) || result[zone]) continue
        const first = text(item.first),
            again = text(item.again)
        if (!first) continue
        const face = Number.isSafeInteger(item.face) ? plan.images[item.face - 1]?.key : undefined
        result[zone] = { first, again, face }
    }
    if (!Object.keys(result).length) throw Error('format')
    return result
}
