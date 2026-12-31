import { downloadFile } from '../storage/fileIO'
import { getInlayAssetBlob } from '../process/files/inlays'

function escapeRegex(text: string) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function decodeHexKey(hex: string): string | undefined {
    if (!hex || hex.length % 2 !== 0 || hex.length > 512 || !/^[0-9a-f]+$/i.test(hex)) return undefined
    try {
        const bytes = new Uint8Array(hex.length / 2)
        for (let i = 0; i < bytes.length; i++) {
            bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
        }
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
        return undefined
    }
}

export function inlayIdFromUrl(url?: string | null): string | undefined {
    if (!url) return undefined
    const direct = /\/api\/asset\/inlay(?:_thumb)?\/([a-zA-Z0-9._-]+)/i.exec(url)
    if (direct?.[1]) return direct[1]
    const hexMatch = /\/api\/asset\/([0-9a-f]{12,512})(?:[?#]|$)/i.exec(url)
    if (hexMatch?.[1]) {
        const decoded = decodeHexKey(hexMatch[1])
        const keyMatch = decoded && /^inlay(?:_thumb)?\/([a-zA-Z0-9._-]+)$/i.exec(decoded)
        if (keyMatch?.[1]) return keyMatch[1]
    }
    return undefined
}

export function inlayIdFromImg(img: HTMLImageElement, resolveCachedUrl?: (url: string) => string | undefined): string | undefined {
    const direct =
        img.getAttribute('data-inlay-ref') ||
        img.getAttribute('data-inlay-id') ||
        img.closest('[data-inlay-id]')?.getAttribute('data-inlay-id')
    if (direct?.trim()) return direct.trim()
    const src = img.getAttribute('src') || img.currentSrc || ''
    const fromUrl = inlayIdFromUrl(src) ?? inlayIdFromUrl(img.currentSrc)
    if (fromUrl) return fromUrl
    if (resolveCachedUrl) {
        return resolveCachedUrl(img.currentSrc) ?? resolveCachedUrl(src)
    }
    return undefined
}

function tidyRemovedGap(before: string, after: string) {
    const joined = before + after
    return joined.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, (m) => (m.length > 1 ? '\n' : ''))
}

/** Removes a single targeted image token/tag from raw message text cleanly
 * without disturbing surrounding paragraphs. Returns `removed: false` when
 * the image is not authored in `data` (e.g. plugin or regex decoration). */
export function removeImageFromMessageData(
    data: string,
    hint: { inlayId?: string; src?: string; alt?: string }
): { next: string; removed: boolean } {
    if (typeof data !== 'string' || !data) return { next: data, removed: false }

    if (hint.inlayId) {
        const id = hint.inlayId.trim()
        if (id) {
            const re = new RegExp(`\\{\\{(?:inlay|inlayed|inlayeddata)::${escapeRegex(id)}\\}\\}`, 'i')
            const m = re.exec(data)
            if (m) {
                const next = tidyRemovedGap(data.slice(0, m.index), data.slice(m.index + m[0].length))
                return { next, removed: next !== data }
            }
        }
    }

    const src = hint.src?.trim()
    if (src && !/^blob:|^data:/i.test(src)) {
        const escaped = escapeRegex(src)
        // Markdown image: ![alt](src) or ![alt](src "title")
        const mdRe = new RegExp(`!\\[[^\\]]*\\]\\(\\s*<?${escaped}>?(?:\\s+["'][^"']*["'])?\\s*\\)`)
        const mdHit = mdRe.exec(data)
        if (mdHit) {
            const next = tidyRemovedGap(data.slice(0, mdHit.index), data.slice(mdHit.index + mdHit[0].length))
            return { next, removed: next !== data }
        }
        // HTML <img ... src="src" ...>
        const htmlRe = new RegExp(`<img\\b[^>]*\\bsrc\\s*=\\s*(?:"${escaped}"|'${escaped}'|${escaped})[^>]*>`, 'i')
        const htmlHit = htmlRe.exec(data)
        if (htmlHit) {
            const next = tidyRemovedGap(data.slice(0, htmlHit.index), data.slice(htmlHit.index + htmlHit[0].length))
            return { next, removed: next !== data }
        }
    }

    const alt = hint.alt?.trim()
    if (alt && alt.length <= 120 && !/[{}<>]/.test(alt)) {
        const cbsRe = new RegExp(`\\{\\{(?:img|image|raw|asset)::${escapeRegex(alt)}\\}\\}`, 'i')
        const cbsHit = cbsRe.exec(data)
        if (cbsHit) {
            const next = tidyRemovedGap(data.slice(0, cbsHit.index), data.slice(cbsHit.index + cbsHit[0].length))
            return { next, removed: next !== data }
        }
    }

    return { next: data, removed: false }
}

function extFromBlob(blob: Blob, fallback = 'png') {
    const type = blob.type.toLowerCase()
    if (type.includes('jpeg') || type.includes('jpg')) return 'jpg'
    if (type.includes('webp')) return 'webp'
    if (type.includes('avif')) return 'avif'
    if (type.includes('gif')) return 'gif'
    if (type.includes('png')) return 'png'
    return fallback
}

export async function downloadImageBlob(blob: Blob, filenameBase: string, extHint?: string) {
    const ext = extHint && /^(png|jpg|jpeg|webp|avif|gif)$/i.test(extHint) ? extHint.toLowerCase() : extFromBlob(blob)
    await downloadFile(`${filenameBase}.${ext}`, await blob.arrayBuffer())
}

async function blobToPng(blob: Blob): Promise<Blob> {
    if (blob.type === 'image/png') return blob
    const url = URL.createObjectURL(blob)
    try {
        const img = new Image()
        img.src = url
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Canvas unavailable')
        ctx.drawImage(img, 0, 0)
        const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
        if (!png) throw new Error('PNG conversion failed')
        return png
    } finally {
        URL.revokeObjectURL(url)
    }
}

export async function copyImageBlobToClipboard(blob: Blob): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        throw new Error('Clipboard image copy unavailable')
    }
    const png = await blobToPng(blob)
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
}

export async function fetchImgElementBlob(
    img: HTMLImageElement,
    resolveCachedUrl?: (url: string) => string | undefined
): Promise<{ blob: Blob; ext?: string }> {
    const inlayId = inlayIdFromImg(img, resolveCachedUrl)
    if (inlayId) {
        const asset = await getInlayAssetBlob(inlayId)
        if (asset?.type === 'image' && asset.data) {
            return { blob: asset.data, ext: asset.ext }
        }
    }
    const src = img.currentSrc || img.src
    if (!src) throw new Error('No image source')
    const resp = await fetch(src)
    if (!resp.ok) throw new Error('Failed to load image')
    return { blob: await resp.blob() }
}
