import { appApi } from 'src/ts/native/shell'
import { preferredAddress } from './connectionMode'

export interface BrowserServerActive {
    url: string
    password: string
    fingerprint: string
    staleAddress?: boolean
}

export const browserServerState = $state<{
    active: BrowserServerActive | null
    addresses: string[]
    tailscaleDns: string | null
    address: string
    busy: boolean
    failed: boolean
    error: string
    loaded: boolean
}>({
    active: null,
    addresses: [],
    tailscaleDns: null,
    address: '',
    busy: false,
    failed: false,
    error: '',
    loaded: false,
})

async function runAction(action: 'status' | 'start' | 'stop', explicitAddress?: string): Promise<boolean> {
    if (browserServerState.busy) return false
    browserServerState.busy = true
    browserServerState.failed = false
    browserServerState.error = ''
    try {
        const targetAddr = explicitAddress ?? browserServerState.address
        const res = await appApi('/api/browser-server', { action, address: targetAddr })
        if (!res.ok || !Array.isArray(res.data?.addresses)) {
            browserServerState.failed = true
            browserServerState.error = typeof res.data?.error === 'string' ? res.data.error : ''
            return false
        }
        browserServerState.addresses = res.data.addresses
        browserServerState.tailscaleDns =
            typeof res.data.tailscaleDns === 'string' && res.data.tailscaleDns
                ? res.data.tailscaleDns
                : null
        browserServerState.address = preferredAddress(browserServerState.addresses, explicitAddress || browserServerState.address)
        browserServerState.active = res.data.active ?? null
        browserServerState.loaded = true
        return true
    } catch (err) {
        browserServerState.failed = true
        browserServerState.error = err instanceof Error ? err.message : String(err)
        return false
    } finally {
        browserServerState.busy = false
    }
}

export function refreshBrowserServer(): Promise<boolean> {
    return runAction('status')
}

export async function startBrowserServer(explicitAddress?: string): Promise<boolean> {
    if (!explicitAddress && !browserServerState.address && !browserServerState.loaded) {
        await runAction('status')
    }
    const addr = explicitAddress || browserServerState.address || preferredAddress(browserServerState.addresses, '')
    return runAction('start', addr)
}

export function stopBrowserServer(): Promise<boolean> {
    return runAction('stop')
}
