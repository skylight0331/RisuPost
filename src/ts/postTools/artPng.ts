import { Buffer } from 'buffer'
import crc32 from 'crc/crc32'
import { maxCast, portraitCaptions } from './artCast'
import {
    artPortraits,
    artPrompt,
    illustrationStyles,
    joinTags,
    normalizeLook,
    type Illustration
} from './illustrations'
import { eraseAlphaNotes, type ArtNotes } from './artMetadata'

/** Only explicitly selected text can leave the gallery. Do not serialize the
 * book, original metadata, character records, reference logs or source IDs. */
export function shareFields(item: Illustration) {
    const look = normalizeLook(item)
    const style = joinTags(look.extra, illustrationStyles.find((s) => s.key === look.style)?.tags)
    const scene = artPrompt(item.scene, { ...look, characters: [] })
    const captions = portraitCaptions(artPortraits(look), maxCast)
    const people = captions.positive.map((row, i) => ({
        prompt: row.char_caption,
        negative: captions.negative[i].char_caption,
        center: captions.coords ? row.centers[0] : undefined
    }))
    const seed = Number.isInteger(item.seed) && item.seed >= 0 && item.seed <= 0xffffffff ? item.seed : undefined
    return { style, scene, negative: look.negative, seed, people }
}

/** Asset Maid (0.9.94.1 RisuPost) and the local reader both understand
 * ordinary PNG Comment fields. No fabricated provider request or snapshot. */
export function shareComment(notes: ArtNotes, width: number, height: number) {
    const prompt = notes.prompt.trim()
    const people = notes.people.slice(0, maxCast)
    if (!prompt && !people.some((v) => v.prompt.trim())) throw new Error('empty')
    const caption = (positive: boolean) => ({
        use_coords: !!notes.positions?.length,
        caption: {
            base_caption: positive ? prompt : notes.negative.trim(),
            char_captions: people.map((p, i) => {
                const point = notes.positions?.find((r) => r.number === i + 1)?.center
                return {
                    char_caption: (positive ? p.prompt : p.negative).trim(),
                    centers: point ? [{ x: point.x, y: point.y }] : []
                }
            })
        }
    })
    const data = JSON.stringify({
        width,
        height,
        seed: notes.seed,
        v4_prompt: caption(true),
        v4_negative_prompt: caption(false)
    })
    if (new TextEncoder().encode(data).length > 128 * 1024) throw new Error('limit')
    return data
}

const utf8 = new TextEncoder()
function textChunk(type: 'tEXt' | 'iTXt', contents: string) {
    const encoded = utf8.encode(type + contents)
    const result = new Uint8Array(encoded.length + 8)
    const view = new DataView(result.buffer)
    view.setUint32(0, encoded.length - 4)
    result.set(encoded, 4)
    view.setUint32(4 + encoded.length, crc32(Buffer.from(encoded)))
    return result
}

/** The input is a new static PNG produced by the browser. Retain image and
 * colour chunks only. No EXIF, private profiles of the original, trailing
 * data, obsolete prompts or application-specific text can be inherited. */
export function pngCopy(bytes: Uint8Array<ArrayBuffer>, notes?: ArtNotes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const invalid = () => new Error('png')
    if (bytes.length < 45 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a) throw invalid()
    const parts: BlobPart[] = [bytes.subarray(0, 8)]
    let offset = 8,
        image = false
    for (let count = 0; count < 8192 && offset + 12 <= bytes.length; count++) {
        const size = view.getUint32(offset)
        const end = offset + size + 12
        if (end > bytes.length) throw invalid()
        const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
        if (!count && type !== 'IHDR') throw invalid()
        if (type === 'IHDR') {
            if (count || size !== 13) throw invalid()
            parts.push(bytes.subarray(offset, end))
            if (notes) {
                const comment = shareComment(notes, view.getUint32(16), view.getUint32(20))
                parts.push(textChunk('tEXt', 'Software\0RisuPost'), textChunk('iTXt', 'Comment\0\0\0\0\0' + comment))
            }
        } else if (type === 'IEND') {
            if (!image || size) throw invalid()
            parts.push(bytes.subarray(offset, end))
            return new Blob(parts, { type: 'image/png' })
        } else if (['PLTE', 'tRNS', 'sRGB', 'cHRM', 'gAMA', 'iCCP', 'cICP', 'sBIT', 'IDAT'].includes(type)) {
            if (type === 'IDAT') image = true
            parts.push(bytes.subarray(offset, end))
        }
        offset = end
    }
    throw invalid()
}

/** Decode once, dropping old file chunks and the known alpha payload even
 * when a regular Comment also exists. No image or text model is called. */
export async function shareImage(file: Blob, notes: ArtNotes | undefined, signal: AbortSignal) {
    signal.throwIfAborted()
    const image = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    try {
        signal.throwIfAborted()
        const { width, height } = image
        if (!width || !height || Math.max(width, height) > 16384 || width * height > 16_000_000) throw new Error('size')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) throw new Error('png')
        ctx.drawImage(image, 0, 0)
        // Test just the first columns for the 19-byte alpha header. Most
        // images do not need a full pixel readback or a second canvas copy.
        if (width * height >= 152) {
            const columns = Math.min(width, Math.ceil(152 / height))
            const first = ctx.getImageData(0, 0, columns, height)
            if (eraseAlphaNotes(first.data, columns, height)) {
                const pixels = columns === width ? first : ctx.getImageData(0, 0, width, height)
                if (columns !== width) eraseAlphaNotes(pixels.data, width, height)
                ctx.putImageData(pixels, 0, 0)
            }
        }
        const png = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png'))), 'image/png')
        )
        signal.throwIfAborted()
        const bytes = new Uint8Array(await png.arrayBuffer())
        signal.throwIfAborted()
        return pngCopy(bytes, notes)
    } finally {
        image.close()
        canvas.width = canvas.height = 0
    }
}
