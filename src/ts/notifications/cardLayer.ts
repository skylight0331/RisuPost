/** Keep a non-modal, draggable stack above nested editors and the VN.
 * A native modal makes its siblings inert, even if they are popovers.
 * Keep the stack inside it until it closes, without moving focus. */
export function cardLayer(node: HTMLDivElement) {
    const home = node.parentElement
    const after = node.nextSibling
    let alive = true
    let manual = typeof node.showPopover === 'function'
    let seen: HTMLDialogElement[] = []
    const observer = new MutationObserver(() => {
        if (!node.isConnected || seen.some((dialog) => !dialog.open || !dialog.isConnected)) raise()
    })
    function hide() {
        try {
            if (manual && node.matches(':popover-open')) node.hidePopover()
        } catch {
            /* document being torn down */
        }
    }
    function raise(force = false) {
        if (!alive || !home) return
        const fullscreen = document.fullscreenElement
        let dialogs: HTMLDialogElement[] = []
        try {
            dialogs = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog:modal'))
        } catch {
            /* legacy WebView */
        }
        seen = seen.filter((d) => dialogs.includes(d))
        for (const d of dialogs) if (!seen.includes(d)) seen.push(d)
        const parent = seen.at(-1) ?? fullscreen ?? home
        const move = node.parentElement !== parent
        if (force || move) hide()
        if (move) {
            observer.disconnect()
            if (parent === home) home.insertBefore(node, after?.parentNode === home ? after : null)
            else {
                parent.appendChild(node)
                observer.observe(document.body, {
                    childList: true,
                    subtree: true,
                    attributes: true,
                    attributeFilter: ['open']
                })
            }
        }
        if (manual && node.isConnected) {
            try {
                node.popover = 'manual'
                if (!node.matches(':popover-open')) node.showPopover()
            } catch {
                manual = false
                node.removeAttribute('popover')
            }
        }
    }
    function toggle(event: Event) {
        const element = event.target
        if (!(element instanceof HTMLElement) || element === node || node.contains(element)) return
        if (!element.matches('dialog,[popover]')) return
        if (element instanceof HTMLDialogElement && element.open) seen = [...seen.filter((d) => d !== element), element]
        raise((event as ToggleEvent).newState === 'open')
    }
    const refresh = () => raise(true)
    document.addEventListener('fullscreenchange', refresh)
    document.addEventListener('toggle', toggle, true)
    document.addEventListener('close', refresh, true)
    raise()
    return {
        destroy() {
            alive = false
            observer.disconnect()
            document.removeEventListener('fullscreenchange', refresh)
            document.removeEventListener('toggle', toggle, true)
            document.removeEventListener('close', refresh, true)
            hide()
            if (node.parentElement !== home) node.remove()
        }
    }
}
