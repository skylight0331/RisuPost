// The app-wide right-click policy (see contextMenuAction.ts for the rules).
// Runs after every target's own handler (bubble phase on window), so it only
// decides for right-clicks nothing else took.
import { CopyIcon, ExternalLinkIcon } from '@lucide/svelte'
import { language } from 'src/lang'
import { appShellKind } from 'src/ts/native/shell'
import { openMenu } from './contextMenu.svelte'
import { contextMenuPointerType, decideUnhandled, type ShellKind } from './contextMenuAction'
import type { MenuEntry } from './menuModel'

export function linkMenuEntries(anchor: HTMLAnchorElement): MenuEntry[] {
    const t = language.contextMenu
    const href = anchor.href
    return [
        { id: 'link-open', label: t.openLink, icon: ExternalLinkIcon, onSelect: () => { anchor.click() } },
        { id: 'link-copy', label: t.copyLinkAddress, icon: CopyIcon, disabled: !href, onSelect: async () => { await navigator.clipboard.writeText(href) } },
    ]
}

export function installAppContextMenuPolicy(shell: () => ShellKind = appShellKind): () => void {
    if (typeof window === 'undefined') return () => {}
    const handler = (e: MouseEvent) => {
        if (e.defaultPrevented) return
        const target = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement ?? null
        const decision = decideUnhandled(shell(), target, getSelection(), contextMenuPointerType(e), {
            point: { x: e.clientX, y: e.clientY },
            path: e.composedPath?.(),
        })
        if (decision === 'leave') return
        e.preventDefault()
        if (decision === 'link-menu') {
            const a = target?.closest('a[href]') as HTMLAnchorElement | null
            if (a) openMenu({ x: e.clientX, y: e.clientY }, linkMenuEntries(a), { label: language.contextMenu.linkMenu, anchorEl: a })
        }
    }
    window.addEventListener('contextmenu', handler)
    return () => {
        window.removeEventListener('contextmenu', handler)
    }
}
