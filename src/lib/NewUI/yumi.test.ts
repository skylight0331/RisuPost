import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: { plugins: [] } }, additionalChatMenu: [], additionalSettingsMenu: [] }))

import { yumiEnabled, yumiEntry } from './yumi'

const menu = (id: string, pluginName?: string) => ({ id, name: id, icon: '', iconType: 'none' as const, callback: () => {}, pluginName })

describe('Yumi Provider detection', () => {
    test('installed and switched on', () => {
        expect(yumiEnabled([{ name: 'provider-manager', enabled: true }])).toBe(true)
        expect(yumiEnabled([{ name: 'provider-manager', enabled: false }])).toBe(false)
        expect(yumiEnabled([{ name: 'other', enabled: true }])).toBe(false)
        expect(yumiEnabled(undefined)).toBe(false)
    })
    test('its own registered screen, else its chat button', () => {
        const screen = menu('uuid-1', 'provider-manager')
        const other = menu('uuid-2', 'someone-else')
        const chatButton = menu('provider-manager-chat-open-settings')
        expect(yumiEntry([other, screen], [chatButton])).toBe(screen)
        expect(yumiEntry([other], [chatButton])).toBe(chatButton)
        expect(yumiEntry([other], [])).toBeNull()
    })
})
