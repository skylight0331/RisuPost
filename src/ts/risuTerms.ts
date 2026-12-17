// Shared revision for the RisuPost client and its read-only Region entry.
// Keep the previous decision only for this exact version of the terms.
export const RISU_TOS_STORAGE_KEY = 'nodeOnlyRisuTos'
export const RISU_TOS_REVISION = '2026-04-11'

export function readRisuTosAccepted() {
    try { return localStorage.getItem(RISU_TOS_STORAGE_KEY) === RISU_TOS_REVISION }
    catch { return false }
}

export function rememberRisuTosAcceptance() {
    try { localStorage.setItem(RISU_TOS_STORAGE_KEY, RISU_TOS_REVISION) }
    catch { /* Keep consent in memory if storage is unavailable. */ }
}
