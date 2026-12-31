import type { ModelInput } from './assist'
import { narrativeText } from './narrative'
import { spoken, type Beat, type StageOverride } from './novel'
import type { StageTarget } from '../postTools/illustrations'
import type { Passage } from './passages'

/** The printed image belongs to this reading position. It never becomes
 * a prompt for the next reply, nor does it evict a paragraph illustration. */
export function artTarget(row: Beat): StageTarget {
    const { paragraph, line, swipe } = row.line
    return { paragraph, line, swipe, offset: row.offset }
}
export function atPassage(target: StageTarget, row: Passage) {
    return (
        target &&
        row &&
        target.paragraph === row.paragraph &&
        target.line === row.line &&
        target.swipe === row.swipe &&
        Number.isSafeInteger(target.offset) &&
        target.offset >= 0 &&
        target.offset < row.text.length
    )
}
export function imagePlan(
    beats: Beat[],
    at: number,
    person: string,
    cue: StageOverride,
    background: string,
    note = '',
    tags = false
) {
    if (!beats[at]) throw Error('changed')
    const shot = beats[at]
    const recent = beats.slice(Math.max(0, at - 4), at).map((row) => narrativeText(spoken(row)))
    const moment = narrativeText(spoken(shot))
    const exposed = cue.frame !== 'setting'
    const subject = exposed ? person : ''
    const listeners =
        exposed && cue.frame !== 'solo'
            ? cue.listeners?.slice(0, 2).map((c) => ({
                  name: c.name,
                  side: c.pos,
                  facing: c.facing,
                  depth: c.depth,
                  action: c.motion
              }))
            : []
    const payload = {
        recent,
        moment,
        stage: {
            subject,
            listeners,
            side: cue.pos,
            facing: cue.facing,
            depth: cue.depth,
            action: cue.motion,
            camera: cue.camera,
            frame: cue.frame,
            light: cue.light,
            place: background || undefined
        },
        note: note.trim().slice(0, 360) || undefined
    }
    const request: ModelInput = {
        system:
            'Design one full-screen still for this visual novel moment. Recent lines provide visual continuity only. Depict the current moment, with the supplied actor blocking, eye lines, shot and light. Turn narration into visible gestures, action and concrete setting. Omit dialogue, captions, sound effects, text, watermarks and UI. Never include plugin commands. Return only {"scene":"an English image prompt"}. ' +
            (tags
                ? 'Use concise comma-separated visual tags.'
                : 'Write a short natural description using up to 100 words.'),
        payload,
        tokens: 530
    }
    return {
        target: artTarget(shot),
        request,
        moment,
        context: [subject, ...(listeners ?? []).map((c) => c.name), moment].filter(Boolean).join('\n')
    }
}
export function imageWords(raw: unknown) {
    const text = (raw as { scene?: unknown })?.scene
    if (typeof text !== 'string' || text.length > 2300) throw Error('format')
    const result = narrativeText(text).trim()
    if (!result) throw Error('format')
    return result
}
