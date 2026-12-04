import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('./forageStorage', () => ({
    forageStorage: { createAuth: vi.fn(async () => 'jwt'), getSessionId: vi.fn(async () => 'session-1') },
}))
vi.mock('./nodeStorage', () => ({ isUserActive: () => true }))

import {
    attemptsExhausted,
    changeStorageFormatSetting,
    classifyStartNote,
    dropLegacyCopy,
    isRevertRunning,
    showDropCopy,
    loadStorageFormat,
    newerRevert,
    revertOutcomeOf,
    startNoteOf,
    type StartNoteCode,
    nextStartWantsRows,
    revertStorageFormat,
    settingChangeable,
    showRetry,
    showRevert,
    StorageFormatRequestError,
    willMoveAtNextStart,
    type StorageFormatStatus,
} from './storageFormat'

const legacy: StorageFormatStatus = { format: 'legacy', locked: false, wanted: 'legacy', startNote: null, lastMigrationFailure: null, legacyKept: null, rows: null }
const rows: StorageFormatStatus = { ...legacy, format: 'rows', wanted: 'rows', rows: { verifyMismatches: 0 } }

const MB = 1024 * 1024

function json(status: number, body: unknown) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('startNote in kinds', () => {
    test('the notes the server writes (doc_store.rs open_with, doc_rows.rs migrate_inner)', () => {
        expect(classifyStartNote(null)).toEqual({ kind: 'none' })
        expect(classifyStartNote('migrated')).toEqual({ kind: 'migrated' })
        expect(classifyStartNote('an unfinished migration was discarded')).toEqual({ kind: 'discardedUnfinished' })
        expect(classifyStartNote('migration not retried (failed too often)')).toEqual({ kind: 'gaveUp', tries: null, max: null })
        expect(classifyStartNote('migration skipped: not enough free memory (812 MB free, about 2048 MB needed for a 300 MB document)'))
            .toEqual({ kind: 'skippedMemory', freeBytes: 812 * MB, needBytes: 2048 * MB, docBytes: 300 * MB, limitBytes: null })
        expect(classifyStartNote('migration skipped: the free memory is not known here and the document (900 MB) is over the 512 MB limit for that case'))
            .toEqual({ kind: 'skippedMemory', freeBytes: null, needBytes: null, docBytes: 900 * MB, limitBytes: 512 * MB })
        expect(classifyStartNote('migration skipped: not enough free space (1000 bytes free, 67110000 needed)'))
            .toEqual({ kind: 'skippedSpace', freeBytes: 1000, needBytes: 67110000 })
        expect(classifyStartNote('migration skipped: database.bin still has REMOTE blocks; the legacy load converts them first')).toEqual({ kind: 'skippedOldData' })
        expect(classifyStartNote('migration skipped: something new')).toEqual({ kind: 'skippedOther', detail: 'something new' })
        expect(classifyStartNote('migration failed: the view rebuilt from the rows differs')).toEqual({ kind: 'failed', detail: 'the view rebuilt from the rows differs', tries: null, max: null })
        expect(classifyStartNote('migration stopped at a failpoint').kind).toBe('failed')
        expect(classifyStartNote('row format without its rows')).toEqual({ kind: 'rowsMissing' })
        expect(classifyStartNote('something else')).toEqual({ kind: 'other', detail: 'something else' })
    })

    test('the code and its numbers win over the sentence (doc_rows.rs note_code)', () => {
        const n = (startNote: string | null, startNoteCode: StartNoteCode | null, startNoteData: object | null = null) => startNoteOf({ startNote, startNoteCode, startNoteData })
        expect(n('migrated', 'migrated')).toEqual({ kind: 'migrated' })
        expect(n('x', 'discardedUnfinished')).toEqual({ kind: 'discardedUnfinished' })
        expect(n('migration not retried (failed too often)', 'gaveUp', { tries: 3, max: 3 })).toEqual({ kind: 'gaveUp', tries: 3, max: 3 })
        expect(n('reworded', 'skippedMemory', { freeBytes: 100, needBytes: 200, docBytes: 50, limitBytes: null }))
            .toEqual({ kind: 'skippedMemory', freeBytes: 100, needBytes: 200, docBytes: 50, limitBytes: null })
        expect(n('reworded', 'skippedMemory', { freeBytes: null, needBytes: null, docBytes: 900, limitBytes: 512 }))
            .toEqual({ kind: 'skippedMemory', freeBytes: null, needBytes: null, docBytes: 900, limitBytes: 512 })
        expect(n('reworded', 'skippedSpace', { freeBytes: 1, needBytes: 2, docBytes: 3 })).toEqual({ kind: 'skippedSpace', freeBytes: 1, needBytes: 2 })
        expect(n('reworded', 'skippedOldData')).toEqual({ kind: 'skippedOldData' })
        expect(n('migration failed: disk full', 'failed', { tries: 2, max: 3 })).toEqual({ kind: 'failed', detail: 'disk full', tries: 2, max: 3 })
        expect(n('reworded', 'rowsMissing')).toEqual({ kind: 'rowsMissing' })
        // No code (an older server): the sentence.
        expect(n('migration skipped: database.bin still has REMOTE blocks; x', null)).toEqual({ kind: 'skippedOldData' })
        expect(startNoteOf({ startNote: 'migrated' })).toEqual({ kind: 'migrated' })
        expect(startNoteOf(null)).toEqual({ kind: 'none' })
    })
})

describe('what the page offers', () => {
    test('revert only in the new format and only when the folder opened', () => {
        expect(showRevert(rows)).toBe(true)
        expect(showRevert(legacy)).toBe(false)
        expect(showRevert({ ...rows, locked: true })).toBe(false)
    })

    test('the next start follows what the page asked, else the stored setting, else this start', () => {
        expect(nextStartWantsRows(legacy, null)).toBe(false)
        expect(nextStartWantsRows({ ...legacy, wanted: 'rows' }, null)).toBe(true)
        expect(nextStartWantsRows({ ...legacy, wanted: 'rows' }, 'legacy')).toBe(false)
        expect(nextStartWantsRows(legacy, 'rows')).toBe(true)
    })

    test('with the setting field: the stored setting (also after a reload), else the default this start used', () => {
        expect(nextStartWantsRows({ ...legacy, setting: 'rows' }, null)).toBe(true)
        expect(nextStartWantsRows({ ...legacy, wanted: 'rows', setting: 'legacy' }, null)).toBe(false)
        // what the page asked does not override what the server has now
        expect(nextStartWantsRows({ ...legacy, setting: 'legacy' }, 'rows')).toBe(false)
        // never set: the default (rows once it is the default)
        expect(nextStartWantsRows({ ...legacy, wanted: 'rows', setting: null, formatFromEnv: null }, null)).toBe(true)
        expect(nextStartWantsRows({ ...legacy, setting: null, formatFromEnv: null }, null)).toBe(false)
    })

    test('the kept revert outcome and whether it is new', () => {
        expect(revertOutcomeOf(null)).toBeNull()
        expect(revertOutcomeOf({ ok: true, startedAt: 1, finishedAt: 2, skippedSnapshots: ['s'], error: null })).toEqual({ ok: true, skipped: ['s'], message: '' })
        expect(revertOutcomeOf({ ok: false, startedAt: 1, finishedAt: 2, skippedSnapshots: [], error: 'boom' })).toEqual({ ok: false, skipped: [], message: 'boom' })
        expect(newerRevert(null, null)).toBe(false)
        expect(newerRevert(null, { ok: true, startedAt: 1 })).toBe(true)
        expect(newerRevert({ ok: false, startedAt: 1, finishedAt: 2 }, { ok: false, startedAt: 1, finishedAt: 2 })).toBe(false)
        expect(newerRevert({ ok: false, startedAt: 1, finishedAt: 2 }, { ok: true, startedAt: 5, finishedAt: 9 })).toBe(true)
    })

    test('an environment override decides and the setting is not offered', () => {
        const env = { ...legacy, formatFromEnv: 'rows' as const }
        expect(settingChangeable(env)).toBe(false)
        expect(nextStartWantsRows(env, 'legacy')).toBe(true)
        expect(showRetry({ ...env, lastMigrationFailure: { tries: 3 } }, true)).toBe(false)
    })

    test('try again only once the server gave up; skips and failures with tries left retry by themselves', () => {
        const gaveUp = { ...legacy, wanted: 'rows' as const, startNote: 'migration not retried (failed too often)', lastMigrationFailure: { tries: 3, error: 'x' } }
        expect(attemptsExhausted(gaveUp)).toBe(true)
        expect(showRetry(gaveUp, true)).toBe(true)
        expect(willMoveAtNextStart(gaveUp, true)).toBe(false)
        const once = { ...legacy, wanted: 'rows' as const, startNote: 'migration failed: x', lastMigrationFailure: { tries: 1, error: 'x' } }
        expect(showRetry(once, true)).toBe(false)
        expect(willMoveAtNextStart(once, true)).toBe(true)
        const memory = { ...legacy, wanted: 'rows' as const, startNote: 'migration skipped: not enough free memory (1 MB free, about 2 MB needed for a 1 MB document)' }
        expect(showRetry(memory, true)).toBe(false)
        expect(willMoveAtNextStart(memory, true)).toBe(true)
        expect(showRetry(gaveUp, false)).toBe(false)
        expect(showRetry({ ...rows, lastMigrationFailure: { tries: 3 } }, true)).toBe(false)
    })
})

describe('server calls', () => {
    let fetchFn: ReturnType<typeof vi.fn>
    beforeEach(() => { fetchFn = vi.fn() })
    afterEach(() => { vi.restoreAllMocks() })

    test('reads the status with the auth and session headers', async () => {
        fetchFn.mockResolvedValue(json(200, rows))
        const r = await loadStorageFormat(fetchFn as unknown as typeof fetch)
        expect(r).toEqual({ kind: 'ok', status: rows })
        const [url, init] = fetchFn.mock.calls[0]
        expect(url).toBe('/api/db/storage-format')
        const h = init.headers as Headers
        expect(h.get('risu-auth')).toBe('jwt')
        expect(h.get('x-session-id')).toBe('session-1')
        expect(h.get('x-user-active')).toBe('1')
    })

    test('a server without the API: hidden; other failures: an error', async () => {
        fetchFn.mockResolvedValueOnce(new Response('Not found', { status: 404 }))
        expect(await loadStorageFormat(fetchFn as unknown as typeof fetch)).toEqual({ kind: 'unsupported' })
        fetchFn.mockResolvedValueOnce(new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } }))
        expect(await loadStorageFormat(fetchFn as unknown as typeof fetch)).toEqual({ kind: 'unsupported' })
        fetchFn.mockResolvedValueOnce(json(401, { error: 'Token Expired' }))
        expect(await loadStorageFormat(fetchFn as unknown as typeof fetch)).toEqual({ kind: 'error', status: 401, message: 'Token Expired' })
        fetchFn.mockRejectedValueOnce(new TypeError('Failed to fetch'))
        expect(await loadStorageFormat(fetchFn as unknown as typeof fetch)).toEqual({ kind: 'error', status: null, message: 'Failed to fetch' })
    })

    test('setting change posts the body as JSON', async () => {
        fetchFn.mockResolvedValue(json(200, { ok: true, appliesAtNextStart: true, status: legacy }))
        await changeStorageFormatSetting({ format: 'rows' }, fetchFn as unknown as typeof fetch)
        const [url, init] = fetchFn.mock.calls[0]
        expect(url).toBe('/api/db/storage-format/setting')
        expect(init.method).toBe('POST')
        expect(JSON.parse(init.body)).toEqual({ format: 'rows' })
        expect((init.headers as Headers).get('content-type')).toBe('application/json')
    })

    test('drop the kept copy: POST to its path; offered only in the new format with a copy', async () => {
        expect(showDropCopy({ ...rows, legacyKept: 1234 })).toBe(true)
        expect(showDropCopy({ ...rows, legacyKept: null })).toBe(false)
        expect(showDropCopy({ ...legacy, legacyKept: 1234 })).toBe(false)
        expect(showDropCopy({ ...rows, legacyKept: 1234, locked: true })).toBe(false)
        fetchFn.mockResolvedValue(json(200, { ok: true, dropped: true, removedBytes: 1234, reason: null, status: { ...rows, legacyKept: null } }))
        const r = await dropLegacyCopy(fetchFn as unknown as typeof fetch)
        expect(r.removedBytes).toBe(1234)
        const [url, init] = fetchFn.mock.calls[0]
        expect(url).toBe('/api/db/storage-format/drop-legacy-copy')
        expect(init.method).toBe('POST')
        expect((init.headers as Headers).get('x-session-id')).toBe('session-1')
    })

    test('revert: one request at a time, skipped snapshots passed on', async () => {
        let resolve!: (r: Response) => void
        fetchFn.mockReturnValue(new Promise<Response>((r) => { resolve = r }))
        const a = revertStorageFormat(fetchFn as unknown as typeof fetch)
        const b = revertStorageFormat(fetchFn as unknown as typeof fetch)
        expect(b).toBe(a)
        expect(isRevertRunning()).toBe(true)
        await Promise.resolve()
        await Promise.resolve()
        resolve(json(200, { ok: true, skippedSnapshots: ['database/dbbackup-1700000000000.bin'], status: legacy }))
        const r = await a
        expect(r.skippedSnapshots).toEqual(['database/dbbackup-1700000000000.bin'])
        expect(r.status.format).toBe('legacy')
        expect(fetchFn).toHaveBeenCalledTimes(1)
        expect(isRevertRunning()).toBe(false)
    })

    test('revert failure carries the status code and the server message, and frees the next try', async () => {
        fetchFn.mockResolvedValueOnce(json(423, { error: 'Session deactivated' }))
        const err = await revertStorageFormat(fetchFn as unknown as typeof fetch).catch((e) => e)
        expect(err).toBeInstanceOf(StorageFormatRequestError)
        expect(err.status).toBe(423)
        expect(err.message).toBe('Session deactivated')
        expect(isRevertRunning()).toBe(false)
        fetchFn.mockResolvedValueOnce(json(500, { error: 'not enough free space to write the old format back' }))
        const err2 = await revertStorageFormat(fetchFn as unknown as typeof fetch).catch((e) => e)
        expect(err2.message).toContain('not enough free space')
        expect(fetchFn).toHaveBeenCalledTimes(2)
    })
})
