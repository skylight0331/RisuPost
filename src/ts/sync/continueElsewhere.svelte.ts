// "Continue on another device": each device keeps one row in the synced
// risuPostDevices map (server/node/sync/entities.cjs splits it per device, so
// two devices never overwrite each other's row) saying which chat it last had
// open. The home screen offers the newest row of another device.
import { DBState, selIdState } from "../stores.svelte"
import { deviceSyncState, summarizeDeviceSync } from "./deviceSyncStatus.svelte"

export const DEVICES_KEY = 'risuPostDevices'
export type DeviceRow = { chaId: string, chatId: string, at: number, name: string }

// A chat only passed through on the way to another is not worth a save (and
// a sync to every other device).
const RECORD_DELAY_MS = 5_000

let started = false

export function startContinueTracking() {
    if (started || typeof window === 'undefined') return
    started = true
    $effect.root(() => {
        $effect(() => {
            const status = deviceSyncState.status
            const deviceId = status?.deviceId
            if (!deviceId || summarizeDeviceSync(status, false) === 'none') return
            const character = DBState.db?.characters?.[selIdState.selId]
            const chaId = character?.chaId
            const chatId = character?.chats?.[character.chatPage ?? 0]?.id
            if (!chaId || !chatId) return
            const name = status.name
            const timer = setTimeout(() => record(deviceId, name, chaId, chatId), RECORD_DELAY_MS)
            return () => clearTimeout(timer)
        })
    })
}

function record(deviceId: string, name: string, chaId: string, chatId: string) {
    const db = DBState.db as unknown as Record<string, Record<string, DeviceRow> | undefined>
    const rows = db[DEVICES_KEY]
    const row = rows?.[deviceId]
    if (row?.chaId === chaId && row?.chatId === chatId && row?.name === name) return
    db[DEVICES_KEY] = { ...(rows ?? {}), [deviceId]: { chaId, chatId, at: Date.now(), name } }
}

/** The newest row of another device whose chat exists here, with where to find it. */
export function latestElsewhere(): (DeviceRow & { charIndex: number, chatIndex: number, charName: string, chatName: string }) | null {
    const ownId = deviceSyncState.status?.deviceId
    // Other devices' rows come from the sync status (kept apart from the
    // database since 0.6.0); rows still in this page's database are older.
    const inDb = (DBState.db as unknown as Record<string, Record<string, DeviceRow> | undefined>)[DEVICES_KEY]
    const rows: Record<string, DeviceRow> = { ...(inDb ?? {}) }
    for (const [id, row] of Object.entries(deviceSyncState.status?.devices ?? {})) {
        if (row && typeof row === 'object' && (!rows[id] || (row.at ?? 0) >= (rows[id].at ?? 0))) rows[id] = row as DeviceRow
    }
    if (!ownId) return null
    const others = Object.entries(rows)
        .filter(([id, row]) => id !== ownId && row && typeof row.chaId === 'string' && typeof row.chatId === 'string')
        .map(([, row]) => row)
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
