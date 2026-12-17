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

async function inflateRaw(bytes: Uint8Array): Promise<string> {
    if (typeof DecompressionStream === 'undefined') throw Error('format')
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return await new Response(stream).text()
}

async function fetchRange(url: string, start: number, end: number, signal: AbortSignal): Promise<Uint8Array> {
    const res = await fetch(url, {
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        headers: { Range: `bytes=${start}-${end}` },
        signal,
    })
    if (res.status !== 206 && res.status !== 200) throw Error(String(res.status))
    return new Uint8Array(await res.arrayBuffer())
}

// Reads ONLY card.json from a .charx (ZIP) archive via HTTP Range requests without downloading image assets.
async function loadCharxOverview(id: string, signal: AbortSignal) {
    const url = downloadUrl(id, 'dynamic') + '?cors=true'
    const head = await fetch(url, {
        method: 'HEAD',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal,
    })
    if (!head.ok) throw Error(String(head.status))
    const total = Number(head.headers.get('content-length') || 0)
    if (!Number.isFinite(total) || total < 22) throw Error('format')

    const tailSize = Math.min(total, 65536)
    const tailStart = total - tailSize
    const tail = await fetchRange(url, tailStart, total - 1, signal)
    const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength)

    // Find End of Central Directory (0x06054b50)
    let eocd = -1
    for (let i = tail.length - 22; i >= 0; i--) {
        if (tailView.getUint32(i, true) === 0x06054b50) { eocd = i; break }
    }
    if (eocd < 0) throw Error('format')

    const cdSize = tailView.getUint32(eocd + 12, true)
    const cdOffset = tailView.getUint32(eocd + 16, true)
    if (!cdSize || cdSize > 4 * 1024 * 1024 || cdOffset + cdSize > total) throw Error('format')

    let cd: Uint8Array
    if (cdOffset >= tailStart && cdOffset + cdSize <= total) {
        cd = tail.subarray(cdOffset - tailStart, cdOffset - tailStart + cdSize)
    } else {
        cd = await fetchRange(url, cdOffset, cdOffset + cdSize - 1, signal)
    }
    const cdView = new DataView(cd.buffer, cd.byteOffset, cd.byteLength)
    const decoder = new TextDecoder()

    let pos = 0
    while (pos + 46 <= cd.length) {
        if (cdView.getUint32(pos, true) !== 0x02014b50) break
        const method = cdView.getUint16(pos + 10, true)
        const compSize = cdView.getUint32(pos + 20, true)
        const nameLen = cdView.getUint16(pos + 28, true)
        const extraLen = cdView.getUint16(pos + 30, true)
        const commentLen = cdView.getUint16(pos + 32, true)
        const localOffset = cdView.getUint32(pos + 42, true)
        const name = decoder.decode(cd.subarray(pos + 46, pos + 46 + nameLen))
        if (name === 'card.json') {
            if (compSize > 4 * 1024 * 1024 || (method !== 0 && method !== 8)) throw Error('size')
            const end = Math.min(total - 1, localOffset + 30 + nameLen + 512 + compSize - 1)
            const chunk = await fetchRange(url, localOffset, end, signal)
            if (chunk.length < 30) throw Error('format')
            const lv = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength)
            if (lv.getUint32(0, true) !== 0x04034b50) throw Error('format')
            const lNameLen = lv.getUint16(26, true)
            const lExtraLen = lv.getUint16(28, true)
            const dataStart = 30 + lNameLen + lExtraLen
            let payload: Uint8Array
            if (dataStart + compSize <= chunk.length) {
                payload = chunk.subarray(dataStart, dataStart + compSize)
            } else {
                payload = await fetchRange(url, localOffset + dataStart, localOffset + dataStart + compSize - 1, signal)
            }
            const jsonText = method === 0 ? decoder.decode(payload) : await inflateRaw(payload)
            return summarizeCard(JSON.parse(jsonText))
        }
        pos += 46 + nameLen + extraLen + commentLen
    }
    throw Error('format')
}

export async function loadOverview(id: string, signal: AbortSignal) {
    if (!validId(id)) throw Error('id')
    const response = await fetch(downloadUrl(id, 'json-v3') + '?cors=true', {
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal
    })
    if (!response.ok) {
        // CHARX-only cards return 400 on json-v3; fall back to Range-reading card.json from the dynamic ZIP.
        if (response.status === 400) {
            return await loadCharxOverview(id, signal)
        }
        throw Error(String(response.status))
    }
    // Some exports include embedded files. Cap work before parsing on mobile.
    const limit = 8 * 1024 * 1024
    const contentLength = Number(response.headers.get('content-length') || 0)
    if (contentLength > limit) {
        await response.body?.cancel().catch(() => {})
        try {
            return await loadCharxOverview(id, signal)
        } catch {
            throw Error('size')
        }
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
