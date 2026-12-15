// What changed between the database the server sent at boot and the live one
// at the moment the save loop starts (saveDb). The loop only notices changes
// made after its change effects took their first look, so anything written
// in between - loadData's own migrations, a plugin's setArgument at its start,
// a `#import=` / shared-link import - would otherwise wait until some later
// edit happened to touch the same part, or be lost on a reload.
//
// Pure functions over plain data; normalizeJSON is passed in (risuSave's) so
// this file imports nothing.

type Normalize = (value: any) => any

interface BootIdBaseline {
    characters: Map<string, Set<string>>
    moduleIds: string
    botPresetCount: number
}

function chatIds(chats: any): string[] {
    return (Array.isArray(chats) ? chats : []).map((chat: any) => chat?.id).filter(Boolean)
}

/** The cheap part of a boot baseline: character ids with their chat ids, module ids, preset count. */
export function bootIdBaseline(db: any): BootIdBaseline {
    const characters = new Map<string, Set<string>>()
    for (const character of Array.isArray(db?.characters) ? db.characters : []) {
        if (!character?.chaId) continue
        // Two entries sharing a chaId: the server holds the chats of both.
        const known = characters.get(character.chaId)
        if (known) for (const id of chatIds(character.chats)) known.add(id)
        else characters.set(character.chaId, new Set(chatIds(character.chats)))
    }
    return {
        characters,
        moduleIds: JSON.stringify((Array.isArray(db?.modules) ? db.modules : []).map((m: any) => m?.id ?? null)),
        botPresetCount: Array.isArray(db?.botPresets) ? db.botPresets.length : 0,
    }
}

/**
 * Characters added, removed, or holding a new chat with content (not a lazy
 * placeholder) since the baseline, and whether the module list or the preset
 * count changed. Ids and counts only: edits inside an existing character,
 * module or preset are not looked for here (the patch save diffs characters
 * by hash on its own; the boot migrations there are re-applied every start).
 */
export function idChangesSince(base: BootIdBaseline, db: any) {
    const characters: string[] = []
    const current = new Set<string>()
    for (const character of Array.isArray(db?.characters) ? db.characters : []) {
        const chaId = character?.chaId
        if (!chaId) continue
        current.add(chaId)
        const known = base.characters.get(chaId)
        if (!known) {
            characters.push(chaId)
            continue
        }
        const chats = Array.isArray(character.chats) ? character.chats : []
        if (chats.some((chat: any) => chat?.id && !chat._placeholder && !known.has(chat.id))) characters.push(chaId)
    }
    for (const chaId of base.characters.keys()) {
        if (!current.has(chaId)) characters.push(chaId)
    }
    const moduleIds = JSON.stringify((Array.isArray(db?.modules) ? db.modules : []).map((m: any) => m?.id ?? null))
    const botPresetCount = Array.isArray(db?.botPresets) ? db.botPresets.length : 0
    return {
        characters,
        modules: moduleIds !== base.moduleIds,
        botPreset: botPresetCount !== base.botPresetCount,
    }
}

// Blocks the save tracks on their own; pluginCustomStorage is never saved
// from the DB (plugin values live in the server kv).
const NOT_ROOT = new Set(['characters', 'botPresets', 'modules', 'pluginCustomStorage', '__proto__'])

/**
 * Deep equality of two normalized (plain JSON) values with object keys in any
 * order and arrays in order: the same rule as the patch save's
 * fast-json-patch compare(), which emits no operation for a key order
 * difference. (setDatabase rebuilds some settings objects, e.g. colorScheme,
 * so their key order can differ from the stored copy on every start.)
 */
export function sameJson(a: any, b: any): boolean {
    if (a === b) return true
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
    if (Array.isArray(a) !== Array.isArray(b)) return false
    if (Array.isArray(a)) {
        if (a.length !== b.length) return false
        for (let i = 0; i < a.length; i++) if (!sameJson(a[i], b[i])) return false
        return true
    }
    const keys = Object.keys(a)
    if (keys.length !== Object.keys(b).length) return false
    for (const key of keys) {
        if (!Object.hasOwn(b, key) || !sameJson(a[key], b[key])) return false
    }
    return true
}

function sameValue(a: any, b: any, normalize: Normalize): boolean {
    let ja: string | undefined, jb: string | undefined
    try { ja = JSON.stringify(a); jb = JSON.stringify(b) } catch { ja = undefined }
    // Fast path: the same text is the same value.
    if (ja !== undefined && ja === jb) return true
    // Raw JSON can differ where the stored form does not (undefined, toJSON,
    // non-plain values, key order): compare the way a save would write them.
    try {
        return sameJson(normalize(a), normalize(b))
    } catch {
        return false
    }
}

/**
 * Whether the root settings (everything but characters, presets, modules) or
 * the plugin list differ from the baseline, compared the way the save would
 * write them, so a value that would be written unchanged does not count.
 */
export function rootChangesSince(baseRoot: Record<string, any>, db: any, normalize: Normalize) {
    let root = false
    let plugins = false
    const keys = new Set([...Object.keys(baseRoot ?? {}), ...Object.keys(db ?? {})])
    for (const key of keys) {
        if (NOT_ROOT.has(key)) continue
        if (key === 'plugins' ? plugins : root) continue
        const hadKey = Object.hasOwn(baseRoot ?? {}, key)
        const hasKey = Object.hasOwn(db ?? {}, key)
        let same: boolean
        if (hadKey && hasKey) {
            if (key === 'plugins') {
                // The list often shares many MiB of unchanged script strings
                // with the baseline. Compare normalized metadata and strings
                // directly, without two giant JSON allocations on first paint.
                try { same = sameJson(normalize(baseRoot[key]), normalize(db[key])) }
                catch { same = false }
            } else same = sameValue(baseRoot[key], db[key], normalize)
        } else {
            // Present on one side only. `undefined` counts as no key: a full
            // write (JSON.stringify) drops it, so it would never reach the
            // server and would be found again on every start. (The patch save
            // writes it as null with the next real change; that is harmless.)
            // Values the normalizer drops (functions, symbols) likewise.
            const value = hadKey ? baseRoot[key] : db[key]
            let written: any
            try { written = value === undefined ? undefined : normalize(value) } catch { written = value }
            same = written === undefined
        }
        if (same) continue
        if (key === 'plugins') plugins = true
        else root = true
        if (root && plugins) break
    }
    return { root, plugins }
}

/** The root part of a baseline (shallow; characters, presets and modules dropped so they can be freed). */
export function bootRootBaseline(db: any): Record<string, any> {
    const out: Record<string, any> = {}
    for (const key of Object.keys(db ?? {})) {
        if (!NOT_ROOT.has(key)) out[key] = db[key]
    }
    return out
}
