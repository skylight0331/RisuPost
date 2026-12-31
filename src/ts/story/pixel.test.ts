import { describe, expect, it } from 'vitest'
import { defaults, locations, sceneFrom, sceneKey, times, weather, type Scene } from './pixel/catalog'
import { NativePlane, aperture, illustrate, Layer } from './pixel/illustrate'
import { displaySettings } from './pixel/raster'
import { frame } from './pixel/motion'
import { sceneMarkers, sceneCues, sceneTrack, inferScene } from './scenery'
import { storyLines } from './passages'
import { splitBeats } from './novel'
import type { Chat } from '../storage/databaseTypes'

const room = (...texts: string[]) =>
    ({ message: texts.map((data, i) => ({ role: 'char', chatId: 'c-' + i, data })) }) as Chat
const play = (...texts: string[]) => {
    const chat = room(...texts)
    const beats = splitBeats(storyLines(chat, { user: 'U', char: 'C' }))
    const cues = sceneCues(beats, chat.message)
    return { beats, cues, track: sceneTrack(beats, cues, {}, 'tags', defaults) }
}
describe('pixel stage', () => {
    it('round-trips every scene key including all legacy inputs', () => {
        expect(locations.length).toBeGreaterThan(150)
        expect(Object.keys(times).length).toBeGreaterThan(7)
        expect(Object.keys(weather).length).toBeGreaterThan(17)
        expect(new Set(locations.map((place) => place.id)).size).toBe(locations.length)
        for (const l of locations) expect(sceneFrom(sceneKey({ ...defaults, place: l.id }))?.place).toBe(l.id)
        expect(sceneFrom(' Cafe / snow / NIGHT ')).toEqual({ place: 'cafe', time: 'night', weather: 'snow' })
        for (const key of [
            'https://test',
            'cafe/rain/night/extra',
            'cafe/toString/night',
            'room/snow/__proto__',
            'city/rain'
        ])
            expect(sceneFrom(key)).toBeUndefined()
    })
    it('ignores private, nested, malformed, tool and code sample tags', () => {
        const tag = '<bg>cafe/clear/night</bg>'
        for (const raw of [
            '<dm-memo>' + tag + '</dm-memo>',
            '<foo:data>' + tag + '</foo:data>',
            '<think>' + tag,
            '<!-- ' + tag + ' -->',
            '~~~\n' + tag + '\n~~~',
            '{{#if::0}}' + tag + '{{/if}}',
            '<bg>station/snow/unknown</bg>',
            '<bg>https://host/evil</bg>'
        ]) {
            expect(sceneMarkers(raw), raw).toEqual([])
        }
    })
    it('uses a trailing tag for one response but no future tags for earlier paragraphs', () => {
        const first = play('이야기.\n\n다음 대사.\n\n<bg>cafe/snow/morning</bg>', '다른 이야기.')
        expect(first.track.map((t) => t.key)).toEqual(Array(3).fill('cafe/snow/morning'))
        const next = play('하나.\n\n<bg>airport/rain/dusk</bg>\n\n둘.\n\n<bg>train/clear/night</bg>\n\n셋.')
        expect(next.track.map((t) => t.key)).toEqual([sceneKey(defaults), 'airport/rain/dusk', 'train/clear/night'])
        expect(next.beats.map((b) => b.text)).toEqual(['하나.', '둘.', '셋.'])
        expect(
            sceneTrack(next.beats, next.cues, {}, 'fixed', defaults).every((t) => t.key === sceneKey(defaults))
        ).toBe(true)
    })
    it('separates actual places, seasons and time without an auxiliary request', () => {
        expect(inferScene('한밤중, 학교 복도에 빗소리가 울렸다.')).toEqual({
            place: 'school-hallway',
            time: 'midnight',
            weather: 'rain'
        })
        expect(inferScene('눈을 크게 떴다.')).toEqual({})
        expect(inferScene('공연장에 가자.').place).toBeUndefined()
        expect(inferScene('A quiet classroom in the morning')).toEqual({ place: 'classroom', time: 'morning' })
    })
    it('rerasterizes rather than stretching portrait crops and enforces device memory budgets', () => {
        const scene: Scene = { place: 'tram-tracks', weather: 'clear', time: 'afternoon' }
        const phone = displaySettings(scene, 390, 844, 3)
        expect(phone.view.width).toBe(1170)
        expect(phone.view.height).toBe(2532)
        expect(phone.view.left).toBeLessThan(180)
        expect(displaySettings(scene, 3840, 2160, 2, { quality: 'ultra' }).view).toMatchObject({
            width: 3840,
            height: 2160
        })
        for (const quality of ['economy', 'auto', 'high', 'ultra'] as const) {
            const { view } = displaySettings(scene, 4294, 9074, 4, { quality })
            expect(view.width * view.height).toBeLessThan(8300000)
            expect(view.left).toBeGreaterThanOrEqual(0)
            expect(view.top).toBeGreaterThanOrEqual(0)
        }
        const view = aperture(scene, 396, 864)
        const plane = new NativePlane(view)
        plane.line(156, 30, 212, 98, 0xff7103, 1)
        expect(plane.pixels.some(Boolean)).toBe(true)
        const colors = new Uint8ClampedArray(396 * 864 * 4)
        plane.rgba(colors)
        const at = plane.pixels.indexOf(0xff7103) * 4
        expect([...colors.slice(at, at + 4)]).toEqual([255, 113, 3, 255])
        const art = illustrate(scene, view),
            canvas = new Layer()
        canvas.fine = plane
        frame(art, 0, canvas)
        expect(plane.pixels.includes(0)).toBe(false)
        expect(plane.pixels.some((c, i) => (i % view.width) % 3 === 1 && c !== plane.pixels[i - 1])).toBe(true)
    })
    it('matches a narrow camera to the same visible region of the complete sky, reflections and ground', () => {
        const sample = (scene: Scene, width: number, left: number) => {
            const view = { scale: 2, left, top: 0, width, height: 512 }
            const art = illustrate(scene, view),
                layer = new Layer()
            const plane = (layer.fine = new NativePlane(view))
            frame(art, 1.4, layer)
            return plane.pixels
        }
        for (const [place, left, time] of [
            ['cliff-sea', 232, 'afternoon'],
            ['marina', 251, 'afternoon'],
            ['winter-pine', 194, 'afternoon'],
            ['lagoon', 204, 'afternoon'],
            ['ballroom', 128, 'night'],
            ['suspension', 160, 'golden'],
            ['bamboo', 180, 'morning'],
            ['forest', 228, 'afternoon'],
            ['mushroom', 202, 'night']
        ] as const) {
            const scene: Scene = { place, time, weather: place === 'ballroom' ? 'rain' : 'clear' }
            const full = sample(scene, 1024, 0),
                slice = sample(scene, 128, left)
            const mismatch = slice.findIndex((color, k) => color !== full[(k >> 7) * 1024 + (k % 128) + left * 2])
            expect(mismatch, place).toBe(-1)
        }
    })
    it('preserves all light bands at offscreen centers, including cutouts and half-pixel transitions', () => {
        const source = 0x1b2d39,
            tint = 0xf1c371
        const width = 387,
            height = 271
        for (const [x, y, radius, alpha, ratio] of [
            [132.5, 123.5, 208, 0.71, 1],
            [-11.1, 73.2, 275, 0.12, 0.45],
            [411.7, -14, 320, 0.63, 0.96],
            [194.5, 133.5, 289, 0.5 / 132, 0.9]
        ]) {
            const plane = new NativePlane({ width, height, scale: 1, top: 0, left: 0 })
            plane.pixels.fill(source)
            for (let i = 0; i < plane.pixels.length; i += 13) plane.pixels[i] = 0
            plane.glow(x - 0.5, y - 0.5, radius, tint, alpha, ratio)
            const mismatch = plane.pixels.findIndex((pixel, index) => {
                if (index % 13 === 0) return pixel !== 0
                const f =
                    1 -
                    (Math.floor(index / width) - y) ** 2 / (radius * ratio) ** 2 -
                    ((index % width) - x) ** 2 * (1 / radius ** 2)
                const q = Math.round(alpha * f * f * f * 132)
                if (f <= 0 || q <= 0) return pixel !== source
                const weight = Math.round((q / 132) * 256)
                const at = (shift: number) =>
                    ((((source >> shift) & 255) * (256 - weight) + ((tint >> shift) & 255) * weight) >> 8) << shift
                return pixel !== (at(0) | at(8) | at(16))
            })
            expect(mismatch).toBe(-1)
        }
    })
    it('keeps a reduced-motion frame still while a moving frame changes', () => {
        const selected = illustrate({ place: 'metro', time: 'afternoon', weather: 'clear' })
        const grid = new Layer()
        const a = frame(selected, 1.23, grid, 1, true).pixels.slice()
        const b = frame(selected, 7.62, grid, 1, true).pixels
        expect(a.every((c, i) => c === b[i])).toBe(true)
        const c = frame(selected, 2.1, grid, 1, false).pixels
        expect(a.some((v, i) => v !== c[i])).toBe(true)
    })
})
