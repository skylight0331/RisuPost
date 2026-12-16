import { afterEach, describe, expect, it, vi } from 'vitest'
import { ensureInstalled, loadModel, modelReady } from './modelFiles'
import { fileSize, invalidateFile, readModelFile, writeModelFile } from './storage'

vi.mock('./storage', () => ({
    fileSize: vi.fn(), invalidateFile: vi.fn(), readModelFile: vi.fn(), writeModelFile: vi.fn(),
}))

afterEach(() => {
    vi.resetAllMocks()
    vi.unstubAllGlobals()
})

describe('device-only model files', () => {
    it('never downloads or trusts damaged bytes while opening an existing chat', async () => {
        const fetch = vi.fn()
        vi.stubGlobal('fetch', fetch)
        vi.mocked(readModelFile).mockRejectedValueOnce(Error('missing'))
        await expect(loadModel(vi.fn())).rejects.toThrow('missing')
        vi.mocked(readModelFile).mockResolvedValueOnce(Uint8Array.of(2, 4, 6))
        await expect(loadModel(vi.fn())).rejects.toThrow('integrity')
        expect(invalidateFile).toHaveBeenCalledWith(vi.mocked(readModelFile).mock.calls[1][0])
        expect(await modelReady()).toBe(false)
        expect(fetch).not.toHaveBeenCalled()
    })

    it('refuses a truncated explicit download before writing any data', async () => {
        const fetch = vi.fn().mockResolvedValue(new Response(Uint8Array.of(0)))
        vi.stubGlobal('fetch', fetch)
        await expect(loadModel(vi.fn(), () => {})).rejects.toThrow('integrity')
        expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/huggingface\.co\/Xenova\/multilingual-e5-small\/resolve\/[a-f0-9]{40}\/config\.json$/),
            { credentials: 'omit', referrerPolicy: 'no-referrer' })
        expect(writeModelFile).not.toHaveBeenCalled()
    })

    it('finishes tokenizer setup before loading weights, including a resumed install', async () => {
        // Only the four verified size markers are needed here. Exercise
        // real file hashing separately in the browser integration test.
        let hash = ''
        const sizes = [658, 443, 17_082_730, 118_308_185]
        const events: (string | number)[] = []
        vi.mocked(fileSize).mockImplementation(async () => sizes.shift())
        vi.mocked(readModelFile).mockImplementation(async (expected, size) => {
            events.push(size)
            hash = expected
            return Uint8Array.of(1)
        })
        vi.stubGlobal('crypto', { subtle: { digest: async () =>
            Uint8Array.from(hash.match(/../g), hex => parseInt(hex, 16)).buffer } })
        const progress = vi.fn()
        const { tokenizer } = await loadModel(async () => {
            await Promise.resolve()
            events.push('ready')
            return 'tokenizer'
        }, progress)
        expect(events).toEqual([658, 443, 17_082_730, 'ready', 118_308_185])
        expect(tokenizer).toBe('tokenizer')
        expect(progress).toHaveBeenLastCalledWith(135_392_016)
    })

    it('does not read or fetch model files again when binding a warm worker', async () => {
        const sizes = [658, 443, 17_082_730, 118_308_185]
        vi.mocked(fileSize).mockImplementation(async () => sizes.shift())
        const fetch = vi.fn()
        vi.stubGlobal('fetch', fetch)
        await ensureInstalled(vi.fn())
        expect(fetch).not.toHaveBeenCalled()
        expect(readModelFile).not.toHaveBeenCalled()
    })
})
