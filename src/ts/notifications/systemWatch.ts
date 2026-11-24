// System notices worth a second look, from places that otherwise show them
// only once (a banner on a settings page, a toast that slides away).
import { language } from '../../lang'
import { notify } from './center.svelte'
import { setNotificationSink, type ForwardedNotice } from './bridge'

const SEEN_KEY = 'risupost-notifications-system-v1'
const SYSTEM_PAGE = 22
const APP_PAGE = 31

type Seen = { selfTestAt?: number, dataMoveAt?: number }
function readSeen(): Seen {
    try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') ?? {} } catch { return {} }
}
function writeSeen(seen: Seen): void {
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)) } catch { /* in memory only */ }
}

type SelfTestResult = { ok?: boolean, startedAt?: number, error?: string, missingAssets?: number }

/** Announces a failed or incomplete backup self-check once per run. */
export function noteBackupSelfTest(last: SelfTestResult | null | undefined): void {
    try {
        if (!last || typeof last.startedAt !== 'number') return
        const seen = readSeen()
        if (seen.selfTestAt && seen.selfTestAt >= last.startedAt) return
        writeSeen({ ...seen, selfTestAt: last.startedAt })
        // The first look on this device only records where things stand,
        // unless that run already found a problem.
        const t = language.notifications
        const missing = typeof last.missingAssets === 'number' ? last.missingAssets : 0
        if (last.ok !== false && missing <= 0) return
        notify({
            kind: 'system', event: 'system.backupSelfTest', level: last.ok === false ? 'error' : 'warning',
            title: t.backupProblemTitle,
            body: last.ok === false ? t.backupFailedBody(String(last.error ?? '')) : t.backupMissingBody(missing),
            target: { type: 'settings', page: SYSTEM_PAGE },
            mergeKey: 'system.backupSelfTest', mergeWindowMs: 24 * 3600_000,
        })
    } catch { /* best effort */ }
}

async function checkBackupSelfTest(): Promise<void> {
    try {
        const { forageStorage } = await import('../globalApi.svelte')
        const auth = await forageStorage.createAuth()
        const res = await fetch('/api/maintenance/backup-selftest', { headers: { 'risu-auth': auth } })
        if (!res.ok) return
        const status = await res.json().catch(() => null) as { last?: SelfTestResult } | null
        noteBackupSelfTest(status?.last)
    } catch { /* no server route or offline */ }
}

async function checkDataMove(): Promise<void> {
    try {
        const { appShellKind, fetchAppInfo } = await import('../native/shell')
        if (!appShellKind()) return
        const info = await fetchAppInfo()
        const last = info?.lastResult
        if (!last || typeof last.at !== 'number') return
        const seen = readSeen()
        if (seen.dataMoveAt && seen.dataMoveAt >= last.at) return
        writeSeen({ ...seen, dataMoveAt: last.at })
        const t = language.notifications
        const title = !last.ok ? t.dataMoveFailedTitle : last.warning ? t.dataMoveWarningTitle : t.dataMoveDoneTitle
        notify({
            kind: 'system', event: 'system.dataMove', level: !last.ok ? 'error' : last.warning ? 'warning' : 'success',
            title, body: String((!last.ok ? last.message : last.warning) ?? info?.dataDir ?? ''),
            target: { type: 'settings', page: APP_PAGE },
        })
    } catch { /* not an app shell */ }
}

/** Multi-file import finished with failures (batchImport.ts). */
export function noteImportFailures(ok: number, failed: { name: string, reason: string }[]): void {
    try {
        if (failed.length === 0) return
        const t = language.notifications
        const first = failed[0] ? `${failed[0].name}: ${failed[0].reason}` : ''
        notify({
            kind: 'system', event: 'system.importFailed', level: 'error',
            title: t.importFailedTitle, body: t.importFailedBody(ok, failed.length, first),
            meta: { ok, failed: failed.length },
        }, { toast: false })
    } catch { /* best effort */ }
}

// Error toasts that slide away but matter later. Recorded only: the toast
// itself is already on screen.
const FORWARDED: Record<string, { kind: 'system' | 'generation', title: () => string }> = {
    'persist-failure': { kind: 'system', title: () => language.notifications.noticeSaveFailed },
    'chat-guard': { kind: 'system', title: () => language.notifications.noticeChatGuard },
    'model-job': { kind: 'generation', title: () => language.notifications.noticeBackgroundGeneration },
    plugin: { kind: 'system', title: () => language.notifications.noticePlugin },
    image: { kind: 'system', title: () => language.notifications.noticeImage },
    tts: { kind: 'system', title: () => language.notifications.noticeTts },
}

function onForwarded(notice: ForwardedNotice): void {
    const rule = notice.source ? FORWARDED[notice.source] : undefined
    if (!rule) return
    notify({
        kind: rule.kind, event: `notice.${notice.source}`, level: notice.level,
        title: rule.title(),
        // A stack trace is not worth keeping in the list.
        body: notice.description && !/\n\s*at\s/.test(notice.description) ? `${notice.message} — ${notice.description}` : notice.message,
        mergeKey: `notice.${notice.source}:${notice.message}`,
    }, { toast: false })
}

let started = false
export function startSystemWatch(): void {
    if (started) return
    started = true
    setNotificationSink(onForwarded)
    // After the first screen settles; then hourly for the scheduled self-check.
    setTimeout(() => { void checkBackupSelfTest(); void checkDataMove() }, 8000)
    setInterval(() => { if (document.visibilityState === 'visible') void checkBackupSelfTest() }, 3600_000)
}
