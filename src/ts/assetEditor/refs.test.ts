import { describe, expect, it } from 'vitest'
import { ASSET_REF_KEYWORDS, countAssetRefs, hasAssetRefs, replaceAssetRefs } from './refs'

const m = (pairs: Record<string, string>) => new Map(Object.entries(pairs))

describe('replaceAssetRefs — CBS', () => {
    it('rewrites every asset keyword', () => {
        for (const kw of ASSET_REF_KEYWORDS) {
            const r = replaceAssetRefs(`a {{${kw}::smile}} b`, m({ smile: 'grin' }))
            expect(r.text).toBe(`a {{${kw}::grin}} b`)
            expect(r.count).toBe(1)
        }
    })

    it('leaves emotion, source and unknown keywords alone', () => {
        const text = '{{emotion::smile}} {{source::char}} {{inlay::smile}} {{getvar::smile}} {{smile}}'
        expect(replaceAssetRefs(text, m({ smile: 'grin', char: 'x' }))).toEqual({ text, count: 0 })
    })

    it('does not touch names that only share a prefix (smile vs smile_big)', () => {
        const text = '{{image::smile}} {{image::smile_big}} {{img::Smile_Big}} {{raw::bigsmile}} {{img::smile }}'
        const r = replaceAssetRefs(text, m({ smile: 'grin' }))
        expect(r.text).toBe('{{image::grin}} {{image::smile_big}} {{img::Smile_Big}} {{raw::bigsmile}} {{img::smile }}')
        expect(r.count).toBe(1)
    })

    it('renaming the longer name keeps the shorter one', () => {
        const r = replaceAssetRefs('{{image::smile}}{{image::smile_big}}', m({ smile_big: 'laugh' }))
        expect(r.text).toBe('{{image::smile}}{{image::laugh}}')
    })

    it('matches names case-insensitively and writes the new name as given', () => {
        const r = replaceAssetRefs('{{image::SMILE}} {{image::Smile}}', m({ smile: 'Grin' }))
        expect(r.text).toBe('{{image::Grin}} {{image::Grin}}')
        expect(r.count).toBe(2)
    })

    it('keywords are case-sensitive like the renderer', () => {
        const text = '{{IMAGE::smile}} {{Img::smile}}'
        expect(replaceAssetRefs(text, m({ smile: 'grin' })).count).toBe(0)
    })

    it('handles Korean, spaces, special characters and extensions in names', () => {
        const r = replaceAssetRefs(
            '{{image::웃음 1}} {{image::a+b (c)}} {{image::smile.png}} {{image::smile}} {{bgm::비 오는 날.mp3}}',
            m({ '웃음 1': '미소_01', 'a+b (c)': '[x]$1', 'smile.png': 'grin.png', '비 오는 날.mp3': '맑음' }),
        )
        expect(r.text).toBe('{{image::미소_01}} {{image::[x]$1}} {{image::grin.png}} {{image::smile}} {{bgm::맑음}}')
        expect(r.count).toBe(4)
    })

    it('applies swaps in one pass', () => {
        const r = replaceAssetRefs('{{image::a}} {{image::b}}', m({ a: 'b', b: 'a' }))
        expect(r.text).toBe('{{image::b}} {{image::a}}')
    })

    it('name runs to the first }} and spans lines like the renderer', () => {
        expect(replaceAssetRefs('{{image::smile}}}}', m({ smile: 'grin' })).text).toBe('{{image::grin}}}}')
        expect(replaceAssetRefs('{{image::two\nlines}}', m({ 'two\nlines': 'one' })).text).toBe('{{image::one}}')
    })

    it('does not follow names built at render time', () => {
        const text = '{{image::smile_{{getvar::n}}}}'
        expect(replaceAssetRefs(text, m({ smile_: 'x', smile: 'x' })).count).toBe(0)
    })

    it('rewrites asset_prompt and assetprompt (keyword any case)', () => {
        const r = replaceAssetRefs('{{asset_prompt::smile}} {{ASSETPROMPT::Smile}} {{asset_prompt::smile_big}}', m({ smile: 'grin' }))
        expect(r.text).toBe('{{asset_prompt::grin}} {{ASSETPROMPT::grin}} {{asset_prompt::smile_big}}')
        expect(r.count).toBe(2)
    })

    it('returns the same text and zero for an empty map or text', () => {
        expect(replaceAssetRefs('{{image::a}}', new Map())).toEqual({ text: '{{image::a}}', count: 0 })
        expect(replaceAssetRefs('', m({ a: 'b' }))).toEqual({ text: '', count: 0 })
    })
})

describe('replaceAssetRefs — <img src>', () => {
    it('rewrites double, single and unquoted src', () => {
        const r = replaceAssetRefs('<img src="smile"> <img class="x" src=\'smile\'/> <img src=smile>', m({ smile: 'grin' }))
        expect(r.text).toBe('<img src="grin"> <img class="x" src=\'grin\'/> <img src=grin>')
        expect(r.count).toBe(3)
    })

    it('quotes an unquoted value that now needs it', () => {
        expect(replaceAssetRefs('<img src=smile>', m({ smile: 'big grin' })).text).toBe('<img src="big grin">')
    })

    it('ignores data-src, srcset, other tags, URLs and prefix-only names', () => {
        const text = '<img data-src="smile" srcset="smile"> <source src="smile"> <img src="https://x/smile"> <img src="/smile"> <img src="smile_big">'
        expect(replaceAssetRefs(text, m({ smile: 'grin' })).count).toBe(0)
    })

    it('rewrites the stem of name.ext unless an asset has that exact name', () => {
        expect(replaceAssetRefs('<img src="smile.png">', m({ smile: 'grin' })).text).toBe('<img src="grin.png">')
        const ctx = { allNames: new Set(['smile', 'smile.png']) }
        expect(replaceAssetRefs('<img src="smile.png">', m({ smile: 'grin' }), ctx).count).toBe(0)
        expect(replaceAssetRefs('<img src="Smile.PNG">', m({ 'smile.png': 'x.png' }), ctx).text).toBe('<img src="x.png">')
    })

    it('is case-insensitive on the tag and the name', () => {
        expect(replaceAssetRefs('<IMG SRC="SMILE">', m({ smile: 'grin' })).text).toBe('<IMG SRC="grin">')
    })
})

describe('countAssetRefs', () => {
    it('counts per lowercased name across syntaxes', () => {
        const text = '{{image::Smile}} {{raw::smile}} <img src="smile"> {{asset_prompt::smile}} {{image::smile_big}} {{emotion::smile}}'
        const counts = countAssetRefs(text, new Set(['smile', 'smile_big', 'none']))
        expect(counts.get('smile')).toBe(4)
        expect(counts.get('smile_big')).toBe(1)
        expect(counts.has('none')).toBe(false)
    })

    it('accumulates into a given map', () => {
        const into = new Map([['a', 2]])
        countAssetRefs('{{img::a}}', new Set(['a']), {}, into)
        expect(into.get('a')).toBe(3)
    })

    it('hasAssetRefs', () => {
        expect(hasAssetRefs('plain smile text', new Set(['smile']))).toBe(false)
        expect(hasAssetRefs('x {{video::smile}}', new Set(['smile']))).toBe(true)
    })
})
