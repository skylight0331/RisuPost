import type { SyncStatus } from './deviceSyncStatus.svelte'

export type ConnectionMode = 'phone' | 'pair'
const key = 'risupost:connection-mode'

export function preferredConnection(status: SyncStatus | null, storage?: Pick<Storage,'getItem'>): ConnectionMode {
    let value: string
    try { value = (storage ?? localStorage).getItem(key) } catch { /* unavailable storage */ }
    if (value === 'phone' || value === 'pair') return value
    // An installed peer relationship is a deliberate choice. Never create a
    // new listener, pause a peer or take over a database during a migration.
    return status?.peers?.length || status?.inboundDevices || status?.inbound?.length ? 'pair' : 'phone'
}
export function rememberConnection(mode: ConnectionMode) {
    try { localStorage.setItem(key, mode) } catch { /* only this screen */ }
}

export function deviceRole(status: SyncStatus | null, screen: string, resting: boolean, offline = false) {
    if (resting) return 'inactive'
    if (offline) return 'unknown'
    if (!status?.activeDevice?.id || !status.deviceId) return 'unassigned'
    return status.activeDevice.id === status.deviceId && status.activeScreen === screen ? 'active' : 'inactive'
}

export function privateNetwork(address: string) {
    if (typeof address !== 'string' || !/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) return
    const octets = address.split('.').map(Number)
    if (octets.some(n => n > 255) || octets.join('.') !== address) return
    const [a,b] = octets
    if (a === 100 && b >= 64 && b < 128) return 'overlay'
    if (a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32)) return 'lan'
}

export function preferredAddress(ips: string[], previous?: string) {
    if (previous && ips.includes(previous) && privateNetwork(previous)) return previous
    return ips.find(ip => privateNetwork(ip) === 'overlay') ?? ips.find(ip => privateNetwork(ip) === 'lan') ?? ''
}

/** Paste the address shown by the phone. Only allow its private HTTPS
 * endpoint. Never put a password, a token, or a path in a saved address. */
export function phoneEndpoint(input: string): string | undefined {
    const m = /^(?:https:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::6137)?\/?$/i.exec(input.trim())
    if (!m || !privateNetwork(m[1])) return
    return 'https://' + m[1] + ':6137/'
}

/** Presentation only. The phone window never has a desktop shell token. */
export function inPhoneWindow(): boolean {
    return (globalThis as { __RISUPOST_PHONE_WINDOW__?: boolean }).__RISUPOST_PHONE_WINDOW__ === true
        && phoneEndpoint(location.origin) === location.origin + '/'
}

export function displayFingerprint(value: string): string {
    return value.match(/.{1,8}/g)?.join(' ') ?? ''
}
