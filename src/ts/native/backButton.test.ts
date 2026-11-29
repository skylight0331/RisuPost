import { beforeEach, describe, expect, test, vi } from 'vitest'
import { get } from 'svelte/store'

const mocks = vi.hoisted(() => ({ mode: 'classic', layerClosed: false, hasLayer: false }))

vi.mock('../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        MobileGUI: writable(false), DynamicGUI: writable(false), sideBarStore: writable(false), sideBarClosing: writable(false), MobileGUIStack: writable(0), MobileSideBar: writable(0),
        selectedCharID: writable(-1), settingsOpen: writable(false), SettingsMenuIndex: writable(-1),
    }
})
vi.mock('../characters', async () => {
    const stores = await import('../stores.svelte')
    return { deselectCharacter: () => stores.selectedCharID.set(-1) }
})
vi.mock('../routing', () => ({ SettingsRoute: { None: -1 } }))
vi.mock('src/lib/NewUI/uiMode.svelte', () => ({ uiMode: { get current() { return mocks.mode } } }))
vi.mock('src/lib/NewUI/nav.svelte', () => ({
    closeTopLayerFromShell: () => { if (!mocks.hasLayer) return false; mocks.layerClosed = true; return true },
}))

import { handleShellBack, installShellBack } from './backButton'
import { DynamicGUI, MobileGUI, MobileGUIStack, MobileSideBar, selectedCharID, settingsOpen, SettingsMenuIndex, sideBarClosing, sideBarStore } from '../stores.svelte'

beforeEach(() => {
    mocks.mode = 'classic'; mocks.layerClosed = false; mocks.hasLayer = false
    DynamicGUI.set(false); sideBarStore.set(false); sideBarClosing.set(false); MobileGUI.set(false); MobileGUIStack.set(0); MobileSideBar.set(0); selectedCharID.set(-1); settingsOpen.set(false); SettingsMenuIndex.set(-1)
})

describe('Android back key', () => {
    test('classic phone: side menu, then chat, then settings page, then nothing', () => {
        MobileGUI.set(true); selectedCharID.set(2); MobileSideBar.set(1)
        expect(handleShellBack()).toBe(true)
        expect(get(MobileSideBar)).toBe(0)
        expect(get(selectedCharID)).toBe(2)
        expect(handleShellBack()).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
        MobileGUIStack.set(2); SettingsMenuIndex.set(5)
        expect(handleShellBack()).toBe(true)
        expect(get(SettingsMenuIndex)).toBe(-1)
        expect(handleShellBack()).toBe(false)
    })

    test('classic wide layout closes settings, otherwise leaves the app', () => {
        selectedCharID.set(1)
        expect(handleShellBack()).toBe(false)
        settingsOpen.set(true)
        expect(handleShellBack()).toBe(true)
        expect(get(settingsOpen)).toBe(false)
        DynamicGUI.set(true); sideBarStore.set(true)
        expect(handleShellBack()).toBe(true)
        expect(get(sideBarClosing)).toBe(true)
        selectedCharID.set(-1); sideBarClosing.set(false)
        expect(handleShellBack()).toBe(false)
    })

    test('New UI closes its top layer only', () => {
        mocks.mode = 'new'
        expect(handleShellBack()).toBe(false)
        mocks.hasLayer = true
        expect(handleShellBack()).toBe(true)
        expect(mocks.layerClosed).toBe(true)
    })

    test('the installed hook never throws', () => {
        installShellBack()
        mocks.mode = 'new'
        mocks.hasLayer = true
        expect((globalThis as any).__risupostBack()).toBe(true)
    })
})
