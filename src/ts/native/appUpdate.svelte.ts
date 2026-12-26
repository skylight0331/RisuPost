// In-app update, page side: asks the app shell (never anything else) whether
// a newer RisuPost is out, shows it, and passes "update now" on. The shell
// fixes the update address, checks signatures/hashes and asks the user
// natively before anything is installed (src-tauri/src/updater.rs,
// android AppUpdater.kt); this file holds no address and no install logic.
//   Windows: the server's /api/app/update* routes (shell token required).
//   Android: the RisuPostApp interface (updateStatus/checkUpdate/startUpdate).
//   iOS (experimental): the same routes as Windows, but only a new-version
//   notice; "install" makes the shell open the release page (no self-update).
// In a plain browser there is no shell and nothing here runs.
import { get } from 'svelte/store'
import { forageStorage } from '../globalApi.svelte'
import { language } from 'src/lang'
import { toolsBusy } from '../postTools/activity'
import { isAnyGenerating } from '../process/generationState'
import { newStorageFormatBlocking } from '../stores.svelte'
import { appApi, appShellKind } from './shell'
import {
    AUTO_CHECK_FIRST_MS, AUTO_CHECK_INTERVAL_MS, AUTO_CHECK_ON_RETURN_MS,
    autoCheckDue, installBlockReason, parseReleaseCatalog, parseUpdateStatus, versionSwitchBlockReason,
    type InstallBlock, type ReleaseCatalog, type UpdateStatus, type VersionSwitchBlock,
} from './appUpdateModel'

type AndroidUpdateBridge = {
    updateStatus?(): string
    checkUpdate?(force: boolean): void
    startUpdate?(): string
}

const SETTINGS_KEY = 'risupost-app-update-v1'
type Settings = { auto: boolean, lastAutoCheck: number | null, notifiedVersion: string | null }

function readSettings(): Settings {
    try {
        const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') ?? {}
        return {
            auto: raw.auto !== false,
            lastAutoCheck: typeof raw.lastAutoCheck === 'number' ? raw.lastAutoCheck : null,
            notifiedVersion: typeof raw.notifiedVersion === 'string' ? raw.notifiedVersion : null,
        }
    } catch {
        return { auto: true, lastAutoCheck: null, notifiedVersion: null }
    }
}
function writeSettings(s: Settings): void {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)) } catch { /* in memory only */ }
}

export const appUpdate = $state<{
    status: UpdateStatus | null
    dialogOpen: boolean
    /** Why "update now" did not start (shown in the dialog). */
    blocked: InstallBlock | null
    /** The shell answered the install request with something to show. */
    notice: string
    auto: boolean
    /** A "check now" from the settings page is running. */
    manualCheck: boolean
    /** Official GitHub releases available for version switch / downgrade. */
    releases: ReleaseCatalog | null
    loadingReleases: boolean
    releasesError: string
    switchBlocked: VersionSwitchBlock | null
    switchNotice: string
    switchingVersion: string | null
}>({
    status: null, dialogOpen: false, blocked: null, notice: '', auto: true, manualCheck: false,
    releases: null, loadingReleases: false, releasesError: '',
    switchBlocked: null, switchNotice: '', switchingVersion: null,
})

function androidBridge(): AndroidUpdateBridge | null {
    const bridge = (globalThis as { RisuPostApp?: AndroidUpdateBridge }).RisuPostApp
    return bridge && typeof bridge.updateStatus === 'function' ? bridge : null
}

function shellToken(): string {
    const token = (globalThis as { __RISUPOST_SHELL__?: { token?: unknown } }).__RISUPOST_SHELL__?.token
    return typeof token === 'string' ? token : ''
}

/** Whether this app can update itself (a shell with an updater). */
export function appUpdateSupported(): boolean {
    const kind = appShellKind()
    if (kind === 'android') return !!androidBridge()
    return (kind === 'windows' || kind === 'ios') && !!shellToken()
}

async function windowsCall(path: string, body?: unknown): Promise<unknown> {
    const headers: Record<string, string> = {
        'risu-auth': await forageStorage.createAuth(),
        'x-risupost-shell': shellToken(),
    }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) })
    if (!res.ok) return null
    return res.json().catch(() => null)
}

function androidStatus(): unknown {
    try { return JSON.parse(androidBridge()?.updateStatus?.() ?? 'null') } catch { return null }
}

function apply(raw: unknown): UpdateStatus | null {
    const status = parseUpdateStatus(raw)
    appUpdate.status = status
    if (status?.available) announce(status)
    return status
}

/** A new version gets one notification-center row (once per version). */
function announce(status: UpdateStatus): void {
    const version = status.available?.version
    if (!version) return
    const settings = readSettings()
    if (settings.notifiedVersion === version) return
    writeSettings({ ...settings, notifiedVersion: version })
    void import('../notifications/center.svelte').then(({ notify }) => {
        const t = language.appUpdate
        notify({
            kind: 'system', event: 'system.appUpdate', level: 'info',
            title: t.notifyTitle(version), body: t.notifyBody(status.current),
            target: { type: 'appUpdate' },
            mergeKey: `system.appUpdate:${version}`, mergeWindowMs: 30 * 24 * 3600_000,
        })
    }).catch(() => {})
}

export async function refreshUpdateStatus(): Promise<UpdateStatus | null> {
    try {
        if (appShellKind() === 'android') return apply(androidStatus())
        const kind = appShellKind()
        if ((kind === 'windows' || kind === 'ios') && shellToken()) return apply(await windowsCall('/api/app/update'))
    } catch { /* keep the last one */ }
    return appUpdate.status
}

let polling: ReturnType<typeof setTimeout> | null = null
function installError(error: { code?: string, message?: string }) {
    const known = (language.appUpdate.errors as Record<string, string>)?.[error.code ?? '']
    return known || error.message || language.appUpdate.errorUnknown
}

/** Follows a running check or download until it settles. */
function followProgress(): void {
    if (polling !== null) return
    const tick = async () => {
        // The native dialog can outlive a page lease. A late status read
        // that began before the dialog closed is not the final status.
        const awaitingAnswer = preparing
        const status = await refreshUpdateStatus()
        const phase = status?.phase
        if (awaitingAnswer || preparing || phase === 'checking' || phase === 'confirming' || phase === 'downloading' || phase === 'verifying' || phase === 'installing') {
            if (holding && Date.now() >= renewAfter) await holdSync(true)
            polling = setTimeout(tick, phase === 'confirming' ? 2000 : phase === 'checking' ? 1000 : 500)
        } else {
            polling = null
            appUpdate.manualCheck = false
            if (appUpdate.switchingVersion && status?.error) appUpdate.switchNotice = installError(status.error)
            appUpdate.switchingVersion = null
            if (holding) await holdSync(false)
            // "Already running" no longer holds once it settled.
            if (appUpdate.blocked === 'working') appUpdate.blocked = null
            if (appUpdate.switchBlocked === 'working') appUpdate.switchBlocked = null
        }
    }
    polling = setTimeout(tick, 400)
}

/** Asks the shell to check. `force`: the user pressed "check now". Failures stay quiet. */
export async function checkForAppUpdate(force = false): Promise<UpdateStatus | null> {
    if (!appUpdateSupported()) return null
    if (force) appUpdate.manualCheck = true
    try {
        if (appShellKind() === 'android') {
            androidBridge()?.checkUpdate?.(force)
            followProgress()
            return appUpdate.status
        }
        const status = apply(await windowsCall('/api/app/update/check', { force }))
        if (force) appUpdate.manualCheck = false
        return status
    } catch {
        if (force) appUpdate.manualCheck = false
        return appUpdate.status
    }
}

let preparing = false
let holding = false
let renewAfter = 0

// Serialize expiry renewal with a cancellation/release in the same tick.
let leaseRequest = Promise.resolve(true)
function holdSync(hold: boolean): Promise<boolean> {
    return leaseRequest = leaseRequest.then(() => requestHold(hold))
}

async function requestHold(hold: boolean): Promise<boolean> {
    try {
        const { syncApi } = await import('../sync/deviceSyncStatus.svelte')
        const result = await syncApi('/api/sync/update-hold', { hold })
        if (!result.ok || !result.data?.ok) return false
        holding = hold
        renewAfter = Date.now() + 45_000
        return true
    } catch { return false }
}

export function openAppUpdateDialog(): void {
    appUpdate.blocked = null
    appUpdate.notice = ''
    appUpdate.dialogOpen = true
    void refreshUpdateStatus()
}

export function closeAppUpdateDialog(): void {
    appUpdate.dialogOpen = false
}

/** Serialize taps while saving and handing off to the native installer. */
export async function startAppUpdate(): Promise<void> {
    if (preparing) return
    preparing = true
    try { await prepareAppUpdate() } finally { preparing = false }
}

async function prepareAppUpdate(): Promise<void> {
    appUpdate.notice = ''
    if (appShellKind() === 'ios') {
        // Nothing is installed in the app: the shell opens the release page.
        appUpdate.blocked = null
        try {
            const answer = await windowsCall('/api/app/update/install', {}) as { status?: string } | null
            if (answer?.status === 'none') appUpdate.notice = language.appUpdate.nothingToInstall
            else if (!answer?.status) appUpdate.notice = language.appUpdate.shellNoAnswer
        } catch {
            appUpdate.notice = language.appUpdate.shellNoAnswer
        }
        return
    }
    const status = await refreshUpdateStatus()
    const blocked = installBlockReason({ status, generating: get(isAnyGenerating) || get(toolsBusy) })
    appUpdate.blocked = blocked
    if (blocked) return
    // Every change made on this screen must have reached the server before
    // the app may close (the shell then has the server write it to disk).
    let saved = false
    // 0.8.6: on the new-storage-format notice the database never loaded and
    // no save loop runs: there is nothing to save (flushSaves would wait for a
    // loop that never starts and refuse the update).
    if (get(newStorageFormatBlocking)) saved = true
    else try {
        const { flushSaves } = await import('../globalApi.svelte')
        saved = await Promise.race([flushSaves(), new Promise<boolean>(r => setTimeout(() => r(false), 30_000))])
    } catch { saved = false }
    if (!saved) {
        appUpdate.blocked = 'unsaved'
        return
    }
    // The storage-format recovery screen has no loaded database or sync loop.
    if (!get(newStorageFormatBlocking) && !(await holdSync(true))) {
        appUpdate.blocked = 'syncing'
        return
    }
    if (get(isAnyGenerating) || get(toolsBusy)) {
        if (holding) await holdSync(false)
        appUpdate.blocked = 'generating'
        return
    }
    let running = false
    try {
        let answer: unknown = null
        if (appShellKind() === 'android') {
            answer = JSON.parse(androidBridge()?.startUpdate?.() ?? 'null')
        } else {
            followProgress()
            answer = await windowsCall('/api/app/update/install', {})
        }
        const state = (answer as { status?: string } | null)?.status
        if (state === 'generating') appUpdate.blocked = 'generating'
        else if (state === 'cancelled') appUpdate.notice = ''
        else if (state === 'none') appUpdate.notice = language.appUpdate.nothingToInstall
        else if (state === 'busy') { appUpdate.notice = language.appUpdate.alreadyRunning; running = true }
        else if (state === 'error') appUpdate.notice = installError(answer as { code?: string, message?: string })
        else if (!state) appUpdate.notice = language.appUpdate.shellNoAnswer
        else running = true
    } catch {
        appUpdate.notice = language.appUpdate.shellNoAnswer
    }
    if (!running && holding) await holdSync(false)
    followProgress()
}

/** Fetches the list of official GitHub releases (>= 0.9.0) via the local server. */
export async function fetchReleaseVersions(force = false): Promise<ReleaseCatalog | null> {
    if (appUpdate.loadingReleases) return appUpdate.releases
    appUpdate.loadingReleases = true
    appUpdate.releasesError = ''
    try {
        const res = await appApi(force ? '/api/app/update/releases?force=1' : '/api/app/update/releases')
        if (!res.ok) {
            const code = typeof res.data?.code === 'string' ? res.data.code : ''
            appUpdate.releasesError = code === 'RATE_LIMITED'
                ? language.appUpdate.versionSwitch.rateLimited
                : (typeof res.data?.error === 'string' && res.data.error) || language.appUpdate.versionSwitch.loadFailed
            return appUpdate.releases
        }
        const catalog = parseReleaseCatalog(res.data)
        if (!catalog) {
            appUpdate.releasesError = language.appUpdate.versionSwitch.loadFailed
            return appUpdate.releases
        }
        appUpdate.releases = catalog
        return catalog
    } catch {
        appUpdate.releasesError = language.appUpdate.versionSwitch.loadFailed
        return appUpdate.releases
    } finally {
        appUpdate.loadingReleases = false
    }
}

/**
 * Installs a chosen official release version (upgrade or downgrade) on Windows.
 * Uses the exact same flushSaves + holdSync + native confirmation + minisign
 * verification path as regular in-app updates.
 */
export async function startVersionSwitch(version: string): Promise<void> {
    if (preparing) return
    preparing = true
    appUpdate.switchBlocked = null
    appUpdate.switchNotice = ''
    try {
        if (appShellKind() !== 'windows' || !shellToken()) {
            appUpdate.switchNotice = language.appUpdate.versionSwitch.manualOnly
            return
        }
        const status = await refreshUpdateStatus()
        const current = status?.current ?? appUpdate.releases?.current ?? ''
        const blocked = versionSwitchBlockReason({
            status,
            generating: get(isAnyGenerating) || get(toolsBusy),
            current,
            target: version,
            minVersion: appUpdate.releases?.minVersion ?? '0.9.0',
        })
        appUpdate.switchBlocked = blocked
        if (blocked) return

        let saved = false
        if (get(newStorageFormatBlocking)) saved = true
        else try {
            const { flushSaves } = await import('../globalApi.svelte')
            saved = await Promise.race([flushSaves(), new Promise<boolean>(r => setTimeout(() => r(false), 30_000))])
        } catch { saved = false }
        if (!saved) {
            appUpdate.switchBlocked = 'unsaved'
            return
        }
        if (!get(newStorageFormatBlocking) && !(await holdSync(true))) {
            appUpdate.switchBlocked = 'syncing'
            return
        }
        if (get(isAnyGenerating) || get(toolsBusy)) {
            if (holding) await holdSync(false)
            appUpdate.switchBlocked = 'generating'
            return
        }

        appUpdate.switchingVersion = version
        followProgress()
        let running = false
        try {
            const answer = await windowsCall('/api/app/update/install-version', { version }) as {
                status?: string
                code?: string
                message?: string
            } | null
            const state = answer?.status
            if (state === 'started') {
                running = true
            } else if (state === 'cancelled') {
                appUpdate.switchNotice = ''
            } else if (state === 'busy') {
                appUpdate.switchNotice = language.appUpdate.alreadyRunning
                running = true
            } else if (state === 'error') {
                appUpdate.switchNotice = installError(answer)
            } else {
                appUpdate.switchNotice = language.appUpdate.shellNoAnswer
            }
        } catch {
            appUpdate.switchNotice = language.appUpdate.shellNoAnswer
        }
        if (!running) {
            appUpdate.switchingVersion = null
            if (holding) await holdSync(false)
        }
        followProgress()
    } finally {
        preparing = false
    }
}

export function setAutoUpdateCheck(enabled: boolean): void {
    appUpdate.auto = enabled
    writeSettings({ ...readSettings(), auto: enabled })
    if (enabled) void autoCheck(0)
}

async function autoCheck(minGapMs: number): Promise<void> {
    const settings = readSettings()
    const now = Date.now()
    if (!autoCheckDue({ enabled: settings.auto, lastAutoCheck: settings.lastAutoCheck, now, minGapMs })) return
    writeSettings({ ...settings, lastAutoCheck: now })
    await checkForAppUpdate(false)
}

let started = false
/** Called once the app has loaded. Nothing happens without an updating shell. */
export function startAppUpdateWatch(): void {
    if (started || !appUpdateSupported()) return
    started = true
    appUpdate.auto = readSettings().auto
    void refreshUpdateStatus()
    // Start-up: after the first screen settles; the shell skips a check it made minutes ago.
    setTimeout(() => { void autoCheck(0) }, AUTO_CHECK_FIRST_MS)
    setInterval(() => { void autoCheck(AUTO_CHECK_INTERVAL_MS) }, 15 * 60_000)
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void autoCheck(AUTO_CHECK_ON_RETURN_MS)
    })
}
