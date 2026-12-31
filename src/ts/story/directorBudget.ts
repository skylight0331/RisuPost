import type { ModelInput } from './assist'

export const maxSourceChars = 26000
const clip = (s: string, n: number) => (s?.length > n ? Array.from(s).slice(0, n).join('') : s)

/** On a very large cast the wardrobe and pose history can be larger than
 * the story. Compact optional context first. Use the same resulting object
 * for preview and dispatch. Never remove a requested source, line or panel. */
export function directorBudget(input: ModelInput): ModelInput {
    let raw = JSON.stringify(input.payload)
    if (raw.length <= maxSourceChars) return input
    const data = JSON.parse(raw)
    function within() {
        raw = JSON.stringify(data)
        return raw.length <= maxSourceChars
    }
    if (data.orientation) {
        // Asset numbers remain valid for retakes. Compact optional context first;
        // only clip line words if a gigantic single-call reply still exceeds the budget.
        for (const row of data.blocking ?? []) delete row.listeners
        if (!within()) for (const row of data.previous ?? []) row.words = clip(row.words, 78)
        if (!within() && data.characterNotes) data.characterNotes = data.characterNotes.map((v: string) => clip(v, 164))
        if (!within() && data.roles)
            data.roles = data.roles.map(([id, who, set, name]) => [id, who, set, clip(name, 36)])
        if (!within()) delete data.blocking
        // Preserve speaker clues in narration/dialogue on long single-call replies:
        // never chop lines down to 54 chars; cap only individually huge lines.
        if (!within() && Array.isArray(data.lines) && data.lines.length > 24) {
            for (const row of data.lines) row.words = clip(row.words, 240)
        }
    } else {
        const history = [
            ...(data.previous ?? []),
            data.before,
            data.after,
            ...(data.panels ?? []).map((p) => p.current)
        ].filter(Boolean)
        for (const row of history) {
            for (const a of row.acting ?? []) delete a.pose
        }
        if (!within())
            for (const row of data.cast ?? []) {
                if (row.features) row.features = clip(row.features, 112)
                if (row.outfits) for (const outfit of row.outfits) outfit.name = clip(outfit.name, 16)
            }
        if (!within()) {
            for (const row of data.plan ?? []) delete row.intention
            for (const row of history) delete row.acting
            for (const row of data.fixed ?? []) delete row.staging
            for (const row of data.neighbors ?? []) delete row.staging
            for (const row of data.places ?? []) row.description = clip(row.description, 100)
        }
        if (!within())
            for (const row of data.cast ?? []) {
                delete row.features
                delete row.outfits
            }
        if (!within()) {
            for (const row of data.beats ?? []) row.action = clip(row.action, 210)
            for (const row of data.panels ?? []) {
                if (row.current) delete row.current.image
                for (const item of row.lettering ?? []) delete item.length
            }
        }
    }
    return { ...input, payload: data }
}
