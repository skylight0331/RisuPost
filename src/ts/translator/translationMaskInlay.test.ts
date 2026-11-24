// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest'
import { getTranslationSourceKey } from './translationMask'

// The real parser: an inlay renders as a loading placeholder until its info is
// fetched and as an <img> afterwards, so the same message produced two
// different LLM translation cache keys (a re-translation on re-display).
const { getInlayInfosBatch } = vi.hoisted(() => ({ getInlayInfosBatch: vi.fn() }))
vi.mock('../stores.svelte', () => ({
    DBState: { db: { hideAllImages: false, inlayImagePriority: false } },
    selectedCharID: { subscribe: () => () => {} },
    selIdState: { selId: 0 },
}))
vi.mock('../process/files/inlays', () => ({ getInlayInfosBatch }))

import { parseInlayAssets, resolveInlayPlaceholders } from '../parser/parser.svelte'

test('a message keeps one translation key before and after its inlay loads', async () => {
    let observe: IntersectionObserverCallback | null = null
    vi.stubGlobal('IntersectionObserver', class {
        constructor(cb: IntersectionObserverCallback) { observe = cb }
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() { return [] }
    })
    getInlayInfosBatch.mockResolvedValue({ abc: { type: 'image', width: 10, height: 20 }, def: { type: 'image', width: 5, height: 5 } })

    const msg = 'Hello.\n{{inlayed::abc}}\nMiddle {{inlay::def}} text.\nBye.'
    const first = parseInlayAssets(msg)

    const root = document.createElement('div')
    root.innerHTML = first
    document.body.appendChild(root)
    resolveInlayPlaceholders(root)
    const placeholders = Array.from(root.querySelectorAll('[data-inlay-id]'))
    observe!(placeholders.map(target => ({ isIntersecting: true, target }) as any), {} as any)
    await vi.waitFor(() => expect(root.querySelectorAll('img').length).toBe(2))

    const second = parseInlayAssets(msg)
    expect(second).not.toBe(first)
    expect(second).toContain('<img translate="no"')
    expect(getTranslationSourceKey(second)).toBe(getTranslationSourceKey(first))
    expect(getTranslationSourceKey(first)).toBe('Hello.\n<x-notrans n="0"></x-notrans>\n\n\nMiddle <x-notrans n="1"></x-notrans> text.\nBye.')
    vi.unstubAllGlobals()
})
