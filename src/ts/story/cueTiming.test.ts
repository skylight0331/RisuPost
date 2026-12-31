import { describe, expect, it } from 'vitest'
import { synthesize } from './foley'
import { actingFrames } from './stageActing'
import { effectIds } from './stageVocabulary'
import { applyEvent, lastCue, performanceTimes } from './cueTiming'
import { assetCues, castAt, library } from './vnCast'
import { readCommand } from './stageCommands'
import { storyLines } from './passages'
import { splitBeats, spoken, type StageOverride } from './novel'
import { productionDefaults } from './stageSettings'
import type { Chat } from '../storage/databaseTypes'

function project(data: string) {
    const chat = { message: [{ chatId: 'a', data, role: 'char' }] } as Chat
    const lib = library(
        [
            { name: '윤', image: 'assets/hero.png' },
            {
                name: '해진',
                image: 'assets/other.png',
                emotionImages: [
                    ['조용', 'assets/silent.png'],
                    ['미소', 'assets/happy.png']
                ]
            }
        ],
        undefined,
        {}
    )
    const beats = splitBeats(storyLines(chat, { char: '윤', user: '나' }))
    const mapped = assetCues(beats, chat.message, lib)
    return { beats, lib, cue: mapped[beats[0].token] ?? {}, words: spoken(beats[0]) }
}
describe('word-synced stage cues', () => {
    it('reads safe cues in author notation including separate sprite, camera, foley, transition and text instructions', () => {
        const { cue, words } = project(
            '윤: “그런데 [[gold:열쇠]]가 *fx-react|target=해진|image=미소|fx=flinch* 없어졌어. *sfx-glass* *fx-rack-focus* *fx-trans-iris* *fx-wave-text* 알지?”'
        )
        expect(words).toBe('“그런데 열쇠가 없어졌어. 알지?”')
        const first = words.indexOf(' 없어'),
            second = words.indexOf(' 알지')
        expect(cue.events.map((e) => e.at)).toEqual([first, second, second, second, second])
        expect(applyEvent(cue, '윤', first - 1).listeners).toBeUndefined()
        expect(applyEvent(cue, '윤', first).listeners[0]).toMatchObject({
            name: '해진',
            motion: 'flinch',
            face: expect.any(String)
        })
        expect(applyEvent(cue, '윤', first).camera).toBeUndefined()
        expect(applyEvent(cue, '윤', second)).toMatchObject({
            camera: 'rack',
            sound: 'glass',
            transition: 'iris',
            delivery: 'wave'
        })
        expect(cue.listeners).toBeUndefined()
        expect(lastCue(cue, second, 'motion', '해진', '윤')).toBe(first)
        expect(lastCue(cue, second, 'motion', '윤', '윤')).toBe(-1)
    })
    it('keeps old tail-only clusters at beat start but fires extended ones at the end', () => {
        expect(project('윤: “여기!” *fx-zoom* *fx-emote-idea* *sfx-ding*').cue).toMatchObject({
            camera: 'near',
            sound: 'ding',
            bubble: '💡'
        })
        const { words, cue } = project('윤: “여기!” *fx-react|target=해진|fx=hop*')
        expect(cue.events).toEqual([{ at: words.length, target: '해진', motion: 'jump' }])
    })
    it('isolates escaped transcript rows, skips tool rows, and brings in another actor by name', () => {
        const data = JSON.stringify({
            Response: [
                { role: 'tool', text: '*sfx-door* 도구' },
                {
                    vnSpeaker: '윤',
                    text: '"유리 조심! *fx-two-shot|with=해진* 여긴 위험해."',
                    vnFx: ['proud', 'fg-rain']
                },
                { vnSpeaker: '해진', text: '대답은 없었다. *fx-glitch*' }
            ]
        })
        const { words, cue } = project(data)
        expect(cue).toMatchObject({ motion: 'proud', foreground: 'rain' })
        expect(cue.sound).toBeUndefined()
        expect(cue.events[0].at).toBe(words.indexOf(' 여긴'))
        expect(applyEvent(cue, '윤', Infinity)).toMatchObject({ frame: 'pair', listeners: [{ name: '해진' }] })
    })
    it('never leaves an exited listener on stage, repeats their motion or accepts another person’s image', () => {
        const { cue, lib, beats } = project('윤: “먼저 *fx-dash|target=해진* 가.”\n\n윤: “안녕.”')
        const rows = castAt(
            [
                { beat: beats[1], cue: {} },
                { beat: beats[0], cue }
            ],
            lib,
            { ...productionDefaults, cast: 3, retain: true }
        )
        expect(rows.map((row) => row.name)).toEqual(['윤'])
        for (const args of [
            'target=윤|image=미소',
            'target=무명|fx=nod',
            'target=해진|image=https://example.invalid/happy',
            'target=해진|fx=constructor'
        ]) {
            expect(project('윤: “먼저 *fx-react|' + args + '* 가.”').cue.events).toBeUndefined()
        }
        expect(readCommand('fx', '__proto__')).toBeUndefined()
        expect(readCommand('sfx', 'constructor')).toBeUndefined()
    })
    it('avoids replaying previous listener actions and preserves their expression', () => {
        const { cue, lib, beats } = project('윤: “저기 *fx-react|target=해진|image=미소|fx=nod* 봐.”\n\n윤: “안녕.”')
        const rows = castAt(
            [
                { beat: beats[1], cue: {} },
                { beat: beats[0], cue }
            ],
            lib,
            { ...productionDefaults, cast: 3, retain: true }
        )
        expect(rows.find((r) => r.name === '해진')).toMatchObject({ face: { name: '미소' }, motion: undefined })
    })
    it('repeats identical actions on distinct words independently of unrelated effects', () => {
        const cue: StageOverride = {
            events: [
                { at: 2, motion: 'jump' },
                { at: 4, motion: 'jump' },
                { at: 6, sound: 'ding' }
            ]
        }
        expect([1, 2, 3, 4, 5, 6].map((at) => lastCue(cue, at, 'motion', '윤', '윤'))).toEqual([-1, 2, 2, 4, 4, 4])
    })
})

describe('local stage performance', () => {
    it('keeps sequential cues independent of instant text and coalesces changes at the same word', () => {
        expect(performanceTimes(12, [{ at: 0 }, { at: 2 }, { at: 4 }, { at: 4 }, { at: 16 }])).toEqual([
            { at: 2, ms: 266 },
            { at: 4, ms: 372 }
        ])
        expect(performanceTimes(400, [{ at: 400 }])[0].ms).toBeLessThan(3400)
    })
    it('synthesizes a short distinct envelope for each local sound without clipping', () => {
        const shapes = new Set<string>()
        for (const id of effectIds('sound')) {
            const data = synthesize(id, 24000)
            if (id === 'none') {
                expect(data.length).toBe(0)
                continue
            }
            let peak = 0
            for (const value of data) peak = Math.max(peak, Math.abs(value))
            expect(data.length).toBeGreaterThan(320)
            expect(data.length).toBeLessThan(48000)
            expect(peak).toBeGreaterThan(0.015)
            expect(peak).toBeLessThan(1)
            expect(Math.abs(data.at(-1))).toBeLessThan(0.001)
            shapes.add([data.length, peak].join('/'))
        }
        expect(shapes.size).toBe(effectIds('sound').length - 1)
    })
    it('handles the complete set of local poses and mirrors the direction of movement', () => {
        for (const motion of effectIds('motion')) {
            const a = actingFrames({ motion, side: -1, power: 1 })
            if (!['silhouette', 'none'].includes(motion)) expect(a.frames.length).toBeGreaterThanOrEqual(2)
            expect(JSON.stringify(a)).not.toContain('NaN')
        }
        expect(actingFrames({ motion: 'stepIn', side: 1, power: 1 }).frames.at(-1).transform).toContain('-2%')
    })
})
