import { appearance, castCards } from './artCast'
import { hiddenTurns } from './hiddenTurns'
import type { Illustration, IllustrationLook } from './illustrations'
import { artId, imageSeed, normalizeLook } from './illustrations'
import { sourceOf, withoutHiddenBlocks } from './sceneSources'
import type { Chat } from '../storage/databaseTypes'
import { maxScenes, type Scene } from './storyboard'

export type ArtPreset = { name: string; look: IllustrationLook }
export const maxPresets = 24
export const maxLookBytes = 8 * 1024 * 1024
const field = (x: unknown, n: number) => typeof x === 'string' ? x.slice(0, n) : ''

export function artPresets(value: unknown): ArtPreset[] {
    if (!Array.isArray(value)) return []
    const seen = new Set<string>()
    const result: ArtPreset[] = []
    for (const row of value.slice(0, maxPresets)) {
        const name = field(row?.name, 60).trim()
        if (!name || seen.has(name) || !row?.look || typeof row.look !== 'object') continue
        seen.add(name)
        result.push({ name, look: normalizeLook(row.look) })
    }
    return result
}

export function presetFile(name: string, look: IllustrationLook) {
    return JSON.stringify({ format: 'risupost-art-look', version: 1, name: field(name, 60).trim(), look: normalizeLook(look) }, null, 2)
}
export function readPresetFile(raw: string) {
    // A full V5 roster may include 22 prompts and six outfits per actor.
    if (raw.length > maxLookBytes) return
    try {
        const doc = JSON.parse(raw)
        if (doc?.format !== 'risupost-art-look' || doc.version !== 1 || Array.isArray(doc.look)) return
        return artPresets([doc])[0]
    } catch { return }
}

export function findArt(items: Illustration[], term: string, filter: 'all' | 'fav' | 'attached' | 'loose') {
    const needle = term.trim().toLowerCase()
    return items.filter(i => {
        if (filter === 'fav' && !i.favorite || filter === 'attached' && !i.attached || filter === 'loose' && i.attached) return false
        return !needle || [i.scene, i.provider, i.model, i.cast, i.style, i.extra, i.subTags, i.auxiliaryTags, i.negative, i.seed, i.caption, ...castCards(i.characters).filter(c => c.enabled).flatMap(c =>
            [c.name, c.formName, c.aliases, appearance(c), c.outfits.find(o => o.id === c.outfit)?.name])].some(s =>
            (typeof s === 'string' || typeof s === 'number') && String(s).toLowerCase().includes(needle))
    })
}

export function variationSeed(seed: string, offset: number, random: () => number) {
    const n = imageSeed(seed)
    if (n == null) return random() >>> 0
    if (!Number.isFinite(n)) throw Error('Invalid seed')
    return (n + offset) >>> 0
}

/** Pick up scene descriptions embedded by a bot, never send or execute
 * them automatically. Avoid scanning a huge transcript or arbitrary HTML. */
export function embeddedScenes(chat: Chat, end: number, uuid: () => string): Scene[] {
    const found: Scene[] = []
    if (!Number.isInteger(end) || end < 0 || end >= chat.message.length) return found
    const excluded = hiddenTurns(chat)
    for (let i = chat.message.length - 1; i > end; i--) {
        if (chat.message[i].disabled === 'allBefore') return found
    }
    for (let at = end; at >= Math.max(0, end - 11) && found.length < maxScenes; at--) {
        const row = chat.message[at]
        if (row?.disabled === 'allBefore') break
        if (!row?.chatId || excluded.has(row.chatId) || row.disabled || row.isComment || typeof row.data !== 'string') continue
        const text = withoutHiddenBlocks(row.data).slice(-32000)
        let first = true
        for (const m of text.matchAll(/\{\{(?:image_prompt|asset_prompt|illustration)::([^{}]{1,4000})\}\}|<(image_prompt|illustration|scene_prompt)>([^<>]{1,4000})<\/\2>/gi)) {
            const scene = (m[1] ?? m[3]).trim()
            if (!scene || found.some(f => f.scene === scene && f.at === at)) continue
            found.push({ id: uuid(), scene, source: sourceOf(row), at, attached: first })
            first = false
            if (found.length === maxScenes) break
        }
    }
    return found.sort((a,b) => a.at - b.at)
}

async function blobToBase64(blob: Blob, signal: AbortSignal): Promise<string> {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    signal.throwIfAborted()
    let binary = ''
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
    }
    return btoa(binary)
}

/** A gallery reference is opt-in for one editing session. Store the
 * rendered image in the gallery, never the base64 or an automatic upload. */
export async function referencePng(ref: string, load: (id: string) => Promise<{type: string, data: Blob} | null>, signal: AbortSignal) {
    const id = artId(ref)
    if (!id) throw Error('Invalid image reference')
    const asset = await load(id)
    signal.throwIfAborted()
    if (!asset || asset.type !== 'image' || !asset.data?.size || asset.data.size > 32 * 1024 * 1024) throw Error('Image unavailable')
    const url = URL.createObjectURL(asset.data)
    const canvas = document.createElement('canvas')
    try {
        const img = new Image()
        img.src = url
        await img.decode()
        signal.throwIfAborted()
        const scale = Math.min(1, 1536 / Math.max(img.naturalWidth, img.naturalHeight))
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) throw Error('Cannot prepare reference')
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
        signal.throwIfAborted()
        if (pngBlob) return await blobToBase64(pngBlob, signal)
        return canvas.toDataURL('image/png').split(',')[1]
    } finally {
        URL.revokeObjectURL(url)
        canvas.width = canvas.height = 1
    }
}
