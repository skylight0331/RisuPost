import type { StageSettings } from './stageSettings'
type Input = {
    disabled: () => boolean
    settings: () => StageSettings
    next: () => void
    previous: () => void
    motion: () => boolean
}
const blocked = 'button,a,input,select,textarea,[role="button"]'
const copyArea = '.vn-speech,.vn-track,.vn-echo,.vn-line,.vn-sms'
export function gesturesOn(node: HTMLElement, input: Input) {
    let start: { x: number; y: number; id: number; time: number } | null = null
    let wheelAt = 0,
        ignoreClicks = 0,
        lastTouch = 0
    const target = (e: Event) => e.target as HTMLElement
    function down(e: PointerEvent) {
        if (e.pointerType === 'touch') lastTouch = performance.now()
        if (!e.isPrimary || e.button !== 0 || input.disabled() || !input.settings().swipe) {
            start = null
            return
        }
        start = { x: e.clientX, y: e.clientY, id: e.pointerId, time: performance.now() }
    }
    function end(e: PointerEvent) {
        if (!start || e.pointerId !== start.id) return
        const dx = e.clientX - start.x,
            dy = e.clientY - start.y
        const elapsed = performance.now() - start.time
        start = null
        if (
            elapsed > 900 ||
            Math.abs(dx) < Math.max(38, Math.min(96, node.clientWidth * 0.1)) ||
            Math.abs(dx) < Math.abs(dy) * 1.8 ||
            input.disabled() ||
            getSelection()?.toString()
        )
            return
        ignoreClicks = performance.now() + 380
        if (dx < 0) input.next()
        else input.previous()
    }
    const cancel = () => (start = null)
    function click(e: MouseEvent) {
        if (e.detail && performance.now() < ignoreClicks) {
            e.stopImmediatePropagation()
            e.preventDefault()
            ignoreClicks = 0
            return
        }
        if (input.disabled() || getSelection()?.toString() || target(e).closest(blocked)) return
        const ripple = input.settings().ripple
        if (ripple !== 'off' && input.motion()) {
            const flash = document.createElement('span')
            flash.className = 'vn-ripple'
            flash.setAttribute('aria-hidden', 'true')
            const pos = node.getBoundingClientRect()
            flash.style.left = e.clientX - pos.left + 'px'
            flash.style.top = e.clientY - pos.top + 'px'
            if (ripple === 'bang') flash.textContent = '!'
            node.appendChild(flash)
            setTimeout(() => flash.remove(), 500)
        }
        input.next()
    }
    function wheel(e: WheelEvent) {
        if (!input.settings().wheel || input.disabled() || e.ctrlKey || e.altKey || e.metaKey || Math.abs(e.deltaY) < 2)
            return
        const inside = target(e).closest(copyArea)
        if (inside && inside.scrollHeight > inside.clientHeight + 2) return
        e.preventDefault()
        const time = performance.now()
        if (time - wheelAt < 325) return
        wheelAt = time
        if (e.deltaY < 0) input.previous()
        else input.next()
    }
    function menu(e: MouseEvent) {
        if (
            !input.settings().rightClick ||
            e.button !== 2 ||
            performance.now() - lastTouch < 690 ||
            input.disabled() ||
            target(e).closest(copyArea + ',' + blocked) ||
            getSelection()?.toString()
        )
            return
        e.preventDefault()
        input.previous()
    }
    node.addEventListener('pointerdown', down)
    node.addEventListener('pointerup', end)
    node.addEventListener('pointercancel', cancel)
    node.addEventListener('wheel', wheel, { passive: false })
    node.addEventListener('click', click, true)
    node.addEventListener('contextmenu', menu)
    return {
        destroy() {
            node.removeEventListener('pointerdown', down)
            node.removeEventListener('pointerup', end)
            node.removeEventListener('pointercancel', cancel)
            node.removeEventListener('click', click, true)
            node.removeEventListener('wheel', wheel)
            node.removeEventListener('contextmenu', menu)
        }
    }
}
export function controllerKeys(read: (button: number) => void) {
    let raf = 0,
        last: boolean[] = []
    function poll() {
        if (!document.hidden) {
            let pad: Gamepad
            try {
                pad = Array.from(navigator.getGamepads?.() ?? []).find(Boolean)
            } catch {
                return
            }
            if (pad) {
                const next = pad.buttons.map((b) => b.pressed)
                if (last.length) for (const i of [0, 1, 2, 3, 14, 15]) if (next[i] && !last[i]) read(i)
                last = next
            } else last = []
        } else last = []
        raf = requestAnimationFrame(poll)
    }
    poll()
    return () => cancelAnimationFrame(raf)
}
