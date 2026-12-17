// RisuRegion tab visibility is a per-device preference.

export const REALM_ENABLED_KEY = 'risupost-realm-enabled'

export function parseRealmEnabled(stored: string | null | undefined): boolean {
    return stored == null || stored === '1' || stored === 'true'
}

// v1.3.4 promotes RisuRegion to Explore. Re-enable once, then respect later opt-outs.
const EXPLORE_MIGRATION = 'risupost-explore-initialized-v1'
export function readRealmEnabled(): boolean {
    try {
        if (localStorage.getItem(EXPLORE_MIGRATION) !== '1') {
            localStorage.setItem(REALM_ENABLED_KEY, '1')
            localStorage.setItem(EXPLORE_MIGRATION, '1')
            return true
        }
        return parseRealmEnabled(localStorage.getItem(REALM_ENABLED_KEY))
    } catch {
        return true
    }
}

export const realmMode = $state({
    enabled: readRealmEnabled(),
})

export function setRealmEnabled(enabled: boolean) {
    realmMode.enabled = enabled
    try {
        localStorage.setItem(REALM_ENABLED_KEY, enabled ? '1' : '0')
    } catch {
        // Private window or blocked storage: keep in-memory for this session.
    }
}
