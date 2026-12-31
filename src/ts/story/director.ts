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
import {
    resolveName,
    isSimulatorCover,
    scoreCostumeForText,
    type Library,
    type Costume
} from './vnCast'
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
    /** True once the single per-reply LLM direction call has been completed and
     * any calm continuation beats have inherited continuity — prevents repeat calls. */
    complete?: boolean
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
    roles: ReadonlyMap<string, string>
    images: Costume[]
    stamp: string
    allowTouch: boolean
    allowChoices: boolean
    offeredScenes: boolean
    simulatorRoot?: string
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

/** Direct one entire assistant reply in a single group (1 LLM call per output).
 * Stable boundaries ensure bookmarks reuse the same take. */
export function directionGroups(beats: Beat[], at: number): DirectionGroup[] {
    const current = beats[at]
    if (!current || current.line.role === 'user') return []
    let first = at
    while (first > 0 && beats[first - 1].line.at === current.line.at) first--
    let end = first
    while (beats[end]?.line.at === current.line.at) end++
    const rows = beats.slice(first, end)
    if (!rows.length) return []
    const story = scriptStamp(rows)
    const key = hash(current.line.id, current.line.swipe, rows[0].token)
    return [
        {
            story,
            beats: rows,
            previous: beats.slice(Math.max(0, first - 2), first),
            index: 0,
            count: 1,
            key
        }
    ]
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
function offer(group: DirectionGroup, lib: Library, alternatives?: Staging) {
    const rows = [...group.previous, ...group.beats]
    const text = rows.map((b) => b.text).join('\n')
    const priorNames = group.previous.flatMap((b) => {
        const alt = alternatives?.[b.token]
        return [
            alt?.name ? resolveName(alt.name, lib) : '',
            alt?.subject ? resolveName(alt.subject, lib) : '',
            ...(alt?.listeners?.map((l) => resolveName(l.name, lib)) ?? [])
        ]
    })
    const allSpriteOwners = [...lib.expressions.keys(), ...Object.keys(lib.artists)]
    const names = [
        ...new Set([
            ...rows.map((b) => resolveName(b.actor, lib)),
            ...priorNames,
            ...lib.people.keys(),
            ...allSpriteOwners.filter((w) => text.includes(w)),
            ...allSpriteOwners
        ])
    ]
        .filter((n) => !!n && !isSimulatorCover(lib, n) && clean(n, 60) === n)
        .slice(0, 32)
    const activeInReply = new Set([
        ...rows.map((b) => resolveName(b.actor, lib)),
        ...priorNames,
        ...names.filter((w) => text.includes(w))
    ])
    const binPriority = (item: Costume) =>
        item.owner && activeInReply.has(item.owner)
            ? 0
            : item.owner && names.includes(item.owner)
              ? 1
              : item.set === 'backdrop'
                ? 2
                : 3
    // Round-robin across people so a large emotion library on one actor does not crowd others out,
    // while prioritizing contextually relevant expressions and outfits inside each character's bin.
    const bins = new Map<string, Costume[]>()
    for (const entry of lib.entries) {
        if (entry.set === 'portrait' || !clean(entry.name, 100)) continue
        if (entry.owner && isSimulatorCover(lib, entry.owner)) continue
        const key = entry.owner || entry.set
        if (!bins.has(key)) bins.set(key, [])
        bins.get(key).push(entry)
    }
    const itemRelevance = (item: Costume) => {
        if (item.set !== 'face') return item.set === 'backdrop' ? 2 : 0
        const { score } = scoreCostumeForText(item, text, { sceneContext: text })
        return score + (item.mood === 'neutral' ? 4 : item.mood ? 2 : 0)
    }
    const binsSorted = [...bins.values()]
        .map((bin) => bin.sort((a, b) => itemRelevance(b) - itemRelevance(a)))
        .sort((a, b) => binPriority(a[0]) - binPriority(b[0]))
    const images: Costume[] = []
    let left = 8600
    for (let round = 0; round < 180 && left > 0 && images.length < 180; round++) {
        let added = false
        for (const bin of binsSorted) {
            const entry = bin[round]
            if (!entry) continue
            if (images.length >= 180) break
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
    'You direct a visual novel on a layered stage. Treat the entire reply as one continuous sequence. Decide what a reader should see at each numbered line. Never generate or return the story. A speaking voice and the person on screen are separate: speaker is empty for prose, even if a person acts; subject is who to show. Lines marked narration always have an empty speaker, yet narration about a character should still set subject to that character and choose the face matching their described action, expression, or reaction. For EVERY line marked dialogue (including every quoted speech in "...", “...”, 「...」, 『...』 even when speakerHint is empty), you MUST identify who is speaking from preceding or following narration, dialogue turn-taking, speech style, previous lines, and cast — NEVER leave speaker empty on a dialogue line, and set subject to the speaking character unless frame=setting. For infer, even a nonempty hint can be a default chat name; use an empty speaker for description, action or scenery. Preserve explicit speaker labels. Do not give the speaker’s portrait to a different character. ' +
    'Speakers act their lines: ALWAYS choose the `face` ID from `roles` whose expression, emotion, and outfit best fit the line and surrounding story context, and change `face` whenever the character’s feeling shifts. Listeners on stage do not freeze: when a line lands on a listener (tease, revelation, insult, compliment, shock, order), update that listener’s `face` and add a fitting reaction motion (`flinch`, `nod`, `shake`, `jump`, `droop`, etc.). When a character has multiple outfit or state variants in `roles` (e.g. uniform vs casual vs pajama vs wet), select the variant matching the current scene context and keep that outfit consistent across beats until the story changes it. When the exact emotion word is not listed, pick the closest matching listed `face` for that character rather than omitting `face` or falling back to a flat neutral expression. ' +
    'Use at most one main subject and two silent listeners. Keep sides of an exchange stable. Make eyes face the listener. Vary framing with purpose; establish the place first, move closer to a significant admission, let an object or listener carry a reaction. Leave lower screen space for dialogue and keep the head inside a tall crop. Keep lighting and location consistent until the story changes them. Never show the next place merely because someone mentions it. Use cut only when the previous cast should leave. ' +
    'Choose only exact candidate names from cast or literal names present in the text (without extra role tags or parentheses). Asset IDs refer to this request only. Face IDs must belong to the person. Events cue changes inside a long line. For each give a short, unique exact fragment from the displayed words to trigger the change. Use no synthetic offsets. Never reveal something early. Keep pauses calm; use motion, light, sound or a small reaction mark sparingly. '
const assignedVoice = (beat: Beat) => !!(beat.header || beat.line.script || beat.line.role === 'user')
const isQuotedDialogue = (beat: Beat) => !beat.narration && /^[“「『"«]/u.test(spoken(beat).trim())

export function prepareDirection(group: DirectionGroup, guide: Guide): Plan {
    const { lib, config } = guide
    const { images, names, text } = offer(group, lib, guide.alternatives)
    const allowTouch = config.touch
    const allowChoices = config.proposals && group.index === group.count - 1
    const offeredScenes = config.scenery === 'auto'
    const lore = config.directorLore ? selectedLore(guide.lore, text) : []
    const prompt =
        visualGuide +
        genres[config.genre][2] +
        ' Previous lines show blocking at their final word. Carry that axis, faces and place through a continuous scene. Use frame=setting for an unoccupied location, solo for an isolated subject, pair for exactly the subject and one listener, ensemble for a group. Lens movement is separate from actor depth. Supply pos, facing and depth for each person. For opposite sides use inward eyelines. Keep a near shoulder and the far face on separate sides. Do not change depth without a story reason. ' +
        ' Optional scene and event fields: transition opens a new place or time (do not use on each line), foreground sets the atmosphere, accent marks a single visual beat, delivery styles the written words. Use these sparingly. A camera of rack shifts focus from speaker to silent listener. Motion comm projects an actor over a live link, not a text message. A sustained pose (stepIn, stepBack, lean, tilt, turn, droop, comm, silhouette) lasts through later gestures in this reply until a new pose, exit, cut, or explicit motion none. Use accent inset only for a dramatic close-up of the eyes. Favor stillness when no change is justified. ' +
        ' Write a single JSON object {"scenes":[{"id":1,"speaker":"","subject":"name","face":1,"frame":"pair","pos":"right","facing":"left","depth":"middle","camera":"near","light":"dusk","motion":"lean","sound":"step","listeners":[{"name":"other","face":2,"pos":"left","facing":"right","depth":"back","motion":"nod"}]},{"id":2,"speaker":"name","subject":"name","face":1,"mode":"regular","bubble":"?!","events":[{"when":"exact fragment","target":"other","motion":"flinch"}],"cut":false}]}. Direct the entire reply in ONE single compact JSON response. Emit rows in order. ALWAYS emit an entry with speaker and subject for EVERY dialogue line (never omit a quoted dialogue line); for very long replies you may omit only unchanged calm narration lines (they inherit blocking, light and location from the preceding line). Set frame and camera, with pos, depth and facing for visible actors when staging changes. For empty scenes use frame=setting. Optional backdrop and illustration are asset IDs, never URLs. Events can also set camera, light, face, bubble, mode or sound. Honor the supplied options. ' +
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
        lines: group.beats.map((b, i) => {
            const rawActor = isSimulatorCover(lib, b.actor) ? '' : b.actor
            const altSubject =
                !b.narration && !rawActor && isQuotedDialogue(b) ? guide.alternatives?.[b.token]?.subject : undefined
            const hint = b.narration
                ? ''
                : rawActor ||
                  (altSubject && !isSimulatorCover(lib, altSubject) && names.includes(resolveName(altSubject, lib))
                      ? resolveName(altSubject, lib)
                      : '')
            return {
                id: i + 1,
                words: spoken(b).trim(),
                speakerHint: hint,
                kind: b.narration ? 'narration' : assignedVoice(b) || isQuotedDialogue(b) ? 'dialogue' : 'infer',
                phone: b.phone || undefined
            }
        })
    }
    const input = {
        system: prompt,
        payload,
        tokens: Math.min(16384, Math.max(1600, group.beats.length * (allowTouch ? 180 : 95) + 700))
    }
    const stamp = hash(
        'stage-4',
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
    return {
        group,
        input: directorBudget(input),
        names,
        roles: new Map(lib.roles),
        images,
        stamp,
        allowTouch,
        allowChoices,
        offeredScenes,
        simulatorRoot: isSimulatorCover(lib, lib.root) ? lib.root : undefined
    }
}

const canonicalKey = (name: string) =>
    name
        .trim()
        .replace(/\.(png|jpe?g|webp|avif|gif|bmp)$/i, '')
        .toLowerCase()
        .replace(/[\s_-]+/g, '')

const speechIntroRe =
    /(?:말했|말하|물었|물으|대답|속삭|외쳤|외치|중얼|답했|답하|덧붙|내뱉|소리쳤|소리치|읊조|되물|입을\s*열|목소리|웃으며|미소\s*지으며|바라보며|고개를\s*(?:들|돌|숙|끄덕|저)며|\b(?:said|asked|replied|whispered|muttered|cried|shouted|added|answered|spoke)\b)/iu

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function buildMentionIndex(names: string[], roles: ReadonlyMap<string, string>) {
    const entries = new Map<string, string>()
    for (const name of names) {
        if (name && name.length >= 1) entries.set(name, name)
    }
    for (const [aliasKey, owner] of roles.entries()) {
        if (!owner || !aliasKey) continue
        if (!entries.has(owner)) entries.set(owner, owner)
        if (aliasKey.length >= 2 && !entries.has(aliasKey)) entries.set(aliasKey, owner)
    }
    // Also index 2+ char Korean given-name suffixes of multi-word/3-char full names when unique
    const suffixCount = new Map<string, string>()
    for (const name of names) {
        if (/^[가-힣]{3}$/.test(name)) {
            const given = name.slice(1)
            suffixCount.set(given, suffixCount.has(given) && suffixCount.get(given) !== name ? '' : name)
        }
    }
    for (const [given, owner] of suffixCount.entries()) {
        if (owner && !entries.has(given)) entries.set(given, owner)
    }
    return [...entries.entries()]
        .filter(([mention]) => /[가-힣ぁ-んァ-ン\u4e00-\u9fff]/.test(mention) || mention.length >= 2)
        .sort((a, b) => b[0].length - a[0].length)
}

function findMentions(text: string, index: [string, string][]) {
    const hits: { owner: string; start: number; end: number; subject: boolean }[] = []
    for (const [mention, owner] of index) {
        const korean = /[가-힣]/.test(mention)
        const re = korean
            ? new RegExp(`(?<![가-힣])${escapeRegExp(mention)}`, 'g')
            : new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(mention)}(?![\\p{L}\\p{N}])`, 'giu')
        for (const m of text.matchAll(re)) {
            const start = m.index ?? 0
            const end = start + m[0].length
            if (hits.some((h) => start < h.end && end > h.start)) continue
            const after = text.slice(end, end + 8)
            const subject = korean
                ? /^(?:이|가|은|는|께서)(?:[\s,.!?]|$)/.test(after)
                : /^\s+(?:said|asked|replied|whispered|muttered|cried|shouted|smiled|looked|turned|nodded|sighed|laughed|spoke)\b/i.test(
                      text.slice(end, end + 24)
                  )
            hits.push({ owner, start, end, subject })
        }
    }
    return hits.sort((a, b) => a.start - b.start)
}

/** Infer the likely speaker of an unattributed quoted dialogue beat from its
 * immediate surrounding narration beats (both pre-quote and post-quote). */
function inferSpeakerFromNeighbors(
    beats: Beat[],
    idx: number,
    mentionIndex: [string, string][]
): string {
    if (!mentionIndex.length) return ''
    const prev = idx > 0 && beats[idx - 1].narration ? spoken(beats[idx - 1]).trim() : ''
    const next = idx + 1 < beats.length && beats[idx + 1].narration ? spoken(beats[idx + 1]).trim() : ''
    const prevHits = prev ? findMentions(prev, mentionIndex) : []
    const nextHead = next.slice(0, 72)
    const nextHits = nextHead ? findMentions(nextHead, mentionIndex) : []

    // 1. Preceding narration explicitly introduces speech (e.g., "유하가 웃으며 물었다.")
    if (prev && speechIntroRe.test(prev.slice(-48)) && prevHits.length) {
        return (prevHits.findLast((h) => h.subject) ?? prevHits.at(-1))!.owner
    }
    // 2. Following narration immediately attributes the quote (e.g., '"괜찮아?" 유하가 물었다.')
    if (nextHead && nextHits.length) {
        const firstHit = nextHits[0]
        const nearStart = firstHit.start <= 18
        const postAttribution = speechIntroRe.test(nextHead.slice(firstHit.start))
        if ((nearStart && postAttribution) || (/^(?:라고|라며|하고)\s*/.test(nextHead) && firstHit.start <= 28)) {
            return (nextHits.find((h) => h.subject) ?? firstHit).owner
        }
    }
    // 3. Preceding narration has a grammatical subject (e.g., "유하가 고개를 끄덕였다.")
    const prevSubject = prevHits.findLast((h) => h.subject)
    if (prevSubject) return prevSubject.owner
    // 4. Following narration starts directly with a grammatical subject when preceding had no mention
    if (!prevHits.length && nextHits.length && nextHits[0].start <= 14 && nextHits[0].subject) {
        return nextHits[0].owner
    }
    // 5. Fallback to the last mentioned known character in the immediately preceding narration
    if (prevHits.length) return prevHits.at(-1)!.owner
    return ''
}

export function decodeDirection(raw: unknown, plan: Plan, patch?: { saved?: Take; ids: Set<number> }): Take {
    const { group, names, images } = plan
    const roles = plan.roles ?? new Map<string, string>()
    const { beats } = group
    const output = scan(raw)
    const rows = output.scenes
    if (!Array.isArray(rows) || !rows.length || (!patch && rows.length > beats.length)) throw Error('format')
    const seen = new Set<number>(),
        cues: Staging = {}
    const saved = patch?.saved?.key === plan.stamp ? patch.saved.cues : undefined
    if (saved) for (const b of beats) if (saved[b.token]) cues[b.token] = structuredClone(saved[b.token])
    const fullText = [...group.previous, ...beats].map((b) => b.text).join(' ')
    const lowerNames = new Map(names.map((n) => [n.toLowerCase(), n]))
    const mentionIndex = buildMentionIndex(names, roles)
    const resolveNamed = (rawName: string): string | undefined => {
        if (!rawName) return undefined
        if (names.includes(rawName)) return rawName
        const byLower = lowerNames.get(rawName.toLowerCase())
        if (byLower) return byLower
        const byRole = roles.get(canonicalKey(rawName))
        if (byRole) return byRole
        // Strip trailing parenthetical annotations like "유하 (인간)" or "루시안(마족)"
        const stripped = rawName.replace(/\s*[(\[（【][^)\]）】]{1,24}[)\]）】]\s*$/, '').trim()
        if (stripped && stripped !== rawName) {
            const inner = resolveNamed(stripped)
            if (inner) return inner
        }
        // Unique partial/surname match (e.g., "연우" <-> "김연우")
        if (rawName.length >= 2) {
            const partials = names.filter(
                (n) => n.length >= 2 && (n.endsWith(rawName) || rawName.endsWith(n))
            )
            if (partials.length === 1) return partials[0]
        }
        if (fullText.includes(rawName)) return rawName
        return undefined
    }
    const isSimCover = (n: string | undefined) => !!plan.simulatorRoot && !!n && n === plan.simulatorRoot
    const actor = (input: unknown) => {
        if (input === '') return ''
        const name = displaySpeaker(cleanString(input, 50))
        if (!name || !/^[\p{L}\p{N}][\p{L}\p{N} .·_()''’\-[\]]*$/u.test(name)) return undefined
        const resolved = resolveNamed(name)
        return isSimCover(resolved) || isSimCover(name) ? '' : resolved
    }
    function image(value: unknown, person = '') {
        if (Number.isSafeInteger(value)) return images[Number(value) - 1]
        if (typeof value === 'string') {
            const trimmed = value.trim()
            if (!trimmed) return undefined
            if (/^\d{1,3}$/.test(trimmed)) return images[Number(trimmed) - 1]
            const exact = images.find((x) => x.name === trimmed)
            if (exact) return exact
            const want = canonicalKey(trimmed)
            if (!want) return undefined
            const personResolved = person ? (resolveNamed(person) ?? person) : ''
            if (personResolved) {
                const owned = images.find(
                    (x) =>
                        x.set === 'face' &&
                        (x.owner === personResolved || resolveNamed(x.owner) === personResolved) &&
                        canonicalKey(x.name) === want
                )
                if (owned) return owned
            }
            return images.find((x) => canonicalKey(x.name) === want)
        }
    }
    function face(value: unknown, person: string) {
        const match = image(value, person)
        if (!match || !person || match.set !== 'face') return
        if (!match.owner || match.owner === person) return match.key
        const ownerResolved = resolveNamed(match.owner) ?? match.owner
        const personResolved = resolveNamed(person) ?? person
        if (ownerResolved === personResolved) return match.key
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
    let lastSpeaker = ''
    const priorRows = (plan.input.payload as { previous?: ReturnType<typeof recentStage> }).previous ?? []
    for (const prev of priorRows) {
        if (prev.cut || prev.frame === 'setting') lastSpeaker = ''
        else if (prev.speaker) lastSpeaker = prev.speaker
        else if (prev.subject) lastSpeaker = prev.subject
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
        const quoted = isQuotedDialogue(b)
        const rawFrame = pick(d.frame, frames)
        const spk = actor(d.speaker)
        const subj = actor(d.subject)
        const faceOwner = (() => {
            const m = image(d.face)
            if (m?.set === 'face' && m.owner) return resolveNamed(m.owner) ?? m.owner
            return ''
        })()
        const beatActor = isSimCover(b.actor) ? '' : b.actor
        let name: string
        let subject: string
        if (b.narration) {
            name = ''
            subject = rawFrame === 'setting' ? '' : (subj || '')
        } else if (explicit) {
            name = beatActor
            subject = rawFrame === 'setting' ? '' : (subj || name)
        } else if (quoted) {
            // For quoted dialogue ("..." / “...” / 「...」), never lose the speaker when the model
            // left speaker empty while setting subject/face, or when subject was left empty.
            const candidate =
                (spk && spk !== '' ? spk : '') ||
                (rawFrame !== 'setting' && subj && subj !== '' ? subj : '') ||
                faceOwner ||
                beatActor ||
                inferSpeakerFromNeighbors(beats, i, mentionIndex) ||
                lastSpeaker
            name = candidate
            subject = rawFrame === 'setting' ? '' : (subj && subj !== '' ? subj : name)
        } else {
            name = spk !== undefined ? spk : beatActor
            subject = rawFrame === 'setting' ? '' : (subj && subj !== '' ? subj : name)
        }
        const cue: StageOverride = {
            name,
            ...(subject ? { subject } : {}),
            ...direct(d, subject || name),
            pos: pick(d.pos, slots),
            facing: pick(d.facing, sides),
            frame: rawFrame,
            depth: pick(d.depth, depths)
        }
        if (d.cut === true) cue.cut = true
        if (cue.cut || cue.frame === 'setting') lastSpeaker = ''
        else if (name) lastSpeaker = name
        else if (subject) lastSpeaker = subject
        if (plan.offeredScenes && typeof d.scene === 'string') {
            const scene = sceneFrom(d.scene)
            if (scene) cue.scenery = sceneKey(scene)
        }
        const bg = image(d.backdrop),
            cg = image(d.illustration)
        if (bg?.set === 'backdrop') cue.background = bg.name
        if (cg?.set === 'art') cue.illustration = cg.key
        const people = new Set(subject ? [subject] : [])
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
        if (patch && patch.ids.size === 1 && !hasComposition(cue)) {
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
        count: group.count,
        complete: !patch && seen.size > 0
    }
}

/** Finalize a single per-reply LLM direction take so omitted calm beats
 * cleanly inherit speaker, subject, and blocking continuity and never
 * lose quoted-dialogue speaker links or trigger extra follow-up LLM calls. */
export function finalizeSingleCallTake(plan: Plan, take: Take): Take {
    const cues: Staging = { ...take.cues }
    const roles = plan.roles ?? new Map<string, string>()
    const mentionIndex = buildMentionIndex(plan.names, roles)
    const payload = plan.input.payload as {
        previous?: ReturnType<typeof recentStage>
        player?: string
    }
    const isSimCover = (n: string | undefined) => !!plan.simulatorRoot && !!n && n === plan.simulatorRoot
    const nonUserCast = plan.names.filter((n) => n && n !== payload.player && !isSimCover(n))
    const soleCast = nonUserCast.length === 1 ? nonUserCast[0] : ''
    let lastSpeaker = ''
    let lastSubject = ''
    for (const prev of payload.previous ?? []) {
        if (prev.cut || prev.frame === 'setting') {
            lastSpeaker = ''
            lastSubject = ''
        } else {
            if (prev.speaker) lastSpeaker = prev.speaker
            if (prev.subject) lastSubject = prev.subject
        }
    }
    const { beats } = plan.group
    for (let i = 0; i < beats.length; i++) {
        const beat = beats[i]
        const existing = cues[beat.token]
        if (existing) {
            if (existing.cut || existing.frame === 'setting') {
                lastSpeaker = ''
                lastSubject = ''
                continue
            }
            if (!beat.narration && isQuotedDialogue(beat) && !existing.name) {
                const filled =
                    existing.subject ||
                    inferSpeakerFromNeighbors(beats, i, mentionIndex) ||
                    lastSpeaker ||
                    lastSubject ||
                    soleCast
                if (filled) {
                    cues[beat.token] = { ...existing, name: filled, subject: existing.subject || filled }
                }
            }
            const cur = cues[beat.token]
            if (cur.name) lastSpeaker = cur.name
            if (cur.subject) lastSubject = cur.subject
            continue
        }
        if (beat.narration) {
            const hits = findMentions(spoken(beat), mentionIndex)
            const mentioned = (hits.findLast((h) => h.subject) ?? hits.at(-1))?.owner
            const sub = mentioned || lastSubject
            cues[beat.token] = sub ? { subject: sub } : {}
            if (sub) lastSubject = sub
        } else if (assignedVoice(beat) || (beat.actor && !isSimCover(beat.actor))) {
            const rawName = displaySpeaker(beat.actor)
            const name = isSimCover(rawName) ? '' : rawName
            cues[beat.token] = name ? { name, subject: name } : { name: '' }
            if (name) {
                lastSpeaker = name
                lastSubject = name
            }
        } else {
            const inferred =
                inferSpeakerFromNeighbors(beats, i, mentionIndex) ||
                lastSpeaker ||
                lastSubject ||
                (isQuotedDialogue(beat) ? soleCast : '')
            cues[beat.token] = inferred ? { name: inferred, subject: inferred } : { name: '' }
            if (inferred) {
                lastSpeaker = inferred
                lastSubject = inferred
            }
        }
    }
    inheritBlocking(plan, cues)
    return { ...take, cues, complete: true }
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
            if (Object.hasOwn(d, 'name') && d.name && !Object.hasOwn(d, 'subject')) delete row.subject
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
    if (saved?.key === plan.stamp && saved.complete) return []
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
    if (!Array.isArray(values) || values.length > 512) throw Error('format')
    const allowed = new Set(ids),
        rows = new Map<number, Record<string, unknown>>()
    for (const value of values) {
        const row = scan(value)
        const id = typeof row.id === 'string' && /^\d{1,3}$/.test(row.id) ? Number(row.id) : row.id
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
