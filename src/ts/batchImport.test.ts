import { writable } from 'svelte/store'
import { beforeEach, expect, test, vi } from 'vitest'

const state = writable({ type: 'none', msg: '' })
const clear = vi.fn(() => state.set({ type: 'none', msg: '' }))
const error = vi.fn()
const dismiss = vi.fn()
vi.mock('./alert', () => ({ alertError: error, alertClear: clear, notifySuccess: vi.fn() }))
vi.mock('./stores.svelte', () => ({ alertStore: state }))
vi.mock('svelte-sonner', () => ({ toast: { dismiss, loading: vi.fn() } }))
vi.mock('src/lang', () => ({ language: { organize: {
    importProgress: vi.fn(), importSummary: vi.fn(), importUnknownError: 'error',
} } }))
const { runBatchImport } = await import('./batchImport')

beforeEach(() => { vi.clearAllMocks(); state.set({ type: 'none', msg: '' }) })

test.each(['event', 'status'])('session loss via %s stops the batch and preserves the prompt', async mode => {
    const run = vi.fn(async (_file, session: AbortSignal) => {
        state.set({ type: 'confirmMulti', msg: 'handoff' })
        clear.mockClear()
        if (mode === 'status') throw Object.assign(new Error('lock'), { status: 423 })
        window.dispatchEvent(new CustomEvent('risu-session-deactivated'))
        expect(session.aborted).toBe(true)
        return false
    })
    const result = await runBatchImport([{ name: '1.risum' }, { name: '2.risum' }], run)
    expect(run).toHaveBeenCalledTimes(1)
    expect(result.skipped).toBe(1)
    expect(result.failed[0].name).toBe('1.risum')
    expect(clear).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    expect(dismiss).toHaveBeenCalledOnce()
})

test('ordinary import errors are still reported', async () => {
    const failure = new Error('file')
    const result = await runBatchImport([{ name: 'bad' }], async () => { throw failure })
    expect(result.failed).toEqual([{ name: 'bad', reason: 'file' }])
    expect(error).toHaveBeenCalledWith(failure)
})
