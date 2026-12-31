import type { Chat, Message } from '../storage/databaseTypes'
import { hiddenTurns } from '../postTools/hiddenTurns'
import { defaults, sceneFrom, sceneKey, type Scene } from './pixel/catalog'
import type { ChatPixelSettings } from './pixelPreferences'
import { sceneMarkers, sceneProse } from './sceneMarkers'
import { inferScene } from './scenery'

type Cue = { offset: number; patch: Partial<Scene> }
type Plan = { cues: Cue[]; summary: Partial<Scene> }
type Row = Pick<Message, 'data' | 'role'>
const empty: Plan = { cues: [], summary: {} }
export const glyphs = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '')

/** A tag closes the whole reply only when it's the sole, trailing tag.
 * Otherwise, don't use a cue until the reader reaches its source. When the
 * author explicitly directs a turn, incidental place names mustn't undo it. */
export function scenePlan(raw: string, infer: boolean): Plan {
    const markers = sceneMarkers(raw)
    if (!markers.length && !infer) return empty
    const prose = sceneProse(raw)
    const cues: Cue[] = []
    const summary: Partial<Scene> = {}
    let from = 0,
        offset = 0
    function add(start: number, patch: Partial<Scene>) {
        if (!patch.place && !patch.weather && !patch.time) return
        offset += glyphs(prose.slice(from, start)).length
        from = start
        Object.assign(summary, patch)
        if (cues.at(-1)?.offset === offset) Object.assign(cues.at(-1).patch, patch)
        else cues.push({ offset, patch })
    }
    if (markers.length) {
        for (const tag of markers) add(markers.length === 1 && !prose.slice(tag.end).trim() ? 0 : tag.start, tag.scene)
    } else {
        for (const line of prose.matchAll(/[^\r\n]+/g)) {
            if (line[0].trim()) add(line.index, inferScene(line[0]))
        }
    }
    return { cues, summary }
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

/** Walk back only until each component has been supplied. Yield on long
 * histories and abandon work on room changes, scrolling or disabling. */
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
        let patch = plan.summary
        if (i === point.turn && point.offset !== Infinity) {
            patch = {}
            for (const cue of plan.cues) {
                if (cue.offset > point.offset) break
                Object.assign(patch, cue.patch)
            }
        }
        if (patch.place && !resolved.place) resolved.place = patch.place
        if (patch.time && !resolved.time) resolved.time = patch.time
        if (patch.weather && !resolved.weather) resolved.weather = patch.weather
        if (resolved.place && resolved.time && resolved.weather) break
    }
    return settings.fill || resolved.place || resolved.time || resolved.weather
        ? sceneKey({ ...base, ...resolved })
        : ''
}
