import { defaults, sceneFrom, sceneKey } from './pixel/catalog'
import type { Quality } from './pixel/raster'
import type { SceneryMode } from './scenery'
import type { StagePatch } from './stageSettings'

export type ChatPixelSettings = {
    enabled: boolean
    mode: Exclude<SceneryMode, 'off'>
    fallback: string
    fill: boolean
    motion: boolean
    dim: number
    blur: number
    quality: Quality
    weather: boolean
    scaleTime: boolean
}

export function chatPixelSettings(value?: Partial<ChatPixelSettings>): ChatPixelSettings {
    const mode = value?.mode
    const quality = value?.quality
    return {
        enabled: value?.enabled === true,
        mode: mode === 'tags' || mode === 'fixed' ? mode : 'auto',
        fallback: sceneKey(sceneFrom(value?.fallback) ?? defaults),
        fill: value?.fill !== false,
        motion: value?.motion !== false,
        dim: Number.isFinite(value?.dim) ? Math.round(Math.min(100, Math.max(0, value.dim))) : 64,
        blur: Number.isFinite(value?.blur) ? Math.round(Math.min(12, Math.max(0, value.blur)) * 2) / 2 : 0,
        quality: quality === 'economy' || quality === 'high' || quality === 'ultra' ? quality : 'auto',
        weather: value?.weather !== false,
        scaleTime: value?.scaleTime !== false
    }
}

// The device switch masks the stage without replacing saved room, cast or
// session choices. Interpret the old device-wide Off as an explicit opt-out.
type DeviceStage = { vnPixels?: boolean; production?: StagePatch }
export function novelPixelsEnabled(settings: DeviceStage) {
    return settings.vnPixels ?? settings.production?.scenery !== 'off'
}

export function novelPixelSwitch(settings: DeviceStage, enabled: boolean) {
    if (!enabled) return { vnPixels: false }
    const stage = settings.production ?? {}
    return {
        vnPixels: true,
        production: {
            ...stage,
            ...(stage.scenery === 'off' ? { scenery: 'auto' as const } : {}),
            fill: stage.fill ?? true
        }
    }
}
