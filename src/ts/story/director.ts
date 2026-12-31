import { skipArtLore } from '../postTools/artLoreData'
import { directorBudget } from './directorBudget'
import { applyEvent } from './cueTiming'
export { applyEvent } from './cueTiming'
import { effectIds, filmFields, filmSignals, leaving } from './stageVocabulary'
import { hash64 } from '../storage/chatFingerprint'
import type { loreBook } from '../storage/databaseTypes'
import type { ModelInput } from './assist'
import { cleanString } from './evidence'
import { narrativeText } from './narrative'
import {
    gestures,
    lights,
    cameras,
    sounds,
    frames,
    depths,
    displaySpeaker,
    spoken,
    type Beat,
    type StageOverride,
    type Intervention,
    type Zone
} from './novel'
import { locations, weather, times, sceneFrom, sceneKey } from './pixel/catalog'
import { resolveName, type Library, type Costume } from './vnCast'
import type { Genre, StageSettings } from './stageSettings'
import { updateDevice } from './device'

export const genres: Record<Genre, [string, string, string]> = {
    balanced: ['이야기 중심', 'Story', 'Cut only on changes in thought or action. Prefer readable portrait acting.'],
    campus: ['청춘', 'Coming of age', 'Use generous daylight, simultaneous reactions and hesitant glances.'],
    action: [
        '액션',
        'Action',
        'Establish the axis and target, wind up, then place one punchy accent on contact. Follow with a quieter reaction.'
    ],
    cinema: ['영화', 'Cinema', 'Compose in depth with negative space, restrained camera pushes and motivated light.'],
    mystery: [
        '추리 · 공포',
        'Mystery',
        'Linger on an empty frame or witness. Withhold the subject until the text reveals it.'
    ],
    fantasy: [
        '판타지',
        'Fantasy',
        'Preserve scale with a wide entrance and selective light on magic. Give characters readable silhouettes.'
    ],
    daily: [
        '일상',
        'Slice of life',
        'Rely on small gestures, handwork, objects and two-shots, avoiding sudden movement.'
    ]
}
export const zones: Zone[] = ['head', 'face', 'shoulder', 'hands']
export type Staging = Record<string, StageOverride>
export type Take = {
    key: string
    version: string
    story?: string
    created: number
    cues: Staging
    part: number
    count: number
}
export type Recordings = Record<string, Take>
export type DirectionGroup = {
    story: string
    beats: Beat[]
    previous: Beat[]
    index: number
    count: number
    key: string
}
export type Guide = {
    config: StageSettings
    lib: Library
    notes?: string
    touchNotes?: string
    lore?: loreBook[]
    ko: boolean
    widescreen?: boolean
    alternatives?: Staging
}
export type Plan = {
    group: DirectionGroup
    input: ModelInput
    names: string[]
    images: Costume[]
    stamp: string
    allowTouch: boolean
    allowChoices: boolean
    offeredScenes: boolean
}
const pick = <T extends string>(value: unknown, pool: readonly T[]): T | undefined =>
    typeof value === 'string' && pool.includes(value as T) ? (value as T) : undefined
const slots = ['left', 'middle', 'right'] as const
const voiceModes = ['regular', 'shout', 'whisper'] as const
const sides = ['left', 'right', 'front'] as const
const clean = (text: unknown, n = 90) => narrativeText(cleanString(text, n))
const scan = (value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const hash = (...data: unknown[]) => hash64(JSON.stringify(data))
const clipping = (text: string, n: number) => Array.from(text).slice(0, n).join('')

// Late arrivals from illustration and status plugins do not change what
// the model was given. A different speaker, dialogue or swipe does.
function scriptStamp(beats: Beat[]) {
    return hash(beats.map((b) => [b.token, b.actor, b.narration, b.phone, b.spell]))
}

/** Group one reply at a time. Chunks have stable boundaries regardless of
 * the current page so opening a bookmark reuses the same performance. */
export function directionGroups(beats: Beat[], at: number): DirectionGroup[] {
    const current = beats[at]
    if (!current || current.line.role === 'user') return []
    let first = at
    while (first > 0 && beats[first - 1].line.at === current.line.at) first--
    const groups: DirectionGroup[] = []
    let end = first
    while (beats[end]?.line.at === current.line.at) end++
    const story = scriptStamp(beats.slice(first, end))
    for (let i = first; i < end; i += 16) {
        const rows = beats.slice(i, i + 16).filter((b) => b.line.at === current.line.at)
        const key = hash(current.line.id, current.line.swipe, rows[0].token)
        groups.push({
            story,
            beats: rows,
            previous: beats.slice(Math.max(0, i - 2), i),
            index: groups.length,
            count: 0,
            key
        })
    }
    for (const g of groups) g.count = groups.length
    return groups
}
export function selectedLore(all: loreBook[], text: string) {
    const s = text.toLowerCase()
    const result: string[] = []
    for (const row of all ?? []) {
        if (!row || row.disabled || row.useRegex || row.mode === 'folder' || !row.key?.trim() || !row.content || skipArtLore(row)) continue
        const matches = (key: string) =>
            (key ?? '')
                .toLowerCase()
                .split(/[,|]/)
                .map((k) => k.trim())
                .some((k) => k.length > 1 && s.includes(k))
        if (!matches(row.key) || (row.selective && !matches(row.secondkey))) continue
        const content = narrativeText(row.content).slice(0, 360)
        if (content) result.push(content)
        if (result.length >= 6) break
    }
    return result
}
function offer(group: DirectionGroup, lib: Library) {
    const rows = [...group.previous, ...group.beats]
    const text = rows.map((b) => b.text).join('\n')
    const names = [
        ...new Set([
            ...rows.map((b) => resolveName(b.actor, lib)),
            ...lib.people.keys(),
            ...[...lib.expressions.keys(), ...Object.keys(lib.artists)].filter((w) => text.includes(w))
        ])
    ]
        .filter((n) => !!n && clean(n, 60) === n)
        .slice(0, 32)
    const priority = (item: Costume) =>
        item.owner && names.includes(item.owner)
            ? item.mood
                ? 0
                : 1
            : item.set === 'backdrop'
              ? 2
              : item.owner && text.includes(item.owner)
                ? 1
                : 3
    // Round-robin across people so a large emotion library on the first
    // actor does not crowd the other actors out of the context window.
    const bins = new Map<string, Costume[]>()
    for (const entry of lib.entries) {
        if (entry.set === 'portrait' || !clean(entry.name, 100)) continue
        const key = entry.owner || entry.set
        if (!bins.has(key)) bins.set(key, [])
        bins.get(key).push(entry)
    }
    const binsSorted = [...bins.values()]
        .map((bin) => bin.sort((a, b) => priority(a) - priority(b)))
        .sort((a, b) => priority(a[0]) - priority(b[0]))
    const images: Costume[] = []
    let left = 4300
    for (let round = 0; round < 128 && left > 0 && images.length < 100; round++) {
        let added = false
        for (const bin of binsSorted) {
            const entry = bin[round]
            if (!entry) continue
            if (images.length >= 100) break
            left -= entry.name.length + entry.owner.length + 13
            if (left < 0) break
            images.push(entry)
            added = true
        }
        if (!added) break
    }
    return { names, images, text }
}
// Only the last visible blocking crosses a direction boundary. Snapshot
// post-event faces. References use the next request's allow-listed IDs.
// No file path, touch reply, hidden metadata or future beat is serialized.
function recentStage(group: DirectionGroup, images: Costume[], guide: Guide) {
    const face = (key: string, who: string) => {
        if (!key || !who) return
        const index = images.findIndex(
            (costume) => costume.set === 'face' && costume.key === key && (!costume.owner || costume.owner === who)
        )
        return index < 0 ? undefined : index + 1
    }
    const person = (name: string) => displaySpeaker(clean(name, 50))
    return group.previous.map((beat) => {
        const prior = guide.alternatives?.[beat.token] ?? {}
        const cue = applyEvent(prior, beat.actor, Infinity)
        const speaker = beat.narration ? '' : person(cue.name ?? beat.actor)
        const subject = person(cue.subject ?? speaker)
        const scene = cue.scenery && sceneFrom(cue.scenery)
        const place = cue.background ? images.findIndex((c) => c.set === 'backdrop' && c.name === cue.background) : -1
        return {
            words: clipping(spoken(beat), 220),
            speaker,
            subject: subject || undefined,
            face: face(cue.face, subject),
            position: pick(cue.pos, slots),
            facing: pick(cue.facing, sides),
            depth: pick(cue.depth, depths),
            frame: pick(cue.frame, frames),
            camera: pick(cue.camera, cameras),
            light: pick(cue.light, lights),
            scene: scene ? sceneKey(scene) : undefined,
            backdrop: place >= 0 ? place + 1 : undefined,
            exited: leaving(cue.motion) || undefined,
            cut: cue.cut || undefined,
            listeners: cue.listeners
                ?.slice(0, 2)
                .filter((l) => !leaving(l.motion))
                .map((l) => ({
                    name: person(l.name),
                    face: face(l.face, person(l.name)),
                    pos: pick(l.pos, slots),
                    facing: pick(l.facing, sides),
                    depth: pick(l.depth, depths)
                }))
        }
    })
}

const visualGuide =
    'You direct a visual novel on a layered stage. Treat the entire reply as one continuous sequence. Decide what a reader should see at each numbered line. Never generate or return the story. A speaking voice and the person on screen are separate: speaker is empty for prose, even if a person acts; subject is who to show. Lines marked narration always have an empty speaker. For dialogue use an explicit speakerHint as written, or infer the voice from adjacent lines if missing. For infer, even a nonempty hint can be a default chat name; use an empty speaker for description, action or scenery. Preserve explicit speaker labels. Do not give the speaker’s portrait to a different character. ' +
    'Use at most one main subject and two silent listeners. Keep sides of an exchange stable. Make eyes face the listener. Vary framing with purpose; establish the place first, move closer to a significant admission, let an object or listener carry a reaction. Leave lower screen space for dialogue and keep the head inside a tall crop. Keep lighting and location consistent until the story changes them. Never show the next place merely because someone mentions it. Use cut only when the previous cast should leave. ' +
    'Choose only exact candidate names or literal names present in the text. Asset IDs refer to this request only. Face IDs must belong to the person. Skip uncertain attributes or use a neutral expression. Events cue changes inside a long line. For each give a short, unique exact fragment from the displayed words to trigger the change. Use no synthetic offsets. Never reveal something early. Keep pauses calm; use motion, light, sound or a small reaction mark sparingly. '
const assignedVoice = (beat: Beat) => !!(beat.header || beat.line.script || beat.line.role === 'user')

export function prepareDirection(group: DirectionGroup, guide: Guide): Plan {
    const { lib, config } = guide
    const { images, names, text } = offer(group, lib)
    const allowTouch = config.touch
    const allowChoices = config.proposals && group.index === group.count - 1
    const offeredScenes = config.scenery === 'auto'
    const lore = config.directorLore ? selectedLore(guide.lore, text) : []
    const prompt =
        visualGuide +
        genres[config.genre][2] +
        ' Previous lines show blocking at their final word. Carry that axis, faces and place through a continuous scene. Use frame=setting for an unoccupied location, solo for an isolated subject, pair for exactly the subject and one listener, ensemble for a group. Lens movement is separate from actor depth. Supply pos, facing and depth for each person. For opposite sides use inward eyelines. Keep a near shoulder and the far face on separate sides. Do not change depth without a story reason. ' +
        ' Optional scene and event fields: transition opens a new place or time (do not use on each line), foreground sets the atmosphere, accent marks a single visual beat, delivery styles the written words. Use these sparingly. A camera of rack shifts focus from speaker to silent listener. Motion comm projects an actor over a live link, not a text message. A sustained pose (stepIn, stepBack, lean, tilt, turn, droop, comm, silhouette) lasts through later gestures in this reply until a new pose, exit, cut, or explicit motion none. Use accent inset only for a dramatic close-up of the eyes. Favor stillness when no change is justified. ' +
        ' Write a single JSON object {"scenes":[{"id":1,"speaker":"","subject":"name","face":1,"frame":"pair","pos":"right","facing":"left","depth":"middle","camera":"near","light":"dusk","motion":"lean","sound":"step","mode":"regular","bubble":"?!","listeners":[{"name":"name","face":2,"pos":"left","facing":"right","depth":"back","motion":"nod"}],"events":[{"when":"exact fragment","target":"name","motion":"flinch"}],"cut":false}]}. Return one row per supplied id in order. For each id make a concrete composition decision. Set frame and camera, with pos, depth and facing for each visible actor. For empty scenes use frame=setting. Optional backdrop and illustration are asset IDs, never URLs. Events can also set camera, light, face, bubble, mode or sound. Honor the supplied options. ' +
        (offeredScenes
            ? 'If the story identifies a location, select a pixel background as scene="place/weather/time" using only the supplied codes. '
            : '') +
        (allowTouch
            ? 'Add optional touch on each subject, keyed by the supplied contact points. Values are objects {first,again,face}. Keep both first and repeated reactions short, in voice and grounded in the current moment. '
            : '') +
        (allowChoices
            ? 'For the final line only, supply choices as up to three brief, distinct tentative next actions for the player. No new facts or outcomes. '
            : '') +
        (allowTouch || allowChoices ? 'Use the original dialogue language for all player-facing text. ' : '')
    const payload = {
        orientation: guide.widescreen ? 'landscape' : 'portrait',
        capacity: config.cast,
        cast: names,
        player: lib.user.slice(0, 60),
        roles: images.map((c, i) => [i + 1, c.owner, c.set, c.name]),
        ...(lore.length ? { characterNotes: lore } : {}),
        ...(allowTouch && guide.touchNotes?.trim() ? { touchPreferences: guide.touchNotes.trim().slice(0, 520) } : {}),
        ...(guide.notes?.trim() ? { visualPreferences: guide.notes.trim().slice(0, 1200) } : {}),
        ...(offeredScenes
            ? { places: locations.map((l) => l.id).join(' '), weather: Object.keys(weather), times: Object.keys(times) }
            : {}),
        options: {
            ...Object.fromEntries(filmFields.map((key) => [key, effectIds(key)])),
            pos: slots,
            facing: sides,
            frame: frames,
            depth: depths,
            camera: cameras,
            light: lights,
            motion: gestures,
            sound: sounds,
            mode: voiceModes,
            ...(allowTouch ? { parts: zones } : {})
        },
        previous: recentStage(group, images, guide),
        lines: group.beats.map((b, i) => ({
            id: i + 1,
            words: spoken(b).trim(),
            speakerHint: b.narration ? '' : b.actor,
            kind: b.narration
                ? 'narration'
                : assignedVoice(b) || /^[“「『"«]/u.test(b.text.trim())
                  ? 'dialogue'
                  : 'infer',
            phone: b.phone || undefined
        }))
    }
    const input = {
        system: prompt,
        payload,
        tokens: Math.min(7100, Math.max(1050, group.beats.length * (allowTouch ? 410 : 260) + 360))
    }
    const stamp = hash(
        'stage-3',
        group.story,
        group.beats.map((b) => b.token),
        config.genre,
        config.scenery,
        config.cast,
        names,
        images.map((i) => i.key),
        payload.visualPreferences,
        lore,
        allowTouch,
        allowChoices,
        group.previous.map((b) => b.token),
        ...(payload.touchPreferences ? [payload.touchPreferences] : [])
    )
    return { group, input: directorBudget(input), names, images, stamp, allowTouch, allowChoices, offeredScenes }
}

export function decodeDirection(raw: unknown, plan: Plan, patch?: { saved?: Take; ids: Set<number> }): Take {
    const { group, names, images } = plan
    const { beats } = group
    const output = scan(raw)
    const rows = output.scenes
    if (!Array.isArray(rows) || (!patch && rows.length !== beats.length)) throw Error('format')
    const seen = new Set<number>(),
        cues: Staging = {}
    const saved = patch?.saved?.key === plan.stamp ? patch.saved.cues : undefined
    if (saved) for (const b of beats) if (saved[b.token]) cues[b.token] = structuredClone(saved[b.token])
    const text = beats.map((b) => b.text).join(' ')
    const actor = (input: unknown) => {
        if (input === '') return ''
        const name = displaySpeaker(cleanString(input, 50))
        if (name && /^[\p{L}\p{N}][\p{L}\p{N} .·_()-]*$/u.test(name) && (names.includes(name) || text.includes(name)))
            return name
    }
    function image(value: unknown) {
        if (Number.isSafeInteger(value)) return images[Number(value) - 1]
        if (typeof value === 'string') return images.find((x) => x.name === value)
    }
    function face(value: unknown, person: string) {
        const match = image(value)
        if (match && person && match.set === 'face' && (!match.owner || match.owner === person)) return match.key
    }
    const bubble = (value: unknown) => {
        const s = cleanString(value, 6)
        return s && /^[?？!！.…♥♡♪♫汗💧💢☆✦]+$/u.test(s) ? s : undefined
    }
    function direct(data: Record<string, unknown>, person: string) {
        return {
            ...filmSignals(data),
            motion: pick(data.motion, gestures),
            face: face(data.face, person),
            camera: pick(data.camera, cameras),
            light: pick(data.light, lights),
            sound: pick(data.sound, sounds),
            bubble: bubble(data.bubble),
            mode: pick(data.mode, voiceModes)
        }
    }
    for (const row of rows) {
        const d = scan(row)
        if (patch && !patch.ids.has(Number(d.id))) continue
        if (!Number.isSafeInteger(d.id)) throw Error('format')
        const i = Number(d.id) - 1
        const b = beats[i]
        if (!b || seen.has(i)) throw Error('format')
        seen.add(i)
        // Narration may show a person without a nameplate. An explicit
        // script speaker always outranks a guess from the model.
        const explicit = assignedVoice(b)
        const name = b.narration ? '' : explicit ? b.actor : (actor(d.speaker) ?? b.actor)
        const subject = actor(d.subject) ?? name
        const cue: StageOverride = {
            name,
            subject,
            ...direct(d, subject),
            pos: pick(d.pos, slots),
            facing: pick(d.facing, sides),
            frame: pick(d.frame, frames),
            depth: pick(d.depth, depths)
        }
        if (d.cut === true) cue.cut = true
        if (plan.offeredScenes && typeof d.scene === 'string') {
            const scene = sceneFrom(d.scene)
            if (scene) cue.scenery = sceneKey(scene)
        }
        const bg = image(d.backdrop),
            cg = image(d.illustration)
        if (bg?.set === 'backdrop') cue.background = bg.name
        if (cg?.set === 'art') cue.illustration = cg.key
        const people = new Set([subject])
        if (Array.isArray(d.listeners) && cue.frame !== 'setting' && cue.frame !== 'solo') {
            cue.listeners = []
            for (const row of d.listeners.slice(0, 3)) {
                const item = scan(row),
                    other = actor(item.name)
                if (!other || people.has(other) || cue.listeners.length >= (cue.frame === 'pair' ? 1 : 2)) continue
                people.add(other)
                cue.listeners.push({
                    name: other,
                    face: face(item.face, other),
                    motion: pick(item.motion, gestures),
                    pos: pick(item.pos, slots),
                    facing: pick(item.facing, sides),
                    depth: pick(item.depth, depths),
                    bubble: bubble(item.bubble)
                })
            }
        }
        const words = spoken(b)
        if (Array.isArray(d.events)) {
            const events: Intervention[] = []
            for (const row of d.events.slice(0, 6)) {
                const event = scan(row),
                    fragment = cleanString(event.when, 56)
                const index = words.indexOf(fragment)
                if (!fragment || index < 0 || words.indexOf(fragment, index + 1) >= 0) continue
                const target = actor(event.target) || undefined
                if ((event.target && !target) || (target && !people.has(target))) continue
                // A lens change without a named target has its own focus rule.
                // Only the face lookup implicitly addresses the lead actor.
                const delta = direct(event, target ?? subject)
                if (!Object.values(delta).some(Boolean)) continue
                events.push({ at: index + fragment.length, target, ...delta })
            }
            if (events.length) cue.events = events.sort((a, b) => a.at - b.at)
        }
        if (plan.allowTouch && subject && d.touch) {
            const entries = scan(d.touch)
            for (const zone of zones) {
                const r = scan(entries[zone])
                const line = clean(typeof entries[zone] === 'string' ? entries[zone] : r.first, 112)
                const again = clean(r.again, 112)
                if (line) (cue.touch ??= {})[zone] = line
                if (again) (cue.touchAgain ??= {})[zone] = again
                const icon = face(r.face, subject)
                if (icon) (cue.touchFace ??= {})[zone] = icon
            }
        }
        if (i === beats.length - 1 && plan.allowChoices) {
            const choices = d.choices ?? output.choices
            if (Array.isArray(choices))
                cue.choices = [
                    ...new Set(
                        choices
                            .slice(0, 6)
                            .map((v) => clean(v, 120))
                            .filter((x) => x && !/^[/!#]/.test(x))
                    )
                ].slice(0, 3)
        }
        // Also remove undefined optional fields before merging with local
        // asset hints. A decoder omission never clears a manual value.
        if (patch && !hasComposition(cue)) {
            seen.delete(i)
            continue
        }
        cues[b.token] = JSON.parse(JSON.stringify(cue))
    }
    if (patch && !seen.size) throw Error('format')
    inheritBlocking(plan, cues)
    // Inheritance only fills gaps in freshly directed shots. A repair or
    // a retake must not move an actor in a neighbouring accepted shot.
    if (saved) for (const [i, b] of beats.entries()) if (!seen.has(i) && saved[b.token]) cues[b.token] = saved[b.token]
    return {
        key: plan.stamp,
        created: Date.now(),
        story: group.story,
        version: beats[0].line.version,
        cues,
        part: group.index,
        count: group.count
    }
}

/** Keep positions stable when the director omits a suggestion or swaps
 * from speaker to listener. An explicit cut clears the entire old cast. */
function inheritBlocking(plan: Plan, cues: Staging) {
    type Placement = Pick<StageOverride, 'pos' | 'depth' | 'facing'>
    const prior = (plan.input.payload as { previous: ReturnType<typeof recentStage> }).previous
    const stage = new Map<string, Placement>()
    for (const row of prior) {
        if (row.cut || row.frame === 'setting') stage.clear()
        if (row.subject) {
            if (row.exited) stage.delete(row.subject)
            else if (row.frame !== 'setting')
                stage.set(row.subject, { pos: row.position, facing: row.facing, depth: row.depth })
        }
        for (const person of row.listeners ?? []) stage.set(person.name, person)
    }
    for (const beat of plan.group.beats) {
        const cue = cues[beat.token]
        if (!cue) continue
        if (cue.cut || cue.frame === 'setting') stage.clear()
        if (cue.frame === 'setting') continue
        const played = applyEvent(cue, beat.actor, Infinity)
        const subjects = [
            { name: cue.subject, row: cue },
            ...(cue.listeners ?? []).map((row) => ({ name: row.name, row }))
        ]
        const occupied = new Set(subjects.map((q) => q.row.pos).filter(Boolean))
        for (const { name, row } of subjects) {
            if (!name) continue
            const old = stage.get(name)
            if (old) {
                if (!row.pos && old.pos && !occupied.has(old.pos)) {
                    row.pos = old.pos
                    occupied.add(old.pos)
                }
                if (!row.depth && old.depth) row.depth = old.depth
                if (!row.facing && old.facing && (!row.pos || !old.pos || row.pos === old.pos)) row.facing = old.facing
            }
            if (leaving(name === cue.subject ? played.motion : played.listeners?.find((l) => l.name === name)?.motion))
                stage.delete(name)
            else stage.set(name, row)
        }
    }
}

export function existingTakes(records: Recordings, beats: Beat[]) {
    const index = new Map(beats.map((b, i) => [b.token, i]))
    const script = new Map<number, string>(),
        map: Staging = {}
    for (const item of Object.values(records ?? {}))
        for (const [token, cue] of Object.entries(item.cues)) {
            const i = index.get(token)
            if (i == null) continue
            const { version, at } = beats[i].line
            // The raw turn may be unchanged while a reader update has split the
            // script into different beats. New takes must match the actual script.
            if (!item.story) {
                if (version === item.version) map[token] = cue
                continue
            }
            if (!script.has(at)) {
                let start = i,
                    end = i + 1
                while (start && beats[start - 1].line.at === at) start--
                while (end < beats.length && beats[end].line.at === at) end++
                script.set(at, scriptStamp(beats.slice(start, end)))
            }
            if (script.get(at) === item.story) map[token] = cue
        }
    return map
}
export function overlay(base: Staging, ...changes: Staging[]) {
    const copy = { ...base }
    for (const data of changes) {
        for (const [token, d] of Object.entries(data ?? {})) {
            const row = { ...copy[token], ...d }
            if (Object.hasOwn(d, 'name') && !Object.hasOwn(d, 'subject')) delete row.subject
            if (Object.hasOwn(d, 'scenery')) delete row.background
            if (d.background) delete row.scenery
            copy[token] = row
        }
    }
    return copy
}
/** Mix word cues locally after decoding. An author can time a reaction
 * even in a shot that the director has re-framed. The manual editor still
 * replaces this merged list, including an intentional empty list. */
export function composedStage(script: Staging, directed: Staging) {
    const result = overlay(script, directed)
    for (const [token, model] of Object.entries(directed)) {
        const base = script[token]
        if (!model.events?.length || !base?.events?.length) continue
        const events = [...base.events, ...model.events].sort((a, b) => a.at - b.at)
        const combined: Intervention[] = []
        const targets = new Map<string, number>()
        for (const e of events) {
            const who = e.target ?? model.subject ?? base.subject ?? ''
            const key = e.at + '/' + who
            const i = targets.get(key)
            if (i === undefined) {
                targets.set(key, combined.length)
                combined.push({ ...e })
            } else {
                // Last explicit value wins. Independently authored effects
                // at that same word, such as a sound and a nod, both play.
                for (const [k, value] of Object.entries(e))
                    if (value !== undefined) Object.assign(combined[i], { [k]: value })
            }
        }
        result[token].events = combined
    }
    return result
}
export function keepTake(records: Recordings, group: DirectionGroup, result: Take) {
    const next = { ...records, [group.key]: result }
    const keys = Object.keys(next)
    if (keys.length > 180) {
        keys.sort((a, b) => next[b].created - next[a].created)
        for (const key of keys.slice(180)) delete next[key]
    }
    return next
}
export type DirectorGrant = { key: string; limit: number; since: number; config: string; repair?: boolean }
type Usage = { day: string; count: number; started: Record<string, number> }
export function useCredit(prior: Usage, limit: number, key: string, now = new Date()) {
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-')
    const usage: Usage = prior?.day === day ? prior : { day, count: 0, started: {} }
    if (!Number.isInteger(limit) || limit < 1 || limit > 500 || usage.count >= limit) throw Error('limit')
    if (usage.started[key] && now.getTime() - usage.started[key] < 120000) throw Error('duplicate')
    return { day, count: usage.count + 1, started: { ...usage.started, [key]: now.getTime() } }
}
export const chargeDirection = (room: string, limit: number, key: string, valid: () => boolean) =>
    updateDevice<Usage>('stage-budget/' + room, (prior) => {
        if (!valid()) throw Error('changed')
        return useCredit(prior, limit, key)
    })

function hasComposition(cue: StageOverride) {
    return !!(
        cue.camera ||
        cue.frame ||
        cue.face ||
        cue.background ||
        cue.scenery ||
        cue.illustration ||
        cue.pos ||
        cue.facing ||
        cue.depth ||
        filmFields.some((key) => cue[key]) ||
        cue.listeners?.length ||
        cue.motion ||
        cue.events?.length ||
        cue.light ||
        cue.cut
    )
}
export function missingRows(plan: Plan, saved: Take | undefined) {
    const ready = saved?.key === plan.stamp ? saved.cues : undefined
    return plan.group.beats.flatMap((beat, i) => (ready?.[beat.token] ? [] : [i + 1]))
}
export type DirectMode = 'new' | 'redo' | 'part' | 'line'
export function rowSelection(plan: Plan, saved: Take, mode: DirectMode, focus?: string) {
    return mode === 'new'
        ? missingRows(plan, saved)
        : plan.group.beats.flatMap((beat, i) => (mode !== 'line' || beat.token === focus ? [i + 1] : []))
}

/** Keep IDs relative to the original section. A partial reply may contain
 * unrelated or conflicting IDs. Never assign those by approximate order. */
export function acceptDirection(raw: unknown, plan: Plan, ids: number[], saved?: Take) {
    const data = scan(raw)
    const values = Array.isArray(raw) ? raw : data.scenes
    if (!Array.isArray(values) || values.length > 128) throw Error('format')
    const allowed = new Set(ids),
        rows = new Map<number, Record<string, unknown>>()
    for (const value of values) {
        const row = scan(value)
        const id = typeof row.id === 'string' && /^\d{1,2}$/.test(row.id) ? Number(row.id) : row.id
        if (typeof id !== 'number' || !Number.isInteger(id) || !allowed.has(id) || !plan.group.beats[id - 1]) continue
        if (rows.has(id)) {
            rows.delete(id)
            allowed.delete(id)
            continue
        }
        rows.set(id, { ...row, id })
    }
    return decodeDirection({ scenes: [...rows.values()], choices: data.choices }, plan, { ids: allowed, saved })
}

export { partialDirection } from './partialRows'

/** Project accepted staging onto a compact, validated continuity sheet.
 * Only the selected words are resubmitted as targets. Never serialize raw
 * model output, reaction text, local keys or paths to the next request. */
export function directionRequest(plan: Plan, ids: number[], guide: Guide, retake?: string, repair = false): ModelInput {
    const { group, images, input } = plan
    const list = group.beats,
        targets = new Set(ids)
    if (!ids.length) throw Error('format')
    if (ids.length === list.length && retake == null && !repair) return input
    const original = input.payload as { lines: { id: number }[] }
    const context = recentStage({ ...group, previous: list }, images, guide)
    const blocking = context.flatMap((row, i) => {
        if (targets.has(i + 1) && retake == null) return []
        if (!targets.has(i) && !targets.has(i + 2) && !targets.has(i + 1)) return []
        const { words, ...rest } = row
        return [{ id: i + 1, ...rest }]
    })
    const last = targets.has(list.length)
    const system =
        input.system +
        ' Return ONLY the requested original line IDs. Preserve each number exactly. Do not restage the locked neighbours. Use their blocking for spatial continuity only. ' +
        (repair
            ? 'Some IDs were missing, ambiguous or malformed. Emit complete compact JSON with a shot and camera decision for each requested ID. '
            : '') +
        (retake != null
            ? 'Reconsider this one composition. Use the current actor axis. Take the supplied staging preference into account. '
            : '') +
        (!last ? 'This is not the ending. Omit choices. ' : '')
    const note = retake == null ? undefined : cleanString(narrativeText(retake), 320)
    return directorBudget({
        system,
        payload: {
            ...original,
            lines: original.lines.filter((row) => targets.has(row.id)),
            requestedIds: ids,
            blocking,
            ...(note ? { stagingPreference: note } : {})
        },
        tokens: Math.min(input.tokens, Math.max(1050, ids.length * (plan.allowTouch ? 410 : 260) + 420))
    })
}
