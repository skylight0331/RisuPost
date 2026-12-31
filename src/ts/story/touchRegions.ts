import { bounded, maskId, type Bounds } from './matte'
import type { Artist } from './stageSettings'
import type { Zone } from './novel'

export type Contact = { zone: Zone; x: number; y: number; w: number; h: number }
export const maxContacts = 12
export const zoneNames: Record<Zone, [string, string]> = {
    head: ['머리', 'Head'],
    face: ['얼굴', 'Face'],
    shoulder: ['어깨', 'Shoulder'],
    hands: ['손', 'Hand']
}
export const regionKey = (asset: string) => maskId(asset || 'silhouette')
const precise = (v: number) => Math.round(v * 10000) / 10000
export function constrainContact(zone: Zone, x: number, y: number, w: number, h: number): Contact {
    w = precise(bounded(w, 0.044, 1))
    h = precise(bounded(h, 0.034, 1))
    return { zone, x: precise(bounded(x, 0, 1 - w)), y: precise(bounded(y, 0, 1 - h)), w, h }
}
export function moveContact(c: Contact, x: number, y: number, resize = false): Contact {
    if (!resize) return constrainContact(c.zone, c.x + x, c.y + y, c.w, c.h)
    return constrainContact(c.zone, c.x, c.y, Math.min(1 - c.x, c.w + x), Math.min(1 - c.y, c.h + y))
}
export const silhouetteBounds: Bounds = {
    top: 0.026,
    bottom: 1,
    left: 0.045,
    right: 0.96,
    head: 0.267,
    center: 0.51,
    opaque: false
}
/** Start with the visible sprite bounds in source-image coordinates. The
 * CSS transform that mirrors and moves the portrait also moves its targets. */
export function suggestedContacts(b: Bounds, aspect: number): Contact[] {
    const head = Math.min(b.head, b.bottom - b.top),
        top = b.top
    const width = bounded((head * 0.92) / Math.max(0.08, aspect), 0.11, Math.min(0.83, b.right - b.left))
    const x = b.center - width * 0.5
    const torso = bounded(b.bottom - top - head, 0.1, 0.8)
    const list: Contact[] = [
        constrainContact('head', x, top, width, head * 0.4),
        constrainContact('face', x + 0.08 * width, top + head * 0.41, 0.84 * width, 0.59 * head)
    ]
    if (top + head > 0.89) return list
    const sx = width * 0.56,
        sw = width * 0.42,
        sh = Math.min(head * 0.42, 0.16, torso * 0.38)
    const size = Math.min(0.27, width * 0.51)
    for (const d of [-1, 1]) {
        list.push(constrainContact('shoulder', b.center + sx * d - sw * 0.5, top + head + sh * 0.2, sw, sh))
        if (torso > 0.22)
            list.push(
                constrainContact(
                    'hands',
                    b.center + d * width * 0.54 - size * 0.5,
                    top + head + Math.min(torso * 0.43, head * 0.78),
                    size,
                    Math.min(head * 0.54, torso * 0.31)
                )
            )
    }
    return list
}
export function contacts(profile: Artist, asset: string, b: Bounds, aspect: number) {
    const saved = profile?.contacts?.[regionKey(asset)]
    if (!Array.isArray(saved)) return suggestedContacts(b, aspect)
    return saved
        .slice(0, maxContacts)
        .filter((c) => c && Object.hasOwn(zoneNames, c.zone) && [c.x, c.y, c.w, c.h].every(Number.isFinite))
        .map((c) => constrainContact(c.zone, c.x, c.y, c.w, c.h))
}
export function patchContacts(profile: Artist, asset: string, items: Contact[] | undefined) {
    const next = { ...profile.contacts }
    const name = regionKey(asset)
    if (items) next[name] = items.map((c) => ({ ...c }))
    else delete next[name]
    return { contacts: Object.keys(next).length ? next : undefined }
}
export function contactStyle(box: Contact) {
    return 'left:' + box.x * 100 + '%;top:' + box.y * 100 + '%;width:' + box.w * 100 + '%;height:' + box.h * 100 + '%'
}
