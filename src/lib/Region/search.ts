export const realm = 'https://realm.risuai.net'
export const sorts = ['recommended', 'latest', 'trending', 'downloads', 'random', 'user_recommended'] as const
export type Sort = typeof sorts[number]
export type Query = { q: string, sort: Sort }
export const start: Query = { q: '', sort: 'recommended' }

export function words(q: string) {
    return q.trim().split(/\s+/u).filter(Boolean)
}
export function validQuery(q: string) {
    // RisuPost's legacy hub uses these separators internally.
    return q.length <= 200 && words(q).length <= 10 && !/&&|==|[\u0000-\u001f]/.test(q)
}
export function normalize(q: string) {
    return [...new Set(words(q))].join(' ')
}
export function asQuery(input: Partial<Query>, native = false): Query {
    const q = typeof input?.q === 'string' ? normalize(input.q) : ''
    // The upstream recommendations feed ignores search terms altogether.
    let sort = sorts.find(s => s === input?.sort) ?? 'recommended'
    if ((sort === 'recommended' && q) || (sort === 'random' && (!native || q))) sort = 'latest'
    return { q, sort }
}
export function paramsFor(query: Query) {
    const params = new URLSearchParams()
    if (query.q) params.set('q', query.q)
    if (query.sort !== 'recommended') params.set('sort', query.sort === 'latest' ? '' : query.sort)
    return params.toString()
}
export function readRoute(search: string) {
    const p = new URLSearchParams(search)
    if (!['q', 'sort', 'explore'].some(k => p.has(k))) return null
    const query = asQuery({ q: p.get('q') ?? '',
        sort: (p.has('sort') ? p.get('sort') || 'latest' : 'recommended') as Sort })
    return validQuery(query.q) ? query : null
}
export function searchUrl(query: Query) {
    const params = paramsFor(asQuery(query))
    return realm + '/' + (params ? '?' + params : '')
}
export type Fields = { text: string, tags: string, exclude: string, excludeTags: string, author: string, name: string, desc: string }
export const prefixes = { tags: 'tag:', excludeTags: '!tag:', exclude: '!', author: 'author:', name: 'name:', desc: 'desc:' }
export type Field = keyof typeof prefixes
export const fieldKeys = Object.keys(prefixes) as Field[]
export const scopes = ['text', 'name', 'desc', 'author'] as const
export type Scope = typeof scopes[number]
export function scopedQuery(scope: Scope, text: string) {
    const q = normalize(text)
    if (scope === 'text' || isCardInput(q) || /^https?:\/\//i.test(q)) return q
    return words(q).map(word => fieldKeys.some(k => word.startsWith(prefixes[k])) ? word : prefixes[scope] + word).join(' ')
}
export function searchDraft(q: string): { scope: Scope, text: string } {
    const terms = words(q)
    for (const scope of scopes) {
        if (scope === 'text') continue
        const prefix = prefixes[scope]
        if (terms.length && terms.every(t => t.startsWith(prefix) && t.length > prefix.length)) {
            return { scope, text: terms.map(t => t.slice(prefix.length)).join(' ') }
        }
    }
    return { scope: 'text', text: q }
}
export function parseFields(q: string): Fields {
    const fields = { text: '', tags: '', exclude: '', excludeTags: '', author: '', name: '', desc: '' }
    for (const token of words(q)) {
        const key = fieldKeys.find(k => token.startsWith(prefixes[k]) && token.length > prefixes[k].length)
        const target = key ?? 'text'
        fields[target] = (fields[target] + ' ' + (key ? token.slice(prefixes[key].length) : token)).trim()
    }
    return fields
}
export function compose(fields: Fields) {
    return normalize([fields.text, ...fieldKeys.flatMap(k =>
        words(fields[k].replaceAll(',', ' ')).map(term => prefixes[k] + term))].join(' '))
}
export function toggleWord(q: string, term: string) {
    const tokens = words(q)
    return tokens.includes(term) ? tokens.filter(t => t !== term).join(' ') : normalize(q + ' ' + term)
}
export const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9_-]{1,128}$/i.test(id)
export const isCardInput = (q: string) => /^(?:https?:\/\/)?realm\.risuai\.net\//i.test(q)
    || /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(q)
export function characterId(input: string) {
    const raw = input.trim()
    if (!raw.includes('/')) return validId(raw) ? raw : null
    try {
        const url = new URL(raw.startsWith('realm.risuai.net/') ? 'https://' + raw : raw)
        if (url.origin !== realm || url.username || url.password) return null
        const id = url.pathname.match(/^\/character\/([^/]+)\/?$/)?.[1]
        return validId(id) ? id : null
    } catch {
        return null
    }
}
export const cardUrl = (id: string) => realm + '/character/' + encodeURIComponent(id)
export const downloadUrl = (id: string, format: 'png-v3' | 'json-v3' | 'charx-v3' | 'dynamic') =>
    realm + '/api/v1/download/' + format + '/' + encodeURIComponent(id)

export function externalLinks(desc: string) {
    const links = new Map<string, string>()
    for (const [match] of desc.matchAll(/https?:\/\/[^\s<>"'［］【】]+/gi)) {
        try {
            const url = new URL(match.replace(/[.,;:!?)\]}*]+$/, ''))
            if (url.username || url.password || url.origin === realm) continue
            links.set(url.href, url.hostname)
            if (links.size === 8) break
        } catch { /* malformed text in a creator comment */ }
    }
    return Array.from(links, ([href, host]) => ({ href, host }))
}
