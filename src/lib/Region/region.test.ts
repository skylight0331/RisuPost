import { describe, expect, it } from 'vitest'
import { asQuery, cardUrl, characterId, compose, externalLinks, normalize, paramsFor, parseFields, readRoute, searchUrl, start, toggleWord, validQuery, scopedQuery, searchDraft } from './search'
import { defaultFilter, exportCollection, filterCards, installedIndex, mergeCollection, parseLibrary, record, safeSearchToken, stripHtmlEntities, type Card } from './library'
import { summarizeCard } from './overview'
import { parseHandoff, postLink, postBase } from './handoff'

describe('RisuPost handoff', () => {
    it('opens only the selected search or character without sending it in a server request', () => {
        const base = 'http://localhost:6001/app/'
        const query = asQuery({ q: 'tag:fantasy !공포', sort: 'downloads' })
        const link = new URL(postLink(base, query)!)
        expect(link.search).toBe('')
        expect(parseHandoff(link.hash)).toEqual({ id: null, query })
        const card = new URL(postLink(base, query, 'character-id')!)
        expect(card.hash).not.toContain('fantasy')
        expect(parseHandoff(card.hash)).toEqual({ id: 'character-id', query: null })
    })
    it('rejects credentials, scripts, arbitrary file URLs and invalid IDs', () => {
        for (const base of ['file:///tmp', 'javascript:alert(1)', 'https://x:t@localhost/', 'http://localhost/?token=x']) expect(postBase(base)).toBeNull()
        expect(parseHandoff('#risuregion?character=../../p')).toBeNull()
        expect(parseHandoff('#risuregion?url=https://example.com/card')).toBeNull()
        expect(parseHandoff('#import=other')).toBeNull()
    })
})

describe('Region searches', () => {
    it('edits official search syntax without losing unrelated tokens', () => {
        const raw = '달빛 tag:OC !horror author:kim name:iris desc:한국어 id:123'
        const fields = parseFields(raw)
        expect(fields.tags).toBe('OC')
        expect(fields.text).toBe('달빛 id:123')
        fields.tags += ', fantasy, OC'
        expect(compose(fields)).toBe('달빛 id:123 tag:OC tag:fantasy !horror author:kim name:iris desc:한국어')
        expect(toggleWord(raw, 'tag:OC')).toBe('달빛 !horror author:kim name:iris desc:한국어 id:123')
    })
    it('validates counts and protocol separators before making a request', () => {
        expect(validQuery('x'.repeat(200))).toBe(true)
        expect(validQuery('x'.repeat(201))).toBe(false)
        expect(validQuery('a b c d e f g h i j k')).toBe(false)
        expect(validQuery('test&&sort==')).toBe(false)
        expect(normalize(' hana  hana   !a ')).toBe('hana !a')
    })
    it('round trips Korean text and sorting without restoring removed content tabs', () => {
        const query = asQuery({ q: 'tag:romance !공포 a+b', sort: 'trending' })
        expect(readRoute('?mode=module')).toBeNull()
        expect(readRoute('?mode=preset&q=abc')).toEqual({ q:'abc', sort:'latest' })
        expect(paramsFor(readRoute('?mode=module&q=abc')!)).not.toContain('mode')
        expect(readRoute('?' + paramsFor(query))).toEqual(query)
        expect(new URL(searchUrl(query)).searchParams.get('q')).toBe(query.q)
        expect(asQuery({ q: 'tag:OC' }).sort).toBe('latest')
        expect(asQuery({ sort: 'random' }, true).sort).toBe('random')
        expect(readRoute('?sort=random')?.sort).toBe('latest')
        expect(readRoute('?mode=nothing&sort=bad')).toEqual(start)
        expect(readRoute('?tab=saved')).toBeNull()
        expect(readRoute('?q=' + 'a'.repeat(201))).toBeNull()
    })
    it('offers title, description and creator search without relying on tags', () => {
        expect(scopedQuery('desc', '도시 마법 !로맨스')).toBe('desc:도시 desc:마법 !로맨스')
        expect(scopedQuery('author', 'tester')).toBe('author:tester')
        expect(scopedQuery('name', 'name:A B')).toBe('name:A name:B')
        expect(scopedQuery('desc', cardUrl('x'))).toBe(cardUrl('x'))
        expect(searchDraft('desc:겨울 desc:밤')).toEqual({scope:'desc', text:'겨울 밤'})
        expect(searchDraft('desc:겨울 !day').scope).toBe('text')
    })
    it('only accepts IDs or official character paths', () => {
        expect(characterId(cardUrl('A-b_c') + '?param=1')).toBe('A-b_c')
        expect(characterId('realm.risuai.net/character/abc/')).toBe('abc')
        expect(characterId('raw-id')).toBe('raw-id')
        for (const v of ['a b', '../', 'https://evil.com/character/a', 'https://realm.risuai.net/character/a%2Fb',
            'https://realm.risuai.net/help', 'data:text/html,abc', 'https://x@realm.risuai.net/character/a']) expect(characterId(v)).toBeNull()
    })
    it('only surfaces distinct external web addresses from creator notes', () => {
        expect(externalLinks('javascript:alert(1) [mod](https://example.com/x#one) https://example.com/x#one ' +
            cardUrl('id') + ' https://u:p@example.com/private')).toEqual([{ href: 'https://example.com/x#one', host: 'example.com' }])
    })
})

describe('RisuRegion on-device data', () => {
    it('bounds history, removes duplicates and stores no character payload', () => {
        const card = { id: 'x', name: 'Test', desc: 'private', img: 'image' }
        let recent = record([], card)
        for (let i = 0; i < 110; i++) recent = record(recent, { id: String(i), name: 'other' })
        recent = record(record(recent, card), card)
        expect(recent).toHaveLength(100)
        expect(recent[0]).toEqual({ id: 'x', name: 'Test' })
        expect(recent[1].id).toBe('109')
        expect(parseLibrary('{"bookmarks":[null,{"id":"../x"}],"saved":[{},null],"layout":"anything"}')).toEqual(parseLibrary('{}'))
    })
    it('transfers user collections without history or clobbering local notes', () => {
        const local = parseLibrary('{}')
        local.bookmarks.push({ id: 'abc', name: 'one', note: 'keep this', folder: 'F' })
        const other = parseLibrary('{"bookmarks":[{"id":"abc","note":"discard"},{"id":"def","name":"two","desc":"hidden"}],"muted":"secret"}')
        other.saved.push(start, start)
        other.searches.push({ ...start, q: 'private' })
        const raw = exportCollection(other)
        expect(raw).not.toMatch(/secret|private|hidden/)
        const result = mergeCollection(local, raw)
        expect(result.bookmarks).toHaveLength(2)
        expect(result.bookmarks[0].note).toBe('keep this')
        expect(result.saved).toHaveLength(1)
        expect(mergeCollection(result, raw)).toEqual(result)
        expect(() => mergeCollection(local, '{}')).toThrow()
    })
    it('matches both old and new provenance without matching trash, groups or names', () => {
        const index = installedIndex([{ realmId: 'x' }, { extentions: { risuRealmImportId: 'y' } },
            { realmId: 'x', trashTime: 22 }, { type: 'group', realmId: 'abc' }, {}])
        expect([...index]).toEqual([['x', 0], ['y', 1]])
    })
    it('applies intersected client filters to the current page only', () => {
        const card: Card = { id: 'a', name: 'A', tags: ['OC'], desc: '한국어 https://example.com', img: '',
            download: '5', hasAsset: true, hasLore: true, hasEmotion: false }
        const cards = [card, { ...card, id: 'b', hasAsset: false }, { ...card, id: 'c', desc: 'English' }]
        const f = { ...defaultFilter(), assets: true, ko: true }
        expect(filterCards(cards, f, new Set(), new Set(), new Map(), '')).toEqual([card])
        expect(filterCards(cards, { ...f, unseen: true }, new Set(), new Set(['a']), new Map(), '')).toEqual([])
        expect(filterCards(cards, defaultFilter(), new Set(), new Set(), new Map(), 'foo, oc')).toEqual([])
        expect(filterCards(cards, { ...defaultFilter(), uninstalled: true }, new Set(['b']), new Set(), new Map([['a', 0]]), '')).toEqual([cards[2]])
    })
    it('enforces exactTag matching (male excludes female) and strictSafe NSFW filtering', () => {
        const maleCard: Card = { id: 'm1', name: 'Knight', tags: ['male', 'fantasy'], desc: 'A brave knight', img: '', download: '10', hasAsset: false, hasLore: false, hasEmotion: false }
        const femaleCard: Card = { id: 'f1', name: 'Mage', tags: ['female', 'fantasy'], desc: 'A mage', img: '', download: '20', hasAsset: false, hasLore: false, hasEmotion: false }
        const unflaggedNsfw: Card = { id: 'n1', name: 'Secret R-18', tags: ['male', 'nsfw'], desc: 'explicit', img: '', download: '5', hasAsset: false, hasLore: false, hasEmotion: false }
        const list = [maleCard, femaleCard, unflaggedNsfw]

        // exactTag ON + strictSafe ON + nsfw OFF -> only maleCard
        expect(filterCards(list, defaultFilter(), new Set(), new Set(), new Map(), '', 'tag:male', false)).toEqual([maleCard])
        // exactTag OFF + strictSafe ON + nsfw OFF -> both maleCard and femaleCard
        expect(filterCards(list, { ...defaultFilter(), exactTag: false }, new Set(), new Set(), new Map(), '', 'tag:male', false)).toEqual([maleCard, femaleCard])
        // strictSafe OFF + nsfw OFF -> includes unflaggedNsfw when tag matches
        expect(filterCards(list, { ...defaultFilter(), strictSafe: false }, new Set(), new Set(), new Map(), '', 'tag:male', false)).toEqual([maleCard, unflaggedNsfw])
        // nsfw ON -> strictSafe does not hide unflaggedNsfw
        expect(filterCards(list, defaultFilter(), new Set(), new Set(), new Map(), '', 'tag:male', true)).toEqual([maleCard, unflaggedNsfw])
    })
    it('decodes HTML entities and formats safe search tokens', () => {
        expect(stripHtmlEntities('A &amp; B &lt;3 &quot;hi&quot; &#39;ok&#x27;')).toBe('A & B <3 "hi" \'ok\'')
        expect(safeSearchToken('tag:', 'slice of life')).toBe('tag:slice_of_life')
        expect(safeSearchToken('tag:', 'fantasy')).toBe('tag:fantasy')
        expect(safeSearchToken('author:', 'kim')).toBe('author:kim')
    })
    it('summarizes asset breakdown by type and exposes non-icon asset names', () => {
        const summary = summarizeCard({
            spec: 'chara_card_v3',
            data: {
                name: 'Aria',
                description: 'Desc',
                creator_notes: 'Notes',
                tags: ['OC'],
                assets: [
                    { type: 'icon', uri: 'embeded://icon.png', name: 'main', ext: 'png' },
                    { type: 'emotion', uri: 'embeded://smile.webp', name: 'smile', ext: 'webp' },
                    { type: 'x-risu-asset', uri: 'embeded://bgm.mp3', name: 'theme', ext: 'mp3' },
                    { type: 'x-risu-asset', uri: 'embeded://intro.mp4', name: 'intro', ext: 'mp4' },
                ],
            },
        })
        expect(summary.assets).toBe(3)
        expect(summary.assetBreakdown).toEqual({ image: 1, audio: 1, video: 1, other: 0 })
        expect(summary.assetNames).toEqual(['smile', 'theme', 'intro'])
    })
})
