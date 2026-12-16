import { writable } from 'svelte/store'
import { webBase } from './standalone'

type Status = 'starting' | 'saving' | 'ready' | 'unavailable' | 'update'
export const offlineState = writable<{ status: Status, done?: number, total?: number }>({ status: 'starting' })
let registration: ServiceWorkerRegistration
export const webBootProblem = writable(false)
export const restoreRequested = writable(false)
let listener = false
let applying = false

export async function registerOffline() {
    const sw = navigator.serviceWorker
    if (!sw) { offlineState.set({ status: 'unavailable' }); return }
    const check = () => sw.controller?.postMessage({ type: 'offline-check' })
    if (!listener) {
        listener = true
        sw.addEventListener('message', event => {
            const info = event.data
            if (info?.type === 'offline-progress' && !sw.controller) offlineState.set({ status: 'saving', done: info.done, total: info.total })
            if (info?.type === 'offline-check' && event.source === sw.controller && !registration?.waiting)
                offlineState.set({ status: info.ready ? 'ready' : 'unavailable' })
        })
        sw.addEventListener('controllerchange', () => {
            if (applying) location.reload()
            else check()
        })
    }
    // A cached launch may already be controlled even if the browser needs
    // the network to register or revalidate the script. Ask that worker first.
    if (sw.controller) check()
    try {
        registration = await sw.register(webBase + 'app-worker.js', { scope: webBase, updateViaCache: 'none' })
        const observe = () => {
            const worker = registration.installing
            if (!worker) return
            worker.addEventListener('statechange', () => {
                if (worker.state === 'installed' && sw.controller) offlineState.set({ status: 'update' })
                if (worker.state === 'redundant' && !sw.controller) offlineState.set({ status: 'unavailable' })
            })
        }
        registration.addEventListener('updatefound', observe)
        observe()
        if (registration.waiting && sw.controller) offlineState.set({ status: 'update' })
        else if (!sw.controller) void sw.ready.then(check)
    } catch {
        if (sw.controller) check()
        else offlineState.set({ status: 'unavailable' })
    }
}

export async function applyWebUpdate() {
    if (!registration?.waiting) return registerOffline()
    const { flushSaves } = await import('../storage/saveLoop.svelte')
    const { suppressUnloadPrompt } = await import('../../preload')
    if (!(await flushSaves())) throw Error('Save incomplete')
    suppressUnloadPrompt()
    applying = true
    registration.waiting.postMessage({ type: 'apply-update' })
}
