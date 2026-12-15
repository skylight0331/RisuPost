import { requestPostClose } from '../postTools/panel'
// The Android back key (MainActivity.onBackPressed asks the page first).
//
// Before 0.7.3 the shell called WebView.goBack() whenever the WebView said it
// could go back. That walks the WebView's own session history, which this
// app does not control: entries a script added without a tap are skipped, so
// "back" could land on an older *document* of the page (a reload or an earlier
// load of the same address), which runs the leave-page check and blocks the
// page until it is answered, or replaces the page and drops a reply still
// being generated in it. Now the page itself says what back means; when there
// is nothing to close, the shell sends the app to the background (the page,
// and any generation in it, keeps running).
import { get } from "svelte/store"
import { alertStore, DynamicGUI, MobileGUI, MobileGUIStack, MobileSideBar, selectedCharID, settingsOpen, SettingsMenuIndex, sideBarClosing, sideBarStore } from "../stores.svelte"
import { SettingsRoute } from "../routing"
import { deselectCharacter } from "../characters"
import { uiMode } from "src/lib/NewUI/uiMode.svelte"
import { closeTopLayerFromShell } from "src/lib/NewUI/nav.svelte"
import type { alertData } from "../alert"
import { backToPluginOverlay } from "../plugins/apiV3/pluginOverlays"
import { closeMenuForBack } from "src/lib/UI/ContextMenu/contextMenu.svelte"

// App dialogs the back key closes like their own close button / outside tap
// (AlertComp's onOpenChange): the answer a dismissed dialog gives.
const DISMISSED_ALERT_ANSWER: Partial<Record<alertData['type'], string>> = {
    error: '', normal: '', markdown: '', ask: 'no', pluginconfirm: 'no',
}

/** True when the key was used on the screen; false: the shell sends the app to the background. */
export function handleShellBack(): boolean {
    // An app dialog covers the whole screen: back closes it, never a screen
    // hidden under it (0.7.4: back during an error dialog closed the chat
    // underneath, so on screen nothing seemed to happen).
    const alert = get(alertStore)
    if (alert.type !== 'none') {
        const answer = DISMISSED_ALERT_ANSWER[alert.type]
        if (answer === undefined) return false
        alertStore.set({ type: 'none', msg: answer })
        return true
    }
    // A plugin's permission dialog, then a plugin's fullscreen screen (S2D.VN's
    // player opens over the chat after each reply): back goes to it, never to
    // the app screen hidden under it (0.7.4: back closed the chat under the
    // player, so on screen nothing happened).
    if (backToPluginOverlay()) return true
    // An open popup menu (right-click / "+" picker, 0.7.5) sits over the
    // screen it was opened on: back closes it first, like Esc.
    if (closeMenuForBack()) return true
    if (requestPostClose()) return true
    if (uiMode.current === 'new') return closeTopLayerFromShell()
    // Classic: the same steps as the phone header's back arrow (MobileHeader).
    // Moving away from a chat while it generates is allowed (0.7.2); the
    // reply still lands in its own chat.
    if (get(MobileGUI)) {
        if (get(selectedCharID) !== -1 && get(MobileSideBar) > 0) {
            MobileSideBar.set(0)
            return true
        }
        if (get(selectedCharID) !== -1) {
            deselectCharacter()
            return true
        }
        if (get(MobileGUIStack) === 2 && get(SettingsMenuIndex) > -1) {
            SettingsMenuIndex.set(SettingsRoute.None)
            return true
        }
        return false
    }
    if (get(settingsOpen)) {
        settingsOpen.set(false)
        SettingsMenuIndex.set(SettingsRoute.None)
        return true
    }
    // Narrow classic layout: the character list covers the open chat.
    if (get(DynamicGUI) && get(sideBarStore) && get(selectedCharID) >= 0) {
        sideBarClosing.set(true)
        return true
    }
    return false
}

export function installShellBack(): void {
    (globalThis as { __risupostBack?: () => boolean }).__risupostBack = () => {
        try {
            return handleShellBack()
        } catch (error) {
            console.warn('[AppShell] back handling failed', error)
            return false
        }
    }
}
