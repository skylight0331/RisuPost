// Runs INSIDE a plugin frame: factory.ts puts this function's source into
// the guest bridge, so it must not use anything from outside its own body.
// The Android back key while the plugin's fullscreen container covers the
// app (pluginOverlays.ts): a plugin can take it itself (window
// 'risupostback', preventDefault()) and the answer is "handled"; otherwise
// the plugin gets the Escape key, which plugins already use to close or
// skip, and the answer is "not handled".
export function guestHandleBack(win: Window & typeof globalThis, doc: Document): boolean {
    let handled = false
    try {
        const back = new win.CustomEvent('risupostback', { cancelable: true })
        win.dispatchEvent(back)
        handled = back.defaultPrevented
        if (!handled) {
            const target = doc.activeElement || doc.body || doc.documentElement
            const init = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true }
            target.dispatchEvent(new win.KeyboardEvent('keydown', init))
            target.dispatchEvent(new win.KeyboardEvent('keyup', init))
        }
    } catch (e) {
        console.warn('[RisuPost] back key for plugin failed', e)
    }
    return handled
}
