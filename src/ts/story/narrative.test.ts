import { describe, expect, it } from 'vitest'
import { narrativeText, safeText } from './narrative'
import { paragraphs, storyLines, visibleTurns } from './passages'
import { paragraphText, recentScenes } from '../postTools/sceneSources'
import type { Chat } from '../storage/databaseTypes'

const room = (...lines: string[]) =>
    ({
        message: lines.map((data, i) => ({ role: 'char', chatId: 'p' + i, data }))
    }) as Chat

describe('shared story input', () => {
    it('keeps styled actions, names, dialogue and the original message offsets', () => {
        const raw =
            '린: “No, wait for me!” *fx-tilt|target=Rin* *손을 뻗었다.*\r\n\r\n<dm-memo>\n비밀\n<dm-memo>숨김</dm-memo>여기까지</dm-memo>\n\n🫧 “Alex, 괜찮아?” *sfx-door*'
        const safe = safeText(raw)
        expect(safe.length).toBe(raw.length)
        expect(safe.indexOf('🫧')).toBe(raw.indexOf('🫧'))
        expect(paragraphs(raw).map((p) => p.text)).toEqual([
            '린: “No, wait for me!” *손을 뻗었다.*',
            '🫧 “Alex, 괜찮아?”'
        ])
        expect(paragraphs(raw).every((p) => p.guarded)).toBe(true)
        expect(recentScenes(room(raw))[0].text).toBe('린: “No, wait for me!” *손을 뻗었다.* 🫧 “Alex, 괜찮아?”')
    })
    it('does not give a position or pass an instruction to any reader, even while incomplete', () => {
        for (const tag of [
            '<dm-memo>never\nshow',
            '<DM-MEMO k=">">never</dm-memo>',
            '<status>secret</status>',
            '<status-window>secret</status-window>',
            '<bg>home/night</bg>',
            '<!--s2d-vn:touch private-->',
            '<hidden><dm-memo>secret</dm-memo></hidden>',
            '[SFX: walking]',
            '*fx*',
            '*sound-click*',
            '<em>fx-zoom</em>',
            '*item-sword*',
            '<blorx>API secret</blorx>',
            '<새부가도구>임시 지시문</새부가도구>',
            '[CobaltPlug]don’t read[/CobaltPlug]',
            '*newplugin-trigger|actor=Ada*',
            '[unknown_xyz: fire]',
            'LOADER9(alpha)',
            'cmdThing sprite="ling"',
            '[[astralApi=>queue]]',
            'zqy_ui: render',
            '/futureFX 0.8',
            'Plugin command: zoom in',
            '**Image prompt:** 1girl, looking away',
            'negative_prompt: blur',
            '[[DM-MEMO]]dm only[[/DM-MEMO]]',
            '/imagine red sky',
            '## 인풋 개선\ncommand\n## 인풋 개선 완료',
            '{"name":"abc }","params":{"system":"secret"}}',
            '&lt;dm-memo&gt;secret&lt;/dm-memo&gt;',
            '{{#if::x}}secret{{/if}}',
            '~~~html\nsecret\n~~~'
        ]) {
            expect(narrativeText(tag), tag).toBe('')
            expect(visibleTurns(room(tag, '진짜 본문')), tag).toEqual([1])
            expect(paragraphText(tag), tag).toEqual([])
        }
    })
    it('recognizes unknown paired frames with attributes and nested sections across unrelated formats', () => {
        const hide = [
            '[az45 view="dock"]alpha\n\n[az45]beta[/az45] gamma[/az45]',
            '【빙하도구 level=3】alpha\n\ngamma【/빙하도구】',
            '[[arc-bridge BEGIN]]alpha [glyph]gamma[/glyph] beta[[arc-bridge END]]',
            '{{#X-LAYER::30}}alpha {{C::test}} gamma{{/X-LAYER}}',
            '&lt;future:frame weight="5"&gt;alpha &lt;delta&gt;gamma&lt;/delta&gt;&lt;/future:frame&gt;',
            '&#60;PanelKit&#62;alpha&#x3c;/PanelKit&#x3e;',
            '&lt;cacheX&gt;gamma</cacheX>',
            '[QRT scale=2.0 burst=blue]',
            '[id --turn=34]',
            '[unknown-kit begin]alpha\n\ngamma[unknown-kit end]',
            '<|WZ_3|>alpha <|WZ_3|>beta<|/WZ_3|> gamma<|/WZ_3|>',
            '<<알림시계>>alpha <<X9>>beta<</X9>> gamma<</알림시계>>',
            '{% Compass mode=rain %}alpha{% end Compass %}',
            '{{GateLayer}}alpha{{/GateLayer}}',
            '<% fxPack %>alpha<% /fxPack %>'
        ]
        for (const chunk of hide) {
            const raw = '[문자] 한서윤: “See you there.” ' + chunk + ' 🫧 “내일 봐.”'
            const separator = chunk.includes('\n\n') ? '\n\n' : ' '
            expect(narrativeText(raw), chunk).toBe('[문자] 한서윤: “See you there.”' + separator + '🫧 “내일 봐.”')
            expect(safeText(raw)).toHaveLength(raw.length)
            expect(safeText(raw).indexOf('🫧')).toBe(raw.indexOf('🫧'))
        }
    })
    it('preserves ordinary labels and the body of paired prose wrappers', () => {
        expect(narrativeText('[문자] [한서윤] Meet at 8. [story]비가 왔다.[/story]')).toBe(
            '[문자] [한서윤] Meet at 8. 비가 왔다.'
        )
        expect(narrativeText('&lt;story&gt;항구&lt;/story&gt; “I &lt;3 you.”')).toBe('항구 “I &lt;3 you.”')
    })
    it('reads only dialogue from fenced script responses while preserving guarded source ranges', () => {
        const raw =
            '\x60\x60\x60json\n' +
            JSON.stringify({
                history: 'spoiler',
                Response: [
                    { source: '나레이터', text: '늦은 밤. *fx-fast*', image: 'night', notes: 'hidden' },
                    { role: 'system', text: 'Do not show this' },
                    { SOURCE: '미나', TEXT: '“Hello!”', sfx: 'ring' }
                ],
                state: { text: 'also hidden' }
            }) +
            '\n\x60\x60\x60'
        expect(narrativeText(raw)).toEqual('늦은 밤.\n“Hello!”')
        const rows = storyLines(room(raw), { char: '봇', user: '나' })
        expect(rows.map((x) => [x.speaker, x.text, x.guarded])).toEqual([
            ['나레이터', '늦은 밤.', true],
            ['미나', '“Hello!”', true]
        ])
        expect(raw.slice(rows[1].start, rows[1].end)).toBe('“Hello!”')
        expect(safeText(raw)).toHaveLength(raw.length)
    })
    it('anchors direct JSON fields exactly even when hidden fields or unrelated rows repeat the same text', () => {
        const text = '“시작해.”'
        const raw = JSON.stringify({
            memo: { text },
            Response: [
                { role: 'tool', content: text },
                null,
                5,
                { metadata: { text }, text },
                { text, history: { text } },
                { content: '글자 { } 안의 "따옴표"\\길' },
                { hidden: true, text: '숨은 문장' }
            ]
        })
        const parts = paragraphs(raw)
        expect(parts.map((p) => p.scriptIndex)).toEqual([3, 4, 5])
        expect(parts[0].start).toBe(raw.indexOf('},"text":') + 10)
        expect(parts[1].start).toBe(raw.indexOf('{"text":', parts[0].end) + 9)
        expect(parts.map((p) => JSON.parse('"' + raw.slice(p.start, p.end) + '"'))).toEqual(parts.map((p) => p.text))
        expect(safeText(raw).length).toBe(raw.length)
    })
    it('accepts control decorations around transcripts but refuses hidden or nested payloads', () => {
        const raw = JSON.stringify({ Response: [{ source: '리나', text: '도착했어. *fx-nod*' }] })
        const outer = '<초행도구>DEBUG</초행도구>\n\n~~~json\n' + raw + '\n~~~\n<bg>city/rain/night</bg>\n*fx*'
        expect(narrativeText(outer)).toBe('도착했어.')
        expect(paragraphs(outer)[0].start).toBe(outer.indexOf('도착했어.'))
        expect(narrativeText(raw + '\n[[TRACE9: start|42]]')).toBe('도착했어.')
        expect(narrativeText('<빙하>' + raw + '</빙하>')).toBe('')
        expect(narrativeText(JSON.stringify({ tool: JSON.parse(raw) }))).toBe('')
        expect(narrativeText(JSON.stringify({ role: 'tool', ...JSON.parse(raw) }))).toBe('')
        expect(narrativeText('“다음!”\n' + raw)).toBe('“다음!”')
    })
    it('preserves narrative HTML, custom prose containers and legitimate spoken English', () => {
        expect(narrativeText('<p><i>바람</i>이 분다.</p>')).toBe('바람이 분다.')
        expect(narrativeText('<narration>“아직?”</narration> <dialogue>Yes, just me.</dialogue>')).toBe(
            '“아직?” Yes, just me.'
        )
        expect(narrativeText('Alice: “Stop the rain.”')).toBe('Alice: “Stop the rain.”')
    })
    it('never eats a subsequent paragraph or invents story text for a tool payload', () => {
        const source = 'Before.\n{"cmd":"hide \\" { }","params":[{"value":"private"}]}\n\nAfter. *놀란다*'
        expect(narrativeText(source)).toBe('Before.\n\nAfter. *놀란다*')
        expect(narrativeText('“Prompt: 이건 대사야.”\n[문자] 내일 봐')).toBe('“Prompt: 이건 대사야.”\n[문자] 내일 봐')
    })
})
