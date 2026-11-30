import { beforeEach, describe, expect, test, vi } from 'vitest'
import { get } from 'svelte/store'

const mocks = vi.hoisted(() => ({ mode: 'classic', layerClosed: false, hasLayer: false, pluginOverlay: false, pluginBacks: 0 }))

vi.mock('../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        MobileGUI: writable(false), DynamicGUI: writable(false), sideBarStore: writable(false), sideBarClosing: writable(false), MobileGUIStack: writable(0), MobileSideBar: writable(0),
        selectedCharID: writable(-1), settingsOpen: writable(false), SettingsMenuIndex: writable(-1),
        alertStore: writable<{ type: string, msg: string }>({ type: 'none', msg: '' }),
    }
})
vi.mock('../characters', async () => {
    const stores = await import('../stores.svelte')
    return { deselectCharacter: () => stores.selectedCharID.set(-1) }
})
vi.mock('../routing', () => ({ SettingsRoute: { None: -1 } }))
vi.mock('../plugins/apiV3/pluginOverlays', () => ({
    backToPluginOverlay: () => { if (!mocks.pluginOverlay) return false; mocks.pluginBacks++; return true },
}))
vi.mock('src/lib/NewUI/uiMode.svelte', () => ({ uiMode: { get current() { return mocks.mode } } }))
vi.mock('src/lib/NewUI/nav.svelte', () => ({
    closeTopLayerFromShell: () => { if (!mocks.hasLayer) return false; mocks.layerClosed = true; return true },
}))

import { handleShellBack, installShellBack } from './backButton'
import { alertStore, DynamicGUI, MobileGUI, MobileGUIStack, MobileSideBar, selectedCharID, settingsOpen, SettingsMenuIndex, sideBarClosing, sideBarStore } from '../stores.svelte'

beforeEach(() => {
    mocks.mode = 'classic'; mocks.layerClosed = false; mocks.hasLayer = false; mocks.pluginOverlay = false; mocks.pluginBacks = 0
    DynamicGUI.set(false); sideBarStore.set(false); sideBarClosing.set(false); MobileGUI.set(false); MobileGUIStack.set(0); MobileSideBar.set(0); selectedCharID.set(-1); settingsOpen.set(false); SettingsMenuIndex.set(-1)
    alertStore.set({ type: 'none', msg: '' })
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

    test('a plugin screen over the app takes back, never the chat under it (0.7.4, S2D.VN player)', () => {
        mocks.mode = 'new'; mocks.hasLayer = true; mocks.pluginOverlay = true
        expect(handleShellBack()).toBe(true)
        expect(mocks.pluginBacks).toBe(1)
        expect(mocks.layerClosed).toBe(false)
        // An app dialog above the plugin screen still goes first.
        alertStore.set({ type: 'error', msg: 'x' })
        expect(handleShellBack()).toBe(true)
        expect(mocks.pluginBacks).toBe(1)
        // Plugin screen gone: the chat closes as before.
        mocks.pluginOverlay = false
        expect(handleShellBack()).toBe(true)
        expect(mocks.layerClosed).toBe(true)
        // Classic phone likewise keeps the chat.
        mocks.mode = 'classic'; mocks.pluginOverlay = true; MobileGUI.set(true); selectedCharID.set(2)
        expect(handleShellBack()).toBe(true)
        expect(get(selectedCharID)).toBe(2)
    })

    test('an open app dialog is closed first, never the screen under it (0.7.4)', () => {
        mocks.mode = 'new'; mocks.hasLayer = true
        alertStore.set({ type: 'error', msg: 'upstream failed' })
        expect(handleShellBack()).toBe(true)
        expect(get(alertStore)).toEqual({ type: 'none', msg: '' })
        expect(mocks.layerClosed).toBe(false)
        // A question is answered "no", like its close button.
        alertStore.set({ type: 'ask', msg: 'delete?' })
        expect(handleShellBack()).toBe(true)
        expect(get(alertStore)).toEqual({ type: 'none', msg: 'no' })
        expect(mocks.layerClosed).toBe(false)
        // Dialogs with no close (waiting, progress): the chat stays, the app goes to the background.
        alertStore.set({ type: 'wait', msg: 'loading' })
        expect(handleShellBack()).toBe(false)
        expect(get(alertStore).type).toBe('wait')
        expect(mocks.layerClosed).toBe(false)
        // Classic phone likewise.
        mocks.mode = 'classic'; MobileGUI.set(true); selectedCharID.set(2)
        alertStore.set({ type: 'normal', msg: 'hi' })
        expect(handleShellBack()).toBe(true)
        expect(get(selectedCharID)).toBe(2)
        expect(handleShellBack()).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
    })
})

describe('Android back key with a popup menu open (0.7.5)', () => {
    test('closes the menu first, then goes on as usual', async () => {
        const { openMenu, isMenuOpen } = await import('src/lib/UI/ContextMenu/contextMenu.svelte')
        MobileGUI.set(true); selectedCharID.set(2)
        openMenu({ x: 10, y: 10 }, [{ label: 'A', onSelect: () => {} }])
        expect(isMenuOpen()).toBe(true)
        expect(handleShellBack()).toBe(true)
        expect(isMenuOpen()).toBe(false)
        expect(get(selectedCharID)).toBe(2)
        expect(handleShellBack()).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
    })

    test('a plugin fullscreen screen and an app dialog come before the menu', async () => {
        const { openMenu, isMenuOpen, closeMenu } = await import('src/lib/UI/ContextMenu/contextMenu.svelte')
        openMenu({ x: 10, y: 10 }, [{ label: 'A', onSelect: () => {} }])
        mocks.pluginOverlay = true
        expect(handleShellBack()).toBe(true)
        expect(mocks.pluginBacks).toBe(1)
        expect(isMenuOpen()).toBe(true)
        mocks.pluginOverlay = false
        alertStore.set({ type: 'normal', msg: 'x' })
        expect(handleShellBack()).toBe(true)
        expect(get(alertStore).type).toBe('none')
        expect(isMenuOpen()).toBe(true)
        expect(handleShellBack()).toBe(true)
        expect(isMenuOpen()).toBe(false)
        closeMenu()
    })
})
