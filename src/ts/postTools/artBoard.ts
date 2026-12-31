import type { Chat } from '../storage/databaseTypes'
import { narrativeText } from '../story/narrative'
import { artId, gallery, imageSeed, normalizeLook, type Illustration, type IllustrationLook } from './illustrations'
import { castCards, maxCast, matchCast, type ActorSex, type CastMember } from './artCast'
import { activeForm, baseForm, safeCenter, wear, type ArtCenter } from './artForms'
import { lighting, shots } from './artDirection'
import { chooseMoments, maxScenes } from './storyboard'
import { allowsScene, paragraphText, sceneWords, sourceOf, type Moment, type Source } from './sceneSources'

export type GuestActor = { name?: string; tags: string; negative?: string }
export type Placement = {
    id: string
    form: string
    outfit: string
    center?: ArtCenter
    action: string
    sex?: ActorSex
    outfitTags?: string
    facing?: string
    interactions?: string[]
    guest?: GuestActor
}
export type CanvasShape = NonNullable<IllustrationLook['orientation']>
export type ArtBeat = {
    paragraph: number
    scene: string
    shot: string
    light: string
    shape?: CanvasShape
    people: Placement[]
    seed: string
    result?: string
    place?: 'paragraph' | 'footer' | 'gallery'
}
export type StudyTags = Pick<IllustrationLook, 'extra' | 'subTags' | 'auxiliaryTags' | 'negative'>
export type ArtStudy = { source: Source; beats: ArtBeat[]; tags?: StudyTags }
export function studyTags(input?: StudyTags) {
    if (!input || typeof input !== 'object' || typeof input.extra !== 'string') return
    const text = (s: unknown) => (typeof s === 'string' ? s.slice(0, 1600) : '')
    return {
        extra: text(input.extra),
        subTags: text(input.subTags),
        auxiliaryTags: text(input.auxiliaryTags),
        negative: text(input.negative)
    }
}

const shape = (value: unknown): CanvasShape | undefined =>
    value === 'portrait' || value === 'landscape' || value === 'square' ? value : undefined
const fragment = (value: unknown, limit: number) => (typeof value === 'string' ? value.trim().slice(0, limit) : '')
const id = (value: unknown) => (typeof value === 'string' && /^[\w-]{1,80}$/.test(value) ? value : '')

/** Paragraph numbers below belong to cleaned story text, not rendered HTML.
 * When several paragraphs are identical, require the full order to agree. */
export function locateArtParagraph(data: string, rendered: string[], index: number) {
    if (index < 0 || index >= rendered.length) return
    const parts = paragraphText(data).map(sceneWords)
    const wanted = sceneWords(rendered[index])
    if (!wanted) return
    const first = parts.indexOf(wanted)
    if (first < 0) return
    if (parts.lastIndexOf(wanted) === first && rendered.filter((s) => sceneWords(s) === wanted).length === 1)
        return first + 1
    if (parts.length === rendered.length && parts.every((s, i) => s === sceneWords(rendered[i]))) return index + 1
}
/** Match a saved slot to a visible paragraph. Extra plugin DOM is fine,
 * repeated prose needs an exact sequence in both directions. */
export function renderedArtParagraph(parts: string[], rendered: string[], number: number) {
    if (number < 1 || number > parts.length) return -1
    const words = rendered.map(sceneWords)
    const target = sceneWords(parts[number - 1])
    if (!target) return -1
    const pos = words.indexOf(target)
    if (pos < 0) return -1
    const cleaned = parts.map(sceneWords)
    if (cleaned.indexOf(target) === cleaned.lastIndexOf(target) && pos === words.lastIndexOf(target)) return pos
    return cleaned.length === words.length && cleaned.every((s, i) => s === words[i]) ? number - 1 : -1
}
export function placeActor(card: CastMember): Placement {
    return {
        id: card.id,
        form: card.form || baseForm,
        outfit: card.outfit ?? '',
        center: safeCenter(card.center),
        action: '',
        ...(card.sex ? { sex: card.sex } : {})
    }
}
export function localBeats(lines: Moment[], look: IllustrationLook, cast: CastMember[], count: number, match = true) {
    const desired = count > 0 ? count : Math.min(6, Math.max(1, Math.ceil(lines.length / 4)))
    return chooseMoments(lines, desired).map((row, i): ArtBeat => {
        const ids = matchCast(cast, row.text)
        const people = cast.filter((c) => c.enabled && (!match || ids.some((actor) => actor.id === c.id)))
        return {
            paragraph: row.paragraph,
            scene: row.text.slice(0, 2400),
            people: people.map(placeActor),
            seed: '',
            place: 'paragraph',
            shot:
                look.shot !== 'auto'
                    ? look.shot
                    : desired > 1
                      ? i === 0
                          ? 'wide'
                          : i === desired - 1
                            ? 'face'
                            : 'half'
                      : 'auto',
            light: look.light ?? 'auto',
            shape: look.orientation
        }
    })
}

export function readBeat(row: unknown, total: number): ArtBeat | undefined {
    const beat = row as Partial<ArtBeat>
    if (
        !beat ||
        !Number.isSafeInteger(beat.paragraph) ||
        beat.paragraph < 1 ||
        beat.paragraph > total ||
        typeof beat.scene !== 'string'
    )
        return
    const people: Placement[] = []
    if (Array.isArray(beat.people))
        for (const person of beat.people.slice(0, maxCast)) {
            if (!id(person?.id) || people.some((o) => o.id === person.id)) continue
            const sex: ActorSex | undefined =
                person.sex === 'female' || person.sex === 'male' || person.sex === 'other' ? person.sex : undefined
            const outfitTags = fragment(person.outfitTags, 320)
            const facing = fragment(person.facing, 48)
            const interactions = Array.isArray(person.interactions)
                ? person.interactions
                      .map((tag) => fragment(tag, 80))
                      .filter((tag) => /^(?:source|target|mutual)#[a-z0-9 ,._'-]{2,64}$/i.test(tag))
                      .slice(0, 6)
                : []
            const guestTags = person.guest ? visualText(person.guest.tags, 480) : ''
            const guest = guestTags
                ? {
                      ...(fragment(person.guest?.name, 48) ? { name: fragment(person.guest.name, 48) } : {}),
                      tags: guestTags,
                      ...(visualText(person.guest?.negative, 240) ? { negative: visualText(person.guest.negative, 240) } : {})
                  }
                : undefined
            people.push({
                id: person.id,
                form: id(person.form) || baseForm,
                outfit: id(person.outfit),
                center: safeCenter(person.center),
                action: fragment(person.action, 320),
                ...(sex ? { sex } : {}),
                ...(outfitTags ? { outfitTags } : {}),
                ...(facing ? { facing } : {}),
                ...(interactions.length ? { interactions } : {}),
                ...(guest ? { guest } : {})
            })
        }
    return {
        paragraph: beat.paragraph,
        people,
        scene: fragment(beat.scene, 4000),
        shape: shape(beat.shape),
        shot: shots.find((s) => s[0] === beat.shot)?.[0] ?? 'auto',
        light: lighting.find((s) => s[0] === beat.light)?.[0] ?? 'auto',
        place: beat.place === 'gallery' || beat.place === 'footer' ? beat.place : 'paragraph',
        seed: typeof beat.seed === 'string' && Number.isFinite(imageSeed(beat.seed)) ? beat.seed.trim() : '',
        ...(typeof beat.result === 'string' && artId('{{inlay::' + beat.result + '}}') ? { result: beat.result } : {})
    }
}
export function cleanStudyRows(input: unknown, total: number) {
    const rows: ArtBeat[] = []
    if (Array.isArray(input))
        for (const raw of input.slice(0, maxScenes)) {
            const row = readBeat(raw, total)
            if (row && !rows.some((beat) => beat.paragraph === row.paragraph)) rows.push(row)
        }
    return rows.sort((a, b) => a.paragraph - b.paragraph)
}

export function getStudy(chat: Chat, at: number) {
    if (!Array.isArray(chat?.postArt?.studies) || !allowsScene(chat, at)) return
    const source = sourceOf(chat.message[at])
    const entry = chat.postArt.studies.find((row) => row?.source?.id === source.id && row.source.hash === source.hash)
    if (!entry) return
    const beats = cleanStudyRows(entry.beats, paragraphText(chat.message[at].data).length)
    if (!beats.length) return
    const items = gallery(chat)
    for (const beat of beats)
        if (
            beat.result &&
            !items.some(
                (item) =>
                    artId(item.ref) === beat.result &&
                    item.source?.id === source.id &&
                    item.source?.hash === source.hash
            )
        )
            delete beat.result
    return { source, beats, tags: studyTags(entry.tags) }
}
export function saveStudy(chat: Chat, at: number, source: Source, beats: ArtBeat[], edited?: StudyTags) {
    if (
        !allowsScene(chat, at) ||
        source.id !== chat.message[at].chatId ||
        sourceOf(chat.message[at]).hash !== source.hash
    )
        return false
    const rows = cleanStudyRows(beats, paragraphText(chat.message[at].data).length)
    if (beats.length !== rows.length) return false
    const original = chat.postArt?.studies
    const studies = Array.isArray(original)
        ? original.filter((s) => s?.source?.id && s.source.id !== source.id).slice(0, 11)
        : []
    const tags = studyTags(edited)
    if (rows.length)
        studies.unshift({ source: { id: source.id, hash: source.hash }, beats: rows, ...(tags ? { tags } : {}) })
    chat.postArt = { ...chat.postArt, items: Array.isArray(chat.postArt?.items) ? chat.postArt.items : [], studies }
    return true
}

export function actorFor(card: CastMember, position: Placement) {
    if (!card?.enabled || card.id !== position.id) return
    const chosen = wear(card, position.form, position.outfit)
    if ((chosen.form || baseForm) !== position.form || (position.outfit && chosen.outfit !== position.outfit)) return
    return chosen
}
export function lookForBeat(look: IllustrationLook, beat: ArtBeat, cards: CastMember[]) {
    const people: CastMember[] = []
    for (const mark of beat.people) {
        const center = safeCenter(mark.center)
        const positionFromCenter = center ? (center.x < 0.38 ? 'left' : center.x > 0.62 ? 'right' : 'center') : undefined
        if (mark.guest?.tags) {
            people.push({
                id: mark.id,
                name: mark.guest.name || mark.id,
                description: mark.guest.tags,
                negative: mark.guest.negative || '',
                enabled: true,
                center,
                position: positionFromCenter ?? 'auto',
                action: mark.action.trim(),
                ...(mark.sex ? { sex: mark.sex } : {}),
                ...(mark.outfitTags ? { outfitTags: mark.outfitTags } : {}),
                ...(mark.facing ? { facing: mark.facing } : {}),
                ...(mark.interactions?.length ? { interactions: mark.interactions } : {})
            })
            continue
        }
        const actor = actorFor(
            cards.find((c) => c.id === mark.id),
            mark
        )
        if (!actor) continue
        const position = positionFromCenter ?? actor.position
        const resolvedSex = actor.sex ?? mark.sex
        people.push({
            ...activeForm(actor),
            center,
            position,
            action: mark.action.trim(),
            ...(resolvedSex ? { sex: resolvedSex } : {}),
            ...(mark.outfitTags ? { outfitTags: mark.outfitTags } : {}),
            ...(mark.facing ? { facing: mark.facing } : {}),
            ...(mark.interactions?.length ? { interactions: mark.interactions } : {})
        })
    }
    return normalizeLook({ ...look, characters: people, orientation: beat.shape, shot: beat.shot, light: beat.light })
}
export function fromIllustration(item: Illustration, total: number): ArtBeat {
    const look = normalizeLook(item)
    return {
        paragraph: item.paragraph >= 1 && item.paragraph <= total ? item.paragraph : total,
        place: !item.attached ? 'gallery' : item.paragraph ? 'paragraph' : 'footer',
        scene: item.scene,
        seed: item.seed == null ? '' : String(item.seed),
        shape: look.orientation,
        shot: look.shot,
        light: look.light,
        people: castCards(item.characters)
            .filter((p) => p.enabled)
            .map((p) => ({
                ...placeActor(p),
                action: p.action || '',
                ...(p.sex ? { sex: p.sex } : {}),
                ...(p.outfitTags ? { outfitTags: p.outfitTags } : {}),
                ...(p.facing ? { facing: p.facing } : {}),
                ...(p.interactions?.length ? { interactions: p.interactions } : {})
            })),
        result: artId(item.ref)
    }
}

export function initialStudy(
    lines: Moment[],
    look: IllustrationLook,
    cards: CastMember[],
    options: { creation?: string; moments?: number; match: boolean; seed: string },
    limit: number,
    study?: ArtStudy,
    paragraph?: number,
    original?: Illustration
) {
    const focus = original ? fromIllustration(original, lines.length) : undefined
    const desired = focus?.paragraph ?? paragraph
    const one = desired ? lines.filter((row) => row.paragraph === desired) : []
    const local = (rows: Moment[], count: number) =>
        localBeats(rows, look, cards, count, options.match).map((beat) => ({
            ...beat,
            seed: options.seed,
            people: beat.people.slice(0, limit)
        }))
    const previous = study?.beats ?? []
    let beats = previous.slice()
    if (focus && beats.some((b) => b.paragraph === desired))
        beats = beats.map((b) => (b.paragraph === desired ? focus : b))
    if (one.length && !beats.some((b) => b.paragraph === desired)) {
        if (beats.length >= maxScenes) return { beats, selected: beats[0].paragraph, waiting: desired }
        beats.push(focus ?? local(one, 1)[0])
        beats.sort((a, b) => a.paragraph - b.paragraph)
    }
    if (!beats.length) beats = local(lines, options.creation === 'series' ? options.moments : 1)
    return { beats, selected: beats.find((b) => b.paragraph === desired)?.paragraph ?? beats[0]?.paragraph }
}

/** Revisions in the same visible slot can trade places without rewriting
 * or re-rendering the message. VN stills and lettered pages have other editors. */
const versionsByMessage = new WeakMap<Illustration[], Map<string, Illustration[]>>()
export function illustrationVersions(chat: Chat, item: Illustration) {
    if (!item?.source?.id || item.comic || item.stageTarget) return []
    const items = chat?.postArt?.items
    if (!Array.isArray(items)) return []
    let index = versionsByMessage.get(items)
    if (!index) {
        index = new Map()
        for (const row of gallery(chat)) {
            if (!row.source?.id || row.comic || row.stageTarget) continue
            const bucket = index.get(row.source.id) ?? []
            bucket.push(row)
            index.set(row.source.id, bucket)
        }
        versionsByMessage.set(items, index)
    }
    return (index.get(item.source.id) ?? []).filter(
        (row) => row.source.hash === item.source.hash && row.paragraph === item.paragraph
    )
}

/** Accept a short visual description only. Raw tool blocks and model-authored
 * reference paths or image tokens can never enter the generation request. */
export function visualText(value: unknown, max = 2400) {
    if (
        typeof value !== 'string' ||
        value.length > max ||
        /\{\{|https?:\/\/|data:image\/|\[\[|[<>]\s*\/?[a-z]|\*fx[-*]|\b(?:system|assistant|tool)\s*:/i.test(value)
    )
        return ''
    return narrativeText(value).replace(/\s+/g, ' ').trim()
}
