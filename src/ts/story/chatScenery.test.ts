import { describe, expect, it } from 'vitest'
import type { Chat, Message } from '../storage/databaseTypes'
import { chatSceneAt, glyphs, sceneOffsets, scenePlan } from './chatScenery'
import { chatPixelSettings, novelPixelsEnabled, novelPixelSwitch } from './pixelPreferences'
import { sceneMarkers, sceneProse, withoutSceneMarkers } from './sceneMarkers'

const station = 'station/snow/blue',
    harbor = 'harbor/clear/golden',
    cafe = 'cafe/rain/night'
const tag = (code: string) => '<bg>' + code + '</bg>'
const entry = (data: string, extra: Partial<Message> = {}) =>
    ({ role: 'char', data, chatId: 'row', ...extra }) as Message
const chat = (...message: Message[]) => ({ message }) as Chat
const settings = chatPixelSettings({ enabled: true, mode: 'tags', fill: false, fallback: cafe })
const latest = (room: Chat) =>
    chatSceneAt(room, entry(''), { turn: room.message.length - 1, offset: Infinity }, settings)

describe('pixel background switches', () => {
    it('keeps the chat opt-in and normalizes malformed device preferences', () => {
        expect(chatPixelSettings()).toMatchObject({ enabled: false, dim: 64, blur: 0, mode: 'auto', quality: 'auto' })
        expect(chatPixelSettings({ dim: 0 }).dim).toBe(0)
        expect(chatPixelSettings({ dim: 109 }).dim).toBe(100)
        expect(chatPixelSettings({ dim: NaN }).dim).toBe(64)
        expect(chatPixelSettings({ blur: 3.4 }).blur).toBe(3.5)
        expect(chatPixelSettings({ blur: 25 }).blur).toBe(12)
        expect(chatPixelSettings({ blur: -2 }).blur).toBe(0)
        expect(chatPixelSettings({ fallback: 'https://example.com/invalid' }).fallback).toBe(
            chatPixelSettings().fallback
        )
    })
    it('masks the VN setting without resetting scoped choices', () => {
        const stage = { scenery: 'fixed', fill: false } as const
        expect(novelPixelsEnabled({ production: { scenery: 'off' } })).toBe(false)
        expect(novelPixelSwitch({ production: stage }, false)).toEqual({ vnPixels: false })
        expect(novelPixelSwitch({ vnPixels: false, production: stage }, true)).toMatchObject({
            vnPixels: true,
            production: stage
        })
        expect(novelPixelSwitch({ production: { scenery: 'off' } }, true).production?.scenery).toBe('auto')
    })
})

describe('pixel background cues', () => {
    it('hides only real supported directives without shifting narrative offsets or changing the source', () => {
        const quoted = [
            '`' + tag(cafe) + '`',
            '<pre>' + tag(station) + '</pre>',
            '<code>' + tag(cafe) + '</code>',
            '<dm-memo>' + tag(harbor) + '</dm-memo>',
            '```\n' + tag(station) + '\n```',
            '<bg>nonsense/snow/blue</bg>',
            '<bg>https://example.com</bg>'
        ].join('\n')
        const raw = quoted + '\n\n비가 내린다.\n' + tag(cafe)
        expect(sceneProse(raw).length).toEqual(raw.length)
        expect(sceneMarkers(raw).map((x) => x.start)).toEqual([raw.lastIndexOf('<bg>')])
        expect(withoutSceneMarkers(raw)).toBe(raw.slice(0, -tag(cafe).length))
    })
    it('allows a trailing tag for the whole response and changes a multi-scene reply only at its next cue', async () => {
        const a = '한서윤이 **역**에서 표를 샀다. 🚉'
        expect(scenePlan(a + tag(station), true).cues[0].offset).toBe(0)
        const row = entry(tag(station) + a + tag(harbor) + '우리는 배에 올랐다.')
        const plan = sceneOffsets(row.data, true, row)
        expect(plan.cues.map((c) => c.offset)).toEqual([0, glyphs(a).length])
        const room = chat(row)
        const at = (offset: number) => chatSceneAt(room, entry(tag(cafe)), { turn: 0, offset }, settings)
        expect(await at(glyphs(a).length - 1)).toBe(station)
        expect(await at(glyphs(a).length)).toBe(harbor)
        row.data = tag(cafe)
        expect(await at(0)).toBe(cafe)
    })
    it('never leaks an upcoming, disabled, hidden, streaming, comment or cut-away location', async () => {
        const room = chat(entry(tag(station), { chatId: 'one' }), entry(tag(harbor), { chatId: 'two' }))
        expect(await chatSceneAt(room, entry(''), { turn: 0, offset: Infinity }, settings)).toBe(station)
        room.isStreaming = true
        expect(await latest(room)).toBe(station)
        room.isStreaming = false
        room.toolHiddenTurns = ['two']
        expect(await latest(room)).toBe(station)
        room.toolHiddenTurns = []
        room.message[1].isComment = true
        expect(await latest(room)).toBe(station)
        room.message[1].isComment = false
        room.message[1].disabled = true
        expect(await latest(room)).toBe(station)
        room.message[1].disabled = 'allBefore'
        expect(await latest(room)).toBe('')
    })
    it('honors greeting visibility, manual choice, missing scenes and the off switch independently', async () => {
        const room = chat(entry('좋은 아침이에요.'))
        const point = { turn: 0, offset: Infinity }
        const greet = entry(tag(station))
        expect(await chatSceneAt(room, greet, point, settings)).toBe(station)
        room.firstMessageDisabled = true
        expect(await chatSceneAt(room, greet, point, settings)).toBe('')
        expect(await chatSceneAt(room, greet, point, { ...settings, fill: true })).toBe(cafe)
        expect(await chatSceneAt(room, greet, point, { ...settings, mode: 'fixed' })).toBe(cafe)
        expect(await chatSceneAt(room, greet, point, { ...settings, enabled: false, mode: 'fixed' })).toBe('')
    })
    it('uses plain-text place hints only for character narration in auto mode', async () => {
        const row = entry('학교 복도에는 빗소리가 울렸다.')
        const point = { turn: 0, offset: Infinity }
        const read = () => chatSceneAt(chat(row), entry(''), point, { ...settings, mode: 'auto' })
        expect(await latest(chat(row))).toBe('')
        expect(await read()).toMatch(/^school-hallway\//)
        row.role = 'user'
        expect(await read()).toBe('')
        row.data = tag(cafe)
        expect(await read()).toBe(cafe)
    })
})
