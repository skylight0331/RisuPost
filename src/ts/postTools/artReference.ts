import type { Chat, Database, character } from '../storage/databaseTypes'
import type { CastMember } from './artCast'
import { baseForm, formOptions } from './artForms'
import type { ScopedCard, CardScope } from './artOptions'

export const preciseTypes = ['character', 'character&style', 'style', 'costume'] as const
export type PreciseOptions = {
    type: (typeof preciseTypes)[number]
    strength: number
    fidelity: number
    sameOutfit: boolean
}
export type StoredReference = PreciseOptions & {
    owner: string
    ref: string
    title: string
    enabled: boolean
    form?: string
    outfit?: string
    sourceRef?: string
    crop?: import('./artCrop').ArtCrop
}
export type ArtReferenceRecord = Pick<StoredReference, 'type' | 'sameOutfit' | 'strength' | 'fidelity' | 'title'>
export function referenceRecord(row: StoredReference): ArtReferenceRecord {
    return {
        type: row.type,
        sameOutfit: !!row.sameOutfit,
        strength: row.strength,
        fidelity: row.fidelity,
        title: typeof row.title === 'string' ? row.title.slice(0, 90) : ''
    }
}
export type PreciseInput = PreciseOptions & { png: string }
export const isNaiV5Medium = (model: string) => model === 'nai-diffusion-5-full-medium'
export const isNaiV5 = (model: string) => /^nai-diffusion-5-(?:full(?:-medium)?|curated)$/.test(model)
export const preciseSupported = (model: string) =>
    isNaiV5(model) || /^nai-diffusion-4-5-(full|curated)(-preview)?$/.test(model)

export type NaiSamplingPreset = {
    steps: number
    scale: number
    cfg_rescale: number
    sampler: string
    noise_schedule: string
}

export function recommendedNaiSampling(model: string): NaiSamplingPreset {
    if (isNaiV5Medium(model)) {
        return {
            steps: 14,
            scale: 5.5,
            cfg_rescale: 0,
            sampler: 'k_euler_ancestral',
            noise_schedule: 'karras'
        }
    }
    if (isNaiV5(model)) {
        return {
            steps: 28,
            scale: 5.5,
            cfg_rescale: 0.3,
            sampler: 'k_euler_ancestral',
            noise_schedule: 'karras'
        }
    }
    return {
        steps: 28,
        scale: 5.5,
        cfg_rescale: 0.25,
        sampler: 'k_euler_ancestral',
        noise_schedule: 'karras'
    }
}

export type NaiSamplingWarning = {
    kind: 'low_scale' | 'high_rescale' | 'low_steps'
    severe: boolean
    value: number
}

/** Detect NovelAI sampling misconfigurations that visibly break image output
 * (most critically CFG scale < 1.5, which cancels prompt guidance and melts faces/shapes). */
export function inspectNaiSampling(
    model: string,
    config?: { steps?: number; scale?: number; cfg_rescale?: number },
    override?: { steps?: number; guidance?: number }
): NaiSamplingWarning[] {
    if (!config) return []
    const warnings: NaiSamplingWarning[] = []
    const medium = isNaiV5Medium(model)
    const scale = override?.guidance ?? config.scale
    const steps = override?.steps ?? config.steps
    const rescale = config.cfg_rescale
    if (typeof scale === 'number' && Number.isFinite(scale) && scale < 1.5) {
        warnings.push({ kind: 'low_scale', severe: scale < 1.0, value: scale })
    }
    if (!medium && typeof rescale === 'number' && Number.isFinite(rescale) && rescale > 0.75) {
        warnings.push({ kind: 'high_rescale', severe: rescale > 0.9, value: rescale })
    }
    if (!medium && typeof steps === 'number' && Number.isFinite(steps) && steps < 15) {
        warnings.push({ kind: 'low_steps', severe: steps < 10, value: steps })
    }
    return warnings
}

/** A reference is an explicit, account-local association with one card.
 * A chat, a copied preset or a model completion cannot supply a file path. */
export function referenceOwner(card: ScopedCard, char: character, chat: Chat, scope: CardScope = card.scope ?? 'chat') {
    if (!card?.id || !char?.chaId || !chat?.id) return ''
    return JSON.stringify([scope, scope === 'global' ? '' : char.chaId, scope === 'chat' ? chat.id : '', card.id])
}
export function savedReferences(db: Database): StoredReference[] {
    return Array.isArray(db.illustrationReferences)
        ? db.illustrationReferences.filter(
              (r) =>
                  r &&
                  typeof r.owner === 'string' &&
                  r.owner &&
                  typeof r.ref === 'string' &&
                  /^\{\{inlay::[a-f0-9-]{36}\}\}$/i.test(r.ref) &&
                  preciseTypes.includes(r.type)
          )
        : []
}
export function moveReferences(db: Database, from: string, to?: string) {
    if (!from || from === to || !db.illustrationReferences?.length) return
    db.illustrationReferences = savedReferences(db).flatMap((r) =>
        r.owner !== from ? [r] : to ? [{ ...r, owner: to }] : []
    )
}
export function matchesReference(reference: StoredReference, chosen: CastMember) {
    if (!chosen?.enabled) return false
    if (reference.form !== undefined && reference.form !== (chosen.form || baseForm)) return false
    if (reference.outfit !== undefined && (!reference.form || !reference.outfit || reference.outfit !== chosen.outfit))
        return false
    return true
}
export function cardReferences(
    db: Database,
    char: character,
    chat: Chat,
    cast: ScopedCard[],
    ids: Set<string>,
    model: string,
    selected: CastMember[] = cast
) {
    if (!preciseSupported(model)) return []
    const owners = new Map<string, { entry: ScopedCard; choice: CastMember }>()
    for (const entry of cast) {
        if (!entry.enabled || !ids.has(entry.id)) continue
        const choice = selected.find((person) => person.id === entry.id)
        if (choice?.enabled) owners.set(referenceOwner(entry, char, chat), { entry, choice })
    }
    return savedReferences(db).filter((r) => {
        if (r.enabled !== true || (!isNaiV5(model) && r.type === 'costume')) return false
        const person = owners.get(r.owner)
        if (!person || !matchesReference(r, person.choice)) return false
        // A deleted outfit/form must not resurrect a stale reference on retry.
        if (r.form !== undefined) {
            const profile = formOptions(person.entry).find((o) => o.form === r.form)
            return !!profile && (!r.outfit || profile.outfits.some((o) => o.id === r.outfit))
        }
        return true
    })
}

export function referenceStamp(refs: StoredReference[]) {
    return JSON.stringify(
        refs.map((r) => [r.owner, r.ref, r.form, r.outfit, r.type, r.strength, r.fidelity, r.sameOutfit])
    )
}

export function referenceCaption(r: PreciseOptions, v5: boolean) {
    if (v5 && r.type === 'character' && r.sameOutfit) return 'character_mainoutfit'
    if (v5 && r.type === 'character&style' && !r.sameOutfit) return 'character&style_anyoutfit'
    return r.type
}
function limit(n: number, max: number) {
    return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 1
}
export function preciseParameters(model: string, inputs: PreciseInput[] = []) {
    const v5 = isNaiV5(model)
    const refs = preciseSupported(model)
        ? inputs.filter((r) => r?.png && preciseTypes.includes(r.type) && (v5 || r.type !== 'costume'))
        : []
    return {
        director_reference_images: refs.map((r) => r.png),
        director_reference_descriptions: refs.map((r) => ({
            caption: { base_caption: referenceCaption(r, v5), char_captions: [] as never[] },
            legacy_uc: false
        })),
        director_reference_information_extracted: refs.map(() => 1),
        director_reference_strength_values: refs.map((r) => limit(r.strength, v5 ? 5 : 1)),
        director_reference_secondary_strength_values: refs.map((r) => (v5 ? 0 : 1 - limit(r.fidelity, 1)))
    }
}

// V5 uses 97 symmetric 64px-step buckets at or below 1 megapixel.
// V4.5 uses three padded canvases. Select by aspect, never stretch a face.
const sizes = Array.from({ length: 49 }, (_, i) => [64 * (16 + i), 64 * Math.floor(256 / (16 + i))])
const v5Sizes = [...sizes, ...sizes.slice(1).map(([w, h]) => [h, w])]
const v45Sizes = [
    [1472, 1472],
    [1024, 1536],
    [1536, 1024]
]
export function referenceGeometry(w: number, h: number, v5: boolean) {
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) throw Error('Invalid reference dimensions')
    const loss = ([x, y]: number[]) => Math.abs(Math.log((x * h) / (w * y)))
    const [width, height] = (v5 ? v5Sizes : v45Sizes).reduce((best, pair) => (loss(pair) < loss(best) ? pair : best))
    const scale = v5 ? Math.max(width / w, height / h) : Math.min(width / w, height / h)
    return { width, height, x: (width - scale * w) / 2, y: (height - scale * h) / 2, w: scale * w, h: scale * h }
}

export async function precisePng(data: Blob, model: string, signal?: AbortSignal) {
    signal?.throwIfAborted()
    if (!data?.size || data.size > 32 * 1024 * 1024 || !preciseSupported(model)) throw Error('Invalid reference')
    const url = URL.createObjectURL(data)
    try {
        const img = new Image()
        img.src = url
        await img.decode()
        signal?.throwIfAborted()
        const v5 = isNaiV5(model)
        const { width, height, x, y, w, h } = referenceGeometry(img.naturalWidth, img.naturalHeight, v5)
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) throw Error('Cannot prepare the reference')
        if (!v5) {
            ctx.fillStyle = '#000'
            ctx.fillRect(0, 0, width, height)
        }
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, x, y, w, h)
        const blob = await new Promise<Blob>((resolve) => canvas.toBlob(resolve, 'image/png'))
        if (!blob) throw Error('Cannot encode the reference')
        const bytes = await blob.arrayBuffer()
        signal?.throwIfAborted()
        return Buffer.from(bytes).toString('base64')
    } finally {
        URL.revokeObjectURL(url)
    }
}
