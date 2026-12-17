import { afterEach, expect, it, vi } from 'vitest'
import { createCoverLoader } from './covers'

afterEach(() => vi.unstubAllGlobals())

it('loads the first covers immediately and only starts the others near the viewport', () => {
    let notify: (entries: Partial<IntersectionObserverEntry>[]) => void
    const observe = vi.fn()
    const unobserve = vi.fn()
    const disconnect = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
        constructor(handler: typeof notify) { notify = handler }
        observe = observe
        unobserve = unobserve
        disconnect = disconnect
    })
    const loader = createCoverLoader()
    const first = document.createElement('img')
    const next = document.createElement('img')
    const removed = document.createElement('img')
    loader.cover(first, {url:'first.webp', eager:true})
    const action = loader.cover(next, {url:'second.webp', eager:false})
    loader.cover(removed, {url:'third.webp', eager:false}).destroy()
    expect(first.getAttribute('src')).toBe('first.webp')
    expect(observe).toHaveBeenCalledTimes(2)
    notify!([{target:next, isIntersecting:false}, {target:removed, isIntersecting:true}])
    expect(removed.hasAttribute('src')).toBe(false)
    expect(next.hasAttribute('src')).toBe(false)
    notify!([{target:next, isIntersecting:true}])
    expect(next.getAttribute('src')).toBe('second.webp')
    expect(unobserve).toHaveBeenCalledWith(next)
    next.hidden = true
    action.update({url:'replacement.webp', eager:true})
    expect(next.hidden).toBe(false)
    expect(next.getAttribute('src')).toBe('replacement.webp')
    loader.disconnect()
    expect(disconnect).toHaveBeenCalledOnce()
})

it('preserves images when a browser lacks IntersectionObserver', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    const image = document.createElement('img')
    createCoverLoader().cover(image, {url:'fallback.webp', eager:false})
    expect(image.getAttribute('src')).toBe('fallback.webp')
})
