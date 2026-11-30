import tippy, { type Instance, type Props } from 'tippy.js'
import 'tippy.js/dist/tippy.css';
import 'tippy.js/themes/translucent.css';

// tippy's own triggers for these tooltips (its default: 'mouseenter focus').
const TRIGGERS = ['mouseenter', 'focus'] as const

let globalsBound = false

/**
 * A tippy tooltip created on the element's first hover or focus instead of at
 * mount. The sidebar mounts one per character, even on a phone where it is
 * hidden; with 200 characters making them took ~12% of the first home render
 * (0.8.0 W9b, .claude/release-check/0.8.0-home-render.md). Most are never hovered.
 *
 * The listener runs in the capture pass at the element itself, so the
 * listeners tippy adds there are already in place for the bubbling pass of
 * the same event: tippy handles that first mouseenter/focus exactly as if it
 * had been created at mount.
 */
function lazyTippy(node: HTMLElement, props: Partial<Props>) {
    let instance: Instance | null = null
    let content = props.content
    if (!globalsBound) {
        // tippy binds its document touch / window blur listeners on its first
        // call; keep that at mount time as before (no instance is made).
        globalsBound = true
        tippy([])
    }
    const create = () => {
        removeLazy()
        if (!instance) instance = tippy(node, { ...props, content })
    }
    const removeLazy = () => {
        for (const t of TRIGGERS) node.removeEventListener(t, create, true)
    }
    for (const t of TRIGGERS) node.addEventListener(t, create, true)
    return {
        update(newTip: string) {
            content = newTip
            instance?.setContent(newTip)
        },
        destroy() {
            removeLazy()
            instance?.destroy()
        }
    };
}

export function tooltip(node:HTMLElement, tip:string) {
    return lazyTippy(node, {
        content: tip,
        animation: 'fade',
        arrow: true,
        theme: 'translucent',
    })
}

export function tooltipRight(node:HTMLElement, tip:string) {
    return lazyTippy(node, {
        content: tip,
        animation: 'fade',
        arrow: true,
        placement: 'right',
        theme: 'translucent',
    })
}
