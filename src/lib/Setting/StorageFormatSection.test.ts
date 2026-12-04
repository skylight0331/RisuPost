import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'

vi.mock('src/ts/storage/forageStorage', () => ({
    forageStorage: { createAuth: vi.fn(async () => 'jwt'), getSessionId: vi.fn(async () => 'session-1') },
}))
vi.mock('src/ts/storage/nodeStorage', () => ({ isUserActive: () => false }))
// Every string renders as its key (nested: `storageFormat.title` → "title");
// functions render as `key(arg, …)`.
vi.mock('src/lang', () => {
    const entry = (key: string): unknown => new Proxy(Object.assign((...args: unknown[]) => `${key}(${args.join(',')})`, { toString: () => key }), {
        get: (target, prop) => (prop === 'toString' || prop === Symbol.toPrimitive || typeof prop === 'symbol') ? Reflect.get(target, prop) : entry(String(prop)),
    })
    return { language: entry('language') }
})

import StorageFormatSection from './StorageFormatSection.svelte'
import type { StorageFormatStatus } from 'src/ts/storage/storageFormat'

const legacy: StorageFormatStatus = { format: 'legacy', locked: false, wanted: 'legacy', startNote: null, lastMigrationFailure: null, legacyKept: null, rows: null }
const rows: StorageFormatStatus = { ...legacy, format: 'rows', wanted: 'rows', startNote: 'migrated', rows: { verifyMismatches: 0 } }

function json(status: number, body: unknown) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

let fetchMock: ReturnType<typeof vi.fn>
let component: ReturnType<typeof mount> | undefined

async function settle() {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve()
        await tick()
    }
    await new Promise((r) => setTimeout(r, 0))
    await tick()
}

async function mountSection() {
    const target = document.createElement('div')
    document.body.appendChild(target)
    component = mount(StorageFormatSection, { target })
    flushSync()
    await settle()
    return target
}

function buttons(label: string) {
    return [...document.body.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent.trim() === label)
}
function button(label: string) {
    const found = buttons(label)
    expect(found.length, `button "${label}"`).toBeGreaterThan(0)
    return found[0]
}
function text(el: ParentNode = document.body) {
    return (el as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? ''
}
function postsTo(path: string) {
    return fetchMock.mock.calls.filter(([url, init]) => url === path && init?.method === 'POST')
}

beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
})

afterEach(async () => {
    if (component) await unmount(component)
    component = undefined
    document.body.replaceChildren()
    vi.unstubAllGlobals()
})

describe('storage format section', () => {
    test('hidden on a server without the API', async () => {
        fetchMock.mockResolvedValue(new Response('Not Found', { status: 404 }))
        const target = await mountSection()
        expect(target.querySelector('[data-testid="storage-format"]')).toBeNull()
    })

    test('hidden on a folder this build cannot open', async () => {
        fetchMock.mockResolvedValue(json(200, { ...rows, locked: true }))
        const target = await mountSection()
        expect(target.querySelector('[data-testid="storage-format"]')).toBeNull()
    })

    test('a failed read (no permission) says so and offers to read again', async () => {
        fetchMock.mockResolvedValueOnce(json(401, { error: 'Invalid Signature' }))
        fetchMock.mockResolvedValueOnce(json(200, legacy))
        const target = await mountSection()
        expect(text(target)).toContain('loadFailed: Invalid Signature')
        button('reload').click()
        await settle()
        expect(text(target)).toContain('formatLegacy')
    })

    test('old format: shows it, no revert, and moves at the next start on request', async () => {
        fetchMock.mockResolvedValueOnce(json(200, legacy))
        const target = await mountSection()
        expect(text(target.querySelector('[data-testid="storage-format-current"]')!).trim()).toBe('formatLegacy')
        expect(buttons('revertButton')).toHaveLength(0)
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('moveOff')

        fetchMock.mockResolvedValueOnce(json(200, { ok: true, appliesAtNextStart: true, status: legacy }))
        button('moveButton').click()
        await settle()
        expect(JSON.parse(postsTo('/api/db/storage-format/setting')[0][1].body)).toEqual({ format: 'rows' })
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('moveOn')

        fetchMock.mockResolvedValueOnce(json(200, { ok: true, appliesAtNextStart: true, status: legacy }))
        button('keepButton').click()
        await settle()
        expect(JSON.parse(postsTo('/api/db/storage-format/setting')[1][1].body)).toEqual({ format: 'legacy' })
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('moveOff')
    })

    test('skipped for lack of memory: the reason with numbers, and the next start tries by itself', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...legacy, wanted: 'rows', startNote: 'migration skipped: not enough free memory (812 MB free, about 2048 MB needed for a 300 MB document)' }))
        const target = await mountSection()
        const note = text(target.querySelector('[data-testid="storage-format-note"]')!)
        expect(note).toContain('noteMemory')
        expect(note).toContain('noteMemoryNumbers(812,2048)')
        expect(note).toContain('noteTryAgainNext')
        expect(buttons('retry')).toHaveLength(0)
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('moveOn')
    })

    test('failed with tries left: attempt count and the error', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...legacy, wanted: 'rows', startNote: 'migration failed: disk I/O error', lastMigrationFailure: { tries: 2, error: 'disk I/O error', failedAt: 1 } }))
        const target = await mountSection()
        const note = text(target.querySelector('[data-testid="storage-format-note"]')!)
        expect(note).toContain('noteFailed(2,3)')
        expect(note).toContain('details: disk I/O error')
        expect(note).toContain('noteTryAgainNext')
    })

    test('gave up after 3 failures: try again resets the attempts for the next start', async () => {
        const gaveUp = { ...legacy, wanted: 'rows' as const, startNote: 'migration not retried (failed too often)', lastMigrationFailure: { tries: 3, error: 'x' } }
        fetchMock.mockResolvedValueOnce(json(200, gaveUp))
        const target = await mountSection()
        expect(text(target)).toContain('noteGaveUp(3)')
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('retryHint')
        fetchMock.mockResolvedValueOnce(json(200, { ok: true, appliesAtNextStart: true, status: { ...gaveUp, lastMigrationFailure: null } }))
        button('retry').click()
        await settle()
        expect(JSON.parse(postsTo('/api/db/storage-format/setting')[0][1].body)).toEqual({ resetAttempts: true })
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('retryDone')
        expect(buttons('retry')).toHaveLength(0)
    })

    test('environment override: shown, not offered', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...legacy, formatFromEnv: 'legacy' }))
        const target = await mountSection()
        expect(text(target)).toContain('envFixed(legacy)')
        expect(buttons('moveButton')).toHaveLength(0)
        expect(buttons('keepButton')).toHaveLength(0)
    })

    test('new format: revert asks first, shows progress, then the old format and the skipped snapshots', async () => {
        fetchMock.mockResolvedValueOnce(json(200, rows))
        const target = await mountSection()
        expect(text(target)).toContain('formatRows')
        expect(text(target)).toContain('noteMigrated')
        expect(target.querySelector('[data-testid="storage-format-next"]')).toBeNull()

        button('revertButton').click()
        await settle()
        const confirm = document.body.querySelector('[data-testid="storage-format-confirm"]')
        expect(confirm).not.toBeNull()
        expect(text(confirm!)).toContain('confirmDowngrade')
        expect(postsTo('/api/db/storage-format/revert')).toHaveLength(0)

        let resolve!: (r: Response) => void
        fetchMock.mockReturnValueOnce(new Promise<Response>((r) => { resolve = r }))
        button('confirmButton').click()
        await settle()
        expect(target.querySelector('[data-testid="storage-format-reverting"]')).not.toBeNull()
        expect(button('revertButton').disabled).toBe(true)
        // A second click while it runs sends nothing more.
        button('revertButton').click()
        await settle()
        expect(postsTo('/api/db/storage-format/revert')).toHaveLength(1)

        resolve(json(200, { ok: true, skippedSnapshots: ['database/dbbackup-1700000000000.bin'], status: { ...legacy, wanted: 'rows' } }))
        await settle()
        expect(target.querySelector('[data-testid="storage-format-reverting"]')).toBeNull()
        const result = text(target.querySelector('[data-testid="storage-format-revert-result"]')!)
        expect(result).toContain('revertDone')
        expect(result).toContain('revertSkipped(1)')
        expect(result).toContain('database/dbbackup-1700000000000.bin')
        expect(text(target.querySelector('[data-testid="storage-format-current"]')!).trim()).toBe('formatLegacy')
        // This start's "moved" note no longer fits.
        expect(text(target)).not.toContain('noteMigrated')
        // The revert wrote the setting `legacy`: the next start keeps the old format.
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('moveOff')
        expect(buttons('revertButton')).toHaveLength(0)
    })

    test('revert failure: the data stays in the new format, the cause is shown, it can be tried again', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...rows, startNote: null }))
        const target = await mountSection()
        button('revertButton').click()
        await settle()
        fetchMock.mockResolvedValueOnce(json(500, { error: 'not enough free space to write the old format back' }))
        fetchMock.mockResolvedValueOnce(json(200, { ...rows, startNote: null }))
        button('confirmButton').click()
        await settle()
        const result = text(target.querySelector('[data-testid="storage-format-revert-result"]')!)
        expect(result).toContain('revertFailed')
        expect(result).toContain('not enough free space to write the old format back')
        expect(text(target.querySelector('[data-testid="storage-format-current"]')!).trim()).toBe('formatRows')
        expect(button('revertButton').disabled).toBe(false)
    })

    test('revert refused because this window is not the active one: says so in words', async () => {
        fetchMock.mockResolvedValueOnce(json(200, rows))
        const target = await mountSection()
        button('revertButton').click()
        await settle()
        fetchMock.mockResolvedValueOnce(json(423, { error: 'Session deactivated' }))
        fetchMock.mockResolvedValueOnce(json(200, rows))
        button('confirmButton').click()
        await settle()
        expect(text(target.querySelector('[data-testid="storage-format-revert-result"]')!)).toContain('details: sessionBusy')
    })

    test('server with the note code: memory limit when the free memory is not known', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...legacy, wanted: 'rows', setting: 'rows', formatFromEnv: null,
            startNote: 'migration skipped: the free memory is not known here and the document (900 MB) is over the 512 MB limit for that case',
            startNoteCode: 'skippedMemory', startNoteData: { freeBytes: null, needBytes: null, docBytes: 900 * 1024 * 1024, limitBytes: 512 * 1024 * 1024 }, lastRevert: null }))
        const target = await mountSection()
        const note = text(target.querySelector('[data-testid="storage-format-note"]')!)
        expect(note).toContain('noteMemoryUnknown')
        expect(note).toContain('noteMemoryLimitNumbers(900,512)')
        expect(note).not.toContain('noteMemoryNumbers')
    })

    test('server with the note code: gave up, with its numbers', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...legacy, wanted: 'rows', setting: 'rows', formatFromEnv: null,
            startNote: 'migration not retried (failed too often)', startNoteCode: 'gaveUp', startNoteData: { tries: 3, max: 3 },
            lastMigrationFailure: { tries: 3, error: 'failpoint' }, lastRevert: null }))
        const target = await mountSection()
        expect(text(target)).toContain('noteGaveUp(3)')
        button('retry')
    })

    test('the stored setting shows after a reload (no answer from this page needed)', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...legacy, wanted: 'legacy', setting: 'rows', formatFromEnv: null, startNoteCode: null, startNoteData: null, lastRevert: null }))
        const target = await mountSection()
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('moveOn')
        button('keepButton')
    })

    test('environment override from the server: shown, not offered', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...legacy, wanted: 'rows', setting: 'legacy', formatFromEnv: 'rows', startNoteCode: null, startNoteData: null, lastRevert: null }))
        const target = await mountSection()
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('moveOn')
        expect(text(target)).toContain('envFixed(rows)')
        expect(buttons('moveButton')).toHaveLength(0)
        expect(buttons('keepButton')).toHaveLength(0)
    })

    test('a revert whose request is cut off: the server\'s kept outcome is shown, not a failure', async () => {
        const rowsNew = { ...rows, setting: 'rows', formatFromEnv: null, startNoteCode: 'migrated', startNoteData: null, lastRevert: null }
        fetchMock.mockResolvedValueOnce(json(200, rowsNew))
        const target = await mountSection()
        button('revertButton').click()
        await settle()
        fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
        fetchMock.mockResolvedValueOnce(json(200, { ...rowsNew, format: 'legacy', setting: 'legacy',
            lastRevert: { ok: true, startedAt: 10, finishedAt: 20, skippedSnapshots: ['database/dbbackup-1.bin'], error: null } }))
        button('confirmButton').click()
        await settle()
        const result = text(target.querySelector('[data-testid="storage-format-revert-result"]')!)
        expect(result).toContain('revertDone')
        expect(result).toContain('database/dbbackup-1.bin')
        expect(result).not.toContain('revertFailed')
        expect(text(target.querySelector('[data-testid="storage-format-current"]')!).trim()).toBe('formatLegacy')
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('moveOff')
    })

    test('a cut-off revert that failed on the server shows the server\'s error', async () => {
        const rowsNew = { ...rows, setting: 'rows', formatFromEnv: null, startNoteCode: 'migrated', startNoteData: null,
            lastRevert: { ok: false, startedAt: 1, finishedAt: 2, skippedSnapshots: [], error: 'older failure' } }
        fetchMock.mockResolvedValueOnce(json(200, rowsNew))
        const target = await mountSection()
        // The earlier failure of this server run is shown on load.
        expect(text(target.querySelector('[data-testid="storage-format-revert-result"]')!)).toContain('older failure')
        button('revertButton').click()
        await settle()
        fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
        fetchMock.mockResolvedValueOnce(json(200, { ...rowsNew, lastRevert: { ok: false, startedAt: 5, finishedAt: 6, skippedSnapshots: [], error: 'not enough free space to write the old format back' } }))
        button('confirmButton').click()
        await settle()
        const result = text(target.querySelector('[data-testid="storage-format-revert-result"]')!)
        expect(result).toContain('revertFailed')
        expect(result).toContain('not enough free space to write the old format back')
        expect(text(target.querySelector('[data-testid="storage-format-current"]')!).trim()).toBe('formatRows')
    })

    test('a cut-off revert with nothing new on the server: says the connection was lost', async () => {
        const rowsNew = { ...rows, setting: 'rows', formatFromEnv: null, startNoteCode: null, startNoteData: null, lastRevert: null }
        fetchMock.mockResolvedValueOnce(json(200, rowsNew))
        const target = await mountSection()
        button('revertButton').click()
        await settle()
        fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
        fetchMock.mockResolvedValueOnce(json(200, rowsNew))
        button('confirmButton').click()
        await settle()
        const result = text(target.querySelector('[data-testid="storage-format-revert-result"]')!)
        expect(result).toContain('revertFailed')
        expect(result).toContain('revertConnectionLost')
    })

    test('the confirmation says the environment moves the data again', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...rows, setting: null, formatFromEnv: 'rows', startNoteCode: 'migrated', startNoteData: null, lastRevert: null }))
        await mountSection()
        button('revertButton').click()
        await settle()
        const confirm = text(document.body.querySelector('[data-testid="storage-format-confirm"]')!)
        expect(confirm).toContain('confirmNextEnv')
        expect(confirm).not.toMatch(/confirmNext(?!Env)/)
    })

    test('default new format, old folder, nothing chosen: it will move at the next start', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...legacy, wanted: 'rows', setting: null, formatFromEnv: null, startNoteCode: null, startNoteData: null, lastRevert: null }))
        const target = await mountSection()
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('moveOn')
        button('keepButton')
        expect(buttons('revertButton')).toHaveLength(0)
    })

    test('the copy kept from before the move: size, confirmation, removal, result', async () => {
        const withCopy = { ...rows, legacyKept: 3 * 1024 * 1024, setting: null, formatFromEnv: null, startNoteCode: null, startNoteData: null, lastRevert: null }
        fetchMock.mockResolvedValueOnce(json(200, withCopy))
        const target = await mountSection()
        const copy = text(target.querySelector('[data-testid="storage-format-copy"]')!)
        expect(copy).toContain('copyTitle')
        expect(copy).toContain('3 MB')
        button('copyButton').click()
        await settle()
        expect(text(document.body.querySelector('[data-testid="storage-format-copy-confirm"]')!)).toContain('copyConfirmBody(3 MB)')
        expect(postsTo('/api/db/storage-format/drop-legacy-copy')).toHaveLength(0)
        fetchMock.mockResolvedValueOnce(json(200, { ok: true, dropped: true, removedBytes: 3 * 1024 * 1024, reason: null, status: { ...withCopy, legacyKept: null } }))
        button('copyConfirmButton').click()
        await settle()
        expect(postsTo('/api/db/storage-format/drop-legacy-copy')).toHaveLength(1)
        expect(text(target.querySelector('[data-testid="storage-format-copy-result"]')!)).toContain('copyDropped(3 MB)')
        expect(target.querySelector('[data-testid="storage-format-copy"]')).toBeNull()
        // the revert is still offered
        button('revertButton')
    })

    test('the copy: nothing to remove is said', async () => {
        const withCopy = { ...rows, legacyKept: 500, setting: null, formatFromEnv: null, startNoteCode: null, startNoteData: null, lastRevert: null }
        fetchMock.mockResolvedValueOnce(json(200, withCopy))
        const target = await mountSection()
        button('copyButton').click()
        await settle()
        fetchMock.mockResolvedValueOnce(json(200, { ok: true, dropped: false, removedBytes: 0, reason: 'noCopy', status: { ...withCopy, legacyKept: null } }))
        button('copyConfirmButton').click()
        await settle()
        expect(text(target.querySelector('[data-testid="storage-format-copy-result"]')!)).toContain('copyNothing')
    })

    test('the copy: a failed removal says why and keeps the item', async () => {
        const withCopy = { ...rows, legacyKept: 500, setting: null, formatFromEnv: null, startNoteCode: null, startNoteData: null, lastRevert: null }
        fetchMock.mockResolvedValueOnce(json(200, withCopy))
        const target = await mountSection()
        button('copyButton').click()
        await settle()
        fetchMock.mockResolvedValueOnce(json(500, { error: 'database is locked' }))
        fetchMock.mockResolvedValueOnce(json(200, withCopy))
        button('copyConfirmButton').click()
        await settle()
        expect(text(target.querySelector('[data-testid="storage-format-copy-result"]')!)).toContain('copyFailed: database is locked')
        expect(target.querySelector('[data-testid="storage-format-copy"]')).not.toBeNull()
    })

    test('no copy item in the old format, nor after a revert (the server removes the copy with it)', async () => {
        const withCopy = { ...rows, legacyKept: 2048, setting: null, formatFromEnv: null, startNoteCode: null, startNoteData: null, lastRevert: null }
        fetchMock.mockResolvedValueOnce(json(200, withCopy))
        const target = await mountSection()
        expect(target.querySelector('[data-testid="storage-format-copy"]')).not.toBeNull()
        button('revertButton').click()
        await settle()
        fetchMock.mockResolvedValueOnce(json(200, { ok: true, skippedSnapshots: [], status: { ...withCopy, format: 'legacy', setting: 'legacy', legacyKept: null } }))
        button('confirmButton').click()
        await settle()
        expect(target.querySelector('[data-testid="storage-format-copy"]')).toBeNull()
        expect(text(target.querySelector('[data-testid="storage-format-next"]')!).trim()).toBe('moveOff')
    })

    test('a locked folder with its rows missing says so', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...rows, locked: true, startNote: 'row format without its rows', startNoteCode: 'rowsMissing', startNoteData: null }))
        const target = await mountSection()
        expect(text(target)).toContain('noteRowsMissing')
        expect(buttons('revertButton')).toHaveLength(0)
    })

    test('a save-check difference in the new format is shown', async () => {
        fetchMock.mockResolvedValueOnce(json(200, { ...rows, rows: { verifyMismatches: 2 } }))
        const target = await mountSection()
        expect(text(target)).toContain('verifyMismatches(2)')
    })
})
