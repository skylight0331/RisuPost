import type { Chat, Message } from '../storage/databaseTypes'
import type { ImageOrientation } from '../process/stableDiff'
import { allowsScene, paragraphText, sourceOf, type Source } from './sceneSources'
import { getImageType } from '../media/imageType'

import { direction, directionPrompt, replaceTags, type Direction } from './artDirection'
import { actorCountTags, appearance, dedupeTags, supportsPortraits, type Portrait } from './artCast'
import type { ArtPreset } from './artStudio'

export const illustrationStyles = [
    { key: 'free', ko: '직접 쓰기', en: 'Custom', tags: '' },
    { key: 'book', ko: '수채 동화', en: 'Watercolor', tags: 'storybook illustration, translucent watercolor washes, delicate ink outlines, textured cotton paper' },
    { key: 'anime', ko: '애니메이션', en: 'Anime', tags: 'anime illustration, confident linework, expressive faces, cel shading, luminous atmospheric background' },
    { key: 'cinema', ko: '시네마틱', en: 'Cinematic', tags: 'cinematic concept art, deliberate framing, volumetric light, atmospheric depth, film grain' },
    { key: 'ink', ko: '흑백 만화', en: 'Monochrome', tags: 'single manga panel, black and white brush ink, precise hatching, screentones, no speech bubbles' },
    { key: 'oil', ko: '유화', en: 'Oil painting', tags: 'painterly realism, tactile oil brushwork, rich warm shadows, luminous chiaroscuro' },
    { key: 'pastel', ko: '색연필', en: 'Pencil', tags: 'colored pencil, layered hatching, soft grain on warm paper' },
    { key: 'pixel', ko: '픽셀', en: 'Pixel', tags: 'pixel art, limited color palette, crisp pixel clusters, subtle dithering' },
    { key: 'retro', ko: '레트로', en: 'Retro', tags: 'retro hand-painted animation cel, analog halation, soft film colors' },
] as const
export const providers: Record<string,string> = {
    webui: 'SD WebUI', novelai: 'NovelAI', dalle: 'DALL·E', stability: 'Stability', fal: 'fal.ai',
    comfyui: 'ComfyUI', comfy: 'ComfyUI (legacy)', Imagen: 'Imagen', 'openai-compat': 'OpenAI Compatible', wavespeed: 'WaveSpeedAI'
}
export function artSupport(provider: string) {
    return {
        sampling: provider === 'webui' || provider === 'novelai',
        reference: provider === 'webui' || provider === 'novelai',
        seed: ['webui', 'novelai', 'stability', 'fal', 'comfyui'].includes(provider),
        shape: ['webui', 'novelai', 'stability', 'fal', 'Imagen', 'dalle'].includes(provider),
        negative: ['webui', 'novelai', 'stability', 'comfyui', 'comfy'].includes(provider),
    }
}
export type IllustrationLook = Direction & {
    style: string, cast: string, negative: string, extra: string, subTags?: string, auxiliaryTags?: string, orientation?: ImageOrientation
}
export type StageTarget = {paragraph:number;line:string;swipe:number;offset:number}
export type Illustration = IllustrationLook & {
    /** Earlier images remain independent gallery items. Store only their local ID. */
    parentImage?: string
    referenceLog?:import('./artReference').ArtReferenceRecord[]
    /** Optional VN position independent of the normal chat attachment. */
    stageTarget?:StageTarget
    /** Standard token, so deep archive/backup scans also find the original. */
    ref: string, at: number, provider: string, scene: string, width: number, height: number,
    comic?: import('./comic').ComicPage
    source?: Source, paragraph?: number, attached: boolean, seed?: number, favorite?: boolean, caption?: string, usedReference?: boolean, model?: string
}
export type ArtBook = {
    /** Preserve originals in use by local comic projects during gallery cleanup. */
    episodeRefs?: Record<string, string[]>
    studies?:import('./artBoard').ArtStudy[]
    castPins?: import('./artForms').FormPin[]
    options?: import('./artOptions').ArtOptions
    pending?: import('./artPlan').PrintRun
    drafts?: import('./artDraft').ArtDraft[]
    presets?: ArtPreset[], look?: IllustrationLook, items: Illustration[], board?: import('./storyboard').Storyboard
}

export function artId(ref: string) {
    return typeof ref === 'string' ? /^\{\{inlay::([a-f0-9-]{36})\}\}$/i.exec(ref)?.[1] : undefined
}
export function normalizeLook(value?: IllustrationLook): IllustrationLook {
    function part(text: unknown) { return typeof text === 'string' ? text.slice(0, 1600) : '' }
    return {
        ...direction(value),
        style: illustrationStyles.some(s => s.key === value?.style) ? value.style : 'free',
        cast: part(value?.cast), negative: part(value?.negative), extra: part(value?.extra),
        subTags: part(value?.subTags), auxiliaryTags: part(value?.auxiliaryTags),
        orientation: value?.orientation === 'square' || value?.orientation === 'landscape' || value?.orientation === 'portrait' ? value.orientation : undefined
    }
}
/** Preserve editing sections on disk. Only the provider receives a single
 * line of positive text. Leave weighting syntax and interior commas intact. */
export function joinTags(...groups: (string | undefined)[]) {
    return groups.flatMap(group => (group ?? '').split(/\r?\n/))
        .map(line => line.trim().replace(/^,+\s*|\s*,+$/g,'')).filter(Boolean).join(', ')
}
const SCENE_LIGHT_RE =
    /\b(?:daylight|sunlight|moonlight|sunset|sunrise|golden hour|warm lighting|cool lighting|neon|candlelight|bedside lamp|lamplight|streetlamp|lantern light|backlight|backlighting|rim light|rim lighting|chiaroscuro|dimly lit|soft lighting|dramatic lighting|volumetric light|studio lighting|overcast|ambient light)\b/i
const SCENE_SHOT_RE =
    /\b(?:close-?up|medium shot|waist-up|upper body|cowboy shot|full body|wide shot|wide establishing|establishing shot|first-person|pov|over the shoulder|high angle|from above|low angle|from below|dutch angle|side profile|two-shot|from behind|rear view)\b/i

function stripDeemphasizedBrackets(text: string): string {
    return text.replace(/\[[^\]]*\]/g, ' ')
}

export function artPrompt(scene: string, look: IllustrationLook, options?: { avoidPresetConflict?: boolean }) {
    let effectiveLook = look
    if (options?.avoidPresetConflict) {
        const sceneClean = stripDeemphasizedBrackets(scene)
        const skipShot = look.shot && look.shot !== 'auto' && SCENE_SHOT_RE.test(sceneClean)
        const skipLight = look.light && look.light !== 'auto' && SCENE_LIGHT_RE.test(sceneClean)
        if (skipShot || skipLight) {
            effectiveLook = {
                ...look,
                ...(skipShot ? { shot: 'auto' } : {}),
                ...(skipLight ? { light: 'auto' } : {})
            }
        }
    }
    const input = joinTags(
        look.extra,
        look.subTags,
        look.auxiliaryTags,
        scene,
        look.cast,
        ...directionPrompt(effectiveLook),
        illustrationStyles.find((s) => s.key === look.style)?.tags
    )
    return dedupeTags(replaceTags(input, look.rules))
}

/** Preserve caption boundaries when sharing only selected people. */
export function artPortraits(look: IllustrationLook, separate = false) {
    const people: Portrait[] = []
    for (const person of look.characters ?? []) {
        if (!person.enabled) continue
        const prompt = dedupeTags(replaceTags(joinTags(appearance(person, { separate })), look.rules))
        if (prompt)
            people.push({
                prompt,
                negative: dedupeTags(joinTags(person.negative)),
                position: person.position ?? 'auto',
                ...(person.center ? { center: person.center } : {})
            })
    }
    return people
}

/** A request is assembled once for both inspection and dispatch. Only newer
 * NovelAI models have separate character captions. Other engines get one
 * complete prompt, including position and the selected wardrobe. */
export function artRequest(scene: string, look: IllustrationLook, provider: string, model = '') {
    const separate = supportsPortraits(provider, model)
    const people = artPortraits(look, separate)
    const counts = separate ? actorCountTags(look.characters ?? []) : []
    const unbracketed = stripDeemphasizedBrackets(joinTags(look.extra, look.subTags, look.auxiliaryTags, scene))
    const hasCountTag = /\b(?:\d+girls?|\d+boys?|no humans|multiple girls|multiple boys)\b/i.test(unbracketed)
    const baseScene = counts.length && !hasCountTag ? joinTags(counts.join(', '), scene) : scene
    const prompt = artPrompt(baseScene, separate ? { ...look, characters: [] } : look, {
        avoidPresetConflict: separate
    })
    const negative = artSupport(provider).negative
        ? dedupeTags(joinTags(look.negative, ...(separate ? [] : people.map((p) => p.negative))))
        : ''
    return { prompt, negative, portraits: separate ? people : undefined }
}

const byMessage = new WeakMap<Illustration[], Map<string, Illustration[]>>()
export function gallery(chat?: Chat): Illustration[] {
    const items = chat?.postArt?.items
    return Array.isArray(items) ? items.filter(i => i && artId(i.ref) && typeof i.scene === 'string' &&
        i.width > 0 && i.height > 0 && Number.isFinite(i.width) && Number.isFinite(i.height)) : []
}

// A turn can hold one chosen variant per paragraph plus a cover at the
// bottom. Only the item array changes on writes. Never rewrite message data.
export function inlineIllustrations(chat: Chat, message: Message): Illustration[] {
    const items = chat?.postArt?.items
    if (!Array.isArray(items) || !items.length || !message?.chatId) return []
    let index = byMessage.get(items)
    if (!index) {
        index = new Map()
        for (const item of gallery(chat)) {
            if (!item.attached || !item.source?.id) continue
            const list = index.get(item.source.id) ?? []
            list.push(item)
            index.set(item.source.id, list)
        }
        byMessage.set(items, index)
    }
    const related = index.get(message.chatId)
    if (!related) return []
    const { hash } = sourceOf(message)
    const slots = new Map<number, Illustration>()
    for (const item of related) {
        if (item.source.hash !== hash) continue
        const key = Number.isInteger(item.paragraph) && item.paragraph > 0 ? item.paragraph : Infinity
        slots.set(key, item)
    }
    return [...slots.values()].sort((a, b) => (a.paragraph ?? Infinity) - (b.paragraph ?? Infinity))
}

export function inlineIllustration(chat: Chat, message: Message) {
    return inlineIllustrations(chat, message).at(-1)
}

export function saveIllustration(chat: Chat, item: Illustration) {
    if (!artId(item?.ref)) return false
    const items = gallery(chat)
    const at = items.findIndex(i => i.ref === item.ref)
    if (item.attached) {
        if (!item.source?.id) return false
        const turn = chat.message.findIndex(m => m.chatId === item.source.id)
        const row = chat.message[turn]
        if (!allowsScene(chat, turn) || sourceOf(row).hash !== item.source.hash) return false
        if (item.paragraph != null && (!Number.isInteger(item.paragraph) || item.paragraph < 1 || item.paragraph > paragraphText(row.data).length)) return false
        for (let i = 0; i < items.length; i++) {
            const prior = items[i]
            if (prior.attached && prior.source?.id === item.source.id && prior.source.hash === item.source.hash &&
                prior.paragraph === item.paragraph) items[i] = { ...prior, attached: false }
        }
    }
    if (at === -1) items.push(item)
    else items[at] = item
    chat.postArt = { ...chat.postArt, items }
    return true
}
export function removeIllustration(chat: Chat, ref: string) {
    // Other chats or branches can refer to this same inlay. Deletion of
    // unreferenced bytes belongs to the existing gallery maintenance tool.
    const id=artId(ref)
    if(id&&Array.isArray(chat.postArt?.studies)){
        for(const study of chat.postArt.studies){
            if(Array.isArray(study?.beats))for(const beat of study.beats)if(beat?.result===id)delete beat.result
        }
    }
    chat.postArt = { ...chat.postArt, items: gallery(chat).filter(item => item.ref !== ref) }
}

export function imageSeed(text: string) {
    const value = text.trim()
    if (!value) return undefined
    if (!/^\d{1,10}$/.test(value) || Number(value) > 0xffffffff) return NaN
    return Number(value)
}

export async function decodeIllustration(data: string, signal: AbortSignal) {
    signal.throwIfAborted()
    const maxSize = 32 * 1024 * 1024
    if (data.length > maxSize * 1.35) throw new Error('Image exceeds 32 MiB')
    let bytes: Uint8Array
    if (/^data:image\/(?:png|jpe?g|webp|avif);base64,/i.test(data)) {
        bytes = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64')
    } else {
        // Only fal returns an external sync-mode result. Fetch without API
        // tokens, cookies or referrer. Never follow provider-supplied redirects.
        const url = new URL(data)
        if (url.protocol !== 'https:' || !/(^|\.)fal\.(media|ai)$/i.test(url.hostname) || url.username || url.password) throw new Error('Unsupported image result')
        const response = await fetch(url, { signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
        if (!response.ok || Number(response.headers.get('content-length')) > maxSize) throw new Error('Image download failed')
        bytes = new Uint8Array(await response.arrayBuffer())
    }
    return decodeIllustrationBytes(bytes, signal)
}

export async function decodeIllustrationBytes(bytes: Uint8Array, signal: AbortSignal) {
    const maxSize = 32 * 1024 * 1024
    signal.throwIfAborted()
    if (!bytes.length || bytes.length > maxSize) throw new Error('Invalid image size')
    const ext = imageExtension(bytes)
    if (!ext) throw new Error('Unsupported image format')
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/' + (ext === 'jpg' ? 'jpeg' : ext) })
    const src = URL.createObjectURL(blob)
    try {
        const image = new Image()
        image.src = src
        await image.decode()
        signal.throwIfAborted()
        if (!image.naturalWidth || !image.naturalHeight) throw new Error('Invalid image dimensions')
        return { data: blob, width: image.naturalWidth, height: image.naturalHeight, ext }
    } finally { URL.revokeObjectURL(src) }
}

export function imageExtension(data: Uint8Array) {
    if (data.length < 12) return
    const type = getImageType(data)
    if (type === 'JPEG') return 'jpg'
    if (type === 'PNG' || type === 'WEBP' || type === 'AVIF') return type.toLowerCase()
}
