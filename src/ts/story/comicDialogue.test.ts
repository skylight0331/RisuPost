import { describe, expect, it } from 'vitest'
import { dialogueLines } from './comicSpeech'
import { stageDialogue, identifyVoices, voices, voiceLimit } from './comicDialogue'
import { adaptEpisode, scriptGroups, type Beat } from './adaptation'
import { cutSources, composeEpisode } from './edition'
import { boardPrompt } from './comicRetake'
import { directorBudget, maxSourceChars } from './directorBudget'
import { normalizeLook } from '../postTools/illustrations'
import { sourceIndex } from './evidence'
import { compareScript, putBack } from './lettering'
import { storyLines } from './passages'
import type { Chat } from '../storage/databaseTypes'
const read = (data: string) =>
    storyLines({ message: [{ data, chatId: 'a', role: 'char' }] } as Chat, { char: '유리', user: '상현' })
const story = '문이 열렸다. 윤: “열쇠야!” 하린: “열쇠야!” 사람이 사라졌다. 윤: “문을 잠가.”'
describe('comic dialogue provenance', () => {
    it('keeps the speaker and real offset for every quote in a mixed paragraph', () => {
        const [line] = read(story)
        const result = dialogueLines(line)
        expect(result.map((v) => v.who)).toEqual(['윤', '하린', '윤'])
        expect(result.map((v) => v.pos)).toEqual([
            story.indexOf('열쇠야!'),
            story.lastIndexOf('열쇠야!'),
            story.indexOf('문을 잠가.')
        ])
        expect(dialogueLines(read('서윤은 “바다”라는 책을 읽고 있었다.')[0])).toHaveLength(0)
        expect(dialogueLines(read('윤: “하린이 「찾아」라고 말했어.”')[0])[0].text).toBe('하린이 「찾아」라고 말했어.')
    })
    it('accepts unquoted transcript dialogue but never a narration or tool row', () => {
        const lines = read(
            JSON.stringify({
                Response: [
                    { type: 'narration', text: '그는 말을 멈췄다.' },
                    { source: '윤', text: '기다리지 마.' },
                    { type: 'tool', text: '숨김' },
                    { text: '사람들이 돌아갔다.' },
                    { source: '지문', text: '“희망”이라고 적힌 책.' }
                ]
            })
        )
        expect(lines.flatMap(dialogueLines).map((v) => v.text)).toEqual(['기다리지 마.'])
    })
    it('retains every speech id across large source batches, in order and with no more than two per frame', () => {
        const data = Array.from(
            { length: 94 },
            (_, i) => (i % 2 ? '하린' : '윤') + ': “' + (i + 1) + '번째 쪽지를 받았어. 지금 읽어 볼게!”'
        ).join(' ')
        const list = scriptGroups(read(data))
        expect(
            list
                .flat()
                .map((p) => p.text)
                .join('')
        ).toBe(data)
        const items = list.flatMap(voices)
        expect(items).toHaveLength(94)
        expect(items.map((v) => v.index)).toEqual(Array.from({ length: 94 }, (_, i) => i))
        expect(list.every((g) => voices(g).length <= voiceLimit)).toBe(true)
        for (const g of list) {
            const original: Beat[] = [{ action: 'turn', sources: [1], quotes: [2, 1], purpose: 'move' }]
            const all = stageDialogue(original, voices(g), true)
            expect(all.every((b) => b.quotes.length <= 2)).toBe(true)
            expect(all.flatMap((b) => b.quotes)).toEqual(voices(g).map((_, i) => i + 1))
            expect(original[0].quotes).toEqual([2, 1])
        }
    })
    it('fills an unlabelled quote only from the supplied cast or source, never a fabricated actor', () => {
        const story = read('윤: “서랍이 비었어.” “틀림없어?” “그러게.”')
        const rows = identifyVoices(
            {
                delivery: [
                    { id: 1, speaker: '잘못' },
                    { id: 2, speaker: '하린', kind: 'thought' },
                    { id: 3, speaker: '없는 사람' }
                ]
            },
            scriptGroups(story)[0],
            ['하린']
        )
        expect(rows.map((v) => v.who)).toEqual(['윤', '하린', ''])
        expect(rows[1].kind).toBe('thought')
    })
    it('feeds tone and space, not raw speech, to page and drawing passes and restores omitted lines with their original speaker', async () => {
        const lines = read(story)
        const make = () => composeEpisode('편지', 'manga', lines, normalizeLook(), [], 1, 6, 'auto')
        const options = { shot: 'auto', tempo: 'natural', dialogue: true, keepAll: true, planPages: true } as const
        const result = await adaptEpisode(make(), lines, options, async (req, step) => {
            if (step === 'beats')
                return {
                    beats: [{ purpose: 'lead', action: 'A key turns in the lock.', sources: [1], quotes: [1] }],
                    delivery: [{ id: 3, kind: 'thought' }]
                }
            const data = JSON.stringify(req.payload)
            expect(data).toContain('하린')
            expect(data).toContain('thought')
            expect(data).not.toMatch(/열쇠야|문을 잠가/)
            if (step === 'pages')
                return {
                    pages: [
                        {
                            intent: '양쪽의 시선',
                            frames: [
                                { id: 1, shot: 'pair' },
                                { id: 2, shot: 'close' }
                            ]
                        }
                    ]
                }
            return { panels: [1, 2].map((beat) => ({ beat, shot: 'close', visual: 'A hand shakes over the lock.' })) }
        })
        expect(result.cuts.map((c) => c.letters.length)).toEqual([2, 1])
        expect(result.cuts[1].letters[0]).toMatchObject({ kind: 'thought', text: '문을 잠가.', who: '윤' })
        const rows = () => compareScript(result, sourceIndex(lines, Infinity).rows)
        expect(rows().map((r) => r.status)).toEqual(['same', 'same', 'same'])
        result.cuts[0].letters.pop()
        result.omitted = [rows()[1].id]
        putBack(result, rows()[1], 0)
        expect(rows()[1].status).toBe('same')
        expect(result.cuts[0].letters.at(-1).who).toBe('하린')
    })
})

describe('source ranges and prompt size', () => {
    it('uses the actual end of a long source on a panel retake', async () => {
        const lines = read('오프닝. ' + '소나기가 내렸다. '.repeat(1150) + '마지막 대문 앞에서 발을 멈췄다.')
        const work = composeEpisode('비', 'webtoon', lines, normalizeLook(), [], 1, 6, 'auto')
        const options = { shot: 'auto', tempo: 'natural', dialogue: true } as const
        const result = await adaptEpisode(work, lines, options, async (req, step) => {
            const payload = req.payload as { source: { id: number }[]; beats: { id: number }[] }
            if (step === 'beats')
                return {
                    beats: payload.source.map((s) => ({
                        purpose: 'lead',
                        action: 'Heavy rain',
                        sources: [s.id],
                        quotes: []
                    }))
                }
            return {
                panels: payload.beats.map((b) => ({
                    beat: b.id,
                    shot: 'wide',
                    visual: 'Rain slants over the dark stones.'
                }))
            }
        })
        const index = sourceIndex(lines, Infinity).rows
        expect(result.cuts.flatMap((c) => cutSources(c, index).map((p) => p.text)).join('')).toBe(lines[0].text)
        const input = JSON.stringify(boardPrompt([result.cuts.at(-1)], index, result).payload)
        expect(input).toContain('마지막 대문')
        expect(input).not.toContain('오프닝')
    })
    it('compacts overloaded wardrobe and pose history while preserving all panel numbers, primary action and source', () => {
        const cast = Array.from({ length: 22 }, (_, i) => ({
            id: i + 1,
            name: '윤' + i,
            features: 'black hair '.repeat(30),
            outfits: Array.from({ length: 6 }, (_, id) => ({ id: id + 1, name: '노란색 재킷 '.repeat(6) }))
        }))
        const beats = Array.from({ length: 18 }, (_, i) => ({
            id: i + 1,
            action: 'A solo shot of the man at the window. '.repeat(9)
        }))
        const previous = [{ acting: cast.map((p) => ({ actor: p.id, pose: 'a'.repeat(240) })) }]
        const original = { system: 'plan', payload: { cast, beats, previous, source: [{ text: '실제 원문' }] } }
        expect(JSON.stringify(original.payload).length).toBeGreaterThan(maxSourceChars)
        const next = directorBudget(original)
        expect(JSON.stringify(next.payload).length).toBeLessThanOrEqual(maxSourceChars)
        expect(next.payload).toMatchObject({
            beats,
            source: original.payload.source,
            cast: cast.map(({ id, name }) => ({ id, name }))
        })
        expect(previous[0].acting[0].pose).toHaveLength(240)
    })
})
