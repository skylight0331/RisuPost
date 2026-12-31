import { describe, it, expect } from 'vitest'
import { poseTrack, posesAt, standingPose, faceCrop } from './stagePose'
import { readCommand } from './stageCommands'
import { library } from './vnCast'
import { frameBounds } from './matte'
import { regionKey } from './touchRegions'
import type { Beat, StageOverride } from './novel'

const lib = library([{ name: '빛' }, { name: '강' }], undefined, {})
const beats = Array.from(
    { length: 5 },
    (_, i) => ({ token: String(i), line: { at: i > 3 ? 1 : 0 }, actor: '빛' }) as Beat
)
describe('persistent poses and eye details', () => {
    it('positions both a listener and a lead through later gestures, a timed change and a jump back', () => {
        const comm = readCommand('fx', 'comm').cue
        expect(comm).toEqual({ motion: 'comm' })
        const script: Record<string, StageOverride> = {
            0: { ...comm, listeners: [{ name: '강', motion: 'tilt' }] },
            1: { motion: 'nod' },
            2: {
                events: [
                    { target: '강', at: 4, motion: 'exit' },
                    { at: 7, motion: 'lean' }
                ]
            },
            3: { motion: 'jump' }
        }
        const track = poseTrack(beats, script, lib)
        expect(track[0].size).toBe(0)
        expect(track[1].get('빛')).toBe('comm')
        expect(track[2]).toBe(track[1])
        expect(track[2].get('강')).toBe('tilt')
        expect(posesAt(track[2], script[2], '빛', lib, 4)).toEqual(new Map([['빛', 'comm']]))
        expect(track[3].get('빛')).toBe('lean')
        expect(track[3].size).toBe(1)
        expect(track[4].size).toBe(0)
        expect(posesAt(track[3], { cut: true }, '빛', lib, 0).size).toBe(0)
        expect(standingPose('lean', 'nod', 1, 1)).toContain('rotate(-4deg)')
        expect(standingPose('lean', 'lean', 1, 1)).toBe('')
        expect(standingPose('lean', 'nod', 1, 0)).toBe('')
    })
    it('clips even a wide eye detail to the source and respects an adjusted face point', () => {
        const a = faceCrop(1000, 1200, 1400, 170, frameBounds, {}, 'image')
        const b = faceCrop(
            1000,
            1200,
            380,
            220,
            frameBounds,
            { contacts: { [regionKey('image')]: [{ x: 0.66, y: 0.58, w: 0.21, h: 0.24, zone: 'face' }] } },
            'image'
        )
        expect(a.width / a.height).toBeCloseTo(1400 / 170)
        expect(b.width / b.height).toBeCloseTo(380 / 220)
        expect(b.left + b.width).toBeLessThanOrEqual(1000)
        expect(b.top + b.height).toBeLessThanOrEqual(1200)
        expect(b.top).toBeGreaterThan(400)
    })
})
