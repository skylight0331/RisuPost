/** Cover images are local library entries. The portable file format and
 * automatic generation never receive their inlays. */
export type TagPreset = { name: string; tags: string; cover?: string }
export const maxTagLength = 1600
const format = 'risupost-art-tags'

export function tagPresets(input: unknown): TagPreset[] {
    if (!Array.isArray(input)) return []
    const seen = new Set<string>()
    return input.flatMap((value) => {
        if (typeof value?.name !== 'string' || typeof value.tags !== 'string') return []
        const name = value.name.trim()
        const tags = value.tags.trim()
        if (!name || name.length > 60 || seen.has(name) || !tags || tags.length > maxTagLength) return []
        seen.add(name)
        const cover =
            typeof value.cover === 'string' && /^\{\{inlay::[a-f0-9-]{36}\}\}$/i.test(value.cover)
                ? value.cover
                : undefined
        return [{ name, tags, ...(cover ? { cover } : {}) }]
    })
}

export type StyleRequest = { ref: string; name: string; strength: number }
export function styleImage(
    input: unknown,
    tags: string,
    selection?: StyleRequest
): import('./artReference').StoredReference | undefined {
    if (!selection?.ref || !Number.isFinite(selection.strength) || selection.strength < 0 || selection.strength > 5)
        return
    const preset = tagPresets(input).find(
        (p) => p.cover === selection.ref && p.name === selection.name && p.tags === tags.trim()
    )
    if (preset)
        return {
            owner: JSON.stringify(['style', preset.name]),
            ref: preset.cover,
            title: preset.name,
            enabled: true,
            type: 'style',
            strength: selection.strength,
            fidelity: 1,
            sameOutfit: false
        }
}
function portable(input: unknown) {
    return tagPresets(input).map(({ name, tags }) => ({ name, tags }))
}
export function tagFile(presets: TagPreset[]) {
    return JSON.stringify({ format, version: 1, presets: portable(presets) }, null, 2)
}

export function readTagFile(text: string) {
    if (text.length > 2 * 1024 * 1024) return []
    try {
        const doc = JSON.parse(text)
        if (doc?.format === format && doc.version === 1) return portable(doc.presets)
    } catch {
        /* reported by the batch importer */
    }
    return []
}

/** Imported files never overwrite local edits. Reimporting the same
 * name and content is idempotent. */
export function mergeTagFiles(current: TagPreset[], incoming: TagPreset[]) {
    const next = tagPresets(current)
    const names = new Map(next.map((p) => [p.name, p.tags]))
    for (const p of tagPresets(incoming)) {
        let name = p.name
        let suffix = 2
        while (names.has(name) && names.get(name) !== p.tags) name = p.name.slice(0, 48) + ' (' + suffix++ + ')'
        if (names.get(name) === p.tags) continue
        next.push({ name, tags: p.tags })
        names.set(name, p.tags)
    }
    return next
}
