// The existing RisuPost Realm client, isolated so its character browser can
// run without loading chat storage, model runtimes, importers or account code.
export const webHub = 'https://sv.risuai.xyz'
export type HubCard = {
    name: string
    desc: string
    download: string
    id: string
    img: string
    tags: string[]
    viewScreen: 'none' | 'emotion' | 'imggen'
    hasLore: boolean
    hasEmotion: boolean
    hasAsset: boolean
    creator?: string
    creatorName?: string
    hot: number
    license: string
    authorname?: string
    original?: string
    type: string
    hidden?: boolean
}

export type HubQuery = {
    search: string
    page: number
    nsfw: boolean
    sort: string
    signal?: AbortSignal
}

export async function loadRealmPage(base: typeof webHub | '/hub-proxy', version: string, arg: HubQuery) {
    // RisuPost uses a single page and the shared-character scope. Never
    // prefetch additional pages, collect detail files, or retry a denied request.
    if (!Number.isSafeInteger(arg.page) || arg.page < 0 || /&&|==|[\u0000-\u001f]/.test(arg.search)
        || !['', 'recommended', 'trending', 'downloads', 'random'].includes(arg.sort)) throw Error('Invalid Realm query')
    const search = arg.search + ' __shared'
    const web = base === webHub
    const stringArg = `search==${search}&&page==${arg.page}&&nsfw==${arg.nsfw}&&sort==${arg.sort}&&web==${web ? 'web' : 'other'}`
    const response = await fetch(base + '/realm/' + encodeURIComponent(stringArg) + '?cache=30', {
        signal: arg.signal, credentials: web ? 'omit' : 'same-origin',
        referrerPolicy: 'no-referrer',
        ...(web ? {} : { headers: { 'x-risuai-info': version + ';node' } })
    })
    if (!response.ok) throw Error('RisuRealm HTTP ' + response.status)
    const json = await response.json()
    arg.signal?.throwIfAborted()
    const cards: HubCard[] = Array.isArray(json) ? json : json?.cards
    if (!Array.isArray(cards)) throw Error('Unexpected Realm page')
    return {
        cards: cards.filter(card => card && typeof card.id === 'string' && !card.hidden),
        notice: typeof json.additionalHTML === 'string' ? json.additionalHTML : ''
    }
}

export function realmImage(base: typeof webHub | '/hub-proxy', img: string) {
    if (typeof img !== 'string' || !img || /[?#\\]|(?:^|\/)\.{1,2}(?:\/|$)|%2e|%2f|%5c/i.test(img)) return undefined
    return base + '/resource/' + img
}
