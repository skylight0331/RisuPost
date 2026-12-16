// Optional RisuRealm toggle (per device, default off).
// When enabled, New UI exposes the Realm tab (Home · Realm · Characters · Settings).

export const REALM_ENABLED_KEY = 'risupost-realm-enabled'

export function parseRealmEnabled(stored: string | null | undefined): boolean {
    return stored === '1' || stored === 'true'
}

function readRealmEnabled(): boolean {
    try {
        return parseRealmEnabled(localStorage.getItem(REALM_ENABLED_KEY))
    } catch {
        return false
    }
}

export const realmMode = $state<{ enabled: boolean }>({ enabled: readRealmEnabled() })

export function setRealmEnabled(enabled: boolean) {
    realmMode.enabled = enabled
    try {
        if (enabled) {
            localStorage.setItem(REALM_ENABLED_KEY, '1')
        } else {
            localStorage.removeItem(REALM_ENABLED_KEY)
        }
    } catch {
        // Private window or blocked storage: keep in-memory for this session.
    }
}
