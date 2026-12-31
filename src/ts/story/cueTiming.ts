import type { Intervention, StageOverride } from './novel'
import { filmFields } from './stageVocabulary'

/** Project a line's cues without modifying either saved directions or previous
 * frames. A reaction can introduce a listener only at its actual cue. */
export function applyEvent(cue: StageOverride, spokenBy: string, at: number, reactions = true): StageOverride {
    if (!cue.events?.length || cue.events[0].at > at) return cue
    const result = { ...cue, listeners: cue.listeners?.map((l) => ({ ...l })) }
    const lead = cue.subject ?? spokenBy
    function listener(name: string) {
        const list = (result.listeners ??= [])
        let row = list.find((l) => l.name === name)
        if (!row && list.length < 2 && name && name !== lead) {
            row = { name }
            list.push(row)
        }
        return row
    }
    for (const event of cue.events) {
        if (event.at > at) break
        if (event.frame) result.frame = event.frame
        if (event.overlay) result.overlay = event.overlay
        if (event.partner) listener(event.partner)
        const target = event.target && event.target !== lead ? (reactions ? listener(event.target) : undefined) : result
        if (target) {
            if (event.face) target.face = event.face
            if (event.bubble !== undefined) target.bubble = event.bubble
            if (event.motion) target.motion = event.motion
        }
        for (const key of filmFields) if (event[key]) Object.assign(result, { [key]: event[key] })
        if (event.mode) result.mode = event.mode
        if (event.camera) {
            result.camera = event.camera
            result.focus = event.target
        }
        if (event.light) result.light = event.light
        if (event.sound) result.sound = event.sound
    }
    return result
}

/** A sound, text or lens change must not restart an unrelated actor's
 * animation. Repeated identical gestures still need separate start times. */
export function lastCue(cue: StageOverride, at: number, key: keyof Intervention, person?: string, lead?: string) {
    return (
        cue.events?.findLast((e) => e.at <= at && e[key] !== undefined && (!person || (e.target || lead) === person))
            ?.at ?? -1
    )
}

/** In instant-text mode only the acting is timed, never the reader's input.
 * Keep same-word changes together. Work scales with the number of events,
 * not with the length of a long paragraph. */
export function performanceTimes(length: number, events: Intervention[]) {
    if (!events?.length) return []
    const step = Math.min(53, 3150 / Math.max(1, length))
    return [...new Set(events.map((e) => e.at).filter((at) => at > 0 && at <= length))]
        .sort((a, b) => a - b)
        .map((at) => ({ at, ms: Math.round(160 + at * step) }))
}
