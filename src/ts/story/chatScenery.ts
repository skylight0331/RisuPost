import type { Chat, Message } from '../storage/databaseTypes'
import { hiddenTurns } from '../postTools/hiddenTurns'
import { defaults, sceneFrom, sceneKey, type Scene } from './pixel/catalog'
import type { ChatPixelSettings } from './pixelPreferences'
import { sceneMarkers, sceneProse } from './sceneMarkers'
import { inferScene, isSceneTransitionLine, shouldResetWeather, type Hint } from './scenery'

type Cue = { offset: number; patch: Hint; explicit?: boolean }
type Plan = { cues: Cue[]; summary: Hint; explicit: boolean }
type Row = Pick<Message, 'data' | 'role'>
const empty: Plan = { cues: [], summary: {}, explicit: false }
export const glyphs = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '')

/** A tag closes the whole reply only when it's the sole, trailing tag.
 * Otherwise, don't use a cue until the reader reaches its source. When the
 * author explicitly directs a turn, incidental place names mustn't undo it. */
export function scenePlan(raw: string, infer: boolean): Plan {
    const markers = sceneMarkers(raw)
    if (!markers.length && !infer) return empty
    const prose = sceneProse(raw)
    const cues: Cue[] = []
    const summary: Hint = {}
    let from = 0,
        offset = 0
    function add(start: number, patch: Hint, explicit = false) {
        if (!patch.place && !patch.weather && !patch.time && !patch.timeJump) return
        offset += glyphs(prose.slice(from, start)).length
        from = start
        Object.assign(summary, patch)
        if (cues.at(-1)?.offset === offset) Object.assign(cues.at(-1).patch, patch)
        else cues.push({ offset, patch, explicit })
    }
    if (markers.length) {
        for (const tag of markers) {
            add(markers.length === 1 && !prose.slice(tag.end).trim() ? 0 : tag.start, tag.scene, true)
        }
        return { cues, summary, explicit: true }
    }
    // Segment narration by explicit scene breaks / movement transitions instead of
    // switching backgrounds line-by-line while scrolling through one turn.
    const lines = [...prose.matchAll(/[^\r\n]+/g)].filter((m) => m[0].trim())
    if (!lines.length) return empty
    let segStart = 0
    const flush = (a: number, b: number) => {
        if (a >= b) return
        const block = lines
            .slice(a, b)
            .map((m) => m[0])
            .join('\n')
        const hint = inferScene(block)
        add(lines[a].index ?? 0, hint, false)
    }
    for (let i = 1; i < lines.length; i++) {
        if (isSceneTransitionLine(lines[i][0])) {
            flush(segStart, i)
            segStart = i
        }
    }
    flush(segStart, lines.length)
    return { cues, summary, explicit: false }
}

// Bounded by the room's own message lifetime. Keep no reconstructed prose
// or DOM nodes in this cache. Compare the raw string after edits/swipes.
const plans = new WeakMap<Row, { text: string; infer: boolean; plan: Plan }>()
function lookup(row: Row, infer: boolean) {
    if (!row?.data || typeof row.data !== 'string') return empty
    infer = infer && row.role === 'char'
    const old = plans.get(row)
    if (old?.text === row.data && old.infer === infer) return old.plan
    const plan = scenePlan(row.data, infer)
    plans.set(row, { text: row.data, infer, plan })
    return plan
}

export type ReadingPoint = { turn: number; offset: number }
export function sceneOffsets(text: string, infer: boolean, row: Row) {
    const { cues } = lookup(row, infer)
    return cues.some((c) => c.offset > 0) ? { prose: glyphs(sceneProse(text)), cues } : undefined
}

/** Walk back until the active scene is resolved, respecting tag continuity and
 * preventing stale inferred weather from leaking across day/location jumps. */
export async function chatSceneAt(
    chat: Chat,
    greeting: Row,
    point: ReadingPoint,
    settings: Pick<ChatPixelSettings, 'enabled' | 'mode' | 'fill' | 'fallback'>,
    cancelled: () => boolean = () => false
) {
    if (!settings.enabled || cancelled()) return ''
    const base = sceneFrom(settings.fallback) ?? defaults
    if (settings.mode === 'fixed') return sceneKey(base)
    const infer = settings.mode === 'auto'
    const hidden = hiddenTurns(chat)
    const resolved: Partial<Scene> = {}
    let blockWeatherCarry = false
    let start = performance.now()
    for (let i = Math.min(point.turn, chat.message.length - 1); i >= -1; i--) {
        if (performance.now() - start > 6) {
            await new Promise<void>((resolve) => setTimeout(resolve, 0))
            if (cancelled()) return ''
            start = performance.now()
        }
        const m = i >= 0 ? chat.message[i] : undefined
        if (m?.disabled === 'allBefore') break
        if (
            i === -1
                ? chat.firstMessageDisabled
                : !m ||
                  m.disabled ||
                  m.isComment ||
                  hidden.has(m.chatId) ||
                  (m.role !== 'char' && m.role !== 'user') ||
                  (chat.isStreaming && i === chat.message.length - 1)
        )
            continue
        const plan = lookup(i < 0 ? greeting : m, infer)
        let patch: Hint = plan.summary
        if (i === point.turn && point.offset !== Infinity) {
            patch = {}
            for (const cue of plan.cues) {
                if (cue.offset > point.offset) break
                Object.assign(patch, cue.patch)
            }
        }
        if (patch.place && !resolved.place) resolved.place = patch.place
        if (patch.time && !resolved.time) resolved.time = patch.time
        if (patch.weather && !resolved.weather && !blockWeatherCarry) {
            const candidate: Scene = {
                place: patch.place ?? resolved.place ?? base.place,
                time: patch.time ?? resolved.time ?? base.time,
                weather: patch.weather
            }
            const newerHint: Hint = {
                place: resolved.place,
                time: resolved.time
            }
            if (plan.explicit || !shouldResetWeather(candidate, newerHint)) {
                resolved.weather = patch.weather
            }
        }
        if (patch.timeJump && !resolved.weather) {
            resolved.weather = 'clear'
            blockWeatherCarry = true
        }
        if (resolved.place && resolved.time && resolved.weather) break
    }
    return settings.fill || resolved.place || resolved.time || resolved.weather
        ? sceneKey({ ...base, ...resolved })
        : ''
}
