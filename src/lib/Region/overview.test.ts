import { describe, expect, it, vi } from 'vitest'
import { loadOverview, summarizeCard } from './overview'

const minimal = { spec: 'chara_card_v3', data: {
    name: 'Iris', creator: 'Kelly', creator_notes: 'See https://example.org/pack',
    first_mes: 'hidden text', description: 'hidden prompt', alternate_greetings: ['hidden greeting'],
    assets: [{type:'icon'}, { type:'emotion', uri: 'secret' }],
    character_book: { entries: [{ prompt: 'hidden' }] }, tags: ['fantasy', null]
} }
describe('On-demand comparison', () => {
    it('keeps counts, notes and tags but never returns prompts or files', () => {
        const summary = summarizeCard(minimal)
        expect(summary).toMatchObject({ name: 'Iris', assets: 1, greetings: 2, lore: 1, tags: ['fantasy'] })
        expect(JSON.stringify(summary)).not.toMatch(/hidden|secret/)
        expect(summary.links[0].host).toBe('example.org')
        expect(() => summarizeCard({})).toThrow()
        expect(summarizeCard({ name: 'Legacy V1', creator_notes: 'hello', first_mes: 'hi' })).toMatchObject({ name: 'Legacy V1', greetings: 1 })
    })
    it('fast-fails on oversized Content-Length before streaming', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(new Response('', { status: 200, headers: { 'content-length': String(12 * 1024 * 1024) } }))
            .mockResolvedValueOnce(new Response('', { status: 404 }))
        try {
            await expect(loadOverview('huge', new AbortController().signal)).rejects.toThrow('size')
        } finally { fetch.mockRestore() }
    })
    it('uses only the selected ID, documented endpoint and no account credentials', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(minimal))
            .mockResolvedValueOnce(new Response('', {status:403}))
        try {
            const signal = new AbortController().signal
            expect((await loadOverview('selected', signal)).name).toBe('Iris')
            expect(fetch).toHaveBeenCalledWith('https://realm.risuai.net/api/v1/download/json-v3/selected?cors=true',
                expect.objectContaining({ credentials: 'omit', cache: 'no-store', signal }))
            await expect(loadOverview('blocked', signal)).rejects.toThrow('403')
            await expect(loadOverview('../other', signal)).rejects.toThrow('id')
            expect(fetch).toHaveBeenCalledTimes(2)
        } finally { fetch.mockRestore() }
    })
})

describe('character asset labels', () => {
    const analyze = (names: string[], tags: string[] = []) => summarizeCard({
        spec: 'chara_card_v3', data: {
            name: 'Haru', tags, description: '## Introduction\n## Personality',
            assets: names.map(name => ({type:'image', name})),
            character_book: {entries:[{name:'NPC A'},{name:'NPC B'}]}
        }
    }).analysis
    it('keeps full names, outfit phrases and emotions intact', () => {
        const result = analyze(['Ahn Do-hyun_school uniform_acting coy.png',
            'Ahn Do-hyun_school uniform_crying with eyes closed', '김 민지/여름 교복/활짝 웃음', '김 민지/여름 교복/슬픔'])
        expect(result.detectedNames).toEqual(['Ahn Do-hyun','김 민지'])
        expect(result.detectedOutfits).toEqual(['school uniform','여름 교복'])
        expect(result.detectedEmotions).toEqual(['acting coy','crying with eyes closed','활짝 웃음','슬픔'])
        expect(result).toMatchObject({botType:'multi',characterCount:2,outfitsPerChar:1,emotionsPerChar:2})
    })
    it('separates names and clothing in space-only labels', () => {
        const result = analyze(['Park Ji Woo school uniform happy','Kim Min-ji evening dress sad'])
        expect(result.detectedNames).toEqual(['Park Ji Woo','Kim Min-ji'])
        expect(result.detectedOutfits).toEqual(['school uniform','evening dress'])
    })
    it('treats anonymous outfits and locations as a single bot even with noisy metadata', () => {
        const result = analyze(['backalley_am','beach_pm','living room_am','bikini_acting coy','school uniform_happy','casual_sad','smiling'], ['multi'])
        expect(result).toMatchObject({botType:'single',characterCount:1,detectedNames:[]})
    })
})
