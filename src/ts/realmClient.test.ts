import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadRealmPage, realmImage, webHub } from './realmClient'

const baseQuery = { search: '', page: 0, nsfw: false, sort: 'recommended' }
afterEach(() => vi.restoreAllMocks())

describe('shared RisuPost Realm reader', () => {
    it('requests just the selected page and forwards cancellation and native app metadata', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
            cards: [{ id: 'a' }, {id: 'b', hidden: true}, null, { id: 55 }], additionalHTML: 'News'
        }))
        const {signal} = new AbortController()
        const result = await loadRealmPage('/hub-proxy', '1.3', {
            ...baseQuery, search: 'desc:마법', page: 3, sort: 'downloads', signal
        })
        expect(result).toEqual({ cards: [{id:'a'}], notice: 'News' })
        expect(fetch).toHaveBeenCalledOnce()
        const [url, init] = fetch.mock.calls[0]
        expect(decodeURIComponent(String(url))).toBe('/hub-proxy/realm/search==desc:마법 __shared&&page==3&&nsfw==false&&sort==downloads&&web==other?cache=30')
        expect(init).toMatchObject({ credentials:'same-origin', referrerPolicy:'no-referrer', headers:{ 'x-risuai-info':'1.3;node' } })
        expect(init?.signal).toBe(signal)
    })
    it('keeps list order in the web client and omits credentials', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json([{id:'b'}, {id:'a'}]))
        const result = await loadRealmPage(webHub, '1.3', baseQuery)
        expect(result).toEqual({cards: [{id:'b'}, {id:'a'}], notice:''})
        const [url, init] = fetch.mock.calls[0]
        expect(decodeURIComponent(String(url))).toContain('&&sort==recommended&&web==web')
        expect(init).toMatchObject({ credentials:'omit', referrerPolicy:'no-referrer' })
        expect(init?.headers).toBeUndefined()
    })
    it('rejects invalid requests locally and does not retry denied or malformed responses', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, {status:429}))
            .mockResolvedValueOnce(Response.json({cards:'unexpected'}))
        for (const edit of [{page:-1}, {page:1.5}, {search:'x&&other==1'}, {sort:'invalid'}]) {
            await expect(loadRealmPage(webHub, '1.3', {...baseQuery, ...edit})).rejects.toThrow('Invalid Realm query')
        }
        expect(fetch).not.toHaveBeenCalled()
        await expect(loadRealmPage(webHub, '1.3', baseQuery)).rejects.toThrow('HTTP 429')
        await expect(loadRealmPage(webHub, '1.3', baseQuery)).rejects.toThrow('Unexpected Realm page')
        expect(fetch).toHaveBeenCalledTimes(2)
    })
    it('does not return stale data if the response arrived after switching sort', async () => {
        const controller = new AbortController()
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
            controller.abort()
            return Response.json([{id:'late'}])
        })
        await expect(loadRealmPage(webHub, '1.3', { ...baseQuery, signal:controller.signal })).rejects.toMatchObject({ name:'AbortError' })
    })
    it('resolves card covers relative to the current client and rejects invalid paths', () => {
        expect(realmImage('/hub-proxy','cover.png')).toBe('/hub-proxy/resource/cover.png')
        expect(realmImage(webHub,'thumbs/card.webp')).toBe(webHub + '/resource/thumbs/card.webp')
        for (const value of ['', '../external', 'x/../y', 'a%2fb', 'x?name=other', '%2E%2E', 'x#fragment', 'x\\y']) {
            expect(realmImage(webHub, value)).toBeUndefined()
        }
    })
})
