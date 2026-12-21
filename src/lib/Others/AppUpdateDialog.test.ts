import { describe, expect, it, vi } from 'vitest'
import { mount, tick, unmount } from 'svelte'
import AppUpdateDialog from './AppUpdateDialog.svelte'
import { appUpdate } from 'src/ts/native/appUpdate.svelte'

vi.mock('src/ts/globalApi.svelte', () => ({
    openURL: vi.fn(),
}))

describe('AppUpdateDialog markdown release notes', () => {
    it('renders markdown release notes safely without raw HTML execution', async () => {
        appUpdate.dialogOpen = true
        appUpdate.status = {
            supported: true,
            platform: 'windows',
            current: '1.3.5',
            phase: 'available',
            available: {
                version: '1.3.6',
                notes: [
                    '## RisuPost 1.3.6',
                    '',
                    '### 주요 수정',
                    '- **스크롤 점프 해결** 및 `backup.bin` 스트리밍',
                    '- [릴리즈 보기](https://github.com/skylight0331/RisuPost/releases/tag/v1.3.6)',
                    '- <script>window.__xss=1</script> [bad](javascript:alert(1))',
                ].join('\n'),
                date: null,
            },
            progress: null,
            error: null,
            checkedAt: Date.now(),
            releasePage: 'https://github.com/skylight0331/RisuPost/releases',
            testBuild: false,
        }

        const target = document.createElement('div')
        document.body.appendChild(target)
        const inst = mount(AppUpdateDialog, { target })
        try {
            await tick()
            const container = document.querySelector('[data-app-update-dialog] .update-notes-md')
            expect(container).not.toBeNull()
            expect(container!.querySelector('h5')?.textContent).toBe('RisuPost 1.3.6')
            expect(container!.querySelector('h6')?.textContent).toBe('주요 수정')
            expect(container!.querySelector('li strong')?.textContent).toBe('스크롤 점프 해결')
            expect(container!.querySelector('li code')?.textContent).toBe('backup.bin')
            const link = container!.querySelector('a')
            expect(link?.getAttribute('href')).toBe('https://github.com/skylight0331/RisuPost/releases/tag/v1.3.6')
            expect(link?.getAttribute('target')).toBe('_blank')
            expect(container!.querySelector('script')).toBeNull()
            expect(container!.innerHTML).not.toMatch(/href="javascript:/i)
        } finally {
            appUpdate.dialogOpen = false
            await unmount(inst)
            target.remove()
        }
    })
})
