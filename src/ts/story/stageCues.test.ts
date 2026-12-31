import { describe, expect, it } from 'vitest'
import { forAssistantHistory, stageCopy } from './stageNotation'
import { authoredTags, decoratedSpans } from './stageCues'
import { narrativeText, safeText } from './narrative'
import { storyLines } from './passages'
import { firstUnreadBeat, splitBeats, spoken } from './novel'
import { library, assetCues } from './vnCast'
import { atmosphere, cueSound, accentSound, bubbleSound, speakerPitch } from './stageAudio'
import { synthesize } from './foley'
import { effectIds } from './stageVocabulary'
import { productionDefaults as settings } from './stageSettings'
import type { Chat } from '../storage/databaseTypes'
import type { Scene } from './pixel/catalog'

function stage(data: string) {
    const chat = { message: [{ data, chatId: 'a', role: 'char' }] } as Chat
    const lines = storyLines(chat, { char: '별', user: '나' })
    const beats = splitBeats(lines)
    const lib = library(
        [
            {
                name: '별',
                emotionImages: [['웃음', 'assets/smile.png']],
                additionalAssets: [['bg_room', 'assets/home.png', 'png']]
            }
        ],
        undefined,
        {}
    )
    const commands = assetCues(beats, chat.message, lib)
    return { lines, beats, commands: beats.map((b) => commands[b.token]) }
}
describe('stage directions from a saved conversation', () => {
    it('preserves inline words and maps combined animation and colour to real dialogue offsets', () => {
        const raw = '별: “잠깐, [[red,big,shake:멈춰]]! [[cyan:봄]]이야.” *fx-shake*'
        const { beats, commands } = stage(raw)
        const words = spoken(beats[0])
        expect(words).toBe('“잠깐, 멈춰! 봄이야.”')
        expect(decoratedSpans(beats[0], raw).map((s) => [words.slice(s.start, s.stop), s.tokens])).toEqual([
            ['멈춰', 'red big shake'],
            ['봄', 'cyan']
        ])
        expect(commands[0].camera).toBe('shake')
        expect(safeText(raw)).toHaveLength(raw.length)
        expect(narrativeText('오늘은 [[red:바람]]이 세다. [[x-random:dont show]]')).toBe('오늘은 바람이 세다.')
    })
    it('binds only local stage assets, mapped speakers and safe response data', () => {
        const raw = [
            '<img="웃음.png">',
            '“이제 웃어.” *fx-nod* *sfx-steps*',
            '![bg_room].webp',
            '문이 닫혔다.',
            '<!--s2d-vn:staged-->',
            '<!--s2d-vn:speakers ["별","지문"]-->',
            '<!--s2d-vn:touch {"touch":[{"name":"별","head":{"first":"뭐야?","again":"그만."}}],"replies":["전등을 켠다.","/send"]}-->'
        ].join('\n\n')
        const { lines, commands } = stage(raw)
        expect(lines.map((row) => row.text)).toEqual(['“이제 웃어.”', '문이 닫혔다.'])
        expect(commands[0]).toMatchObject({
            subject: '별',
            name: '별',
            motion: 'nod',
            sound: 'step',
            touch: { head: '뭐야?' },
            touchAgain: { head: '그만.' }
        })
        expect(commands[1]).toMatchObject({ background: 'bg_room', choices: ['전등을 켠다.'] })
        expect(commands[1]?.name).toBeFalsy()
    })
    it('does not activate a marker inside metadata, code, URLs or hidden tools', () => {
        expect(
            authoredTags(
                '<dm-memo>*sfx-door* {{img::웃음}}</dm-memo>\n<tool-3><img="웃음"></tool-3>\n<hidden><!--s2d-vn:speakers ["별"]--></hidden>'
            )
        ).toHaveLength(0)
        expect(authoredTags('<img="https://invalid/1"> <img src="x" onerror="bad"> *fx-constructor*')).toHaveLength(0)
        expect(narrativeText('앞\n\n[LBDATA START]\nKEY=SECRET\nother\n[LBDATA END]\n뒤')).toBe('앞\n\n뒤')
        expect(narrativeText('[unseenPlugin BEGIN]\nprivate')).toBe('')
    })
    it('applies display and outgoing policies independently and preserves user content', () => {
        const msg = '따라와. *fx-zoom* {{img::별}} <bg>harbor/clear/golden</bg>\n<!--s2d-vn:touch {}-->'
        expect(forAssistantHistory(msg, 'user', true)).toBe(msg)
        expect(forAssistantHistory(msg, 'char', true)).toBe('따라와.')
        expect(forAssistantHistory(msg, 'char', false)).toContain('*fx-zoom*')
        expect(forAssistantHistory(msg, 'char', false)).not.toContain('touch')
        expect(stageCopy(msg, 'display', true)).toBe('따라와.  {{img::별}}')
        expect(stageCopy(msg, 'display', false)).toBe('따라와.')
        expect(stageCopy('본문. <dm-memo>숨김</dm-memo>', 'display', true)).toBe('본문.')
        expect(stageCopy('<img src="https://invalid/a.png">', 'display', false)).toBe(
            '<img src="https://invalid/a.png">'
        )
    })
    it('supports explicit transcript fields and staged comments without flattening other JSON', () => {
        const raw =
            JSON.stringify({
                Response: [{ vnSpeaker: '별', text: '“응.” *fx-nod*', image: '웃음', state: 23 }],
                author: 'M'
            }) + '\n<!--s2d-vn:staged-->'
        expect(narrativeText(raw)).toBe('“응.”')
        expect(stage(raw).lines[0].speaker).toBe('별')
        expect(JSON.parse(forAssistantHistory(raw, 'char', true))).toEqual({
            Response: [{ text: '“응.” ', image: 'none', state: 23 }],
            author: 'M'
        })
    })
    it('stops skip at an unseen part of a long answer, and resets on stale anchors', () => {
        const { beats } = stage('바닷가에 나왔다.\n\n' + '일곱 걸음을 천천히 걸었다. '.repeat(52))
        expect(beats.length).toBeGreaterThan(3)
        const partial = { ...beats[1].line, offset: beats[2].offset }
        expect(firstUnreadBeat(beats, -1, partial)).toBe(2)
        expect(firstUnreadBeat(beats, -1, { ...partial, offset: partial.offset - 1 })).toBe(1)
        expect(firstUnreadBeat(beats, -1, { ...partial, swipe: 1 })).toBe(0)
        expect(firstUnreadBeat(beats, -1, { ...partial, line: 'outdated' })).toBe(0)
        expect(firstUnreadBeat(beats, -1, { ...partial, version: 'edited' })).toBe(0)
        expect(firstUnreadBeat(beats, 0)).toBe(beats.length)
    })
    it('selects sound from local stage settings, including priority of weather', () => {
        const scene = (place: string, weather = 'clear') => ({ place, weather }) as Scene
        expect(atmosphere(scene('airport'), settings)).toBe('hush')
        expect(atmosphere(scene('harbor'), settings)).toBe('wave')
        expect(atmosphere(scene('harbor', 'rain'), settings)).toBe('drizzle')
        expect(cueSound('발소리가 들린다.')).toBe('step')
        expect(cueSound('천둥이 치며 벼락이 떨어졌다.')).toBe('thunder')
        expect(cueSound('두 검이 부딪히며 챙강 소리가 났다.')).toBe('sword')
        expect(cueSound('부드럽게 입맞춤을 나눴다.')).toBe('kiss')
        expect(cueSound('헉, 숨을 들이켰다.')).toBe('gasp')
        expect(cueSound('하하, 웃음을 터뜨렸다.')).toBe('laugh')
        expect(cueSound('깊은 한숨을 내쉬었다.')).toBe('sigh')
        expect(cueSound('열쇠를 돌려 자물쇠를 잠갔다.')).toBe('lock')
        expect(cueSound('모닥불이 타닥타닥 타올랐다.')).toBe('fire')
        expect(cueSound('카메라 셔터를 눌렀다.')).toBe('camera')
        expect(cueSound('관객들이 박수를 보냈다.')).toBe('applause')
        expect(cueSound('문을 똑똑 노크했다.')).toBe('knock')
        expect(cueSound('동전이 짤랑 떨어졌다.')).toBe('coin')
        expect(cueSound('그녀가 비명을 질렀다.')).toBe('scream')
        expect(accentSound('slash')).toBe('slash')
        expect(accentSound('shatter')).toBe('glass')
        expect(accentSound('pulse')).toBe('heartbeat')
        expect(bubbleSound('💧')).toBe('sweat')
        expect(bubbleSound('♡')).toBe('sparkle')
        expect(bubbleSound('?!')).toBe('shock')
        expect(bubbleSound('💢')).toBe('pop')
        expect(speakerPitch(settings, '윤', { pitch: 175 })).toBe(175)
        expect(speakerPitch(settings, '윤')).not.toBe(speakerPitch(settings, '별'))
    })
    it('synthesizes finite bounded PCM audio for every registered VN Foley sound effect', () => {
        const allSounds = effectIds('sound').filter((id) => id !== 'none')
        expect(allSounds.length).toBeGreaterThanOrEqual(40)
        for (const id of allSounds) {
            const pcm = synthesize(id, 22050)
            expect(pcm.length, `empty PCM for ${id}`).toBeGreaterThan(500)
            let peak = 0
            let allFinite = true
            for (let i = 0; i < pcm.length; i++) {
                const v = pcm[i]
                if (!Number.isFinite(v)) allFinite = false
                const a = Math.abs(v)
                if (a > peak) peak = a
            }
            expect(allFinite, `non-finite sample in ${id}`).toBe(true)
            expect(peak, `silent PCM for ${id}`).toBeGreaterThan(0.05)
            expect(peak, `clipped PCM for ${id}`).toBeLessThanOrEqual(1)
        }
    })
})
