import { directorRoute, type DirectorRoute } from './directorRoute'
import type { Quality } from './pixel/raster'
import type { SceneryMode } from './scenery'
import { defaults, sceneKey } from './pixel/catalog'

export type Curtain = 'off' | 'cover' | 'lineup' | 'book' | 'archive' | 'minimal'
export type Reveal = 'type' | 'lift' | 'fade' | 'bounce' | 'focus' | 'glitch'
export type Genre = 'balanced' | 'campus' | 'action' | 'cinema' | 'mystery' | 'fantasy' | 'daily'
export type Wave = 'sine' | 'triangle' | 'square'
export type AudioBus = 'key' | 'fx' | 'room' | 'entry' | 'skill'
export type SpellKind =
    | 'fire'
    | 'water'
    | 'storm'
    | 'nature'
    | 'light'
    | 'shadow'
    | 'arcane'
    | 'intellect'
    | 'psyche'
    | 'physique'
    | 'motorics'
export type SpellLook = 'burst' | 'rain' | 'halo' | 'stars' | 'mist' | 'off'
export const spellDefaults: Record<SpellKind, SpellLook> = {
    fire: 'burst',
    water: 'rain',
    storm: 'burst',
    nature: 'mist',
    light: 'halo',
    shadow: 'mist',
    arcane: 'stars',
    intellect: 'mist',
    psyche: 'halo',
    physique: 'burst',
    motorics: 'rain'
}
export const productionDefaults = {
    textSize: 21,
    textDelay: 18,
    textWait: 3.5,
    textOpacity: 85,
    palette: 'original' as 'original' | 'ink' | 'rose' | 'lagoon' | 'dawn' | 'lilac' | 'amber',
    scenery: 'auto' as SceneryMode,
    fallback: sceneKey(defaults),
    quality: 'auto' as Quality,
    focus: -1,
    zoom: 100,
    scaleTime: true,
    weather: true,
    strength: 100,
    speed: 100,
    fps: 15,
    preferPixel: false,
    nightAdapt: true,
    fill: false,
    backdrop: 'dark' as 'dark' | 'asset' | 'illustration',
    backdropAsset: '',
    backgroundY: 36,
    grading: true,
    dim: 52,
    blur: 0,
    vignette: 36,
    letterbox: false,
    bars: 6,
    feather: 6,
    intro: 'off' as Curtain,
    waiting: 'same' as 'same' | Curtain,
    introArt: true,
    memory: true,
    reveal: 'type' as Reveal,
    pause: 280,
    rhythm: true,
    emphasis: 'auto' as 'auto' | 'marked' | 'off',
    shake: 38,
    spells: true,
    spellFont: 'serif' as 'serif' | 'brush' | 'sans' | 'book',
    spellColor: 'category' as 'category' | 'gold',
    spellFx: true,
    spellStrength: 60,
    spellSpeed: 100,
    spellLooks: spellDefaults,
    master: 60,
    key: 18,
    fx: 58,
    room: 16,
    ambience: 'auto' as 'auto' | 'drizzle' | 'downpour' | 'wave' | 'wind' | 'hush',
    skill: 55,
    entry: 28,
    pitch: 365,
    gap: 67,
    wave: 'triangle' as Wave,
    perSpeaker: true,
    tts: false,
    ttsPace: 100,
    ttsVolume: 90,
    narrationVoice: '',
    cast: 2 as 1 | 2 | 3,
    retain: true,
    includeUser: false,
    silhouettes: true,
    extras: 'talk' as 'one' | 'talk' | 'hold',
    extraAsset: true,
    neutral: true,
    align: 'height' as 'height' | 'head' | 'native',
    headSize: 26,
    headTop: 6,
    center: true,
    minScale: 60,
    maxScale: 220,
    inactive: 52,
    listenBlur: 1.5,
    depthBlur: 3,
    fade: 8,
    enlarge: 4,
    react: true,
    puppet: true,
    breathing: true,
    sway: true,
    tilt: true,
    body: 50,
    touch: false,
    showContacts: false,
    knockout: true,
    cutStrength: 'normal' as 'weak' | 'normal' | 'strong',
    threshold: 38,
    trim: 0,
    grow: 0,
    outline: 4,
    outlineColor: '#ffffff',
    featherMask: 1,
    effects: 68,
    calm: 'system' as 'system' | 'always' | 'never',
    reactions: true,
    sequence: true,
    bubbles: true,
    fullCG: true,
    drift: true,
    hold: true,
    waitIllustration: false,
    placeCard: true,
    nameCard: false,
    phone: true,
    genre: 'balanced' as Genre,
    slot: 'submodel' as DirectorRoute,
    waitDirector: true,
    proposals: true,
    directorLore: false,
    camera: true,
    gestures: true,
    replyAtEnd: true,
    readOnlySkip: true,
    swipe: true,
    wheel: false,
    rightClick: true,
    gamepad: false,
    ripple: 'spark' as 'spark' | 'bang' | 'off',
    caption: 'auto' as 'auto' | 'left' | 'center',
    bodyFont: 'stage' as 'stage' | 'serif' | 'sans' | 'system',
    lineHeight: 172
}
export type StageSettings = typeof productionDefaults
export type StagePatch = Partial<StageSettings>

export function backdropDim(config: StageSettings, time?: string) {
    if (!config.grading) return 0
    const night = config.scaleTime && config.nightAdapt && ['blue', 'night', 'midnight', 'predawn'].includes(time)
    return (Math.min(100, Math.max(0, config.dim)) / 100) * (night ? 0.75 : 1)
}
export type MarkStroke = { restore: boolean; size: number; xy: number[] }
export type Artist = {
    contacts?: Record<string, import('./touchRegions').Contact[]>
    shape?: 'male' | 'female' | 'neutral'
    clothes?: import('./standCostume').Clothes
    alias?: string
    custom?: string
    asset?: string
    face?: string
    slot?: 'left' | 'middle' | 'right'
    mirror?: boolean
    zoom?: number
    y?: number
    x?: number
    cut?: 'inherit' | 'remove' | 'keep'
    cutStrength?: 'weak' | 'normal' | 'strong'
    threshold?: number
    grow?: number
    trim?: number
    outline?: number
    outlineColor?: string
    featherMask?: number
    pitch?: number
    wave?: Wave
    voice?: string
    hidden?: boolean
}
export type Playbook = {
    instructions?: string
    touchNotes?: string
    outlineGuide?: string
    settings?: StagePatch
    artists?: Record<string, Artist>
    masks?: Record<string, MarkStroke[]>
    audio?: Partial<Record<AudioBus | `fx-${string}` | `room-${string}`, { name: string; url: string }>>
}
export function combinedSettings(...sources: StagePatch[]): StageSettings {
    const config = { ...productionDefaults }
    for (const source of sources) {
        if (!source) continue
        for (const key of Object.keys(productionDefaults) as (keyof StageSettings)[]) {
            if (source[key] !== undefined && typeof source[key] === typeof productionDefaults[key]) {
                if (key === 'spellLooks') config.spellLooks = { ...config.spellLooks, ...source.spellLooks }
                else Object.assign(config, { [key]: source[key] })
            }
        }
    }
    config.slot = directorRoute(config.slot)
    return config
}
