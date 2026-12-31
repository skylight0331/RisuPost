import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
    AM_HOST_SELECTOR,
    installAssetMaidFloatingDrag,
    isAssetMaidDraggableTarget,
    isAssetMaidNativeFloating,
    readAssetMaidFloatPos,
    writeAssetMaidFloatPos
} from './assetMaidFloatingDrag'

function makeHost(nativeFloating = false): HTMLElement {
    const host = document.createElement('div')
    host.setAttribute('x-am-root-host', 'asset-maid-runtime-toast')
    const bar = document.createElement('div')
    bar.className = 'x-risu-am-generation-count'
    if (nativeFloating) bar.setAttribute('x-am-floating', 'true')
    const toggle = document.createElement('button')
    toggle.className = 'x-risu-am-generation-count__toggle'
    toggle.textContent = '1'
    const panel = document.createElement('div')
    panel.className = 'x-risu-am-generation-count__panel'
    const input = document.createElement('input')
    panel.appendChild(input)
    bar.appendChild(toggle)
    bar.appendChild(panel)
    host.appendChild(bar)
    return host
}

describe('assetMaidFloatingDrag', () => {
    beforeEach(() => {
        localStorage.clear()
        document.body.innerHTML = ''
    })
    afterEach(() => {
        localStorage.clear()
        document.body.innerHTML = ''
    })

    it('reads and writes valid float positions in localStorage', () => {
        expect(readAssetMaidFloatPos()).toBeNull()
        writeAssetMaidFloatPos({ h: 'left', x: 24, v: 'top', y: 80 })
        expect(readAssetMaidFloatPos()).toEqual({ h: 'left', x: 24, v: 'top', y: 80 })
        writeAssetMaidFloatPos(null)
        expect(readAssetMaidFloatPos()).toBeNull()
    })

    it('detects native floating mode and filters draggable targets cleanly', () => {
        const fixedHost = makeHost(false)
        const nativeHost = makeHost(true)
        expect(isAssetMaidNativeFloating(fixedHost)).toBe(false)
        expect(isAssetMaidNativeFloating(nativeHost)).toBe(true)

        const toggle = fixedHost.querySelector('.x-risu-am-generation-count__toggle')
        const input = fixedHost.querySelector('input')
        expect(isAssetMaidDraggableTarget(toggle)).toBe(true)
        expect(isAssetMaidDraggableTarget(input)).toBe(false)
        expect(isAssetMaidDraggableTarget(fixedHost)).toBe(false)
    })

    it('attaches drag styling to fixed Asset Maid hosts, applies saved position, and yields when native floating activates', async () => {
        writeAssetMaidFloatPos({ h: 'left', x: 20, v: 'top', y: 96 })
        const host = makeHost(false)
        document.body.appendChild(host)

        const cleanup = installAssetMaidFloatingDrag()
        try {
            const attached = document.querySelector<HTMLElement>(AM_HOST_SELECTOR)
            expect(attached?.getAttribute('data-rp-am-drag')).toBe('1')
            expect(attached?.getAttribute('data-rp-am-anchor')).toBe('left')
            expect(attached?.getAttribute('data-rp-am-edge')).toBe('top')
            expect(attached?.style.left).toBe('20px')
            expect(attached?.style.top).toBe('96px')

            // Turning on Asset Maid's native floating mode immediately yields control
            const bar = attached?.querySelector('.x-risu-am-generation-count')
            bar?.setAttribute('x-am-floating', 'true')
            await new Promise((r) => setTimeout(r, 20))
            expect(attached?.hasAttribute('data-rp-am-drag')).toBe(false)
            expect(attached?.style.left).toBe('')
        } finally {
            cleanup()
        }
    })
})
