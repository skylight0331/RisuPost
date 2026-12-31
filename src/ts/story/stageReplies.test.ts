import { describe, expect, it } from 'vitest'
import { decodeResponses, editResponses, reactionPlan, reactionsFor } from './stageReplies'
import type { StageOverride } from './novel'
import type { Costume } from './vnCast'

const demo: StageOverride = {
    name: '제나',
    camera: 'near',
    touch: { face: '응?', hands: '잡아.' },
    touchAgain: { hands: '놓지 마.' }
}
const asset: Costume = { set: 'face', key: '11', owner: '리나', asset: 'assets/image.png', mood: 'glad', name: '기쁨' }
describe('local retakes for an actor on stage', () => {
    it('keeps the subject and a silent listener separate even at the same contact point', () => {
        const first = editResponses(demo, '리나', { hands: { first: '하나.', again: '둘.' } }, ['hands'])
        const cue = editResponses(first, '제나', { face: { first: '왜?' } }, ['face'])
        expect(reactionsFor(cue, '리나', false)).toEqual({ hands: { first: '하나.', again: '둘.' } })
        expect(reactionsFor(cue, '제나', true)).toMatchObject({ face: { first: '왜?' }, hands: { again: '놓지 마.' } })
        expect(cue.camera).toBe('near')
        expect(editResponses(editResponses(cue, '제나', {}, ['face']), '리나', {}, ['hands'])).toEqual(demo)
        expect(demo.responses).toBeUndefined()
    })
    it('accepts only the chosen part, visible text and the named actor’s faces', () => {
        const plan = reactionPlan(
            '리나',
            ['hands'],
            ['very old', 'hi', 'now', 'yes', '<dm-memo>secret</dm-memo>', '여기 봐.'],
            [
                { ...asset, owner: '제나', key: '18' },
                asset,
                { ...asset, set: 'art' },
                { ...asset, name: 'file:///private.png' }
            ]
        )
        expect(JSON.stringify(plan.request.payload)).not.toMatch(/very old|secret|assets|file:|private|제나/)
        expect(plan.images).toEqual([asset])
        const result = decodeResponses(
            {
                replies: [
                    { zone: 'head', first: '틀림' },
                    { zone: 'hands', first: '조심. <dm-memo>secret</dm-memo>', face: 1 },
                    { zone: 'hands', first: '틀림', face: 19 }
                ],
                scenes: [{ name: '화자' }]
            },
            plan
        )
        expect(result).toEqual({ hands: { first: '조심.', again: '', face: '11' } })
        expect(
            decodeResponses({ replies: [{ zone: 'hands', first: '가까이 와.', face: 2 }] }, plan).hands.face
        ).toBeUndefined()
        expect(() => decodeResponses({ replies: [{ zone: '__proto__', first: 'no' }] }, plan)).toThrow('format')
    })
    it('retains other zones when only a subset was generated and supports deliberately blank reactions', () => {
        const next = editResponses(demo, '제나', { hands: {} }, ['hands'])
        expect(reactionsFor(next, '제나', true).face.first).toBe('응?')
        expect(reactionsFor(next, '제나', true).hands.first).toBe('')
        const restored = editResponses(next, '제나', {}, ['hands'])
        expect(reactionsFor(restored, '제나', true).hands.first).toBe('잡아.')
    })
})
