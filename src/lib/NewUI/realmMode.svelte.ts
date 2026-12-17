// RisuRealm / RisuRegion tab visibility & beta toggle (per-device choice).

export const REALM_ENABLED_KEY = 'risupost-realm-enabled'
export const REGION_BETA_KEY = 'risupost-region-beta'

export function parseRealmEnabled(stored: string | null | undefined): boolean {
    return stored == null || stored === '1' || stored === 'true'
}

export function parseRegionBeta(stored: string | null | undefined): boolean {
    return stored === '1' || stored === 'true'
}

function readRealmEnabled(): boolean {
    try {
        return parseRealmEnabled(localStorage.getItem(REALM_ENABLED_KEY))
    } catch {
        return true
    }
}

function readRegionBeta(): boolean {
    try {
        return parseRegionBeta(localStorage.getItem(REGION_BETA_KEY))
    } catch {
        return false
    }
}

export const realmMode = $state<{ enabled: boolean, regionBeta: boolean }>({
    enabled: readRealmEnabled(),
    regionBeta: readRegionBeta(),
})

export function setRealmEnabled(enabled: boolean) {
    realmMode.enabled = enabled
    try {
        localStorage.setItem(REALM_ENABLED_KEY, enabled ? '1' : '0')
    } catch {
        // Private window or blocked storage: keep in-memory for this session.
    }
}

export function setRegionBeta(enabled: boolean) {
    realmMode.regionBeta = enabled
    try {
        localStorage.setItem(REGION_BETA_KEY, enabled ? '1' : '0')
    } catch {
        // Private window or blocked storage: keep in-memory for this session.
    }
}
