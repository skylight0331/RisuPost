// 0.9.0 R11: the server's storage format, page side (Settings → System →
// Backups → "Storage format"). The server API is
// server/rust/crates/server/src/routes/db.rs (`storage_format_*`):
//   GET  /api/db/storage-format          → StorageFormatStatus
//   POST /api/db/storage-format/revert   → { ok, skippedSnapshots, status }
//   POST /api/db/storage-format/setting  { format?, resetAttempts? } → { ok, appliesAtNextStart, status }
// The two POSTs need an active session (423 otherwise), like other writes.
// `wanted` and `startNote` describe the CURRENT start: a setting change shows
// only after the next start, so the page remembers what it asked for.
import { forageStorage } from './forageStorage'
import { isUserActive } from './nodeStorage'

export type StorageFormat = 'legacy' | 'rows'

export interface MigrationAttempts {
    tries?: number
    startedAt?: number
    failedAt?: number
    error?: string
}

export interface StorageFormatStatus {
    format: StorageFormat
    /** The folder is in a format this build cannot open (the 0.8.6 guard's case). */
    locked: boolean
    /** Whether THIS start was to move an old-format folder (environment, else setting, else default). */
    wanted: StorageFormat
    startNote: string | null
    lastMigrationFailure: MigrationAttempts | null
    legacyKept?: number | null
    rows?: { verifyMismatches?: number } | null
    // Since the storage-format status fields (doc_rows.rs `StartNote`,
    // `note_code`; db.rs `storage_status`). Absent on the first 0.9.0 builds.
    /** The stored setting, read at every request (null: never set). */
    setting?: StorageFormat | null
    /** `RISUPOST_DOC_FORMAT` as the start read it (null: not set). It wins over the setting. */
    formatFromEnv?: StorageFormat | null
    startNoteCode?: StartNoteCode | null
    startNoteData?: StartNoteData | null
    /** The last revert of this server run (kept in memory only; null after a restart). */
    lastRevert?: LastRevert | null
}

export type StartNoteCode = 'migrated' | 'discardedUnfinished' | 'gaveUp' | 'skippedMemory' | 'skippedSpace' | 'skippedOldData' | 'failed' | 'rowsMissing'

export interface StartNoteData {
    freeBytes?: number | null
    needBytes?: number | null
    docBytes?: number | null
    limitBytes?: number | null
    tries?: number | null
    max?: number | null
}

export interface LastRevert {
    ok: boolean
    startedAt?: number
    finishedAt?: number
    skippedSnapshots?: string[]
    error?: string | null
}

/** The server gives up moving the folder after this many failed or cut-off attempts (doc_rows.rs MAX_TRIES). */
export const MAX_MIGRATION_TRIES = 3

export type LoadResult =
    | { kind: 'ok'; status: StorageFormatStatus }
    /** The server has no such API (before 0.9.0): the section is not shown. */
    | { kind: 'unsupported' }
    | { kind: 'error'; status: number | null; message: string }

export class StorageFormatRequestError extends Error {
    constructor(readonly status: number | null, message: string) {
        super(message)
        this.name = 'StorageFormatRequestError'
    }
}

async function headers(json: boolean): Promise<Headers> {
    const h = new Headers()
    h.set('risu-auth', await forageStorage.createAuth())
    h.set('x-session-id', await forageStorage.getSessionId())
    if (isUserActive()) h.set('x-user-active', '1')
    if (json) h.set('content-type', 'application/json')
    return h
}

async function errorText(res: Response): Promise<string> {
    try {
        const body = await res.clone().json()
        if (typeof body?.error === 'string' && body.error) return body.error
    } catch { /* not JSON */ }
    return `HTTP ${res.status}`
}

function isStatus(v: unknown): v is StorageFormatStatus {
    const s = v as StorageFormatStatus
    return !!s && typeof s === 'object' && (s.format === 'legacy' || s.format === 'rows')
}

export async function loadStorageFormat(fetchFn: typeof fetch = fetch): Promise<LoadResult> {
    let res: Response
    try {
        res = await fetchFn('/api/db/storage-format', { headers: await headers(false) })
    } catch (err) {
        return { kind: 'error', status: null, message: err instanceof Error ? err.message : String(err) }
    }
    if (res.status === 404 || res.status === 405 || res.status === 501) return { kind: 'unsupported' }
    if (!res.ok) return { kind: 'error', status: res.status, message: await errorText(res) }
    let body: unknown
    try {
        body = await res.json()
    } catch {
        // An older server can answer an unknown path with the app page (HTML).
        return { kind: 'unsupported' }
    }
    if (!isStatus(body)) return { kind: 'unsupported' }
    return { kind: 'ok', status: body }
}

async function post<T>(path: string, body: unknown, fetchFn: typeof fetch): Promise<T> {
    let res: Response
    try {
        res = await fetchFn(path, { method: 'POST', headers: await headers(true), body: JSON.stringify(body) })
    } catch (err) {
        throw new StorageFormatRequestError(null, err instanceof Error ? err.message : String(err))
    }
    if (!res.ok) throw new StorageFormatRequestError(res.status, await errorText(res))
    return await res.json() as T
}

export interface RevertResult {
    ok: boolean
    skippedSnapshots: string[]
    status: StorageFormatStatus
}

let revertInFlight: Promise<RevertResult> | null = null

/** "Back to the old format". One at a time: a second call while one runs gets the same promise. */
export function revertStorageFormat(fetchFn: typeof fetch = fetch): Promise<RevertResult> {
    if (revertInFlight) return revertInFlight
    const run = (async () => {
        const r = await post<RevertResult>('/api/db/storage-format/revert', {}, fetchFn)
        return { ...r, skippedSnapshots: Array.isArray(r?.skippedSnapshots) ? r.skippedSnapshots : [] }
    })()
    revertInFlight = run
    void run.then(() => { revertInFlight = null }, () => { revertInFlight = null })
    return run
}

export function isRevertRunning(): boolean {
    return revertInFlight !== null
}

export interface SettingResult {
    ok: boolean
    appliesAtNextStart: boolean
    status: StorageFormatStatus
}

export function changeStorageFormatSetting(
    change: { format?: StorageFormat; resetAttempts?: true },
    fetchFn: typeof fetch = fetch,
): Promise<SettingResult> {
    return post<SettingResult>('/api/db/storage-format/setting', change, fetchFn)
}

// ── What the start did, in kinds the page words for people ─────────────────

export type StartNoteKind =
    | { kind: 'none' }
    | { kind: 'migrated' }
    | { kind: 'discardedUnfinished' }
    | { kind: 'gaveUp'; tries: number | null; max: number | null }
    /** Not enough free memory (free/need), or the free memory is not known and the document is over `limitBytes`. */
    | { kind: 'skippedMemory'; freeBytes: number | null; needBytes: number | null; docBytes: number | null; limitBytes: number | null }
    | { kind: 'skippedSpace'; freeBytes: number | null; needBytes: number | null }
    | { kind: 'skippedOldData' }
    | { kind: 'skippedOther'; detail: string }
    | { kind: 'failed'; detail: string; tries: number | null; max: number | null }
    | { kind: 'rowsMissing' }
    | { kind: 'other'; detail: string }

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const MB = 1024 * 1024

/**
 * What this start did. Uses `startNoteCode` / `startNoteData` when the server
 * sends them; an older server only has the sentence (`startNote`), read by
 * its wording (doc_store.rs `open_with`, doc_rows.rs `migrate_inner`).
 */
export function startNoteOf(status: Pick<StorageFormatStatus, 'startNote' | 'startNoteCode' | 'startNoteData'> | null | undefined): StartNoteKind {
    if (!status) return { kind: 'none' }
    const code = status.startNoteCode
    if (code) {
        const d = status.startNoteData ?? {}
        const failedDetail = (status.startNote ?? '').replace(/^migration failed: /, '')
        switch (code) {
            case 'migrated': return { kind: 'migrated' }
            case 'discardedUnfinished': return { kind: 'discardedUnfinished' }
            case 'gaveUp': return { kind: 'gaveUp', tries: num(d.tries), max: num(d.max) }
            case 'skippedMemory': return { kind: 'skippedMemory', freeBytes: num(d.freeBytes), needBytes: num(d.needBytes), docBytes: num(d.docBytes), limitBytes: num(d.limitBytes) }
            case 'skippedSpace': return { kind: 'skippedSpace', freeBytes: num(d.freeBytes), needBytes: num(d.needBytes) }
            case 'skippedOldData': return { kind: 'skippedOldData' }
            case 'failed': return { kind: 'failed', detail: failedDetail, tries: num(d.tries), max: num(d.max) }
            case 'rowsMissing': return { kind: 'rowsMissing' }
        }
    }
    return classifyStartNote(status.startNote)
}

/** The sentence alone (servers without `startNoteCode`). */
export function classifyStartNote(note: string | null | undefined): StartNoteKind {
    if (!note) return { kind: 'none' }
    if (note === 'migrated') return { kind: 'migrated' }
    if (note === 'an unfinished migration was discarded') return { kind: 'discardedUnfinished' }
    if (note.startsWith('migration not retried')) return { kind: 'gaveUp', tries: null, max: null }
    if (note === 'row format without its rows') return { kind: 'rowsMissing' }
    const skipped = note.match(/^migration skipped: (.*)$/s)
    if (skipped) {
        const why = skipped[1]
        if (/free memory/.test(why)) {
            const m = why.match(/\((\d+) MB free, about (\d+) MB needed for a (\d+) MB/)
            const l = why.match(/document \((\d+) MB\) is over the (\d+) MB limit/)
            return {
                kind: 'skippedMemory',
                freeBytes: m ? Number(m[1]) * MB : null,
                needBytes: m ? Number(m[2]) * MB : null,
                docBytes: m ? Number(m[3]) * MB : l ? Number(l[1]) * MB : null,
                limitBytes: l ? Number(l[2]) * MB : null,
            }
        }
        if (/free space/.test(why)) {
            const m = why.match(/\((\d+) bytes free, (\d+) needed\)/)
            return { kind: 'skippedSpace', freeBytes: m ? Number(m[1]) : null, needBytes: m ? Number(m[2]) : null }
        }
        if (/REMOTE blocks/.test(why)) return { kind: 'skippedOldData' }
        return { kind: 'skippedOther', detail: why }
    }
    const failed = note.match(/^migration (?:failed: (.*)|stopped at a failpoint)$/s)
    if (failed) return { kind: 'failed', detail: failed[1] ?? note, tries: null, max: null }
    return { kind: 'other', detail: note }
}

/** Failed or cut-off attempts on record (a successful move or a setting change clears them). */
export function triesOnRecord(status: StorageFormatStatus): number {
    const t = status.lastMigrationFailure?.tries
    return typeof t === 'number' && Number.isFinite(t) ? t : 0
}

export function attemptsExhausted(status: StorageFormatStatus): boolean {
    return triesOnRecord(status) >= MAX_MIGRATION_TRIES
}

/** The server sends the stored setting (it is read at every request, so a change shows at once, also after a reload). */
export function hasSettingField(status: StorageFormatStatus): boolean {
    return 'setting' in status
}

/**
 * Whether the next start is to move an old-format folder: the environment
 * override, else the stored setting, else the default (= this start's
 * `wanted` when neither was set). An older server without `setting`: what
 * this page last asked for, else this start's `wanted`.
 */
export function nextStartWantsRows(status: StorageFormatStatus, asked: StorageFormat | null): boolean {
    if (status.formatFromEnv) return status.formatFromEnv === 'rows'
    if (hasSettingField(status)) {
        if (status.setting) return status.setting === 'rows'
        return status.wanted === 'rows'
    }
    if (asked) return asked === 'rows'
    return status.wanted === 'rows'
}

/** The revert outcome the server kept (`lastRevert`), in the page's shape. */
export function revertOutcomeOf(last: LastRevert | null | undefined): { ok: boolean; skipped: string[]; message: string } | null {
    if (!last || typeof last.ok !== 'boolean') return null
    return { ok: last.ok, skipped: Array.isArray(last.skippedSnapshots) ? last.skippedSnapshots : [], message: last.error ?? '' }
}

/** A revert finished on the server after `before` (the `lastRevert` seen before asking). */
export function newerRevert(before: LastRevert | null | undefined, now: LastRevert | null | undefined): boolean {
    if (!now) return false
    if (!before) return true
    return now.startedAt !== before.startedAt || now.finishedAt !== before.finishedAt
}

/** The page offers to change the setting (an environment variable on the server decides otherwise). */
export function settingChangeable(status: StorageFormatStatus): boolean {
    return !status.formatFromEnv
}

/**
 * "Try again" (resetAttempts): only when the server gave up (attempts used up).
 * After a skip (memory, space) or a failure with attempts left, the next start
 * tries again by itself.
 */
export function showRetry(status: StorageFormatStatus, wantsRows: boolean): boolean {
    return status.format === 'legacy' && !status.locked && wantsRows && attemptsExhausted(status) && settingChangeable(status)
}

/** The next start will move the folder (wanted, and the server has not given up). */
export function willMoveAtNextStart(status: StorageFormatStatus, wantsRows: boolean): boolean {
    return status.format === 'legacy' && wantsRows && !attemptsExhausted(status)
}

export interface DropCopyResult {
    ok: boolean
    dropped: boolean
    removedBytes: number
    reason: null | 'notRowFormat' | 'locked' | 'noCopy'
    status: StorageFormatStatus
}

/** Removes the old-format copy kept at the migration (`legacyKept`); the rows and "back to the old format" do not use it. */
export function dropLegacyCopy(fetchFn: typeof fetch = fetch): Promise<DropCopyResult> {
    return post<DropCopyResult>('/api/db/storage-format/drop-legacy-copy', {}, fetchFn)
}

/** The kept copy can be removed: new format, the folder opened, a copy there. */
export function showDropCopy(status: StorageFormatStatus): boolean {
    return status.format === 'rows' && !status.locked && typeof status.legacyKept === 'number' && status.legacyKept > 0
}

export function showRevert(status: StorageFormatStatus): boolean {
    return status.format === 'rows' && !status.locked
}
