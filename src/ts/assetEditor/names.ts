// Asset name rules: bulk rename generation, conflict checks, unique names.
// Pure. Names are compared case-insensitively, as the renderer does.

export type AssetTuple = [string, string, string] | [string, string]

export function nameKey(name: string): string {
    return name.toLocaleLowerCase()
}

/** Extension of a tuple: the stored one, else the file key's. Lowercase. */
export function tupleExt(t: readonly string[]): string {
    const stored = t[2]
    if (stored) return stored.toLowerCase()
    const path = t[1] ?? ''
    const dot = path.lastIndexOf('.')
    return dot >= 0 ? path.slice(dot + 1).toLowerCase() : ''
}

export type AssetKind = 'image' | 'audio' | 'video' | 'other'

const IMAGE_EXTS = ['png', 'webp', 'jpeg', 'jpg', 'gif', 'avif', 'svg', 'bmp']
const AUDIO_EXTS = ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus']
const VIDEO_EXTS = ['mp4', 'webm', 'avi', 'm4p', 'm4v', 'mov', 'mkv']

export function kindOfExt(ext: string): AssetKind {
    const e = ext.toLowerCase()
    if (IMAGE_EXTS.includes(e)) return 'image'
    if (AUDIO_EXTS.includes(e)) return 'audio'
    if (VIDEO_EXTS.includes(e)) return 'video'
    return 'other'
}

/** Splits `name` into stem and a trailing `.ext` when it ends with the asset's own extension. */
export function splitOwnExt(name: string, ext: string): [string, string] {
    if (!ext) return [name, '']
    const suffix = '.' + ext
    if (name.length > suffix.length && name.toLowerCase().endsWith(suffix.toLowerCase())) {
        return [name.slice(0, name.length - suffix.length), name.slice(name.length - suffix.length)]
    }
    return [name, '']
}

export type RenameRule =
    | { type: 'replace'; find: string; replace: string; regex?: boolean; caseSensitive?: boolean }
    | { type: 'prefix'; text: string }
    | { type: 'suffix'; text: string }
    | { type: 'number'; base: string; start: number; pad: number; separator?: string }

export interface RenameOptions {
    /** Apply the rule to the name without its own `.ext` and put the extension back (default true). */
    keepExt?: boolean
}

export class RenameRuleError extends Error {}

function escapeRegExp(s: string) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function compileReplace(rule: Extract<RenameRule, { type: 'replace' }>): RegExp | null {
    if (!rule.find) return null
    const flags = 'g' + (rule.caseSensitive ? '' : 'i') + 'u'
    try {
        return new RegExp(rule.regex ? rule.find : escapeRegExp(rule.find), flags)
    } catch (error) {
        throw new RenameRuleError(error instanceof Error ? error.message : String(error))
    }
}

/**
 * New names for `items` (in the given order) under `rule`. `items` carry the
 * current name and extension. Numbering follows the order of `items`.
 */
export function applyRenameRule(items: ReadonlyArray<{ name: string; ext: string }>, rule: RenameRule, opts: RenameOptions = {}): string[] {
    const keepExt = opts.keepExt !== false
    const re = rule.type === 'replace' ? compileReplace(rule) : null
    const width = rule.type === 'number' ? Math.max(rule.pad || 0, String((rule.start || 0) + items.length - 1).length) : 0
    return items.map((item, i) => {
        const [stem, ext] = keepExt ? splitOwnExt(item.name, item.ext) : [item.name, '']
        let next: string
        switch (rule.type) {
            case 'replace':
                if (!re) return item.name
                re.lastIndex = 0
                next = stem.replace(re, rule.replace)
                break
            case 'prefix':
                next = rule.text + stem
                break
            case 'suffix':
                next = stem + rule.text
                break
            case 'number': {
                const n = String((rule.start || 0) + i).padStart(width, '0')
                const base = rule.base === '' ? stem : rule.base
                next = `${base}${rule.separator ?? '_'}${n}`
                break
            }
        }
        return next + ext
    })
}

export type RenameProblem = 'empty' | 'duplicate' | 'taken' | 'invalid'

export interface RenamePlanRow {
    index: number
    oldName: string
    newName: string
    changed: boolean
    problem: RenameProblem | null
}

/** Names the renderer cannot reference: empty, or containing `}}`. */
export function invalidName(name: string): boolean {
    return name.trim() === '' || name.includes('}}')
}

/**
 * Checks proposed renames against the whole list. `all` is every current name
 * in list order; `renames` maps list index → new name. A name is free when no
 * remaining (not renamed) entry and no other renamed entry ends up with it.
 */
export function planRenames(all: readonly string[], renames: ReadonlyMap<number, string>): RenamePlanRow[] {
    const finalNames = all.map((name, i) => renames.has(i) ? renames.get(i)! : name)
    const counts = new Map<string, number>()
    for (const n of finalNames) counts.set(nameKey(n), (counts.get(nameKey(n)) ?? 0) + 1)
    const rows: RenamePlanRow[] = []
    for (const [index, newName] of renames) {
        const oldName = all[index]
        const changed = newName !== oldName
        let problem: RenameProblem | null = null
        if (newName.trim() === '') problem = 'empty'
        else if (newName.includes('}}')) problem = 'invalid'
        else if (changed && (counts.get(nameKey(newName)) ?? 0) > 1) {
            // Clashes with an entry that keeps its name → taken; with another renamed one → duplicate.
            const clashKeeps = all.some((n, i) => i !== index && !renames.has(i) && nameKey(n) === nameKey(newName))
            problem = clashKeeps ? 'taken' : 'duplicate'
        }
        rows.push({ index, oldName, newName, changed, problem })
    }
    rows.sort((a, b) => a.index - b.index)
    return rows
}

/**
 * Old → new name map for reference rewriting (keys lowercased). Renames that
 * only change letter case still rewrite (to keep text matching the list), and
 * when two entries shared an old name (duplicates) the name is only remapped
 * if every entry with it moves to the same new name.
 */
export function renameMapFor(all: readonly string[], rows: readonly RenamePlanRow[]): Map<string, string> {
    const map = new Map<string, string>()
    const blocked = new Set<string>()
    const moved = new Map<number, string>()
    for (const r of rows) if (r.changed && !r.problem) moved.set(r.index, r.newName)
    for (const [index, newName] of moved) {
        const key = nameKey(all[index])
        if (blocked.has(key)) continue
        const prev = map.get(key)
        if (prev !== undefined && prev !== newName) { map.delete(key); blocked.add(key); continue }
        map.set(key, newName)
    }
    // An old name still carried by an entry that stays keeps its references.
    for (const key of [...map.keys()]) {
        if (all.some((n, i) => !moved.has(i) && nameKey(n) === key)) map.delete(key)
    }
    return map
}

/** `name`, or `name_2`, `name_3`… — the first one not in `taken` (lowercased keys). Keeps the own extension at the end. */
export function uniqueName(name: string, taken: ReadonlySet<string>, ext = ''): string {
    if (!taken.has(nameKey(name))) return name
    const [stem, suffix] = splitOwnExt(name, ext)
    for (let n = 2; ; n++) {
        const candidate = `${stem}_${n}${suffix}`
        if (!taken.has(nameKey(candidate))) return candidate
    }
}

/** Groups of list indices that point at the same file key (only groups of 2+). */
export function duplicateGroups(items: readonly (readonly string[])[]): number[][] {
    const byPath = new Map<string, number[]>()
    items.forEach((t, i) => {
        const p = t[1]
        if (!p) return
        const list = byPath.get(p)
        if (list) list.push(i)
        else byPath.set(p, [i])
    })
    return [...byPath.values()].filter((g) => g.length > 1)
}

/**
 * Default removals for a duplicate group: entries whose name has no
 * reference go, at least one entry stays (the first referenced one, else the
 * first). `refCount(index)` gives the references of that entry's name.
 */
export function defaultDuplicateRemovals(group: readonly number[], refCount: (index: number) => number): number[] {
    const referenced = group.filter((i) => refCount(i) > 0)
    const keep = new Set(referenced.length > 0 ? referenced : [group[0]])
    return group.filter((i) => !keep.has(i))
}

/** File name for an asset inside an export ZIP: the name, plus `.ext` unless it already ends with it. Path separators and reserved characters are replaced. */
export function zipEntryName(name: string, ext: string): string {
    const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '_') || '_'
    if (!ext) return safe
    return safe.toLowerCase().endsWith('.' + ext.toLowerCase()) ? safe : `${safe}.${ext}`
}

/** Asset name and extension for a ZIP entry path (no manifest): the base name without its extension. */
export function nameFromZipEntry(path: string): { name: string; ext: string } | null {
    const base = path.split(/[\\/]/).pop() ?? ''
    if (!base || base.startsWith('.')) return null
    const dot = base.lastIndexOf('.')
    if (dot <= 0) return { name: base, ext: '' }
    return { name: base.slice(0, dot), ext: base.slice(dot + 1).toLowerCase() }
}
