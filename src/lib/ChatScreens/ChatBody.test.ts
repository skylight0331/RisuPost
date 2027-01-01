// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, tick, unmount } from 'svelte'
import { createClassComponent } from 'svelte/legacy'
import { DBState } from 'src/ts/stores.svelte'
import { InlineAssetIndex } from 'src/ts/parser/inlineAssets'
import { translateHTML } from 'src/ts/translator/translator'
import { getFileSrc, resolvePrioritizedAssetManifestNames } from 'src/ts/globalApi.svelte'

const parseMarkdownMock = vi.fn(async (...args: any[]) => `<p>${args[0]}</p>`)
const resolveInlayPlaceholdersMock = vi.fn()
const releaseMarkdownDraftMock = vi.fn((_stream: object, final: boolean) => final ? {} : undefined)
const trimMarkdownMock = vi.fn((md: string, _stream?: object) => md)
const images = new InlineAssetIndex([['face.png', 'exact'], ['tree.png', 'other']], [['face.png', 'module']])

vi.mock('src/ts/stores.svelte', () => ({
    DBState: {
        db: {
            autoTranslate: false,
            translator: '',
            newImageHandlingBeta: true,
            hideAllImages: false,
            showTranslationLoading: false,
        },
    },
}))

vi.mock('src/ts/parser/parser.svelte', () => ({
    ParseMarkdown: (...args: any[]) => parseMarkdownMock(...args),
    trimMarkdown: (md: string, stream?: object) => trimMarkdownMock(md, stream),
    releaseMarkdownDraft: (stream: object, final = false) => releaseMarkdownDraftMock(stream, final),
    addMetadataToElement: (md: string) => md,
    postTranslationParse: async (md: string) => md,
    resolveInlayPlaceholders: (...args: any[]) => resolveInlayPlaceholdersMock(...args),
    inlineImageAssets: () => images,
}))

vi.mock('src/ts/translator/translator', () => ({
    getLLMCache: vi.fn(async () => null),
    translateHTML: vi.fn(async (s: string) => s),
}))

vi.mock('src/ts/process/modules', () => ({
    getModuleAssets: () => [],
    getModules: () => [],
}))

vi.mock('src/ts/process/generationPin', () => ({
    withShownScope: <T>(fn: () => T) => fn(),
}))

vi.mock('src/ts/storage/database.svelte', () => ({
    getShownCharacter: () => ({ additionalAssets: [], additionalAssetManifest: { id: 'm' }, prebuiltAssetStyle: '' }),
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    getFileSrc: vi.fn(async (p: string) => `http://127.0.0.1/${p}`),
    resolvePrioritizedAssetManifestNames: vi.fn(async () => ({})),
}))

vi.mock('src/ts/alert', () => ({
    alertError: vi.fn(),
}))

import ChatBody from './ChatBody.svelte'

describe('ChatBody fast paths', () => {
    let target: HTMLDivElement

    beforeEach(() => {
        target = document.createElement('div')
        document.body.appendChild(target)
        parseMarkdownMock.mockClear()
        resolveInlayPlaceholdersMock.mockClear()
        releaseMarkdownDraftMock.mockClear()
        trimMarkdownMock.mockClear()
        vi.mocked(translateHTML).mockClear()
        vi.mocked(getFileSrc).mockClear()
    })

    afterEach(() => {
        target.remove()
    })

    const streamingRow = () => createClassComponent({
        component: ChatBody,
        target,
        props: {
            character: { type: 'simple', chaId: 'c1', customscript: [] },
            idx: 0, msgDisplay: 'chunk-1', role: 'char', modelShortName: '',
            translated: false, translating: false, retranslate: false,
            isStreaming: true, generationId: 'g1', renderRawStreaming: false,
            rawStreamingText: '', bodyRoot: target,
        },
    })

    it('reuses only this generation’s draft, releases it on reroll and renders the final text as stable', async () => {
        const app = streamingRow()
        try {
            await vi.waitFor(() => expect(target.textContent).toContain('chunk-1'))
            const first = parseMarkdownMock.mock.calls.at(-1)?.[5]
            expect(first).toBeDefined()
            expect(trimMarkdownMock.mock.calls.at(-1)?.[1]).toBe(first)
            app.$set({ msgDisplay: 'chunk-2' })
            await vi.waitFor(() => expect(target.textContent).toContain('chunk-2'))
            expect(parseMarkdownMock.mock.calls.at(-1)?.[5]).toBe(first)
            app.$set({ generationId: 'g2', msgDisplay: 'rerolled' })
            await vi.waitFor(() => expect(target.textContent).toContain('rerolled'))
            const next = parseMarkdownMock.mock.calls.at(-1)?.[5]
            expect(releaseMarkdownDraftMock).toHaveBeenCalledWith(first, false)
            expect(next).toBeDefined()
            expect(next).not.toBe(first)
            app.$set({ isStreaming: false })
            await vi.waitFor(() => expect(trimMarkdownMock).toHaveBeenLastCalledWith('<p>rerolled</p>', undefined))
            expect(releaseMarkdownDraftMock).toHaveBeenCalledWith(next, true)
            expect(parseMarkdownMock.mock.calls.at(-1)?.[5]).toBe(releaseMarkdownDraftMock.mock.results.at(-1)?.value)
        } finally {
            app.$destroy()
        }
    })

    it('abandons only outstanding worker jobs on superseding render, raw mode and unmount', async () => {
        const worker = (...args: any[]) => new Promise<string>((_resolve, reject) => {
            const signal: AbortSignal = args[6]
            signal.addEventListener('abort', () => reject(new DOMException('Superseded', 'AbortError')), { once: true })
        })
        parseMarkdownMock.mockImplementationOnce(worker).mockImplementationOnce(worker).mockImplementationOnce(worker)
        const app = streamingRow()
        let third: AbortSignal
        try {
            await tick()
            const first: AbortSignal = parseMarkdownMock.mock.calls[0][6]
            expect(first.aborted).toBe(false)
            app.$set({ msgDisplay: 'next' })
            await tick()
            const second: AbortSignal = parseMarkdownMock.mock.calls[1][6]
            expect(first.aborted).toBe(true)
            expect(second.aborted).toBe(false)
            app.$set({ renderRawStreaming: true, rawStreamingText: 'raw' })
            await tick()
            expect(second.aborted).toBe(true)
            app.$set({ renderRawStreaming: false, msgDisplay: 'last' })
            await tick()
            third = parseMarkdownMock.mock.calls[2][6]
            expect(third.aborted).toBe(false)
        } finally {
            app.$destroy()
        }
        await tick()
        expect(third.aborted).toBe(true)
        expect(parseMarkdownMock).toHaveBeenCalledTimes(3)
    })

    it('keeps the existing DOM while a chunk parses, then removes it for an empty result', async () => {
        const app = streamingRow()
        try {
            await vi.waitFor(() => expect(target.textContent).toContain('chunk-1'))
            const paragraph = target.querySelector('p')
            expect(paragraph).toBeTruthy()
            let finish: (value: string) => void
            parseMarkdownMock.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve }))
            app.$set({ msgDisplay: 'hidden by script' })
            await tick()
            await tick()
            expect(target.querySelector('p')).toBe(paragraph)
            finish('')
            await vi.waitFor(() => expect(target.querySelector('p')).toBeNull())
            app.$set({ msgDisplay: 'visible again' })
            await vi.waitFor(() => expect(target.textContent).toContain('visible again'))
        } finally {
            app.$destroy()
        }
    })

    it('does not use an obsolete parse as the next pending placeholder', async () => {
        let resolveFirst: (value: string) => void
        parseMarkdownMock.mockImplementationOnce(() => new Promise<string>(resolve => { resolveFirst = resolve }))
        const app = streamingRow()
        try {
            await tick()
            app.$set({ msgDisplay: 'latest' })
            await vi.waitFor(() => expect(target.textContent).toContain('latest'))
            resolveFirst('<p>old</p>')
            await tick()
            let finish: (value: string) => void
            parseMarkdownMock.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve }))
            app.$set({ msgDisplay: 'next' })
            await tick()
            await tick()
            expect(target.textContent).toContain('latest')
            expect(target.textContent).not.toContain('old')
            finish('<p>next</p>')
            await vi.waitFor(() => expect(target.textContent).toContain('next'))
        } finally {
            app.$destroy()
        }
        expect(releaseMarkdownDraftMock).toHaveBeenCalledOnce()
    })

    it('restarts the same input when raw mode interrupted a pending render', async () => {
        let finish: (value: string) => void
        parseMarkdownMock.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve }))
        const app = streamingRow()
        try {
            await tick()
            app.$set({ renderRawStreaming: true, rawStreamingText: 'raw' })
            await tick()
            expect(target.textContent).toContain('raw')
            app.$set({ renderRawStreaming: false })
            await vi.waitFor(() => expect(target.textContent).toContain('chunk-1'))
            finish('<p>obsolete</p>')
            await tick()
            await tick()
            expect(target.textContent).toContain('chunk-1')
            expect(parseMarkdownMock).toHaveBeenCalledTimes(2)
        } finally {
            app.$destroy()
        }
    })

    it('drops a formatted draft when switching to raw streaming, then formats once after Stop', async () => {
        const app = streamingRow()
        try {
            await vi.waitFor(() => expect(target.textContent).toContain('chunk-1'))
            const draft = parseMarkdownMock.mock.calls.at(-1)?.[5]
            app.$set({ renderRawStreaming: true, rawStreamingText: 'raw **draft**' })
            await vi.waitFor(() => expect(target.textContent).toContain('raw **draft**'))
            expect(releaseMarkdownDraftMock).toHaveBeenCalledWith(draft, false)
            expect(parseMarkdownMock).toHaveBeenCalledOnce()
            app.$set({ isStreaming: false, renderRawStreaming: false, msgDisplay: 'stopped' })
            await vi.waitFor(() => expect(target.textContent).toContain('stopped'))
            expect(parseMarkdownMock).toHaveBeenCalledTimes(2)
            expect(parseMarkdownMock.mock.calls.at(-1)?.[5]).toBeUndefined()
        } finally {
            app.$destroy()
        }
    })

    it('does not replace the next generation’s draft with a late automatic translation', async () => {
        const db = DBState.db
        const original = { autoTranslate: db.autoTranslate, translator: db.translator, legacyTranslation: db.legacyTranslation }
        Object.assign(db, { autoTranslate: true, translator: 'ko', legacyTranslation: true })
        let finishTranslation: (value: string) => void
        vi.mocked(translateHTML).mockImplementationOnce(() => new Promise<string>(resolve => { finishTranslation = resolve }))
        const app = streamingRow()
        try {
            await vi.waitFor(() => expect(target.textContent).toContain('chunk-1'))
            app.$set({ isStreaming: false, msgDisplay: 'first answer' })
            await vi.waitFor(() => expect(translateHTML).toHaveBeenCalledOnce())
            expect(parseMarkdownMock.mock.calls.at(-1)?.[6]).toBeUndefined()
            app.$set({ isStreaming: true, generationId: 'g2', msgDisplay: 'new draft' })
            await vi.waitFor(() => expect(target.textContent).toContain('new draft'))
            finishTranslation('<p>old translation</p>')
            await tick()
            await tick()
            let finish: (value: string) => void
            parseMarkdownMock.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve }))
            app.$set({ msgDisplay: 'next' })
            await tick()
            await tick()
            expect(target.textContent).toContain('new draft')
            expect(target.textContent).not.toContain('old translation')
            finish('<p>next</p>')
            await vi.waitFor(() => expect(target.textContent).toContain('next'))
        } finally {
            app.$destroy()
            Object.assign(db, original)
        }
    })

    it('keeps beta image matching precedence across inline and manifest assets', async () => {
        vi.mocked(resolvePrioritizedAssetManifestNames).mockResolvedValueOnce({
            'tree.png': { path: 'manifest-exact', fuzzy: false },
            'face.png': { path: 'manifest-fuzzy', fuzzy: true },
            'face.pnj': { path: 'manifest-fuzzy', fuzzy: true },
            'different.pnj': { path: 'manifest-fuzzy', fuzzy: true },
        })
        parseMarkdownMock.mockResolvedValueOnce('<img src="tree.png"><img src="Face.PNG"><img src="face.pnj"><img src="different.pnj">')
        const app = mount(ChatBody, {
            target,
            props: {
                character: { type: 'simple', chaId: 'c1', customscript: [] },
                idx: 1, msgDisplay: 'images', role: 'char', translated: false, translating: false,
                retranslate: false, bodyRoot: target, modelShortName: '',
            },
        })
        try {
            await vi.waitFor(() => expect(Array.from(target.querySelectorAll('img'), img => img.src))
                .toEqual(['manifest-exact', 'exact', 'module', 'manifest-fuzzy'].map(path => 'http://127.0.0.1/' + path)))
        } finally {
            await unmount(app)
        }
    })

    it.each(['face.png', 'face.pnj'])('ignores a late beta image path for a replaced draft (%s)', async name => {
        let finish: (value: string) => void
        vi.mocked(getFileSrc).mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve }))
        parseMarkdownMock.mockResolvedValueOnce('<img src="' + name + '">')
        const app = streamingRow()
        try {
            await vi.waitFor(() => expect(getFileSrc).toHaveBeenCalledOnce())
            const previous = target.querySelector('img')
            app.$set({ msgDisplay: 'replacement' })
            await vi.waitFor(() => expect(target.textContent).toContain('replacement'))
            finish('http://127.0.0.1/late')
            await tick()
            await tick()
            expect(previous?.getAttribute('src')).toBe(name)
        } finally {
            app.$destroy()
        }
    })

    it('skips DOM querySelectorAll and resolveInlayPlaceholders for plain text messages', async () => {
        const qsaSpy = vi.spyOn(target, 'querySelectorAll')
        const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
        const app = mount(ChatBody, {
            target,
            props: {
                character: { type: 'simple', chaId: 'c1', customscript: [] },
                idx: 0,
                msgDisplay: 'hello plain markdown',
                role: 'char',
                translated: false,
                translating: false,
                retranslate: false,
                bodyRoot: target,
                modelShortName: '',
            },
        })
        try {
            await vi.waitFor(() => expect(target.innerHTML).toContain('hello plain markdown'))
            await tick()
            await Promise.resolve()
            expect(resolveInlayPlaceholdersMock).not.toHaveBeenCalled()
            expect(qsaSpy).not.toHaveBeenCalled()
            // No redundant 10ms translation timer when autoTranslate is off.
            expect(setTimeoutSpy.mock.calls.filter(([, delay]) => delay === 10)).toHaveLength(0)
        } finally {
            qsaSpy.mockRestore()
            setTimeoutSpy.mockRestore()
            await unmount(app)
        }
    })

    it('runs resolveInlayPlaceholders and image resolution when HTML contains inlays or img tags', async () => {
        parseMarkdownMock.mockResolvedValueOnce('<div data-inlay-id="abc"></div><img src="portrait.png" />')
        const qsaSpy = vi.spyOn(target, 'querySelectorAll')
        const app = mount(ChatBody, {
            target,
            props: {
                character: { type: 'simple', chaId: 'c1', customscript: [] },
                idx: 1,
                msgDisplay: '{{inlay::abc}}',
                role: 'char',
                translated: false,
                translating: false,
                retranslate: false,
                bodyRoot: target,
                modelShortName: '',
            },
        })
        try {
            await vi.waitFor(() => expect(resolveInlayPlaceholdersMock).toHaveBeenCalledTimes(1))
            expect(resolveInlayPlaceholdersMock).toHaveBeenCalledWith(target)
            expect(qsaSpy).toHaveBeenCalled()
        } finally {
            qsaSpy.mockRestore()
            await unmount(app)
        }
    })

    it('keeps previous rendered HTML visible while reloadKey re-parses asynchronously', async () => {
        const app = createClassComponent({
            component: ChatBody,
            target,
            props: {
                character: { type: 'simple', chaId: 'c1', customscript: [] },
                idx: 0, msgDisplay: 'panel-closed', role: 'char', modelShortName: '',
                translated: false, translating: false, retranslate: false,
                reloadKey: '0:0', bodyRoot: target,
            },
        })
        try {
            await vi.waitFor(() => expect(target.textContent).toContain('panel-closed'))
            let finish!: (value: string) => void
            parseMarkdownMock.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve }))
            app.$set({ msgDisplay: 'panel-open', reloadKey: '1:0' })
            await tick()
            await tick()
            // Old HTML stays on screen (no blank flash) until async parse completes
            expect(target.textContent).toContain('panel-closed')
            finish('<p>panel-open</p>')
            await vi.waitFor(() => expect(target.textContent).toContain('panel-open'))
        } finally {
            app.$destroy()
        }
    })
})
