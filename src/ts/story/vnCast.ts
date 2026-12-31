import { hash64 } from '../storage/chatFingerprint'
import type { Artist, Playbook, StageSettings } from './stageSettings'
import { displaySpeaker, spoken, type Beat, type Intervention, type StageOverride } from './novel'
import { moodOf, spellLine } from './performance'
import { stageOffsets } from './stageOffsets'
import { authoredTags, importedDetails, scriptTags } from './stageCues'
import type { StageCommand } from './stageCommands'
import { applyEvent } from './cueTiming'
import { leaving } from './stageVocabulary'

export type Performer = {
    name: string
    image?: string
    emotionImages?: [string, string][]
    additionalAssets?: [string, string, string][]
    user?: boolean
}
export type Costume = {
    name: string
    owner: string
    asset: string
    mood: string
    key: string
    set: 'portrait' | 'face' | 'art' | 'backdrop'
}
export type Library = {
    entries: Costume[]
    roles: Map<string, string>
    profiles: Map<string, Costume>
    expressions: Map<string, Costume[]>
    people: Map<string, string>
    user: string
    root: string
    artists: Record<string, Artist>
    byKey: Map<string, Costume>
    byLabel: Map<string, Costume>
}
export const localAsset = (path: string) => !!path && !/^(?:\w+:|\/\/|\\\\)/i.test(path.trim())
export const isPicture = (a: string[]) =>
    !!a &&
    localAsset(a[1]) &&
    (/\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(a[0]) || /^\.?(?:png|jpe?g|webp|avif|gif|bmp)$/i.test(a[2]))
const plain = (name: string) =>
    name
        ?.trim()
        .replace(/\.(png|jpe?g|webp|avif|gif|bmp)$/i, '')
        .toLowerCase() ?? ''
const canonical = (name: string) => plain(name).replace(/[\s_-]+/g, '')
const moods: Record<string, RegExp> = {
    happy: /기쁨|기쁜|웃|행복|미소|happy|smil|grin|laugh|joy|delight|cheer/i,
    shy: /부끄|수줍|당황|홍조|shy|blush|fluster/i,
    angry: /화남|분노|짜증|angry|anger|rage|mad/i,
    sad: /울음|눈물|슬픔|슬픈|cry|tear|sad|sorrow/i,
    tired: /피곤|나른|졸림|sleep|tired/i,
    afraid: /걱정|두려|겁|불안|scared|fear|worried|afraid/i,
    shock: /놀람|깜짝|경악|shock|surpris|startled/i,
    neutral: /보통|기본|평상|무표정|일반|default|neutral|normal|idle|base|^00?$/i
}
export function library(
    cast: Performer[],
    extras: Performer | undefined,
    book: Playbook,
    otherNames: string[] = [],
    reserved?: Set<string>
): Library {
    const user = cast.find((p) => p.user)?.name ?? ''
    const roles = new Map<string, string>(),
        people = new Map<string, string>(),
        expressions = new Map<string, Costume[]>()
    const entries: Costume[] = [],
        profiles = new Map<string, Costume>(),
        byKey = new Map<string, Costume>(),
        byLabel = new Map<string, Costume>()
    const artists = book.artists ?? {}
    const members = cast.filter((p) => p.name),
        root = members.find((p) => !p.user)?.name ?? ''
    const alias = (name: string, owner: string) => {
        const key = canonical(name)
        if (key) roles.set(key, roles.has(key) && roles.get(key) !== owner ? '' : owner)
    }
    for (const { name, image } of members) {
        people.set(name, people.has(name) ? '' : (image ?? ''))
        alias(name, name)
    }
    for (const name of Object.keys(artists)) {
        alias(name, name)
        for (const a of artists[name].alias?.split(/[,，;|]/) ?? []) alias(a, name)
    }
    for (const who of otherNames) if (who && !roles.has(canonical(who))) alias(who, who)
    const add = (name: string, asset: string, owner: string, set: Costume['set']) => {
        if (!name || !localAsset(asset)) return
        const key = hash64(JSON.stringify([owner, set, name]))
        if (byKey.has(key)) return
        const mood = Object.keys(moods).find((m) => moods[m].test(plain(name))) ?? ''
        const c = { name, asset, owner, key, set, mood }
        entries.push(c)
        byKey.set(key, c)
        if (!byLabel.has(plain(name))) byLabel.set(plain(name), c)
        if (set === 'portrait') profiles.set(owner, c)
        else if (owner && set === 'face') {
            if (!expressions.has(owner)) expressions.set(owner, [])
            expressions.get(owner).push(c)
        }
    }
    for (const person of members) {
        if (!members.some((p) => p !== person && p.name === person.name)) {
            if (person.image) add(person.name, person.image, person.name, 'portrait')
            for (const [name, path] of person.emotionImages ?? []) add(name, path, person.name, 'face')
        }
    }
    for (const bot of new Set(extras ? [extras, ...members] : members)) {
        for (const item of bot.additionalAssets ?? []) {
            if (!isPicture(item)) continue
            const [name, asset] = item
            if (reserved?.has(asset) || /^(?:s2di_|asset[-_]maid[-_])/i.test(name)) continue
            const key = plain(name)
            const prefixed = key.replace(
                /^(?:character|actor|char|npc|expression|face|sprite|img|emo|캐릭터|인물|표정)(?:[._:/ -]+)/i,
                ''
            )
            const parts = prefixed.split(/[.\/:_ -]+/)
            const owner = roles.get(canonical(parts.slice(0, 2).join(' '))) || roles.get(canonical(parts[0])) || ''
            const bg = /^(?:bg|background|location|배경|장소)(?:[._:/ -]|$)/i.test(key)
            const role = bg ? '' : owner || (!extras && Object.values(moods).some((r) => r.test(key)) ? bot.name : '')
            add(name, asset, role, bg ? 'backdrop' : role ? 'face' : 'art')
        }
    }
    return { entries, byKey, byLabel, roles, profiles, expressions, people, artists, user, root }
}
export function resolveName(name: string, lib: Library) {
    return displaySpeaker(lib.roles.get(canonical(name)) || name)
}
export function findAsset(lib: Library, owner: string, key: string | undefined) {
    if (!key) return
    return (
        lib.byKey.get(key) ??
        lib.expressions.get(owner)?.find((c) => plain(c.name) === plain(key)) ??
        lib.byLabel.get(plain(key))
    )
}
export function artist(lib: Library, name: string): Artist {
    return Object.hasOwn(lib.artists, name) ? lib.artists[name] : {}
}
export function costume(lib: Library, name: string, d: StageOverride, text: string) {
    const settings = artist(lib, name)
    const explicit = findAsset(lib, name, d.face ?? settings.face ?? settings.asset)
    if (explicit) return explicit
    const expressions = lib.expressions.get(name) ?? []
    const mood = moodOf(text)
    return (
        (mood && expressions.find((c) => c.mood === mood)) ||
        expressions.find((c) => c.mood === 'neutral') ||
        lib.profiles.get(name) ||
        expressions[0]
    )
}
export function crowd(name: string) {
    if (/^(?:여(?:자|성|학생|인|사원|직원|손님)|소녀|할머니|어머니|아주머니|woman|female|girl)/i.test(name))
        return 'female'
    if (/^(?:남(?:자|성|학생|사원|직원|손님)|소년|할아버지|아버지|아저씨|man|male|boy)/i.test(name)) return 'male'
    return 'neutral'
}

export type Standing = {
    name: string
    face?: Costume
    profile: Artist
    active: boolean
    extra: boolean
    outline: ReturnType<typeof crowd>
    motion?: StageOverride['motion']
    bubble?: string
    position: StageOverride['pos']
    side: number
    pose?: StageOverride['facing']
    depth?: StageOverride['depth']
}
type Row = { beat: Beat; cue: StageOverride }
export function castAt(rows: Row[], lib: Library, config: StageSettings) {
    if (!rows.length) return []
    const front = rows[0].cue
    if (front.art === 'none' || front.art === 'scene' || front.frame === 'setting') return []
    const capacity = Math.min(config.cast, front.frame === 'solo' ? 1 : front.frame === 'pair' ? 2 : 3)
    const seen = new Set<string>()
    const result: Standing[] = []
    const names = rows.map(({ beat, cue }) => resolveName(cue.subject ?? cue.name ?? beat.actor, lib))
    const slots = new Set<StageOverride['pos']>()
    function add(name: string, beat: Beat, cue: StageOverride, i: number, listener = false) {
        if (!name || seen.has(name) || result.length >= capacity) return
        if (name === lib.user && !config.includeUser) return
        seen.add(name)
        const profile = artist(lib, name)
        if (profile.hidden || (leaving(cue.motion) && i !== 0)) return
        let face = costume(lib, name, cue, beat.text)
        const extra = !face && (!lib.people.has(name) || !!profile.shape || !!profile.clothes)
        const outline = profile.shape ?? crowd(name)
        if (extra) {
            if (!config.silhouettes || (outline === 'neutral' && !config.neutral)) return
            if (i > 0 && (config.extras === 'one' || (config.extras === 'talk' && (i > 4 || !names[0])))) return
            if (config.extraAsset) face = lib.byLabel.get(outline)
        } else if (!face) return
        let position = cue.pos ?? profile.slot
        if (slots.has(position)) position = undefined
        if (position) slots.add(position)
        const active = !listener && i === 0
        result.push({
            name,
            face,
            profile,
            active,
            extra,
            outline,
            position,
            side: 0,
            pose: cue.facing,
            depth: cue.depth,
            motion: i === 0 && (active || (listener && config.reactions)) ? cue.motion : undefined,
            bubble: i === 0 && (active || (listener && config.reactions)) ? cue.bubble : undefined
        })
    }
    for (let i = 0; i < rows.length && result.length < capacity; i++) {
        const { beat, cue: original } = rows[i]
        const cue = i ? applyEvent(original, beat.actor, Infinity, config.reactions) : original
        if (i && (!config.retain || rows[i - 1].cue.cut || front.frame === 'solo' || cue.frame === 'setting')) break
        if (cue.art === 'none' || cue.art === 'scene') break
        if (!spellLine(beat, cue)) add(names[i], beat, cue, i)
        for (const listener of cue.listeners ?? []) add(resolveName(listener.name, lib), beat, listener, i, true)
    }
    const rank = (who: string) => {
        const r = lib.people.has(who) ? [...lib.people.keys()].indexOf(who) : -1
        return r < 0 ? 999 : r
    }
    const order = result.slice().sort((a, b) => rank(b.name) - rank(a.name) || a.name.localeCompare(b.name))
    const defaults: Standing['position'][] =
        order.length === 1
            ? ['middle', 'left', 'right']
            : order.length === 2
              ? ['left', 'right', 'middle']
              : ['left', 'middle', 'right']
    for (const member of order) {
        if (!member.position) {
            member.position = defaults.find((v) => !slots.has(v))
            slots.add(member.position)
        }
        member.side = member.position === 'left' ? -1 : member.position === 'right' ? 1 : 0
    }
    return order
}

/** Only bind declared local asset names. Never evaluate CBS, load URLs, or
 * let an image reference inside a hidden plugin envelope escape. */
export function assetCues(beats: Beat[], messages: ReadonlyArray<{ data: string }>, lib: Library) {
    const result: Record<string, StageOverride> = {}
    let position: ReturnType<typeof stageOffsets>
    let last = -1,
        list: ReturnType<typeof authoredTags> = [],
        idx = 0,
        notes = importedDetails([])
    for (const [n, b] of beats.entries()) {
        const line = b.line
        if (line.at !== last) {
            last = line.at
            const raw = messages[last]?.data ?? ''
            const all = authoredTags(raw)
            position = stageOffsets(raw, true)
            notes = importedDetails(all)
            list = line.script ? scriptTags(raw) : all.filter((item) => !item.meta)
            idx = 0
        }
        const final = beats[n + 1]?.line.at !== line.at
        let fg: string, bg: string
        const cue: StageOverride = {}
        if (!b.offset) {
            fg = line.image
            bg = line.background
        }
        const speaker = notes.speaker(line.paragraph)
        if (speaker !== undefined && !b.narration && !b.header) cue.name = speaker
        const through = b.offset + b.text.length
        const actions: { at: number; command: StageCommand }[] = []
        while (idx < list.length && (list[idx].at < line.end || final)) {
            const hint = list[idx]
            const offset = hint.offset ?? position(line, hint.at)
            if (!final && through < line.text.length && offset >= through) break
            idx++
            if (hint.command) {
                const at = Math.max(0, offset - b.offset - b.header)
                actions.push({ at, command: hint.command })
            }
            if (!hint.image) continue
            if (hint.back) bg = hint.image
            else fg = hint.image
        }
        const art = findAsset(lib, cue.name ?? b.actor, fg),
            back = findAsset(lib, b.actor, bg)
        if (art) {
            if (art.set === 'backdrop') cue.background = art.name
            else if (art.set === 'art' && !art.owner) cue.illustration = art.key
            else {
                cue.face = art.key
                if (art.owner) cue.subject = art.owner
            }
        }
        if (back?.set === 'backdrop' || back?.set === 'art') cue.background = back.name
        if (actions.length) placeActions(cue, actions, b, lib)
        const who = cue.subject ?? cue.name ?? b.actor
        if (notes.cast.has(who)) Object.assign(cue, notes.cast.get(who))
        if (final && notes.choices.length) cue.choices = notes.choices
        if (Object.keys(cue).length) result[b.token] = cue
    }
    return result
}

function placeActions(cue: StageOverride, actions: { at: number; command: StageCommand }[], b: Beat, lib: Library) {
    const words = spoken(b)
    const timed = actions.some(({ at, command }) => command.extended || (at > 0 && at < words.length))
    const lead = resolveName(cue.subject ?? cue.name ?? b.actor, lib)
    function known(name: string) {
        if (!name) return
        const who = resolveName(name, lib)
        return who && (who === lead || lib.roles.get(canonical(who)) === who || words.includes(who)) ? who : undefined
    }
    for (const { command, at } of actions.slice(0, 80)) {
        const picture = findAsset(lib, command.target ?? lead, command.expression)
        const target = known(command.target) ?? (!command.target ? picture?.owner || lead : undefined)
        if (command.target && !target) continue
        const action = { ...command.cue }
        if (picture?.set === 'face' && picture.owner === target) action.face = picture.key
        if (!Object.keys(action).length) continue
        const partner = known(command.partner)
        const relative = timed ? words.slice(0, at).trimEnd().length : 0
        if (!relative && (!target || target === lead) && !partner) {
            Object.assign(cue, action)
            continue
        }
        // Exclude cut and asset directives from timed pose changes. They
        // establish the frame for a whole beat and never reassign its voice.
        const { pos, cut, art, ...delta } = action
        if (pos || cut || art) Object.assign(cue, action)
        else {
            const event: Intervention = { ...delta, at: relative }
            if (target && target !== lead) event.target = target
            if (partner) event.partner = partner
            ;(cue.events ??= []).push(event)
        }
    }
}
