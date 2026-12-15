import type { Chat } from '../storage/databaseTypes'
import { type Source, type recentScenes, sourceOf } from '../process/memory/memoryBook'
import { imageSeed, normalizeLook, type IllustrationLook } from './illustrations'

export type Scene = { id: string, scene: string, at?: number, source?: Source, attached: boolean }
export type Storyboard = { scenes: Scene[], look: IllustrationLook, seed: string }
export const maxScenes = 6

/** Resolve a stored target by stable identity. A turn number alone is not
 * sufficient after a swipe, branch, insert, or edit on another device. */
export function sceneTarget(chat: Chat, scene: Scene): number {
    const src = scene.source
    if (!src?.id) return -1
    const at = chat.message[scene.at]?.chatId === src.id ? scene.at : chat.message.findIndex(m => m.chatId === src.id)
    const row = chat.message[at]
    return row && !row.isComment && !row.disabled && sourceOf(row).hash === src.hash ? at : -1
}

export function compactBoard(board?: Storyboard): Storyboard {
    const scenes: Scene[] = []
    for (const entry of Array.isArray(board?.scenes) ? board.scenes.slice(0, maxScenes) : []) {
        if (!entry || typeof entry.id !== 'string' || !entry.id || entry.id.length > 160 ||
            scenes.some(i => i.id === entry.id) || typeof entry.scene !== 'string' || !entry.scene.trim()) continue
        const src = entry.source
        const source = src && typeof src.id === 'string' && src.id && src.id.length < 256 &&
            typeof src.hash === 'string' && src.hash.length < 100 ? { id: src.id, hash: src.hash } : undefined
        const at = Number.isSafeInteger(entry.at) && entry.at >= 0 ? entry.at : undefined
        scenes.push({ id: entry.id, scene: entry.scene.trim().slice(0, 4000), source, at, attached: !!(source && entry.attached === true) })
    }
    const seed = typeof board?.seed === 'string' && Number.isFinite(imageSeed(board.seed)) ? board.seed : ''
    return { scenes, look: normalizeLook(board?.look), seed }
}

export function suggestScenes(raw: unknown, lines: ReturnType<typeof recentScenes>, count: number, uuid: () => string) {
    const scenes: Scene[] = []
    if (!Array.isArray(raw) || !Number.isSafeInteger(count) || count < 1) return scenes
    for (const row of raw.slice(0, maxScenes)) {
        if (scenes.length === count) break
        if (!row || typeof row.scene !== 'string' || !row.scene.trim() || row.scene.length > 4000) continue
        const line = lines.find(l => l.at + 1 === row.turn)
        if (!line?.source || scenes.some(s => s.source.id === line.source.id)) continue
        scenes.push({ id: uuid(), at: line.at, source: { ...line.source }, scene: row.scene.trim(), attached: true })
    }
    return scenes.sort((a, b) => a.at - b.at)
}

export function canIllustrate(chat: Chat, scenes: Scene[]) {
    if (!scenes.length || scenes.length > maxScenes) return false
    const pending = new Set<string>()
    for (const scene of scenes) {
        if (!scene.scene.trim() || scene.scene.length > 4000) return false
        if (!scene.attached) continue
        if (sceneTarget(chat, scene) === -1 || pending.has(scene.source.id)) return false
        pending.add(scene.source.id)
    }
    return true
}

/** A completed image and removal of its saved draft form one chat save.
 * The remaining drafts survive a failed provider call or app restart. */
export function completeScene(chat: Chat, id: string) {
    const board = chat.postArt?.board
    if (!Array.isArray(board?.scenes) || !board.scenes.some(row => row?.id === id)) return
    const next = compactBoard(board)
    next.scenes = next.scenes.filter(s => s.id !== id)
    if (next.scenes.length) chat.postArt.board = next
    else delete chat.postArt.board
}
