import { describe, it, expect } from 'vitest'
import type { Chat } from '../storage/databaseTypes'
import { storyLines } from './passages'
import { splitBeats } from './novel'
import { statusHistory, panelNames, panelHints } from './stageStatus'
import { narrativeText } from './narrative'

function source(raw: string[], tags: string[] = []) {
    const chat = { message: raw.map((data, i) => ({ role: 'char', chatId: 'id' + i, data })) } as Chat
    const lines = storyLines(chat, { char: '은', user: '나' })
    const beats = splitBeats(lines)
    return { lines, beats, read: statusHistory(chat, beats, tags) }
}
describe('read-only status snapshots', () => {
    it('isolates HUD fields and only updates after the final line of the answer', () => {
        const data = [
            '빛이 났다.\n\n<status>HP: 82 / 100 | 소지품: 열쇠</status>',
            '문을 열었다.\n\n안개가 흩어졌다.\n\n<status>HP: 64/100\n소지품: 은화\n<dm-memo>private</dm-memo></status>'
        ]
        const { lines, read } = source(data)
        expect(lines.map((p) => p.text)).toEqual(['빛이 났다.', '문을 열었다.', '안개가 흩어졌다.'])
        expect(read(1)[0].fields[0]).toMatchObject({ label: 'HP', value: '82 / 100', ratio: 0.82 })
        expect(read(2)[0].fields).toMatchObject([
            { label: 'HP', difference: -18, ratio: 0.64 },
            { label: '소지품', value: '은화', before: '열쇠' }
        ])
        expect(read(1)[0].fields[0].before).toBeUndefined()
        expect(read(-1)).toEqual([])
    })
    it('supports local JSON, labeled details, HTML tables, and extra names extracted from display rules', () => {
        const data =
            '등대에 도착했다.\n\n<details><summary>항해 상태</summary><table><tr><td>시각</td><td>19시</td></tr></table></details>' +
            '\n[stats]{"공기":{"current":18,"max":60},"상자":["나침반","일기장"],"internal":"secret","notes":{"text":"skip"}}[/stats]' +
            '\n<reef-log>남은 거리: 2km</reef-log>'
        const hint = panelHints([
            {
                name: '모듈',
                rules: [
                    {
                        type: 'editdisplay',
                        in: '<reef-log>(.+)<\\/reef-log>',
                        out: '<script>bad</script>',
                        comment: '항해 기록'
                    }
                ]
            }
        ])
        expect(hint).toEqual([{ tag: 'reef-log', name: '항해 기록', from: '모듈' }])
        expect(narrativeText(data)).toBe('등대에 도착했다.')
        expect(source([data]).read(0)).toHaveLength(2)
        const rows = source([data], ['reef-log']).read(0)
        expect(rows.map((x) => x.fields.map((f) => [f.label, f.value]))).toEqual([
            [['남은 거리', '2km']],
            [
                ['공기', '18 / 60'],
                ['상자', '나침반 · 일기장']
            ],
            [['시각', '19시']]
        ])
    })
    it('rewinds independent tracks with repeated updates in a single reply', () => {
        const { read } = source([
            '입구에 섰다.\n<status>HP: 30</status>\n<inventory>열쇠: 1</inventory>',
            '전투가 끝났다.\n<status>HP: 18</status>\n<status>HP: 21</status>',
            '상자를 열었다.\n<inventory>열쇠: 0</inventory>'
        ])
        expect(read(2).map((x) => x.fields[0].difference)).toEqual([-1, -9])
        expect(read(0).map((x) => x.fields[0].value)).toEqual(['1', '30'])
        expect(read(1).map((x) => x.fields[0].value)).toEqual(['21', '1'])
        expect(read(2).map((x) => x.prior)).toEqual([0, 0])
    })
    it('never promotes metadata, private wrappers, comments, malformed tags, or embedded status prompts', () => {
        const tag = '<status>HP: 10</status>'
        for (const frame of [
            '<hidden>' + tag + '</hidden>',
            '<!--' + tag + '-->',
            '<dm-memo>' + tag + '</dm-memo>',
            '{{#if foo}}' + tag + '{{/if}}',
            '\x60\x60\x60\n' + tag + '\n\x60\x60\x60',
            '<script>' + tag + '</script>',
            '<details><summary>독백</summary>' + tag + '</details>',
            '<status hidden>HP: 10</status>',
            '<status><script>hack()</script></status>',
            '<status>HP: 30'
        ]) {
            expect(source(['바람이 불었다.\n' + frame]).read(0), frame).toEqual([])
        }
        expect(
            panelNames([
                'dm-memo',
                'private',
                'thought',
                'thoughts',
                'analysis',
                'script',
                'tool_call',
                'story',
                '서술',
                'think',
                'meta-prompt',
                'div',
                '태그*',
                'raid-ui',
                'Raid-UI'
            ])
        ).toEqual(['raid-ui'])
    })
})
