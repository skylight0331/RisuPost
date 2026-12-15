import type { Chat, Message } from '../storage/databaseTypes'
import type { ImageOrientation } from '../process/stableDiff'
import { sourceOf, type Source } from '../process/memory/memoryBook'
import { getImageType } from '../media/imageType'

import { direction, directionPrompt, replaceTags, type Direction } from './artDirection'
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
    style: string, cast: string, negative: string, extra: string, orientation?: ImageOrientation
}
export type Illustration = IllustrationLook & {
    /** Standard token, so deep archive/backup scans also find the original. */
    ref: string, at: number, provider: string, scene: string, width: number, height: number,
    source?: Source, attached: boolean, seed?: number, favorite?: boolean, caption?: string, usedReference?: boolean
}
export type ArtBook = { presets?: ArtPreset[], look?: IllustrationLook, items: Illustration[], board?: import('./storyboard').Storyboard }

export function artId(ref: string) {
    return typeof ref === 'string' ? /^\{\{inlay::([a-f0-9-]{36})\}\}$/i.exec(ref)?.[1] : undefined
}
export function normalizeLook(value?: IllustrationLook): IllustrationLook {
    function part(text: unknown) { return typeof text === 'string' ? text.slice(0, 1600) : '' }
    return {
        ...direction(value),
        style: illustrationStyles.some(s => s.key === value?.style) ? value.style : 'free',
        cast: part(value?.cast), negative: part(value?.negative), extra: part(value?.extra),
        orientation: value?.orientation === 'square' || value?.orientation === 'landscape' || value?.orientation === 'portrait' ? value.orientation : undefined
    }
}
export function artPrompt(scene: string, look: IllustrationLook) {
    const input = [scene, look.cast, ...directionPrompt(look), illustrationStyles.find(s => s.key === look.style)?.tags ?? '', look.extra]
        .map(s => s.trim()).filter(Boolean).join(', ')
    return replaceTags(input, look.rules)
}

const byMessage = new WeakMap<Illustration[], Map<string, Illustration>>()
export function gallery(chat?: Chat): Illustration[] {
    const items = chat?.postArt?.items
    return Array.isArray(items) ? items.filter(i => i && artId(i.ref) && typeof i.scene === 'string' &&
        i.width > 0 && i.height > 0 && Number.isFinite(i.width) && Number.isFinite(i.height)) : []
}

// The only writer replaces the item array, so every visible row shares one
// index. The hash avoids showing art for a different swipe of the same turn.
export function inlineIllustration(chat: Chat, message: Message) {
    const items = chat?.postArt?.items
    if (!Array.isArray(items) || !items.length || !message?.chatId) return
    let index = byMessage.get(items)
    if (!index) {
        index = new Map()
        for (const item of gallery(chat)) if (item.attached && item.source?.id) index.set(item.source.id, item)
        byMessage.set(items, index)
    }
    const item = index.get(message.chatId)
    if (item?.source && item.source.hash === sourceOf(message).hash) return item
}

export function saveIllustration(chat: Chat, item: Illustration) {
    if (!artId(item?.ref)) return false
    const items = gallery(chat)
    const at = items.findIndex(i => i.ref === item.ref)
    if (item.attached && item.source) {
        if (!chat.message.some(m => m.chatId === item.source.id && sourceOf(m).hash === item.source.hash)) return false
        for (let i = 0; i < items.length; i++) {
            if (items[i].attached && items[i].source?.id === item.source.id) items[i] = { ...items[i], attached: false }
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
