import { test, expect, vi } from 'vitest'
import { mount, tick, unmount } from 'svelte'
import AssetInput from './AssetInput.svelte'
import { getFileSrc } from 'src/ts/globalApi.svelte'

vi.mock('src/ts/globalApi.svelte', () => ({ getFileSrc: vi.fn(async (path: string) => path) }))
vi.mock('src/ts/util', () => ({}))
vi.mock('src/lang', () => ({ language: {} }))
vi.mock('src/ts/alert', () => ({}))

test('the sticker picker only resolves the current 100 assets and selects the right page', async () => {
    const target = document.createElement('div')
    const onSelect = vi.fn()
    const additionalAssets = Array.from({length: 1000}, (_, i) => [String(i), i + '.png', 'png'])
    const currentCharacter = { chaId: 'test', type: 'character', additionalAssets }
    const app = mount(AssetInput, { target, props: { currentCharacter, onSelect } as any })
    try {
        await tick()
        await tick()
        expect(getFileSrc).toHaveBeenCalledTimes(100)
        expect(target.querySelectorAll('img')).toHaveLength(100)
        Array.from(target.querySelectorAll('button')).at(-1)!.click()
        await tick()
        await tick()
        expect(target.querySelector('img')?.alt).toBe('100')
        target.querySelector<HTMLButtonElement>('button[title="100"]')!.click()
        expect(onSelect).toHaveBeenCalledWith(additionalAssets[100])
    } finally {
        await unmount(app)
    }
})
