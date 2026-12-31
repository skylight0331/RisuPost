<script lang="ts">
    // The reply card stack (0.7.2): can be dragged (mouse / touch / pen) and
    // folded. The place belongs to the stack, not to each card; it and the
    // fold are kept on this device (genCardPlacement.ts). Never moved: the
    // default top-center place that NotificationLayer works out.
    import { onMount, tick } from 'svelte'
    import { language } from 'src/lang'
    import type { GenerationRecord } from 'src/ts/notifications/generationSummary'
    import {
        belowTopBar, clampPos, fromPlacement, insetBounds, isDoubleTap, loadPrefs, nudge, passedThreshold, savePrefs, toPlacement,
        type Bounds, type CardPrefs, type Pos, type Size, type Tap,
    } from 'src/ts/notifications/genCardPlacement'
    import { cardLayer } from 'src/ts/notifications/cardLayer'
    import GenerationCard from './GenerationCard.svelte'

    let { cards, phone, defaultStyle }: { cards: GenerationRecord[], phone: boolean, defaultStyle: string } = $props()
    const t = language.notifications

    let prefs = $state<CardPrefs>(loadPrefs())
    let el = $state<HTMLDivElement>()
    let chatBar = $state(false)
    let size = $state<Size>({ w: 0, h: 0 })
    let bounds = $state<Bounds>({ left: 0, top: 0, right: 0, bottom: 0 })
    /** Live place while a drag runs (px, top-left). */
    let dragPos = $state<Pos | null>(null)
    let announce = $state('')

    const placed = $derived(!!prefs.placement || !!dragPos)
    const pos = $derived(dragPos ?? (prefs.placement ? fromPlacement(prefs.placement, size, bounds) : null))
    const style = $derived(placed && pos
        ? `transform:translate3d(${Math.round(pos.x)}px,${Math.round(pos.y)}px,0)`
        : defaultStyle)

    function save() { savePrefs($state.snapshot(prefs) as CardPrefs) }

    // ── Room on screen: visual viewport (keyboard, zoom) minus the safe area.
    let probe: HTMLDivElement | null = null
    function safeArea() {
        try {
            if (!probe) {
                probe = document.createElement('div')
                probe.setAttribute('aria-hidden', 'true')
                probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;'
                    + 'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);'
                document.body.appendChild(probe)
            }
            const cs = getComputedStyle(probe)
            return { top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0, bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0 }
        } catch {
            return { top: 0, right: 0, bottom: 0, left: 0 }
        }
    }
    function readBounds(): Bounds {
        const iw = window.innerWidth
        const ih = window.innerHeight
        const vv = window.visualViewport
        const vp = vv
            ? { left: Math.max(0, vv.offsetLeft), top: Math.max(0, vv.offsetTop), width: Math.min(vv.width, iw), height: Math.min(vv.height, ih) }
            : { left: 0, top: 0, width: iw, height: ih }
        const top = topBarBottom()
        // The back and inspector buttons remain usable while a model is
        // working, without pushing the unpinned stack down by a whole toolbar.
        chatBar = top > 0 && !document.querySelector('.story-frame, dialog[open], [role="dialog"][aria-modal="true"]')
        return belowTopBar(insetBounds(vp, safeArea()), top)
    }
    // New UI's top bar (back arrow, chat panel button) stays uncovered.
    function topBarBottom(): number {
        let bottom = 0
        try {
            for (const bar of document.querySelectorAll('.nu-root .nu-topbar')) {
                const r = bar.getBoundingClientRect()
                if (r.height > 0 && r.width > 0 && r.top < window.innerHeight / 3) bottom = Math.max(bottom, r.bottom)
            }
        } catch { /* no bar */ }
        return bottom
    }
    function readSize(): Size {
        // Layout size; the transform does not change it.
        return el ? { w: el.offsetWidth, h: el.offsetHeight } : { w: 0, h: 0 }
    }
    let boundsFrame = 0
    function refreshBounds() {
        if (document.visibilityState === 'hidden') return
        if (boundsFrame) return
        boundsFrame = requestAnimationFrame(() => {
            boundsFrame = 0
            try {
                const b = readBounds()
                if (b.left !== bounds.left || b.top !== bounds.top || b.right !== bounds.right || b.bottom !== bounds.bottom) bounds = b
                const s = readSize()
                if (s.w !== size.w || s.h !== size.h) size = s
            } catch { /* keep the last */ }
        })
    }

    onMount(() => {
        bounds = readBounds()
        size = readSize()
        const vv = window.visualViewport
        window.addEventListener('resize', refreshBounds)
        window.addEventListener('orientationchange', refreshBounds)
        vv?.addEventListener('resize', refreshBounds)
        vv?.addEventListener('scroll', refreshBounds)
        // Screens change under the card (a top bar comes or goes) without a resize.
        const barTimer = setInterval(() => {
            if (document.visibilityState !== 'hidden') refreshBounds()
        }, 2500)
        let ro: ResizeObserver | null = null
        if (el && typeof ResizeObserver === 'function') {
            ro = new ResizeObserver(() => {
                const s = readSize()
                if (s.w !== size.w || s.h !== size.h) size = s
            })
            ro.observe(el)
        }
        return () => {
            window.removeEventListener('resize', refreshBounds)
            window.removeEventListener('orientationchange', refreshBounds)
            vv?.removeEventListener('resize', refreshBounds)
            vv?.removeEventListener('scroll', refreshBounds)
            ro?.disconnect()
            clearInterval(barTimer)
            if (boundsFrame) cancelAnimationFrame(boundsFrame)
            if (moveFrame) cancelAnimationFrame(moveFrame)
            endPress()
            clearTimeout(announceTimer)
            probe?.remove()
            probe = null
        }
    })

    // ── Drag.
    interface Press { id: number, x0: number, y0: number, startX: number, startY: number, type: string, handle: boolean, active: boolean, target: Element | null }
    let press: Press | null = null
    let pending: Pos | null = null
    let moveFrame = 0
    let suppressClick = false
    let lastTap: Tap | null = null

    function currentPos(): Pos {
        if (pos) return pos
        const r = el!.getBoundingClientRect()
        return { x: r.left, y: r.top }
    }

    function onpointerdown(e: PointerEvent) {
        if (press || !el) return
        if (e.pointerType === 'mouse' && e.button !== 0) return
        const target = e.target as Element | null
        const card = target?.closest?.('[data-gen-draggable]')
        if (!card) return
        const handle = !!target!.closest('[data-drag-handle]')
        // Stop / close / fold: a press there is that button, never a drag.
        if (!handle && target!.closest('[data-no-drag]')) return
        const start = currentPos()
        press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, startX: start.x, startY: start.y, type: e.pointerType, handle, active: false, target: card }
        window.addEventListener('pointermove', onpointermove, { passive: false })
        window.addEventListener('pointerup', onpointerup)
        window.addEventListener('pointercancel', onpointercancel)
    }

    function onpointermove(e: PointerEvent) {
        if (!press || e.pointerId !== press.id) return
        const dx = e.clientX - press.x0
        const dy = e.clientY - press.y0
        if (!press.active) {
            if (!passedThreshold(dx, dy, press.type, press.handle)) return
            press.active = true
            lastTap = null
            try { (press.target as HTMLElement | null)?.setPointerCapture?.(e.pointerId) } catch { /* window listeners still follow */ }
            bounds = readBounds()
            size = readSize()
            dragPos = clampPos({ x: press.startX, y: press.startY }, size, bounds)
        }
        e.preventDefault()
        pending = clampPos({ x: press.startX + dx, y: press.startY + dy }, size, bounds)
        // One write a frame, whatever the pointer rate.
        if (!moveFrame) moveFrame = requestAnimationFrame(() => {
            moveFrame = 0
            if (pending && press?.active) dragPos = pending
        })
    }

    function finishDrag() {
        const p = pending ?? dragPos
        if (p) {
            prefs.placement = toPlacement(p, size, bounds)
            save()
        }
        dragPos = null
        pending = null
        // The click that ends a drag is not a tap on the card.
        suppressClick = true
        setTimeout(() => { suppressClick = false }, 0)
    }

    function onpointerup(e: PointerEvent) {
        if (!press || e.pointerId !== press.id) return
        const p = press
        endPress()
        if (p.active) { finishDrag(); return }
        if (p.handle) {
            const tap = { t: e.timeStamp || Date.now(), x: e.clientX, y: e.clientY }
            if (isDoubleTap(lastTap, tap)) { lastTap = null; resetPlace() }
            else lastTap = tap
        }
    }

    function onpointercancel(e: PointerEvent) {
        if (!press || e.pointerId !== press.id) return
        const p = press
        endPress()
        if (p.active) finishDrag()
    }

    function endPress() {
        if (typeof window !== 'undefined') {
            window.removeEventListener('pointermove', onpointermove)
            window.removeEventListener('pointerup', onpointerup)
            window.removeEventListener('pointercancel', onpointercancel)
        }
        if (moveFrame) { cancelAnimationFrame(moveFrame); moveFrame = 0 }
        press = null
    }

    function onclickcapture(e: MouseEvent) {
        if (!suppressClick) return
        e.preventDefault()
        e.stopPropagation()
        suppressClick = false
    }

    function resetPlace() {
        dragPos = null
        prefs.placement = null
        save()
        announce = ''
        clearTimeout(announceTimer)
        void tick().then(() => {
            announce = t.genMovedHome
            announceTimer = setTimeout(() => { announce = '' }, 4000)
        })
    }
    let announceTimer: ReturnType<typeof setTimeout> | undefined

    // Keyboard on the handle: arrows move, Home puts it back.
    function onkeydown(e: KeyboardEvent) {
        const target = e.target as Element | null
        if (!target?.closest?.('[data-drag-handle]') || !el) return
        if (e.key === 'Home') { e.preventDefault(); resetPlace(); return }
        const from = currentPos()
        const next = nudge(from, e.key, e.shiftKey)
        if (!next) return
        e.preventDefault()
        bounds = readBounds()
        size = readSize()
        prefs.placement = toPlacement(clampPos(next, size, bounds), size, bounds)
        save()
    }

    // ── Fold.
    async function toggleCollapsed() {
        const hadFocus = !!el?.contains(document.activeElement)
        prefs.collapsed = !prefs.collapsed
        save()
        if (!hadFocus) return
        await tick()
        const next = el?.querySelector<HTMLElement>(prefs.collapsed ? '[data-gen-pill]' : '[data-gen-collapse]')
        next?.focus()
    }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="nt-gen-stack nt-scope" use:cardLayer bind:this={el} data-phone={phone} data-placed={placed} data-collapsed={prefs.collapsed}
    data-chatbar={chatBar} data-dragging={!!dragPos} style={style || undefined} aria-live="polite" data-generation-cards
    {onpointerdown} {onclickcapture} {onkeydown}>
    {#each cards as rec (rec.id)}
        <GenerationCard {rec} collapsed={prefs.collapsed} ontogglecollapse={toggleCollapsed} />
    {/each}
    <span class="nt-sr-only" role="status">{announce}</span>
</div>
