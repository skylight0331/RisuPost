import { describe, it, expect } from 'vitest'
import type { Chat } from '../storage/databaseTypes'
import { storyLines } from './passages'
import { splitBeats, spoken, beatIndex } from './novel'
import { library, assetCues, type Performer } from './vnCast'
import { sceneAlbum, stagePlates, platesFor } from './stageAlbum'
import { sceneCues } from './scenery'
import { prepareDirection, directionGroups, decodeDirection } from './director'
import { productionDefaults } from './stageSettings'

const owner: Performer = {
    name: '하늘',
    image: 'assets/user.png',
    additionalAssets: [['밤바다', 'assets/sea.png', 'png']]
}
const read = (data: string, role = 'char') => {
    const chat = { message: [{ data, role, chatId: 't' }] } as Chat
    const lines = storyLines(chat, { char: owner.name, user: '나' })
    const beats = splitBeats(lines)
    const plates = stagePlates(chat, lines, [owner])
    const lib = library([owner], undefined, {}, [], plates.reserved)
    return { beats, lib, lines, plates: plates.indexed, cues: assetCues(beats, chat.message, lib) }
}
describe('cut dialogue inside a paragraph at visible quote boundaries', () => {
    it('directs each voice separately without inventing a narration label or changing read offsets', () => {
        const raw =
            '파도 소리가 컸다. 하늘: “들려? 저쪽이야.” 나는 귀를 기울였다. 윤: 「잠깐!」 “저기, 봐.” 잠깐의 침묵.'
        const { beats, lib } = read(raw)
        expect(beats.map((b) => spoken(b).trim())).toEqual([
            '파도 소리가 컸다.',
            '“들려? 저쪽이야.”',
            '나는 귀를 기울였다.',
            '「잠깐!」',
            '“저기, 봐.”',
            '잠깐의 침묵.'
        ])
        expect(beats.map((b) => b.actor)).toEqual(['', '하늘', '', '윤', '', ''])
        expect(beats.map((b) => b.narration)).toEqual([true, false, true, false, false, true])
        expect(beats.map((b) => b.text).join('')).toBe(raw)
        for (const [i, b] of beats.entries()) expect(beatIndex(beats, 0, b.offset)).toBe(i)
        const plan = prepareDirection(directionGroups(beats, 1)[0], { config: productionDefaults, lib, ko: true })
        const out = decodeDirection(
            { scenes: beats.map((_, i) => ({ id: i + 1, speaker: '하늘', camera: 'far' })) },
            plan
        )
        expect(beats.map((b) => out.cues[b.token].name)).toEqual(['', '하늘', '', '윤', '하늘', ''])
    })
    it('keeps quotes within a title, attribution, author-supplied speaker or nested speech intact', () => {
        for (const raw of [
            '《아침》과 「바다」를 읽었다.',
            '“갈게”라고 그가 답했다.',
            '나는 “이것”과 “저것”을 비교했다.',
            '“나한테 「지금?」이라고 물었어.”',
            '“끝나지 않은 글',
            '[문자] 윤: “나야.” “집이야.”',
            '{"Response":[{"source":"하늘","text":"“안녕하세요.” “누구세요?”"}]}'
        ]) {
            expect(read(raw).beats, raw).toHaveLength(1)
        }
        expect(read('“네.” 나도 웃었다.', 'user').beats).toHaveLength(1)
    })
    it('handles inline stage directions after masks and delayed CGs without disclosing them through earlier beats', () => {
        const raw =
            '<i>빗소리가 멎었다.</i> “조용하네.” *fx-nod* “저기 봐!” <div class="s2di-illust" data-s2di-asset="밤바다"><br/></div> 달이 떴다.'
        const { beats, cues, plates, lib } = read(raw)
        expect(beats.map((b) => spoken(b).trim())).toEqual([
            '빗소리가 멎었다.',
            '“조용하네.”',
            '“저기 봐!”',
            '달이 떴다.'
        ])
        expect(beats.map((b) => cues[b.token]?.motion)).toEqual([undefined, undefined, 'nod', undefined])
        expect(sceneAlbum(beats, 2, plates, lib, cues)).toEqual([])
        expect(platesFor(beats[2], plates)).toEqual([])
        expect(sceneAlbum(beats, 3, plates, lib, cues)[0]?.at).toBe(3)
    })
    it('changes the background after the quotation instead of at the head of the paragraph', () => {
        const raw = '<bg>station/rain/golden</bg> “왔네.” <bg>train/clear/dusk</bg> 문이 닫혔다.'
        const { beats } = read(raw)
        expect(sceneCues(beats, [{ data: raw }]).map((c) => c.tag?.place)).toEqual(['station', 'train'])
    })
    it('honours quoted English, nested punctuation, a following line and an unchanged Unicode offset', () => {
        const text = 'She said, “Hey, 🏷️.” The train left. “Wait!”'
        const { beats } = read(text)
        expect(beats.map((b) => b.narration)).toEqual([true, false, true, false])
        expect(beats.map((b) => b.text).join('')).toEqual(text)
    })
    it('splits Korean prose-before-quote clauses with straight double quotes while keeping non-dialogue quotes intact', () => {
        const raw = '유하가 미소 지으며, "어서 와." 루시안이 나지막이 "알겠습니다."'
        const { beats } = read(raw)
        expect(beats.map((b) => spoken(b).trim())).toEqual([
            '유하가 미소 지으며,',
            '"어서 와."',
            '루시안이 나지막이',
            '"알겠습니다."'
        ])
        expect(beats.map((b) => b.narration)).toEqual([true, false, true, false])
        expect(beats.map((b) => b.text).join('')).toBe(raw)
        // Non-sentence quoted noun after a particle stays intact
        expect(read('나는 "자유" 에 대해 생각했다.').beats).toHaveLength(1)
    })
})
