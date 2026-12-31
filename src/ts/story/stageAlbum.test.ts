import { describe, expect, it } from 'vitest'
import type { Chat } from '../storage/databaseTypes'
import { sourceOf } from '../postTools/sceneSources'
import { artBlocks, coverArt } from './artBlocks'
import { safeText, narrativeText } from './narrative'
import { storyLines } from './passages'
import { splitBeats, type StageOverride } from './novel'
import { stagePlates, sceneAlbum } from './stageAlbum'
import { library, type Performer } from './vnCast'
const ill = (n: string, row = '') =>
    '<div class="s2di-illust" data-s2di-asset="' +
    n +
    '" ' +
    row +
    '><img src="{{raw::' +
    n +
    '}}"/><div>Reload</div></div>'
const maid = (n: string) =>
    '<div class="hover x-risu-am-illustration-projection" data-am-slot-id="slot" data-am-asset=\'' +
    n +
    "'><div>Generate again</div></div>"
const ref = '{{inlay::00112233-bbbb-aaaa-1000-ffccbb998877}}'
const person: Performer = {
    name: '현',
    additionalAssets: [
        ['하늘', 'assets/1', 'png'],
        ['별', 'assets/2', 'webp'],
        ['강', 'assets/3', 'jpg'],
        ['bad', 'https://example.org', 'webp'],
        ['wrong', 'assets/4', 'm4a']
    ]
}
function parse(data: string) {
    const chat = { message: [{ data, chatId: 'alpha', role: 'char' }] } as Chat
    const lines = storyLines(chat, { char: '현', user: '나' }),
        beats = splitBeats(lines)
    const { indexed, reserved } = stagePlates(chat, lines, [person])
    const lib = library([person], undefined, {}, [], reserved)
    const album = (at = beats.length - 1, cues: Record<string, StageOverride> = {}) =>
        sceneAlbum(beats, at, indexed, lib, cues)
    return { chat, lines, beats, indexed, lib, album }
}
describe('visual novel illustration placement', () => {
    it('preserves script offsets and zero-based original source slots across excluded rows', () => {
        const data =
            ill('강', 'data-s2di-para="2"') +
            '\n{"Response":[{"source":"지문","text":"처음."},{"role":"system","text":"PRIVATE"},' +
            maid('하늘') +
            '{"source":"현","text":"다음."}]}'
        const { lines, album, lib } = parse(data)
        expect(narrativeText(data)).toBe('처음.\n다음.')
        expect(safeText(data)).toHaveLength(data.length)
        expect(data.slice(lines[1].start, lines[1].end)).toBe('다음.')
        expect(album(0)).toHaveLength(0)
        expect(album().map((i) => [i.row.line.paragraph, i.source, i.name])).toEqual([
            [2, 'maid', '현'],
            [2, 'illust', '현']
        ])
        expect(lib.entries.map((e) => e.name)).toEqual(['별'])
    })
    it('only allows an image beside a script row, never in a nested state or a filtered row', () => {
        const data =
            ill('별', 'data-s2di-para="1"') +
            '{"state":[' +
            ill('강') +
            '],"Response":[{"source":"지문","text":"봄이다."},{"role":"system","text":"secret"}]}'
        const { album, lines } = parse(data)
        expect(lines[0].text).toBe('봄이다.')
        expect(album()).toEqual([])
    })
    it('supports local inlay and native blocks at the next and final paragraphs, once per image', () => {
        const data =
            '바람이 불었다.\n\n' +
            maid('하늘') +
            '\n\n현: “저기 봐.”\n\n' +
            ref +
            '\n\n섬이 보였다.\n\n' +
            ill('강') +
            maid('하늘')
        const { album, lines, beats } = parse(data)
        expect(lines.map((l) => l.text)).toEqual(['바람이 불었다.', '현: “저기 봐.”', '섬이 보였다.'])
        expect(album(0)).toEqual([])
        expect(album(1)[0]).toMatchObject({ at: 1, caption: '“저기 봐.”', source: 'maid' })
        expect(album().map((row) => [row.key, row.name])).toEqual([
            [ref, ''],
            ['assets/3', ''],
            ['assets/1', '현']
        ])
        expect(album(2, { [beats[2].token]: { art: 'none' } })).toHaveLength(1)
    })
    it('does not activate untrusted, hidden or malformed projections', () => {
        for (const wrapped of [
            '<dm-memo>' + ill('강') + ref + '</dm-memo>',
            '{{#if foo}}' + maid('별') + '{{/if}}',
            '<div hidden>' + ill('하늘') + '</div>',
            '<unrecognized-tool>' + ill('별') + '</unrecognized-tool>',
            '\x60\x60\x60\n' + ill('하늘') + '\n\x60\x60\x60',
            ill('../out'),
            maid('bad'),
            ill('wrong'),
            ill('없음'),
            '<div class="s2di-illust" data-s2di-asset="하늘">hidden'
        ]) {
            const data = '장면.\n\n' + wrapped
            expect(parse(data).album(), data).toHaveLength(0)
            expect(narrativeText(data)).toBe('장면.')
            expect(coverArt(data, artBlocks(data)).length).toBe(data.length)
        }
    })
    it('respects native attachment hashes, excludes future illustrated lines and deduplicates a cover', () => {
        const { chat, lines, lib, beats } = parse('두 사람.\n\n둘이 걸었다.')
        const art = {
            attached: true,
            scene: 'ignored',
            source: sourceOf(chat.message[0]),
            width: 600,
            height: 900,
            ref
        }
        chat.postArt = { items: [art] } as Chat['postArt']
        const plates = () => stagePlates(chat, lines, [person]).indexed
        const list = plates()
        expect(sceneAlbum(beats, 0, list, lib, {})).toHaveLength(0)
        expect(sceneAlbum(beats, 1, list, lib, {})[0]).toMatchObject({ source: 'native', name: '', at: 1 })
        chat.message[0].data = '변경'
        expect(plates().size).toBe(0)
    })
})
