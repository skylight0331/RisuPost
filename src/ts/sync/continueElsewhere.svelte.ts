// "Continue on another device": each device keeps one row in the synced
// risuPostDevices map (server/node/sync/entities.cjs splits it per device, so
// two devices never overwrite each other's row) saying which chat it last had
// open. The home screen offers the newest row of another device.
import { get } from 'svelte/store'
import { screenRest } from './screenRest.svelte'
import { CharEmotion, DBState, loadedStore, selIdState, settingsOpen } from "../stores.svelte"
import { deviceSyncState, summarizeDeviceSync } from "./deviceSyncStatus.svelte"

export const DEVICES_KEY = 'risuPostDevices'
export type DeviceRow = { chaId: string, chatId: string, at: number, name: string }

// A chat only passed through on the way to another is not worth a save (and
// a sync to every other device).
const RECORD_DELAY_MS = 1_200
const RESUME_KEY = 'risupost-handoff-destination'
type Target = Pick<DeviceRow, 'chaId' | 'chatId'>
let started = false

function currentTarget(): Target | null {
    const character = DBState.db?.characters?.[selIdState.selId]
    const chatId = character?.chats?.[character.chatPage ?? 0]?.id
    return character?.chaId && chatId ? { chaId: character.chaId, chatId } : null
}

/** Run synchronously before the save loop's pagehide and visibility hooks. */
export function recordOpenChat() {
    const target = currentTarget()
    const status = deviceSyncState.status
    if (!target || screenRest.resting || !status?.deviceId || summarizeDeviceSync(status, false) === 'none') return
    const { name, deviceId } = status
    const db = DBState.db as unknown as Record<string, Record<string, DeviceRow> | undefined>
    const rows = db[DEVICES_KEY]
    const row = rows?.[deviceId]
    const now = Date.now()
    if (row?.chaId === target.chaId && row?.chatId === target.chatId && row?.name === name && now - (row.at ?? 0) < 5 * 60_000) return
    db[DEVICES_KEY] = { ...(rows ?? {}), [deviceId]: { ...target, at: now, name } }
}

export function rememberDestination(target: Target) {
    try {
        sessionStorage.setItem(RESUME_KEY, JSON.stringify({ chaId: target.chaId, chatId: target.chatId, at: Date.now() }))
    } catch { /* the home screen can still open the row */ }
}

async function restoreDestination() {
    let dest: Target & { at: number }
    try {
        const raw = sessionStorage.getItem(RESUME_KEY)
        if (!raw || screenRest.resting || !get(loadedStore)) return
        sessionStorage.removeItem(RESUME_KEY)
        dest = JSON.parse(raw)
        if (!dest?.chaId || !dest.chatId || !(Date.now() - dest.at < 120_000)) return
    } catch { return }
    const { changeChar } = await import('../characters')
    const index = DBState.db.characters.findIndex(c => c?.chaId === dest.chaId && !c.trashTime)
    const character = DBState.db.characters[index]
    const chat = character?.chats.findIndex(c => c?.id === dest.chatId) ?? -1
    if (chat < 0 || screenRest.resting) return
    character.chatPage = chat
    changeChar(index, { reseter() { settingsOpen.set(false); CharEmotion.set({}) } })
}

export function startContinueTracking() {
    if (started || typeof window === 'undefined') return
    started = true
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') recordOpenChat()
    }, true)
    window.addEventListener('pagehide', recordOpenChat, true)
    loadedStore.subscribe(loaded => { if (loaded) void restoreDestination() })
    $effect.root(() => {
        // A status poll replaces the entire object. Depend on stable keys,
        // otherwise frequent sync progress would keep resetting the timer.
        const own = $derived(deviceSyncState.status?.deviceId)
        const paired = $derived(summarizeDeviceSync(deviceSyncState.status, false) !== 'none')
        const chaId = $derived(currentTarget()?.chaId)
        const chatId = $derived(currentTarget()?.chatId)
        $effect(() => {
            if (!own || !paired || !chaId || !chatId || screenRest.resting) return
            const timer = setTimeout(recordOpenChat, RECORD_DELAY_MS)
            return () => clearTimeout(timer)
        })
    })
}

/** The newest row of another device whose chat exists here, with where to find it. */
export function latestElsewhere(): (DeviceRow & { deviceId: string, charIndex: number, chatIndex: number, charName: string, chatName: string }) | null {
    const status = deviceSyncState.status
    const ownId = status?.deviceId
    // Other devices' rows come from the sync status (kept apart from the
    // database since 0.6.0); rows still in this page's database are older.
    const inDb = (DBState.db as unknown as Record<string, Record<string, DeviceRow> | undefined>)[DEVICES_KEY]
    const rows: Record<string, DeviceRow> = { ...(inDb ?? {}) }
    for (const [id, row] of Object.entries(status?.devices ?? {})) {
        if (row && typeof row === 'object' && (!rows[id] || (row.at ?? 0) >= (rows[id].at ?? 0))) rows[id] = row as DeviceRow
    }
    if (!ownId) return null
    const pairedIds = new Set<string>()
    for (const peer of status?.peers ?? []) pairedIds.add(peer.id)
    for (const inbound of status?.inbound ?? []) pairedIds.add(inbound.id)
    const ownAt = rows[ownId]?.at ?? 0
    const others = Object.entries(rows)
        .filter(([id, row]) => id !== ownId
            && (pairedIds.size === 0 || pairedIds.has(id))
            && row && typeof row.chaId === 'string' && typeof row.chatId === 'string'
            && (row.at ?? 0) > ownAt)
        .map(([deviceId, row]) => ({ ...row, deviceId }))
        .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    for (const row of others) {
        const charIndex = DBState.db.characters.findIndex(c => c?.chaId === row.chaId)
        const character = DBState.db.characters[charIndex]
        if (!character || character.trashTime) continue
        const chatIndex = character.chats?.findIndex(c => c?.id === row.chatId) ?? -1
        if (chatIndex < 0) continue
        return { ...row, charIndex, chatIndex, charName: character.name, chatName: character.chats[chatIndex].name }
    }
    return null
}
