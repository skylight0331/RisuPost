import { expect, test, vi } from 'vitest'
import { mount, tick, unmount } from 'svelte'
import { openAssetViewer, closeAssetViewer } from 'src/ts/assetViewer.svelte'
import AssetViewer from './AssetViewer.svelte'

vi.mock('src/lang', () => ({ language: { search: 'Search', goback: 'Back' } }))
vi.mock('src/ts/globalApi.svelte', () => ({ getFileSrc: async (path: string) => path }))

test('a large collection mounts one grid page and only neighboring zoom slides', async () => {
    openAssetViewer('Example', Array.from({ length: 1000 }, (_, i) => [String(i), i + '.png', 'png']))
    const target = document.createElement('div')
    const app = mount(AssetViewer, { target })
    try {
        await tick()
        await tick()
        expect(target.querySelectorAll('.grid button')).toHaveLength(48)
        target.querySelector<HTMLButtonElement>('button[aria-label="2"]')!.click()
        await tick()
        const first = target.querySelector<HTMLButtonElement>('.grid button')!
        expect(first.textContent?.trim()).toBe('48')
        first.click()
        await tick()
        await tick()
        expect(target.querySelectorAll('.asset-zoom-track .snap-center')).toHaveLength(3)
        expect(target.querySelector('.asset-zoom-track img[alt="48"]')).toBeTruthy()
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await tick()
        const input = target.querySelector('input')!
        input.value = '999'
        input.dispatchEvent(new Event('input'))
        await tick()
        expect(target.querySelectorAll('.grid button')).toHaveLength(1)
        expect(target.querySelector('.grid button')?.textContent?.trim()).toBe('999')
    } finally {
        await unmount(app)
        closeAssetViewer()
    }
})
