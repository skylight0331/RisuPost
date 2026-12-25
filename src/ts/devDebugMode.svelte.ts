// Device-local gate for RisuPost Developer Debug / Beta Test Mode.
// Pure leaf module (zero imports from src/) so every architectural layer
// (BASE, BARRELS, CORE, TOP, UI) can read `isDevDebugMode()` without cycles.

export const DEV_DEBUG_STORAGE_KEY = 'risupost:devDebugMode'
const DEV_DEBUG_PASSWORD = 'qwertyrisupost332'

function readStoredFlag(): boolean {
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(DEV_DEBUG_STORAGE_KEY) === '1'
    } catch {
        return false
    }
}

export const devDebugMode = $state({
    enabled: readStoredFlag(),
})

type DevDebugChangeListener = (enabled: boolean) => void
const changeListeners = new Set<DevDebugChangeListener>()
let serverSyncCallback: ((enabled: boolean) => void | Promise<void>) | null = null

export function isDevDebugMode(): boolean {
    return devDebugMode.enabled
}

export function verifyDevDebugPassword(input: string): boolean {
    return input === DEV_DEBUG_PASSWORD
}

export function onDevDebugChange(listener: DevDebugChangeListener): () => void {
    changeListeners.add(listener)
    return () => {
        changeListeners.delete(listener)
    }
}

export function registerDevDebugSync(fn: (enabled: boolean) => void | Promise<void>): void {
    serverSyncCallback = fn
    try {
        void fn(devDebugMode.enabled)
    } catch { /* best effort */ }
}

export function setDevDebugMode(enabled: boolean): void {
    const next = Boolean(enabled)
    if (devDebugMode.enabled === next) return
    devDebugMode.enabled = next
    try {
        if (typeof localStorage !== 'undefined') {
            if (next) localStorage.setItem(DEV_DEBUG_STORAGE_KEY, '1')
            else localStorage.removeItem(DEV_DEBUG_STORAGE_KEY)
        }
    } catch { /* ignore storage errors */ }
    for (const listener of [...changeListeners]) {
        try {
            listener(next)
        } catch { /* isolate listener errors */ }
    }
    if (serverSyncCallback) {
        try {
            void serverSyncCallback(next)
        } catch { /* best effort */ }
    }
}

export function enableDevDebugModeWithPassword(password: string): boolean {
    if (!verifyDevDebugPassword(password)) {
        return false
    }
    setDevDebugMode(true)
    return true
}
