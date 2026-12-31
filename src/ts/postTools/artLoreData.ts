import type { loreBook } from '../storage/databaseTypes'

type Entry = Pick<loreBook, 'id' | 'comment' | 'content'>
export const inactiveMarker = '@@dont_activate'

function maidDocument(row: Entry) {
    return row?.id === 'asset-maid:data' || row?.comment === '__ASSET_MAID_DATA__'
}
function backup(row: Entry) {
    return (
        row?.comment === '__ASSET_MAID_BACKUP__' ||
        (typeof row?.id === 'string' && row.id.startsWith('asset-maid:quarantine:'))
    )
}

/** These are storage rows, even when a card editor has supplied keywords. */
export function reservedArtLore(row: Entry) {
    return maidDocument(row) || backup(row)
}
export function skipArtLore(row: Entry) {
    return reservedArtLore(row) || (typeof row?.content === 'string' && /^\s*@@dont_activate\b/.test(row.content))
}

/** Capture the source by value so a pending review cannot follow a bot switch.
 * Never guess between conflicting live records or try a quarantined copy. */
export function maidSource(lore: Entry[]) {
    if (!Array.isArray(lore)) return
    let doc: string | undefined
    for (const row of lore) {
        if (!maidDocument(row) || backup(row)) continue
        if (doc !== undefined) return 'conflict'
        doc = typeof row.content === 'string' && row.content.startsWith(inactiveMarker) ? row.content : 'invalid'
    }
    return doc
}
