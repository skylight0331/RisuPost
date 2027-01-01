import { v4 } from 'uuid'
import { extractCardFields, isValidBaseline, PROTECTED_FIELDS, type UpdateBaseline } from './characterUpdate'
import { readDevice, writeDevice } from './story/device'
import type { character } from './storage/databaseTypes'

export interface CharacterUpdateBackup {
    id: string
    chaId: string
    name: string
    createdAt: number
    source: string
    summary: string
    snapshot: Record<string, unknown>
}

export const characterUpdateModal = $state<{
    open: boolean
    targetIndex: number | null
    initialFiles: File[]
}>({
    open: false,
    targetIndex: null,
    initialFiles: []
})

export function openCharacterUpdate(targetIndex: number | null = null, initialFiles: File[] = []) {
    characterUpdateModal.targetIndex = targetIndex
    characterUpdateModal.initialFiles = initialFiles
    characterUpdateModal.open = true
}

export function closeCharacterUpdate() {
    characterUpdateModal.open = false
    characterUpdateModal.targetIndex = null
    characterUpdateModal.initialFiles = []
}

const MAX_BACKUPS = 10
const BASELINE_PREFIX = 'char-update:base:'
const BACKUP_LIST_KEY = 'char-update:backups'
const REMEMBER_KEY = 'char-update:remember'

async function readKey<T>(key: string): Promise<T | undefined> {
    if (typeof indexedDB !== 'undefined') {
        try {
            return await readDevice<T>(key)
        } catch {
            // fall back below
        }
    }
    try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
        return raw ? (JSON.parse(raw) as T) : undefined
    } catch {
        return undefined
    }
}

async function writeKey(key: string, value: unknown): Promise<void> {
    if (typeof indexedDB !== 'undefined') {
        await writeDevice(key, value)
        return
    }
    if (typeof localStorage !== 'undefined') {
        if (value === null) localStorage.removeItem(key)
        else localStorage.setItem(key, JSON.stringify(value))
    }
}

export async function getUpdateBaseline(chaId: string): Promise<UpdateBaseline | null> {
    if (!chaId) return null
    try {
        const value = await readKey<unknown>(BASELINE_PREFIX + chaId)
        return isValidBaseline(value) ? value : null
    } catch {
        return null
    }
}

export async function saveUpdateBaseline(chaId: string, baseline: UpdateBaseline): Promise<void> {
    if (!chaId) return
    try {
        await writeKey(BASELINE_PREFIX + chaId, JSON.parse(JSON.stringify(baseline)))
    } catch (e) {
        console.warn('[characterUpdate] failed to save baseline:', e)
    }
}

export async function getRememberedTarget(fileKey: string): Promise<string | null> {
    if (!fileKey) return null
    try {
        const map = (await readKey<Record<string, string>>(REMEMBER_KEY)) ?? {}
        return typeof map[fileKey] === 'string' ? map[fileKey] : null
    } catch {
        return null
    }
}

export async function saveRememberedTarget(fileKey: string, chaId: string): Promise<void> {
    if (!fileKey || !chaId) return
    try {
        const map = (await readKey<Record<string, string>>(REMEMBER_KEY)) ?? {}
        map[fileKey] = chaId
        const keys = Object.keys(map)
        if (keys.length > 200) {
            for (const old of keys.slice(0, keys.length - 200)) delete map[old]
        }
        await writeKey(REMEMBER_KEY, map)
    } catch {
        // best-effort remember map
    }
}

export async function listUpdateBackups(): Promise<CharacterUpdateBackup[]> {
    try {
        const list = await readKey<CharacterUpdateBackup[]>(BACKUP_LIST_KEY)
        return Array.isArray(list) ? list : []
    } catch {
        return []
    }
}

export async function saveUpdateBackup(
    char: character,
    source: string,
    summary: string
): Promise<CharacterUpdateBackup> {
    const entry: CharacterUpdateBackup = {
        id: v4(),
        chaId: char.chaId,
        name: char.name,
        createdAt: Date.now(),
        source,
        summary,
        snapshot: JSON.parse(JSON.stringify(extractCardFields(char)))
    }
    const list = await listUpdateBackups()
    const next = [entry, ...list].slice(0, MAX_BACKUPS)
    await writeKey(BACKUP_LIST_KEY, next)
    return entry
}

export async function removeUpdateBackup(id: string): Promise<void> {
    const list = await listUpdateBackups()
    await writeKey(
        BACKUP_LIST_KEY,
        list.filter((b) => b.id !== id)
    )
}

/** Restore a character's card definition from a pre-update backup while preserving all current chats & personal fields. */
export function buildRestoredCharacter(current: character, backup: CharacterUpdateBackup): character {
    const restored: character = { ...current }
    const restoredMap = restored as unknown as Record<string, unknown>
    const currentMap = current as unknown as Record<string, unknown>
    for (const key of Object.keys(restored)) {
        if (PROTECTED_FIELDS.has(key)) continue
        delete restoredMap[key]
    }
    for (const [key, val] of Object.entries(backup.snapshot)) {
        if (PROTECTED_FIELDS.has(key)) continue
        restoredMap[key] = JSON.parse(JSON.stringify(val))
    }
    for (const key of PROTECTED_FIELDS) {
        if (key in current) {
            restoredMap[key] = currentMap[key]
        }
    }
    delete (restored as Partial<character> & { additionalAssetManifest?: unknown }).additionalAssetManifest
    restored.lowLevelAccess = false
    return restored
}
