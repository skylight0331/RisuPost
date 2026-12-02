// Opens the asset manager on top of the page. Mounted on <body> so it is not
// clipped by the panel it was opened from (classic side panel, New UI chat
// panel tab or its "large view").

import { mount, unmount } from 'svelte'
import AssetEditor from '../../lib/AssetEditor/AssetEditor.svelte'
import GuardedRoot from '../../lib/UI/RenderGuard/GuardedRoot.svelte'
import type { OwnerRef } from './service.svelte'

let current: { app: Record<string, any>; host: HTMLElement; onClose?: () => void } | null = null

export function closeAssetEditor() {
    const c = current
    if (!c) return
    current = null
    void unmount(c.app)
    c.host.remove()
    try { c.onClose?.() } catch (error) { console.error(error) }
}

export function openAssetEditor(owner: OwnerRef, onClose?: () => void) {
    closeAssetEditor()
    const host = document.createElement('div')
    host.setAttribute('data-asset-editor-host', '')
    document.body.appendChild(host)
    // A root of its own: inside a render boundary, so an error drawing it
    // stays here (a notice; dismissing it closes the editor).
    const app = mount(GuardedRoot, { target: host, props: {
        component: AssetEditor,
        props: { owner, onclose: closeAssetEditor },
        where: 'asset-editor',
        ondismiss: closeAssetEditor,
    } })
    current = { app, host, onClose }
}
