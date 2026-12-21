import { standaloneWeb } from 'src/ts/web/standalone'
import { appShellKind } from 'src/ts/native/shell'
import { forageStorage } from 'src/ts/globalApi.svelte'

const PUSH_SW_PATH = '/push-sw.js'
const PREF_KEY = 'risupost-web-push-enabled'

export function isWebPushSupported(): boolean {
    if (typeof window === 'undefined' || standaloneWeb) return false
    // Native desktop/mobile shells already have native OS notifications; Web Push is for browser & iOS Safari PWA clients.
    if (appShellKind()) return false
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export function isWebPushServerAvailable(): boolean {
    return typeof window !== 'undefined' && !standaloneWeb
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
    const rawData = atob(base64)
    const output = new Uint8Array(rawData.length)
    for (let i = 0; i < rawData.length; i++) {
        output[i] = rawData.charCodeAt(i)
    }
    return output
}

async function getPushRegistration(): Promise<ServiceWorkerRegistration | null> {
    if (!('serviceWorker' in navigator)) return null
    const existing = await navigator.serviceWorker.getRegistration(PUSH_SW_PATH)
    if (existing) return existing
    return navigator.serviceWorker.register(PUSH_SW_PATH, { scope: '/' })
}

export async function getWebPushStatus(): Promise<{
    supported: boolean
    subscribed: boolean
    permission: NotificationPermission | 'unsupported'
    endpoint?: string
}> {
    if (!isWebPushSupported()) {
        return { supported: false, subscribed: false, permission: 'unsupported' }
    }
    try {
        const reg = await navigator.serviceWorker.getRegistration(PUSH_SW_PATH)
            ?? await navigator.serviceWorker.getRegistration()
        const sub = await reg?.pushManager?.getSubscription()
        return {
            supported: true,
            subscribed: !!sub,
            permission: Notification.permission,
            endpoint: sub?.endpoint,
        }
    } catch {
        return { supported: true, subscribed: false, permission: Notification.permission }
    }
}

export async function subscribeWebPush(): Promise<{ ok: boolean; error?: string }> {
    if (!isWebPushSupported()) {
        return { ok: false, error: '이 브라우저에서는 Web Push를 지원하지 않습니다. iOS에서는 Safari 공유 → 홈 화면에 추가 후 웹 앱으로 열어 주세요.' }
    }
    try {
        const perm = await Notification.requestPermission()
        if (perm !== 'granted') {
            return { ok: false, error: '알림 권한이 거부되었습니다.' }
        }
        const auth = await forageStorage.createAuth()
        const keyRes = await fetch('/api/push/vapid-public-key', {
            headers: { 'risu-auth': auth },
        })
        if (!keyRes.ok) {
            return { ok: false, error: `VAPID 공개키를 가져오지 못했습니다 (HTTP ${keyRes.status})` }
        }
        const keyJson = await keyRes.json()
        const publicKey = String(keyJson?.publicKey || '')
        if (!publicKey) return { ok: false, error: '서버 VAPID 키가 비어 있습니다.' }

        const reg = await getPushRegistration()
        if (!reg) return { ok: false, error: 'Service Worker 등록에 실패했습니다.' }
        await navigator.serviceWorker.ready

        let sub = await reg.pushManager.getSubscription()
        if (!sub) {
            sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
            })
        }
        const raw = sub.toJSON()
        const saveRes = await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'risu-auth': auth },
            body: JSON.stringify({
                endpoint: sub.endpoint,
                keys: raw.keys,
                label: navigator.userAgent.slice(0, 80),
            }),
        })
        if (!saveRes.ok) {
            return { ok: false, error: `구독 저장 실패 (HTTP ${saveRes.status})` }
        }
        try { localStorage.setItem(PREF_KEY, '1') } catch { /* ignore */ }
        return { ok: true }
    } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
}

export async function unsubscribeWebPush(): Promise<{ ok: boolean; error?: string }> {
    try {
        const reg = await navigator.serviceWorker.getRegistration(PUSH_SW_PATH)
            ?? await navigator.serviceWorker.getRegistration()
        const sub = await reg?.pushManager?.getSubscription()
        if (sub) {
            const auth = await forageStorage.createAuth()
            await fetch('/api/push/unsubscribe', {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'risu-auth': auth },
                body: JSON.stringify({ endpoint: sub.endpoint }),
            }).catch(() => {})
            await sub.unsubscribe()
        }
        try { localStorage.removeItem(PREF_KEY) } catch { /* ignore */ }
        return { ok: true }
    } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
}

export async function sendTestWebPush(): Promise<{ ok: boolean; sent?: number; failed?: number; error?: string }> {
    try {
        const auth = await forageStorage.createAuth()
        const res = await fetch('/api/push/test', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'risu-auth': auth },
            body: '{}',
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) return { ok: false, error: json?.error || `HTTP ${res.status}` }
        return { ok: true, sent: json.sent ?? 0, failed: json.failed ?? 0 }
    } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
}

/**
 * Triggers a server-side Web Push broadcast to any subscribed browser/iOS PWA
 * devices when an AI reply finishes. Best-effort and never throws.
 */
export async function notifyWebPush(title: string, body: string, tag?: string): Promise<void> {
    if (!isWebPushServerAvailable()) return
    try {
        const auth = await forageStorage.createAuth()
        await fetch('/api/push/notify', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'risu-auth': auth },
            body: JSON.stringify({
                title: title || 'RisuPost',
                body: body.replace(/\s+/g, ' ').trim().slice(0, 240),
                tag: tag || 'risupost-reply',
                url: '/',
            }),
        })
    } catch { /* best effort */ }
}
