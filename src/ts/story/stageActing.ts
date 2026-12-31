import type { StageOverride } from './novel'
import { leaving } from './stageVocabulary'

type Motion = NonNullable<StageOverride['motion']>
type Pose = [x?: number, y?: number, roll?: number, scale?: number, alpha?: number, squash?: number]
type Acting = [duration: number, ...keys: Pose[]]
// Local poses use the character's own dimensions. Positive X points to
// the other side of the stage. A separate child mirrors the artwork.
const phrases: Record<Motion, Acting> = {
    none: [0],
    silhouette: [0],
    comm: [380, [0, 1, 0, 1, 0, 0.91], [0, 0, 0, 1, 0.82], [1, 0, 0, 1, 0.39], []],
    nod: [430, [], [0, 2, 1, 1, 1, 0.973], [0, 1, 0.6], []],
    bow: [850, [], [0, 3, 3, 1, 1, 0.92], [1, 6, 5, 0.99, 1, 0.84], [1, 6, 5, 0.99, 1, 0.84], []],
    flinch: [415, [], [-2, -3, -4, 0.96], [0.7, 1, 2, 1.015], []],
    lean: [520, [], [2, -0.5, 2, 1.025], [4, -1, 4, 1.05]],
    jump: [510, [], [0, 1.7, 0, 1, 1, 0.96], [0, -7, 2, 1, 1, 1.04], [0, -6, 1], [0, 1.1, 0, 1, 1, 0.97], []],
    shake: [465, [], [-2, 0, -3], [2, 0, 3], [-2, 0, -3], [1, 0, 1.5], []],
    droop: [710, [], [0, 5, 3, 1, 1, 0.94], [0, 4, 3, 1, 1, 0.95]],
    enter: [550, [-34, 0, -2, 1, 0], [3, 0, 1], []],
    exit: [640, [], [-12, 0.7, -1, 1, 0.95], [-62, 0, -3, 0.95, 0]],
    bounce: [715, [], [0, -4, -1], [0, 0.9, 0, 1, 1, 0.98], [0, -2.7, 1], [0, 0.6], []],
    jolt: [285, [], [-1, -4, -2, 1.07], [0, 1, 1, 0.98], []],
    peek: [920, [0, 14, 0, 0.94, 0], [4, 2, 7], [5, 2, 7], [2, 0, 4]],
    tremble: [970, [], [0.8, 0.3], [-0.7, 0], [0.6, -0.2], [-0.6, 0], [0.8, 0.3], [-0.7, 0], [0.4, 0.2], []],
    shiver: [590, [], [-1.4, -1, -1], [1, -0.6, 0.9], [-1, -1, -0.8], [1, -0.7, 0.8], [-0.7, -0.4, -0.7], []],
    sway: [1400, [], [1, 0, 4], [0, 1, 1], [-2, 0, -4], []],
    sigh: [1260, [], [0, -1.2, 0, 1, 1, 1.026], [0, -1.2], [0, 2, 1, 1, 1, 0.97], [0, 1, 0.5]],
    proud: [680, [], [0, 1, -1], [0, -3, -3, 1.075], [0, -1, -2, 1.045]],
    lunge: [420, [], [-3, 2, -2, 0.97], [9, -2, 6, 1.17], [6, 0, 3, 1.08]],
    stepIn: [520, [], [1, -1.2, 1, 1.046], [2, 0, 0.3, 1.09]],
    stepBack: [530, [], [-1, -1.1, -2, 0.94], [-3, 0, -0.3, 0.88]],
    turn: [650, [], [-2, 0.7, -2, 0.92], [3, 0.8, 5, 0.96], [2, 0, 3]],
    tilt: [580, [], [0, 0.6, 7], [0, 0, 5]],
    dash: [330, [], [2, 1, 2, 1, 1, 0.98], [-99, -3, -9, 0.95, 0]],
    vanish: [740, [], [0, -3, 0, 1.01, 0.8], [0, -12, 0, 1.03, 0]],
    panic: [920, [], [-3, -3, -6], [3, 0, 6], [-2, -2, -4], [2, 0.4, 4], [-1, -2, -2], []],
    fall: [645, [], [-3, -2, -4], [6, 16, 17], [11, 22, 24, 0.97, 1, 0.85]],
    stagger: [880, [], [5, 1, 5], [-4, 3, -6], [3, 0, 5], [0, 1, 1]],
    slam: [490, [], [-1, -5, -5], [1, 6, 4, 1.04, 1, 0.93], [1, 1, 2], []],
    cheer: [900, [], [1, -8, 4], [0, 0.7], [-1, -6, -4], []],
    shy: [1250, [], [-1, 2, -2], [-2, 4, -3, 0.98], [-1, 3, -2, 0.99]],
    huff: [780, [], [0, -2, -1, 1, 1, 1.036], [0, 1], [0, -2, -1, 1, 1, 1.036], []],
    glance: [1070, [], [2, 0, 3], [2, 0.4, 3], [-2, 0, -4], [-2, 0.4, -4], []],
    blinkStep: [440, [], [-3, 1, -4, 0.96, 0.45], [-4, 1, -4, 0.98, 0], [6, 0, 3, 1.05, 0], [3, -0.5, 2], []],
    float: [2400, [], [0, -4, 1], [0, -5, 1], [0, -3, -1], []],
    spring: [730, [-28, 5, -8, 0.98, 0], [-10, -7, -3], [1, -5, 2], [0, 1, 0, 1, 1, 0.97], []],
    collapse: [850, [], [0, 2, 4], [1, 12, 11, 0.96], [8, 62, 28, 0.9, 0]]
}
type Act = { key: string; motion: Motion; side: number; power: number }
export function actingFrames({ motion, side, power }: Omit<Act, 'key'>) {
    const [duration, ...poses] = Object.hasOwn(phrases, motion) ? phrases[motion] : phrases.none
    const direction = side > 0 ? -1 : 1
    const weight = Math.max(0, Math.min(1.4, power))
    const strength = (value: number) => 1 + (value - 1) * weight
    const frames = poses.map(([x = 0, y = 0, angle = 0, size = 1, opacity = 1, squash = 1]) => ({
        transform:
            'translate(' +
            x * direction * weight +
            '%, ' +
            y * weight +
            '%) rotate(' +
            angle * weight * direction +
            'deg) scale(' +
            strength(size) +
            ', ' +
            strength(size * squash) +
            ')',
        opacity,
        easing: 'cubic-bezier(.28,.12,.41,1)'
    }))
    return { duration, frames }
}
export function perform(node: HTMLElement, initial: Act) {
    let animation: Animation, previous: Act
    function update(next: Act) {
        if (
            previous &&
            next.key === previous.key &&
            next.motion === previous.motion &&
            previous.side === next.side &&
            next.power === previous.power
        )
            return
        previous = next
        animation?.cancel()
        node.style.opacity = ''
        const { duration, frames } = actingFrames(next)
        if (!duration || !next.power || !node.animate) {
            if (leaving(next.motion)) node.style.opacity = '0'
            return
        }
        animation = node.animate(frames, { duration, fill: 'both', iterations: next.motion === 'float' ? Infinity : 1 })
    }
    update(initial)
    return { update, destroy: () => animation?.cancel() }
}

type Camera = { key: string; camera: StageOverride['camera']; power: number; quake?: boolean }
export function lens(node: HTMLElement, initial: Camera) {
    let animation: Animation, last: Camera
    function update(next: Camera) {
        if (
            last &&
            next.key === last.key &&
            next.camera === last.camera &&
            next.quake === last.quake &&
            next.power === last.power
        )
            return
        last = next
        animation?.cancel()
        if (!next.power || !node.animate) return
        const width = next.power * (next.quake ? 9 : 5)
        const translate = (x: number, y: number) => ({ translate: width * x + 'px ' + width * y + 'px' })
        if (next.quake || next.camera === 'shake') {
            animation = node.animate(
                [
                    translate(0, 0),
                    translate(-1, 0.75),
                    translate(0.3, -0.8),
                    translate(0.85, 0.22),
                    translate(-0.48, -0.4),
                    translate(0.3, 0.6),
                    translate(-0.18, 0.18),
                    translate(0, 0)
                ],
                { duration: next.quake ? 525 : 290 }
            )
        } else if (next.camera === 'pan') {
            animation = node.animate(
                [
                    { translate: -13 * next.power + '% 0', opacity: 0.6 },
                    { translate: '1% 0', opacity: 1, offset: 0.71 },
                    { translate: '0 0' }
                ],
                { duration: 435, easing: 'ease-out' }
            )
        } else if (next.camera === 'punch') {
            animation = node.animate([{ scale: 1 }, { scale: 1 + 0.15 * next.power, offset: 0.46 }, { scale: 1 }], {
                duration: 402,
                easing: 'ease-out'
            })
        }
    }
    update(initial)
    return { update, destroy: () => animation?.cancel() }
}
