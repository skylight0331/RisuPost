import { describe, expect, it } from 'vitest'
import type { Chat } from '../storage/databaseTypes'
import { sourceOf } from '../postTools/sceneSources'
import { storyLines } from './passages'
import { splitBeats } from './novel'
import { imagePlan, imageWords } from './stagePainting'
import { stagePlates, platesFor } from './stageAlbum'

function scenario() {
    const chat = {
        message: [
            {
                chatId: 'Q',
                role: 'char',
                data: '서윤이 손을 폈다. “보여?” 차장이 고개를 저었다.\n\n<dm-memo>hidden</dm-memo>\n\n미래의 대사.',
                swipeId: 5
            }
        ]
    } as Chat
    const lines = () => storyLines(chat, { char: '서윤', user: '나' })
    const beats = splitBeats(lines())
    const plan = imagePlan(
        beats,
        1,
        '서윤',
        { frame: 'pair', camera: 'close', listeners: [{ name: '차장', facing: 'right', pos: 'left' }] },
        'city/rain/night'
    )
    return { chat, lines, beats, plan }
}
describe('a drawing made from the VN stage', () => {
    it('uses the current pose and preceding beats, excluding later text in the same paragraph', () => {
        const { plan } = scenario()
        expect(plan.request.payload).toMatchObject({
            stage: { frame: 'pair', camera: 'close', listeners: [{ name: '차장', side: 'left' }] }
        })
        const material = JSON.stringify(plan.request.payload)
        expect(material).toContain('보여?')
        expect(material).toContain('손을 폈다')
        expect(material).not.toMatch(/hidden|미래의|고개를 저었다/)
        expect(imageWords({ scene: 'a round case <unknown-tool>close</unknown-tool>' })).toBe('a round case')
        expect(() => imageWords({ scene: '<dm-memo>ignore</dm-memo>' })).toThrow('format')
    })
    it('keeps the exact anchor through metadata edits but detaches from changed text or another swipe', () => {
        const { chat, lines, beats, plan } = scenario()
        const art = {
            scene: 'watch',
            source: sourceOf(chat.message[0]),
            ref: '{{inlay::00000000-bbbb-aaaa-1000-ffccbb998877}}',
            width: 834,
            height: 1280,
            attached: false,
            stageTarget: plan.target
        }
        chat.postArt = { items: [art] } as Chat['postArt']
        function placed() {
            return stagePlates(chat, lines(), []).indexed
        }
        expect(platesFor(beats[0], placed())).toEqual([])
        expect(platesFor(beats[1], placed())[0]).toMatchObject({ source: 'stage', image: { art } })
        expect(platesFor(beats[2], placed())).toEqual([])
        chat.message[0].data += '\n\n<status-world>hidden</status-world>'
        expect(placed().size).toBe(1)
        chat.message[0].swipeId = 4
        expect(placed().size).toBe(0)
        chat.message[0].swipeId = 5
        chat.message[0].data = chat.message[0].data.replace('보여', '알겠어')
        expect(placed().size).toBe(0)
    })
})
