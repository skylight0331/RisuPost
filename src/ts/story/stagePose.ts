import type { Beat, StageOverride } from './novel'
import { resolveName, type Library } from './vnCast'
import { leaving } from './stageVocabulary'
import { actingFrames } from './stageActing'
import { bounded, type Bounds } from './matte'
import { regionKey } from './touchRegions'
import type { Artist } from './stageSettings'

type Motion = StageOverride['motion']
type Poses = ReadonlyMap<string, Motion>
const held = new Set<Motion>(['stepIn', 'stepBack', 'lean', 'turn', 'tilt', 'droop', 'silhouette', 'comm'])
const empty: Poses = new Map()

/** Commands are reduced into a snapshot before and after each line. A tap
 * back or a jump to a bookmark yields the same pose as normal playback. */
export function posesAt(before: Poses, cue: StageOverride, who: string, lib: Library, at: number, reactions = true) {
    const base = cue.cut || cue.frame === 'setting' || cue.art === 'none' ? empty : before
    if (cue.frame === 'setting' || cue.art === 'none') return base
    let after: Map<string, Motion> | undefined
    const lead = cue.subject ?? cue.name ?? who
    function apply(name: string, motion: Motion) {
        if (!name || !motion) return
        const next = held.has(motion) ? motion : undefined
        if (!next && motion !== 'none' && motion !== 'enter' && motion !== 'spring' && !leaving(motion)) return
        const id = resolveName(name, lib)
        if (!id || (after ?? base).get(id) === next) return
        after ??= new Map(base)
        if (next) after.set(id, next)
        else after.delete(id)
    }
    apply(lead, cue.motion)
    if (reactions) for (const partner of cue.listeners ?? []) apply(partner.name, partner.motion)
    for (const event of cue.events ?? []) {
        if (event.at > at) break
        if (reactions || !event.target || event.target === lead) apply(event.target || lead, event.motion)
    }
    return after ?? base
}
export function poseTrack(beats: Beat[], all: Record<string, StageOverride>, lib: Library, reactions = true) {
    let last = empty
    const track: Poses[] = []
    let turn = -1
    for (const row of beats) {
        // A separate reply is directed as a fresh performance. Hidden actors
        // and projections must not leak into an unrelated reply.
        if (turn !== row.line.at) {
            last = empty
            turn = row.line.at
        }
        track.push(last)
        const cue = all[row.token]
        if (cue) last = posesAt(last, cue, row.actor, lib, Infinity, reactions)
    }
    return track
}
export function standingPose(pose: Motion, action: Motion, side: number, power: number) {
    if (!pose || pose === action || !power || !held.has(pose) || pose === 'comm') return ''
    return actingFrames({ motion: pose, side, power }).frames.at(-1)?.transform ?? ''
}

// A user-aligned facial target is a more accurate eye line than a
// silhouette estimate when the sprite has a hat, raised arm or loose hair.
export function faceCrop(
    srcW: number,
    srcH: number,
    dstW: number,
    dstH: number,
    b: Bounds,
    profile: Artist,
    asset: string
) {
    const face = profile.contacts?.[regionKey(asset)]?.find((r) => r.zone === 'face')
    const y = face ? face.y + face.h * 0.39 : b.top + b.head * 0.586
    const x = face ? face.x + face.w * 0.5 : b.center
    const head = face ? face.h * 1.83 : b.head
    const scale = Math.min(0.97, Math.max(0.54, ((head * srcH) / srcW) * (dstW > dstH * 3.55 ? 1.89 : 1.33)))
    const width = Math.max(1, Math.min(srcW * scale, (srcH * dstW) / Math.max(1, dstH)))
    const height = Math.max(1, (width * dstH) / Math.max(1, dstW))
    return {
        left: bounded(x * srcW - width * 0.5, 0, srcW - width),
        top: bounded(y * srcH - height * 0.48, 0, srcH - height),
        width,
        height
    }
}
