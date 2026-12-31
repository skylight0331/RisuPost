import type { StageOverride } from './novel'
import { stageNames } from './stageVocabulary'

/** Interpret a small declarative language. No element, attribute, selector,
 * filename or arbitrary animation supplied by a chat is ever executed. */
const aliases: Record<string, StageOverride> = {
    hop: { motion: 'jump' },
    headshake: { motion: 'shake' },
    shakehead: { motion: 'shake' },
    'shake-head': { motion: 'shake' },
    'step-in': { motion: 'stepIn' },
    'step-back': { motion: 'stepBack' },
    'lean-in': { motion: 'lean' },
    approach: { motion: 'lean' },
    slump: { motion: 'droop' },
    'slide-in': { motion: 'enter' },
    falldown: { motion: 'fall' },
    'look-around': { motion: 'glance' },
    'blink-step': { motion: 'blinkStep' },
    'hop-in': { motion: 'spring' },
    'enter-left': { motion: 'enter', pos: 'left' },
    'enter-right': { motion: 'enter', pos: 'right' },
    'exit-left': { motion: 'exit', pos: 'left' },
    'exit-right': { motion: 'exit', pos: 'right' },
    zoom: { camera: 'near' },
    closeup: { camera: 'close' },
    'push-in': { camera: 'push' },
    focus: { camera: 'focus' },
    'zoom-punch': { camera: 'punch' },
    'dutch-tilt': { camera: 'tilt' },
    'whip-pan': { camera: 'pan' },
    wide: { camera: 'far' },
    'pull-out': { camera: 'far' },
    'zoom-out': { camera: 'far' },
    'two-shot': { frame: 'pair', camera: 'far' },
    'rack-focus': { camera: 'rack' },
    letterbox: { camera: 'letterbox' },
    'pan-left': { camera: 'left' },
    'pan-right': { camera: 'right' },
    'camera-left': { camera: 'left' },
    'camera-right': { camera: 'right' },
    shake: { camera: 'shake' },
    impact: { camera: 'shake', accent: 'impact', motion: 'flinch', sound: 'hit' },
    speedlines: { accent: 'lines' },
    flash: { accent: 'flash' },
    glitch: { accent: 'glitch' },
    heartbeat: { accent: 'pulse' },
    dizzy: { accent: 'dizzy' },
    cutin: { accent: 'inset' },
    'slash-fx': { accent: 'slash' },
    damage: { accent: 'damage' },
    shatter: { accent: 'shatter' },
    quake: { accent: 'quake' },
    chroma: { accent: 'chroma' },
    'fade-out': { light: 'dark' },
    blackout: { transition: 'fade' },
    whiteout: { transition: 'white' },
    spotlight: { light: 'spot' },
    dream: { light: 'dream' },
    night: { light: 'moon' },
    dusk: { light: 'dusk' },
    sunset: { light: 'dusk' },
    sepia: { light: 'memory' },
    memory: { light: 'memory' },
    danger: { light: 'danger' },
    noir: { light: 'noir' },
    whisper: { mode: 'whisper' },
    shout: { mode: 'shout' },
    yell: { mode: 'shout' },
    phone: { overlay: 'phone' },
    message: { overlay: 'phone' },
    sms: { overlay: 'phone' },
    comm: { motion: 'comm' },
    cut: { cut: true },
    clear: { art: 'none', cut: true },
    'trans-eyelid': { transition: 'blink' },
    'trans-iris': { transition: 'iris' },
    'trans-wipe-l': { transition: 'wipeLeft' },
    'trans-wipe-r': { transition: 'wipeRight' },
    'trans-blinds': { transition: 'blinds' },
    'trans-curtain': { transition: 'curtain' },
    eyecatch: { transition: 'break' },
    'fg-petal': { foreground: 'petals' },
    'fg-snow': { foreground: 'snow' },
    'fg-rain': { foreground: 'rain' },
    'fg-dust': { foreground: 'dust' },
    'fg-ember': { foreground: 'embers' },
    reset: {
        camera: 'still',
        mode: 'regular',
        motion: 'none',
        light: 'neutral',
        accent: 'none',
        delivery: 'none',
        foreground: 'none',
        transition: 'none',
        bubble: ''
    }
}
const symbols: Record<string, string> = {
    sweat: '💧',
    exclaim: '!',
    question: '?',
    anger: '💢',
    heart: '♥',
    music: '♪',
    silence: '…',
    idea: '💡',
    gloom: '┃┃',
    sparkle: '✧'
}
const sounds: Record<string, StageOverride['sound']> = {
    footsteps: 'step',
    footstep: 'step',
    steps: 'step',
    walk: 'step',
    run: 'step',
    knock: 'knock',
    'door-knock': 'knock',
    'door-open': 'door',
    'door-close': 'door',
    ring: 'bell',
    page: 'paper',
    notify: 'message',
    impact: 'hit',
    bang: 'hit',
    magic: 'spark',
    lightning: 'thunder',
    storm: 'thunder',
    blade: 'sword',
    clang: 'sword',
    smooch: 'kiss',
    giggle: 'laugh',
    chuckle: 'laugh',
    exhale: 'sigh',
    click: 'lock',
    unlock: 'lock',
    flame: 'fire',
    shutter: 'camera',
    photo: 'camera',
    clap: 'applause',
    clapping: 'applause',
    gold: 'coin',
    shriek: 'scream'
}
function visual(key: string): StageOverride | undefined {
    if (Object.hasOwn(aliases, key)) return aliases[key]
    if (Object.hasOwn(stageNames.motion, key)) return { motion: key as StageOverride['motion'] }
    if (key.startsWith('emote-') && Object.hasOwn(symbols, key.slice(6))) return { bubble: symbols[key.slice(6)] }
    if (key.endsWith('-text') && Object.hasOwn(stageNames.delivery, key.slice(0, -5)))
        return { delivery: key.slice(0, -5) as StageOverride['delivery'] }
}
export type StageCommand = {
    cue: StageOverride
    target?: string
    partner?: string
    expression?: string
    extended?: boolean
}
function actor(value: string) {
    return /^[\p{L}\p{N} .·_()'-]{1,48}$/u.test(value) ? value : undefined
}
export function readCommand(type: string, name: string, args = ''): StageCommand | undefined {
    if (!name) return
    const key = name.toLowerCase()
    if (type.toLowerCase() === 'sfx') {
        const sound = Object.hasOwn(stageNames.sound, key)
            ? (key as StageOverride['sound'])
            : Object.hasOwn(sounds, key)
              ? sounds[key]
              : undefined
        return sound ? { cue: { sound } } : undefined
    }
    const action = visual(key)
    if (!action && key !== 'react') return
    const out: StageCommand = { cue: { ...action } }
    if (args)
        for (const item of args.split('|', 12)) {
            const eq = item.indexOf('=')
            if (eq < 1) continue
            const field = item.slice(0, eq).trim().toLowerCase(),
                value = item.slice(eq + 1).trim()
            if (field === 'target' || field === 'with') {
                const name = actor(value)
                if (!name) return
                if (field === 'target') out.target = name
                else out.partner = name
            } else if (field === 'image' && /^[\p{L}\p{N} _().-]{1,110}$/u.test(value)) out.expression = value
            else if (field === 'fx') {
                const motion = visual(value.toLowerCase())?.motion
                if (motion) out.cue.motion = motion
            }
        }
    if (key === 'react' && ((!out.target && !out.expression) || (!out.expression && !out.cue.motion))) return
    if (args) out.extended = true
    return out
}
