import { test, expect, vi } from 'vitest'
import { postChatFile } from '../multisend'
import { notifyError } from 'src/ts/alert'
import { selectFileByDom } from 'src/ts/util'

vi.mock('src/ts/storage/database.svelte', () => ({}))
vi.mock('src/ts/stores.svelte', () => ({}))
vi.mock('../../index.svelte', () => ({}))
vi.mock('../../generationState', () => ({}))
vi.mock('src/ts/alert', () => ({ notifyError: vi.fn() }))
vi.mock('src/lang', () => ({ language: { error: 'Error' } }))
vi.mock('src/ts/globalApi.svelte', () => ({}))
vi.mock('../../memory/hypamemory', () => ({}))
vi.mock('src/ts/util', () => ({ selectFileByDom: vi.fn() }))
vi.mock('../inlays', () => ({ postInlayAsset: async ({name}: File) => {
    if (name === 'bad.jpg') throw new Error('unreadable')
    return 'ok'
} }))

test('one failed read or decode does not drop later attachments', async () => {
    vi.mocked(selectFileByDom).mockResolvedValueOnce([
        { name: 'missing.png', arrayBuffer: async () => { throw new Error('missing') } } as unknown as File,
        new File(['a'], 'bad.jpg'),
        new File(['b'], 'good.JPG'),
    ])
    expect(await postChatFile('')).toEqual([{ type: 'asset', data: 'ok' }])
    expect(notifyError).toHaveBeenCalledWith(expect.stringContaining('missing.png'))
    expect(notifyError).toHaveBeenCalledWith(expect.stringContaining('bad.jpg'))
})
