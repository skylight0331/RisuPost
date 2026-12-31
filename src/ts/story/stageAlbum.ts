import { atPassage } from './stagePainting'
import { gallery, inlineIllustrations, type Illustration } from '../postTools/illustrations'
import type { Chat } from '../storage/databaseTypes'
import { artBlocks, coverArt, type Projection } from './artBlocks'
import { stageOffsets } from './stageOffsets'
import { safeText } from './narrative'
import { spoken, displaySpeaker, type Beat, type StageImage, type StageOverride } from './novel'
import type { Passage } from './passages'
import { isPicture, type Library, type Performer } from './vnCast'

type Plate = {
    from?: number
    exact?: boolean
    image: StageImage
    source: Projection['source'] | 'inline' | 'native' | 'stage'
}
export type AlbumShot = Plate & { at: number; row: Beat; name: string; caption: string; key: string }
type Placements = Map<number, Plate[]>
const marker = '\uE027'
const inlay = /\{\{inlay::[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\}\}/gi

/** In serialized transcripts an image can sit between array elements or
 * before/after the entire transcript. Ignore images embedded in a row's
 * metadata or in any other sibling object. */
function scriptSlots(raw: string, blocks: Projection[]) {
    const allowed = new Set<number>()
    const text = coverArt(raw, blocks)
    const tokens = /"(?:[^"\\]|\\.)*"|[\[\]{}:]/g
    let depth = 0,
        fields = false,
        response = false,
        quoteEnd = 0,
        seen = 0
    let next = tokens.exec(text)
    for (const block of blocks) {
        while (next && next.index < block.start) {
            const token = next[0]
            if (token === '{') depth++
            else if (token === '[') {
                response = depth === 0 || (depth === 1 && fields)
                depth++
                if (response) seen = depth
            } else if (token === '}' || token === ']') {
                if (depth === seen) seen = 0
                depth--
            } else if (token !== ':') {
                fields = /^"(?:Response|response|dialogue|transcript)"$/.test(token)
                quoteEnd = next.index + token.length
            }
            next = tokens.exec(text)
        }
        if (quoteEnd <= block.start && (depth === 0 || depth === seen)) allowed.add(block.start)
    }
    return allowed
}
const opaque = (value: string) => marker + ' '.repeat(value.length - 1)
function projections(
    raw: string,
    lines: Passage[],
    add: (at: number, plate: Plate) => void,
    local: Map<string, string>,
    reserved: Set<string>
) {
    if (!/(?:data-(?:am|s2di)-asset|\{\{inlay::)/i.test(raw)) return
    const blocks = artBlocks(raw)
    const script = !!lines[0]?.script
    const slots = script ? scriptSlots(raw, blocks) : undefined
    const probe = script ? '' : coverArt(raw, blocks, marker)
    const visible = script ? '' : safeText(probe.replace(inlay, opaque))
    const position = stageOffsets(raw)
    function point(offset: number, explicit?: number) {
        if (explicit != null) {
            if (script) return lines.findIndex((item) => item.scriptIndex === explicit)
            return explicit < lines.length ? explicit : -1
        }
        const i = lines.findIndex((item) => item.end > offset)
        return i < 0 ? lines.length - 1 : i
    }
    for (const block of blocks) {
        if (!block.label) continue
        const path = local.get(block.label)
        if (!path) continue
        reserved.add(path)
        if (slots ? !slots.has(block.start) : visible[block.start] !== marker) continue
        const place = point(block.start, block.row)
        if (place >= 0)
            add(place, {
                source: block.source,
                from: block.row == null ? position(lines[place], block.start) : 0,
                image: { asset: path }
            })
    }
    // A bare local image token is already an attachment on this exact
    // message. Resolve it with the same image-only loader as inline art.
    if (!script)
        for (const hit of probe.matchAll(inlay)) {
            if (visible[hit.index] !== marker) continue
            const i = point(hit.index)
            if (i < 0) continue
            add(i, {
                source: 'inline',
                from: position(lines[i], hit.index),
                image: { art: { ref: hit[0], scene: '', width: 1, height: 1 } }
            })
        }
}

/** Index once per source revision. Walking backwards with "hold" enabled
 * must not re-hash a long message for each beat in that message. */
export function stagePlates(chat: Chat, lines: Passage[], owners: Performer[]) {
    const indexed: Placements = new Map(),
        reserved = new Set<string>(),
        local = new Map<string, string>()
    const prints = new Map<string, Illustration[]>()
    for (const item of gallery(chat)) {
        if (!item.stageTarget || !item.source?.id || item.attached) continue
        const rows = prints.get(item.source.id) ?? []
        rows.push(item)
        prints.set(item.source.id, rows)
    }
    for (const owner of owners) {
        for (const item of owner.additionalAssets ?? []) {
            if (!isPicture(item)) continue
            const [name, path] = item
            if (!name || /^(?:[\\/]|[a-z]+:)|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(path.trim())) continue
            // A duplicated name in a group chat cannot identify a unique file.
            local.set(name, local.has(name) && local.get(name) !== path ? '' : path)
        }
    }
    for (let i = 0; i < lines.length;) {
        const start = i,
            at = lines[i].at,
            message = chat.message[at]
        while (i < lines.length && lines[i].at === at) i++
        if (!message) continue
        function add(offset: number, plate: Plate) {
            const key = start + offset
            if (key < start || key >= i) return
            if (!indexed.has(key)) indexed.set(key, [])
            indexed.get(key).push(plate)
        }
        const printsHere = prints.get(message.chatId)
        if (printsHere)
            for (let j = printsHere.length - 1; j >= 0; j--) {
                const art = printsHere[j]
                const pin = art.stageTarget
                const pos = pin.paragraph - 1
                if (pos >= 0 && start + pos < i && atPassage(pin, lines[start + pos]))
                    add(pos, { image: { art }, source: 'stage', from: pin.offset, exact: true })
            }
        for (const art of inlineIllustrations(chat, message)) {
            const from = art.paragraph ? 0 : Math.max(0, lines[i - 1].text.length - 1)
            add(art.paragraph ? art.paragraph - 1 : i - start - 1, { image: { art }, source: 'native', from })
        }
        if (message.data.includes('data-') || message.data.includes('{{'))
            projections(message.data, lines.slice(start, i), add, local, reserved)
    }
    return { indexed, reserved }
}
export function plateKey(image: StageImage) {
    return image?.asset ?? image?.art?.ref ?? ''
}
export function platesFor(row: Beat, indexed: Placements) {
    return indexed
        .get(row.index)
        ?.filter((plate) =>
            plate.exact ? plate.from === row.offset : (plate.from ?? 0) < row.offset + row.text.length
        )
        .sort((a, b) => Number(!!b.exact) - Number(!!a.exact) || (b.from ?? 0) - (a.from ?? 0))
}
export function sceneAlbum(
    beats: Beat[],
    through: number,
    indexed: Placements,
    lib: Library,
    cues: Record<string, StageOverride>
) {
    const out: AlbumShot[] = [],
        seen = new Set<string>()
    const emotionPaths = new Set<string>()
    for (const entry of lib.entries) {
        if (entry.set === 'face' || entry.set === 'portrait') emotionPaths.add(entry.asset)
    }
    for (let i = 0; i <= through && i < beats.length; i++) {
        const row = beats[i],
            cue = cues[row.token]
        if (cue?.art === 'none' || cue?.art === 'cast') continue
        const add = (plate: Plate) => {
            const key = plateKey(plate.image)
            if (!key || seen.has(key) || (plate.source === 'stage' && emotionPaths.has(key))) return
            seen.add(key)
            out.push({ ...plate, key, at: i, row, name: displaySpeaker(cue?.name ?? row.actor), caption: spoken(row) })
        }
        for (const plate of platesFor(row, indexed) ?? []) add(plate)
        const picture = lib.byKey.get(cue?.illustration)
        if (picture?.set === 'art' && !picture.owner) add({ image: { asset: picture.asset }, source: 'stage' })
    }
    return out.reverse()
}
