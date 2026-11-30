/**
 * Pure rules for card/file import, kept apart from characterCards.ts (which is
 * tied to app state) so they can be unit-tested.
 */

/** Which importer importFileByName hands a file to, by extension in any case (Card.PNG, X.CHARX). */
export type ImportFileKind = 'character' | 'preset' | 'module'

export function importKindByName(name: string): ImportFileKind | null {
    const lower = name.toLowerCase()
    if (lower.endsWith('.charx') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png')) return 'character'
    if (lower.endsWith('.risupreset') || lower.endsWith('.risup')) return 'preset'
    if (lower.endsWith('risum')) return 'module'
    return null
}

/**
 * The same name with only the extension lowercased ("My Preset.RISUP" ->
 * "My Preset.risup"), for importers that still compare extensions exactly.
 */
export function lowerCaseExtension(name: string): string {
    const dot = name.lastIndexOf('.')
    if (dot < 0) return name
    return name.slice(0, dot) + name.slice(dot).toLowerCase()
}

/**
 * A card's character_version as the string the app stores: missing (undefined
 * or null) is '' like a new character, numbers from older cards become text.
 */
export function cardVersionString(version: unknown): string {
    if (version === undefined || version === null) return ''
    return `${version}`
}
