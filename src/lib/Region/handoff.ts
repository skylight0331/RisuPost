import { paramsFor, readRoute, validId, type Query } from './search'

export const postKey = 'risuregion.post'
export const defaultPost = 'https://skylight0331.github.io/RisuPost/app/'

// No tokens, credentials, filenames or arbitrary import URLs are accepted.
export function postBase(value: string) {
    try {
        const url = new URL(value.trim())
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null
        return url.href
    } catch { return null }
}
export function postLink(base: string, query: Query, id?: string) {
    const target = postBase(base)
    if (!target || (id && !validId(id))) return null
    return target + '#risuregion?' + (id ? 'character=' + id : paramsFor(query) || 'explore=1')
}
export function parseHandoff(hash: string): { id: string | null, query: Query | null, collection?: string } | null {
    const prefix = '#risuregion?'
    if (!hash.startsWith(prefix)) return null
    const params = hash.slice(prefix.length)
    const search = new URLSearchParams(params)
    const id = search.get('character')
    if (id !== null) return validId(id) ? { id, query: null } : null
    const collection = search.get('collection')
    if (collection !== null) return /^[a-z0-9_-]{3,40}$/i.test(collection) ? { id: null, query: null, collection } : null
    const query = readRoute(params)
    return query ? { query, id: null } : null
}
