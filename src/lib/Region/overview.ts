import { downloadUrl, externalLinks, validId } from './search'

export type AssetBreakdown = { image: number, audio: number, video: number, other: number }

// Only requested by the user. Never put a response body, prompts or assets into the library.
export function summarizeCard(json: unknown) {
    const card = json as { spec?: string, data?: Record<string, unknown>, name?: unknown }
    const data = card?.data && typeof card.data === 'object' && (!card.spec || ['chara_card_v2', 'chara_card_v3'].includes(card.spec))
        ? card.data
        : (typeof card?.name === 'string' ? card as Record<string, unknown> : null)
    if (!data || typeof data.name !== 'string') throw Error('format')
    const text = (s: unknown) => typeof s === 'string' ? s : ''
    const array = (v: unknown) => Array.isArray(v) ? v : []
    const notes = text(data.creator_notes).slice(0, 12000)
    const lore = data.character_book as { entries?: unknown[] }
    const rawAssets = array(data.assets).filter((a): a is Record<string, unknown> => !!a && typeof a === 'object' && typeof a.type === 'string' && a.type !== 'icon')
    const assetBreakdown: AssetBreakdown = { image: 0, audio: 0, video: 0, other: 0 }
    const assetNames: string[] = []
    const seenNames = new Set<string>()
    for (const a of rawAssets) {
        const ext = text(a.ext).toLowerCase()
        const kind = text(a.type).toLowerCase()
        if (['mp3', 'wav', 'ogg', 'flac', 'm4a'].includes(ext) || kind === 'audio') {
            assetBreakdown.audio++
        } else if (['mp4', 'webm', 'mov'].includes(ext) || kind === 'video') {
            assetBreakdown.video++
        } else if (['png', 'webp', 'jpg', 'jpeg', 'gif', 'avif', 'svg'].includes(ext) || ['emotion', 'background', 'x-risu-asset', 'image', 'user_icon'].includes(kind)) {
            assetBreakdown.image++
        } else {
            assetBreakdown.other++
        }
        const name = text(a.name).trim().slice(0, 60)
        if (name && !seenNames.has(name) && assetNames.length < 30) {
            seenNames.add(name)
            assetNames.push(name)
        }
    }
    return {
        name: data.name.slice(0, 140),
        creator: text(data.creator).slice(0, 140),
        version: text(data.character_version).slice(0, 70),
        tags: array(data.tags).filter(tag => typeof tag === 'string').slice(0, 32) as string[],
        notes, links: externalLinks(notes),
        assets: rawAssets.length,
        assetBreakdown,
        assetNames,
        lore: array(lore?.entries).length,
        greetings: array(data.alternate_greetings).length + (data.first_mes ? 1 : 0)
    }
}

export async function loadOverview(id: string, signal: AbortSignal) {
    if (!validId(id)) throw Error('id')
    const response = await fetch(downloadUrl(id, 'json-v3') + '?cors=true', {
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal
    })
    if (!response.ok) throw Error(String(response.status))
    // Some exports include embedded files. Cap work before parsing on mobile.
    const limit = 8 * 1024 * 1024
    const contentLength = Number(response.headers.get('content-length') || 0)
    if (contentLength > limit) {
        await response.body?.cancel().catch(() => {})
        throw Error('size')
    }
    const reader = response.body?.getReader()
    if (!reader) throw Error('format')
    const decoder = new TextDecoder()
    let size = 0
    let content = ''
    while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > limit) {
            await reader.cancel()
            throw Error('size')
        }
        content += decoder.decode(value, { stream: true })
    }
    return summarizeCard(JSON.parse(content + decoder.decode()))
}
