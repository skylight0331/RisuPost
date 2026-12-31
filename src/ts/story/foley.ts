import type { StageOverride } from './novel'

type Sound = NonNullable<StageOverride['sound']>
type Noise = { begin: number; span: number; level: number; kind: 'noise'; color: number; attack: number }
type Tone = {
    begin: number
    span: number
    level: number
    kind: 'resonance'
    frequency: number
    end: number
    attack: number
}
const rustle = (begin: number, span: number, level: number, color: number, attack = 0.002): Noise => ({
    begin,
    span,
    level,
    kind: 'noise',
    color,
    attack
})
const ring = (
    begin: number,
    span: number,
    level: number,
    frequency: number,
    end = frequency,
    attack = 0.001
): Tone => ({
    begin,
    span,
    level,
    frequency,
    end,
    kind: 'resonance',
    attack
})
// Short, device-generated contact sounds. Layer friction and the ringing
// of the material independently, keeping each envelope click-free.
const layers: Record<Sound, (Noise | Tone)[]> = {
    step: [rustle(0, 0.105, 0.86, 0.079), ring(0.004, 0.135, 0.38, 114, 47), rustle(0.06, 0.18, 0.36, 0.21)],
    door: [
        rustle(0, 0.1, 0.65, 0.39),
        ring(0.01, 0.18, 0.2, 310, 187),
        rustle(0.1, 0.33, 1.1, 0.059),
        ring(0.11, 0.34, 0.48, 117, 57)
    ],
    bell: [ring(0, 0.64, 0.35, 1204), ring(0, 0.49, 0.16, 2802), ring(0.002, 0.24, 0.08, 3277)],
    paper: [rustle(0, 0.2, 0.46, 0.89, 0.045), rustle(0.13, 0.26, 0.6, 0.72, 0.069), rustle(0.23, 0.07, 0.27, 0.83)],
    hit: [ring(0.002, 0.26, 0.54, 211, 50), rustle(0, 0.14, 1.1, 0.33)],
    message: [ring(0, 0.18, 0.31, 930, 880, 0.006)],
    wind: [rustle(0, 1.42, 1.1, 0.028, 0.39), rustle(0.17, 0.8, 0.46, 0.015, 0.23)],
    water: [
        rustle(0, 0.47, 0.66, 0.18, 0.059),
        ring(0.042, 0.09, 0.16, 489, 1245),
        rustle(0.15, 0.32, 0.31, 0.25),
        ring(0.169, 0.13, 0.11, 814, 1364)
    ],
    spark: [rustle(0, 0.04, 0.65, 0.86), ring(0.01, 0.3, 0.27, 2230, 535)],
    punch: [rustle(0, 0.16, 0.45, 0.27, 0.065), ring(0.064, 0.26, 0.64, 175, 42), rustle(0.06, 0.2, 0.82, 0.21)],
    crash: [
        rustle(0, 0.69, 0.98, 0.7),
        ring(0.024, 0.4, 0.33, 199, 74),
        rustle(0.087, 0.23, 0.42, 0.11),
        rustle(0.22, 0.4, 0.66, 0.41)
    ],
    pop: [ring(0, 0.095, 0.51, 341, 1312, 0.009), rustle(0, 0.053, 0.17, 0.81)],
    ding: [ring(0, 0.46, 0.4, 1705, 1697), ring(0.001, 0.24, 0.16, 3050)],
    sweat: [ring(0, 0.217, 0.41, 1214, 267, 0.026)],
    shock: [rustle(0, 0.1, 0.75, 0.77), ring(0.001, 0.26, 0.29, 965, 213), ring(0.007, 0.21, 0.18, 1059, 234)],
    sparkle: [ring(0, 0.54, 0.28, 2501, 2482), ring(0.009, 0.43, 0.11, 3137), ring(0.024, 0.47, 0.09, 4185, 4271)],
    heartbeat: [
        ring(0, 0.24, 0.54, 113, 53, 0.016),
        ring(0.165, 0.23, 0.42, 96, 42, 0.018),
        rustle(0, 0.227, 0.37, 0.05)
    ],
    slash: [rustle(0, 0.35, 0.74, 0.84, 0.054), ring(0.047, 0.195, 0.197, 2850, 560, 0.006)],
    gunshot: [
        rustle(0, 0.09, 1.06, 0.94),
        rustle(0.003, 0.43, 0.79, 0.14),
        ring(0.003, 0.21, 0.48, 160, 38),
        rustle(0.17, 0.36, 0.31, 0.34)
    ],
    slap: [rustle(0, 0.116, 1, 0.77), ring(0.002, 0.08, 0.33, 409, 193), rustle(0.024, 0.112, 0.41, 0.48)],
    glass: [
        rustle(0, 0.33, 0.57, 0.92),
        ring(0.001, 0.4, 0.19, 2384),
        ring(0.05, 0.62, 0.25, 2913),
        ring(0.09, 0.24, 0.23, 3911),
        ring(0.276, 0.36, 0.13, 1452)
    ],
    whoosh: [
        rustle(0, 0.51, 0.72, 0.2, 0.131),
        rustle(0.057, 0.34, 0.63, 0.09, 0.1),
        ring(0, 0.32, 0.08, 241, 88, 0.13)
    ],
    phone: [
        rustle(0, 0.25, 0.37, 0.056, 0.02),
        ring(0, 0.27, 0.39, 141, 148, 0.03),
        ring(0.28, 0.253, 0.34, 142, 150, 0.03)
    ],
    radio: [
        rustle(0, 0.038, 0.43, 0.87),
        rustle(0.008, 0.52, 0.41, 0.6, 0.02),
        ring(0.006, 0.152, 0.21, 1874),
        rustle(0.381, 0.04, 0.47, 0.74)
    ],
    glitch: [
        rustle(0, 0.077, 0.61, 0.71),
        ring(0.023, 0.099, 0.38, 821, 591),
        rustle(0.105, 0.068, 0.41, 0.94),
        ring(0.166, 0.054, 0.33, 354, 871)
    ],
    clock: [rustle(0, 0.047, 0.57, 0.89), ring(0.002, 0.087, 0.37, 1535, 1466), ring(0.003, 0.063, 0.16, 3505)],
    chime: [
        ring(0, 0.93, 0.28, 1874),
        ring(0.002, 0.75, 0.17, 1879),
        ring(0.006, 0.47, 0.14, 3672),
        rustle(0, 0.057, 0.19, 0.74)
    ],
    thunder: [
        rustle(0, 0.14, 1.05, 0.86, 0.002),
        ring(0.015, 0.78, 0.52, 92, 34, 0.01),
        rustle(0.06, 1.25, 0.96, 0.032, 0.06),
        rustle(0.32, 0.92, 0.58, 0.085, 0.09),
        ring(0.38, 0.65, 0.28, 68, 28, 0.05)
    ],
    sword: [
        rustle(0, 0.09, 0.88, 0.94, 0.001),
        ring(0, 0.58, 0.34, 2420, 2360),
        ring(0.004, 0.46, 0.24, 3890, 3810),
        ring(0.008, 0.32, 0.16, 5120, 4980),
        rustle(0.04, 0.26, 0.38, 0.78, 0.012)
    ],
    kiss: [
        ring(0, 0.085, 0.34, 290, 640, 0.012),
        rustle(0.015, 0.09, 0.26, 0.42, 0.018),
        ring(0.055, 0.11, 0.22, 520, 260, 0.014)
    ],
    gasp: [
        rustle(0, 0.26, 0.64, 0.32, 0.055),
        ring(0.02, 0.22, 0.18, 420, 920, 0.04),
        rustle(0.08, 0.19, 0.42, 0.68, 0.04)
    ],
    laugh: [
        ring(0, 0.13, 0.28, 540, 470, 0.016),
        rustle(0, 0.11, 0.22, 0.35, 0.018),
        ring(0.14, 0.14, 0.3, 620, 520, 0.016),
        rustle(0.14, 0.12, 0.22, 0.38, 0.018),
        ring(0.29, 0.16, 0.25, 580, 460, 0.018)
    ],
    sigh: [
        rustle(0, 0.58, 0.66, 0.14, 0.11),
        ring(0.04, 0.48, 0.14, 340, 175, 0.09),
        rustle(0.12, 0.42, 0.36, 0.28, 0.08)
    ],
    lock: [
        rustle(0, 0.035, 0.72, 0.92),
        ring(0.002, 0.065, 0.32, 1850, 1210),
        rustle(0.085, 0.045, 0.78, 0.88),
        ring(0.088, 0.08, 0.36, 2950, 1740)
    ],
    fire: [
        rustle(0, 0.68, 0.74, 0.075, 0.09),
        rustle(0.05, 0.045, 0.62, 0.94),
        rustle(0.19, 0.05, 0.54, 0.9),
        rustle(0.36, 0.04, 0.58, 0.93),
        ring(0.02, 0.42, 0.16, 130, 82, 0.06)
    ],
    camera: [
        rustle(0, 0.03, 0.9, 0.94),
        ring(0.002, 0.045, 0.3, 2600, 1400),
        rustle(0.048, 0.035, 0.76, 0.84),
        ring(0.095, 0.12, 0.14, 620, 780, 0.02)
    ],
    applause: [
        rustle(0, 0.11, 0.72, 0.62),
        rustle(0.07, 0.12, 0.68, 0.71),
        rustle(0.16, 0.12, 0.75, 0.58),
        rustle(0.24, 0.13, 0.66, 0.69),
        rustle(0.35, 0.14, 0.72, 0.64),
        rustle(0.46, 0.14, 0.62, 0.74),
        rustle(0.58, 0.16, 0.55, 0.6)
    ],
    knock: [
        ring(0, 0.11, 0.54, 198, 92, 0.002),
        rustle(0, 0.05, 0.62, 0.24),
        ring(0.19, 0.11, 0.52, 206, 95, 0.002),
        rustle(0.19, 0.05, 0.58, 0.26),
        ring(0.38, 0.13, 0.56, 192, 88, 0.002),
        rustle(0.38, 0.055, 0.62, 0.22)
    ],
    coin: [
        rustle(0, 0.025, 0.48, 0.94),
        ring(0, 0.52, 0.3, 3120, 3105),
        ring(0.006, 0.44, 0.22, 4680, 4655),
        ring(0.07, 0.38, 0.18, 3960, 3940)
    ],
    scream: [
        rustle(0, 0.44, 0.58, 0.74, 0.014),
        ring(0, 0.46, 0.3, 1180, 890, 0.012),
        ring(0.008, 0.42, 0.24, 1670, 1220, 0.012),
        ring(0.015, 0.38, 0.18, 840, 620, 0.018)
    ],
    none: []
}
export function synthesize(id: Sound, rate: number) {
    const parts = Object.hasOwn(layers, id) ? layers[id] : []
    const out = new Float32Array(Math.ceil(Math.max(0, ...parts.map((s) => s.begin + s.span)) * rate))
    let seed = 313
    for (const layer of parts) {
        const start = Math.floor(layer.begin * rate),
            n = Math.floor(layer.span * rate),
            attack = Math.max(1, layer.attack * rate)
        let sample = 0,
            phase = 0
        for (let i = 0; i < n; i++) {
            const t = i / n
            if (layer.kind === 'noise') {
                seed = (Math.imul(seed, 1664525) + 1013904223) | 0
                sample += layer.color * (seed / 2147483648 - sample)
            } else {
                phase += (layer.frequency + (layer.end - layer.frequency) * t) * ((2 * Math.PI) / rate)
                sample = Math.sin(phase)
            }
            const env = i < attack ? i / attack : Math.pow(1 - (i - attack) / (n - attack), 3.5)
            out[start + i] += sample * env * layer.level
        }
    }
    for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i])
    return out
}
