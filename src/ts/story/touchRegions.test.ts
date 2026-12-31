import { describe, it, expect } from 'vitest'
import {
    contacts,
    suggestedContacts,
    moveContact,
    constrainContact,
    patchContacts,
    regionKey,
    silhouetteBounds,
    maxContacts
} from './touchRegions'
import { frameBounds } from './matte'
describe('portrait contact regions', () => {
    const asset = 'assets/face/1.png'
    it('projects the face from measured bounds, constrains drag and resize at the frame edge', () => {
        const b = { ...frameBounds, left: 0.2, right: 0.76, top: 0.08, bottom: 0.97, head: 0.22, center: 0.36 }
        const list = suggestedContacts(b, 0.61)
        expect(list.map((e) => e.zone)).toEqual(['head', 'face', 'shoulder', 'hands', 'shoulder', 'hands'])
        const [top, face] = list
        expect(face.x + face.w * 0.5).toBeCloseTo(b.center, 3)
        expect(face.y + face.h).toBeCloseTo(b.head + b.top, 3)
        expect(moveContact(top, -2, -1)).toMatchObject({ x: 0, y: 0 })
        const a = moveContact(top, 2, 3)
        expect(a.y + a.h).toBeCloseTo(1, 4)
        const rec = moveContact(a, 2, 2, true)
        expect(rec).toEqual(a)
        const small = moveContact(a, -1, -1, true)
        expect(small.h).toBeGreaterThan(0)
    })
    it('keeps an intentionally empty layout local to one portrait, and resets to the measured defaults', () => {
        const profile = patchContacts({}, asset, [])
        expect(contacts(profile, asset, frameBounds, 0.63)).toEqual([])
        expect(contacts(profile, 'B.png', frameBounds, 0.63).length).toBeGreaterThan(1)
        expect(JSON.stringify(profile)).not.toContain(asset)
        const reset = patchContacts(profile, asset, undefined)
        expect(contacts(reset, asset, frameBounds, 0.63)).toEqual(suggestedContacts(frameBounds, 0.63))
    })
    it('clips noisy coordinates and ignores invalid region types', () => {
        const good = constrainContact('face', -0.1, 0.8, 0.4, 0.6)
        const profile = {
            contacts: {
                [regionKey('')]: [
                    { ...good, w: NaN },
                    { ...good, zone: '__proto__' },
                    ...Array(maxContacts + 5).fill(good)
                ]
            }
        }
        const valid = contacts(profile, '', silhouetteBounds, 0.5)
        expect(valid).toHaveLength(maxContacts - 2)
        expect(valid.every((r) => r.x === 0 && r.y === 0.4 && r.zone === 'face')).toBe(true)
    })
})
