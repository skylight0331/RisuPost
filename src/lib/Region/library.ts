import { asQuery, validId, validQuery, type Query } from './search'

export const storageKey = 'risuregion.v1'
export type Reference = { id: string, name: string }
export type Bookmark = Reference & { folder: string, note: string, coverId?: string, localCover?: string }
export type Library = {
    bookmarks: Bookmark[]
    recent: Reference[]
    hidden: Reference[]
    searches: Query[]
    saved: Query[]
    muted: string
    layout: 'grid' | 'small' | 'list'
    remember: boolean
}
const text = (value: unknown, length: number) => typeof value === 'string' ? value.slice(0, length) : ''
const array = (v: unknown) => Array.isArray(v) ? v : []
const reference = (r: Reference) => ({ id: r.id, name: text(r.name, 140) || r.id })
function refs(list: unknown) {
    const seen = new Set<string>()
    return array(list).filter(r => {
        if (!validId(r?.id) || seen.has(r.id)) return false
        seen.add(r.id)
        return true
    })
}
const MAX_BOOKMARKS = 2000
const MAX_HIDDEN = 2000
const MAX_SAVED = 200

export function parseLibrary(raw: string, native = false): Library {
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid library')
    const searches = (list: unknown) => array(list)
        .filter(q => typeof q?.q === 'string' && validQuery(q.q)).map(q => asQuery(q, native))
    return {
        bookmarks: refs(data.bookmarks).slice(0, MAX_BOOKMARKS).map(r => ({ ...reference(r), ...(typeof r.localCover === 'string' && /^[a-f0-9-]{36}$/.test(r.localCover) ? {localCover:r.localCover} : {}), ...(typeof r.coverId === 'string' && /^[\w.-]{1,255}$/.test(r.coverId) ? {coverId:r.coverId} : {}), folder: text(r.folder, 50), note: text(r.note, 1000) })),
        recent: refs(data.recent).slice(0, 100).map(reference),
        hidden: refs(data.hidden).slice(0, MAX_HIDDEN).map(reference),
        searches: searches(data.searches).slice(0, 20),
        saved: searches(data.saved).slice(0, MAX_SAVED),
        muted: text(data.muted, 500),
        layout: data.layout === 'small' || data.layout === 'list' ? data.layout : 'grid',
        remember: data.remember !== false,
    }
}
export const sameQuery = (a: Query, b: Query) => a.q === b.q && a.sort === b.sort

// Move hand-picked links and saved searches between devices without sharing
// browsing history, downloaded characters, muted words or app credentials.
export function exportCollection(library: Library, folderFilter?: string) {
    const bookmarks = folderFilter
        ? library.bookmarks.filter(b => b.folder === folderFilter)
        : library.bookmarks
    const saved = folderFilter ? [] : library.saved
    return JSON.stringify({
        format: storageKey,
        ...(folderFilter ? { collection: folderFilter } : {}),
        bookmarks: bookmarks.map(({ id, name, folder, note, coverId }) => ({
            id,
            name,
            folder,
            note,
            ...(coverId ? { coverId } : {}),
        })),
        saved,
    }, null, 2)
}

export function folderCounts(library: Library): { folder: string, count: number }[] {
    const counts = new Map<string, number>()
    for (const b of library.bookmarks) {
        if (!b.folder) continue
        counts.set(b.folder, (counts.get(b.folder) ?? 0) + 1)
    }
    return [...counts.entries()]
        .map(([folder, count]) => ({ folder, count }))
        .sort((a, b) => b.count - a.count || a.folder.localeCompare(b.folder))
}
export function mergeCollection(library: Library, raw: string, native = false) {
    const data = JSON.parse(raw)
    if (data?.format !== storageKey || !Array.isArray(data.bookmarks) || !Array.isArray(data.saved)) throw Error('Invalid file')
    const incoming = parseLibrary(raw, native)
    for (const mark of incoming.bookmarks) delete mark.localCover
    const known = new Set(library.bookmarks.map(item => item.id))
    const keys = new Set(library.saved.map(item => JSON.stringify(item)))
    const additions = incoming.bookmarks.filter(b => !known.has(b.id))
    const saved = incoming.saved.filter(q => {
        const key = JSON.stringify(q)
        if (keys.has(key)) return false
        keys.add(key)
        return true
    })
    return {
        ...library,
        bookmarks: [...library.bookmarks, ...additions].slice(0, MAX_BOOKMARKS),
        saved: [...library.saved, ...saved].slice(0, MAX_SAVED),
    }
}
export function record(list: Reference[], item: Reference) {
    return [reference(item), ...list.filter(r => r.id !== item.id)].slice(0, 100)
}

export type Card = Reference & {
    desc: string
    tags: string[]
    creator?: string
    authorname?: string
    creatorName?: string
    download: string
    hasLore: boolean
    hasEmotion: boolean
    hasAsset: boolean
    img: string
}
export type PageFilter = {
    unseen: boolean, uninstalled: boolean, assets: boolean, lore: boolean, ko: boolean, links: boolean,
    exactTag?: boolean, strictSafe?: boolean
}
const NSFW_PATTERNS = /(?:^|[\s,._#([{-])(?:nsfw|r-?18|18\+|성인|후방주의|야함|erotic|hentai|smut|explicit|nsfl|lewd|porn)(?:$|[\s,._)\]}!-])/i

export function stripHtmlEntities(html: string): string {
    return html
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&#x27;|&apos;/gi, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/\s+/g, ' ')
        .trim()
}

export function safeSearchToken(prefix: 'tag:' | 'author:', raw: string): string {
    const cleaned = raw.trim().replace(/\s+/g, '_').replace(/&&|==/g, '')
    return cleaned ? prefix + cleaned : ''
}

export function extractPositiveTags(queryStr: string): string[] {
    if (!queryStr) return []
    const out: string[] = []
    for (const token of queryStr.trim().split(/\s+/)) {
        if (/^tag:/i.test(token)) {
            const val = token.slice(4).trim().toLowerCase()
            if (val) out.push(val)
        }
    }
    return out
}

export function normalizePage(cards: Card[]) {
    const ids = new Set<string>()
    return cards.filter(card => {
        if (!validId(card?.id) || ids.has(card.id)) return false
        ids.add(card.id)
        return true
    }).map(card => ({
        ...card,
        name: typeof card.name === 'string' ? card.name : card.id,
        desc: typeof card.desc === 'string' ? card.desc : '',
        tags: Array.isArray(card.tags) ? card.tags.filter(tag => typeof tag === 'string') : []
    }))
}
export function defaultFilter(): PageFilter {
    return { unseen: false, uninstalled: false, assets: false, lore: false, ko: false, links: false, exactTag: true, strictSafe: true }
}
export function filterCards<T extends Card>(cards: T[], filter: PageFilter, hidden: Set<string>,
        recent: Set<string>, installed: ReadonlyMap<string, number>, muted: string,
        queryStr = '', nsfw = false) {
    const terms = muted.toLowerCase().split(',').map(s => s.trim()).filter(Boolean)
    const exactTags = filter.exactTag ? extractPositiveTags(queryStr) : []
    return cards.filter(c => {
        if (hidden.has(c.id) || (filter.unseen && recent.has(c.id)) || (filter.uninstalled && installed.has(c.id))
            || (filter.assets && !c.hasAsset) || (filter.lore && !c.hasLore)
            || (filter.ko && !/[가-힣]/.test(c.desc)) || (filter.links && !/https?:\/\//i.test(c.desc))) return false
        if (exactTags.length) {
            const cardTags = new Set((c.tags || []).map(t => t.trim().toLowerCase()))
            const cardTagsUnderscored = new Set((c.tags || []).map(t => t.trim().toLowerCase().replace(/\s+/g, '_')))
            if (!exactTags.every(wanted => cardTags.has(wanted) || cardTagsUnderscored.has(wanted))) return false
        }
        if (!nsfw && filter.strictSafe) {
            const tagMatch = (c.tags || []).some(t => NSFW_PATTERNS.test(t))
            if (tagMatch || NSFW_PATTERNS.test(c.name) || NSFW_PATTERNS.test(c.desc)) return false
        }
        if (!terms.length) return true
        const haystack = [c.name, c.authorname, c.creatorName, c.desc, ...(c.tags || [])].join(' ').toLowerCase()
        return !terms.some(term => haystack.includes(term))
    })
}

export function installedIndex(characters: readonly {
    realmId?: string, extentions?: Record<string, unknown>, trashTime?: number, type?: string
}[]) {
    const index = new Map<string, number>()
    characters.forEach((char, i) => {
        if (!char || char.trashTime || char.type === 'group') return
        const id = char.realmId || char.extentions?.risuRealmImportId
        if (validId(id)) index.set(id, i)
    })
    return index
}
