import { beforeEach, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const f = vi.hoisted(() => ({
    save: vi.fn(), unsaved: vi.fn(), checkpoint: vi.fn(), revision: vi.fn(), dialog: vi.fn(),
}))
vi.mock('./saveLoop.svelte', () => ({ flushSaves: f.save, hasUnsavedChanges: f.unsaved }))
vi.mock('./chatDraft', () => ({ checkpointChatDraft: f.checkpoint, draftRevision: f.revision }))
vi.mock('../alert', () => ({ doingAlert: f.dialog }))
vi.mock('../postTools/activity', () => ({ toolsBusy: writable(false) }))
vi.mock('../sync/screenRest.svelte', () => ({ editingTurns: writable(0), pendingAttachments: writable(0) }))
vi.mock('../process/generationState', () => ({ isAnyGenerating: writable(false), preparingGenerations: writable(new Set()) }))

import { isAnyGenerating } from '../process/generationState'
import { prepareAssetCompression } from './assetCompression'

beforeEach(() => {
    vi.clearAllMocks()
    f.save.mockResolvedValue(true)
    f.checkpoint.mockResolvedValue(true)
    f.unsaved.mockReturnValue(false)
    f.dialog.mockReturnValue(false)
    f.revision.mockReturnValue(3)
})

test('compression waits for drafts and saves and refuses a running generation', async () => {
    const generating = isAnyGenerating as unknown as ReturnType<typeof writable<boolean>>
    generating.set(true)
    try {
        expect(await prepareAssetCompression()).toBeNull()
        expect(f.checkpoint).not.toHaveBeenCalled()
    } finally {
        generating.set(false)
    }
    f.checkpoint.mockResolvedValueOnce(false)
    expect(await prepareAssetCompression()).toBeNull()
    expect(f.save).not.toHaveBeenCalled()
    f.save.mockResolvedValueOnce(false)
    expect(await prepareAssetCompression()).toBeNull()
    f.unsaved.mockReturnValueOnce(true)
    expect(await prepareAssetCompression()).toBeNull()
    f.revision.mockReturnValueOnce(1)
    expect(await prepareAssetCompression()).toBeNull()
})

test('the reload gate protects newer edits, writer handoff prompts and new drafts', async () => {
    const ready = await prepareAssetCompression()
    expect(ready?.()).toBe(true)
    f.unsaved.mockReturnValueOnce(true)
    expect(ready?.()).toBe(false)
    f.dialog.mockReturnValueOnce(true)
    expect(ready?.()).toBe(false)
    f.revision.mockReturnValue(4)
    expect(ready?.()).toBe(false)
})
