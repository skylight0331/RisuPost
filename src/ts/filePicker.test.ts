import { test, vi, expect } from 'vitest'
import { selectSingleFile, selectMultipleFile } from './util'
vi.mock('./storage/databaseAccess.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('./stores.svelte', () => ({}))
vi.mock('./process/generationPin', () => ({}))
vi.mock('./characterBasics', () => ({}))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: {} }))

test('cancel and empty selection release the hidden picker', async () => {
    const single = selectSingleFile(['jpg'])
    document.querySelector('input[type=file]')!.dispatchEvent(new Event('cancel'))
    expect(await single).toBeNull()
    const multiple = selectMultipleFile(['png'])
    document.querySelector('input[type=file]')!.dispatchEvent(new Event('change'))
    expect(await multiple).toEqual([])
    expect(document.querySelector('input[type=file]')).toBeNull()
})
