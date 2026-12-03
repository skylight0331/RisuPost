import { beforeEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'
import { getTranslationSourceKey, maskUntranslatable } from './translationMask'

// ─── translator.ts dependencies: all faked, nothing reaches a network ──────
const { requestChatData, store, db } = vi.hoisted(() => ({
    requestChatData: vi.fn(),
    store: new Map<string, unknown>(),
    db: {
        translatorType: 'llm',
        translator: 'ko',
        translatorInputLanguage: 'en',
        presetRegex: [] as unknown[],
        characters: [] as unknown[],
    },
}))
vi.mock('../storage/database.svelte', () => ({ getDatabase: () => db }))
vi.mock('../process/request/request', () => ({ requestChatData }))
vi.mock('../process/index.svelte', () => ({ doingChat: writable(false) }))
vi.mock('../stores.svelte', () => ({ selectedCharID: writable(-1), DBState: { db: { characters: [] } } }))
vi.mock('../globalApi.svelte', () => ({ globalFetch: vi.fn(() => { throw new Error('no network in tests') }) }))
vi.mock('../alert', () => ({ notifyError: vi.fn() }))
vi.mock('../notificationSound', () => ({ playNotificationSound: vi.fn() }))
vi.mock('../process/scripts', () => ({ processScriptFull: vi.fn() }))
vi.mock('../process/modules', () => ({ getModuleRegexScripts: () => [] }))
vi.mock('../util', () => ({ getNodetextToSentence: vi.fn(), sleep: vi.fn() }))
vi.mock('../parser/parser.svelte', () => ({ applyMarkdownToNode: vi.fn(), risuChatParser: (s: string) => s }))
vi.mock('../storage/persistentKv', () => ({
    makeHashedStorageKey: async (prefix: string, text: string) => prefix + text,
    readPersistentJson: async (key: string) => store.get(key) ?? null,
    writePersistentJson: async (key: string, value: unknown) => { store.set(key, value) },
    clearPersistentPrefix: async () => { store.clear() },
    listPersistentKeys: async () => Array.from(store.keys()),
}))

import { clearLLMCache, getLLMCache, setLLMCache, translateHTML } from './translator'

// What parseInlayAssets renders for the same {{inlayed::abc}} before and after
// the inlay finished loading (see translationMaskInlay.test.ts for the real parser).
const LOADING = '<div class="risu-inlay-image" translate="no"><div translate="no" data-inlay-id="abc" data-inlay-type="inlayed" class="risu-inlay-placeholder risu-loading-spinner"></div></div>'
const LOADED = '<div class="risu-inlay-image" translate="no"><img translate="no" src="/api/asset/696e6c61792f616263" width="10" height="20"/></div>'
const message = (inlay: string) => `<p>Hello there.</p>\n${inlay}\n<p>Good bye.</p>`

// Fake translator: upper-cases the user content and keeps tags as they are.
function fakeTranslation() {
    requestChatData.mockImplementation(async ({ formated }: { formated: { role: string, content: string }[] }) => {
        const content = formated[formated.length - 1].content
        return { type: 'success', result: content.replace(/>([^<]+)</g, (_m, t: string) => `>${t.toUpperCase()}<`) }
    })
}

beforeEach(async () => {
    requestChatData.mockReset()
    await clearLLMCache()
})

describe('maskUntranslatable', () => {
    it('keeps a source without the marker untouched (existing cache keys stay valid)', () => {
        const text = '<p>Hi</p><div class="risu-inlay-image"><img src="x"/></div> & <b>more</b>'
        expect(getTranslationSourceKey(text)).toBe(text)
    })

    it('gives both displays of an inlay message the same key', () => {
        expect(getTranslationSourceKey(message(LOADING))).toBe(getTranslationSourceKey(message(LOADED)))
        expect(getTranslationSourceKey(message(LOADED))).toBe('<p>Hello there.</p>\n<x-notrans n="0"></x-notrans>\n<p>Good bye.</p>')
    })

    it('masks void and self-closing tags, and only the outermost of nested ones', () => {
        expect(getTranslationSourceKey('<img translate="no" src="a"/>Text')).toBe('<x-notrans n="0"></x-notrans>Text')
        expect(getTranslationSourceKey(`<span class='notranslate' translate='no'>{{img::a}}</span> x`)).toBe('<x-notrans n="0"></x-notrans> x')
        expect(getTranslationSourceKey('<p>A</p><div translate="no"><div translate="no"><div>x</div></div></div><p>B</p>'))
            .toBe('<p>A</p><x-notrans n="0"></x-notrans><p>B</p>')
    })

    it('leaves an unclosed element translatable', () => {
        const text = '<div translate="no">open <p>rest</p>'
        expect(getTranslationSourceKey(text)).toBe(text)
    })

    it('restores in place, drops unknown placeholders and appends dropped elements', () => {
        const two = `One\n${LOADED}\nTwo\n<img translate="no" src="b"/>`
        const { source, restore } = maskUntranslatable(two)
        expect(source).toBe('One\n<x-notrans n="0"></x-notrans>\nTwo\n<x-notrans n="1"></x-notrans>')
        expect(restore('Uno\n<x-notrans n="0" />\nDos<x-notrans n="7"></x-notrans>'))
            .toBe(`Uno\n${LOADED}\nDos\n\n<img translate="no" src="b"/>`)
        expect(maskUntranslatable('Hello').restore('Hallo<x-notrans n="0"></x-notrans>')).toBe('Hallo')
    })

    it('remask is the inverse of restore', () => {
        const m = maskUntranslatable(message(LOADED))
        const translated = '<p>안녕.</p>\n<x-notrans n="0"></x-notrans>\n<p>잘 가.</p>'
        expect(m.remask(m.restore(translated))).toBe(translated)
    })
})

describe('LLM translation with masking', () => {
    it('round-trips: mask → translate → restore, and never sends the inlay markup', async () => {
        fakeTranslation()
        const out = await translateHTML(message(LOADED), false, '', -1)
        expect(out).toBe(`<p>HELLO THERE.</p>\n${LOADED}\n<p>GOOD BYE.</p>`)
        const sent = requestChatData.mock.calls[0][0].formated.at(-1).content as string
        expect(sent).toContain('<x-notrans n="0"></x-notrans>')
        expect(sent).not.toContain('/api/asset/')
    })

    it('a second display with the other inlay state is a cache hit, restored with its own markup', async () => {
        fakeTranslation()
        await translateHTML(message(LOADING), false, '', -1)
        expect(requestChatData).toHaveBeenCalledTimes(1)

        const again = await translateHTML(message(LOADED), false, '', -1)
        expect(requestChatData).toHaveBeenCalledTimes(1)
        expect(again).toBe(`<p>HELLO THERE.</p>\n${LOADED}\n<p>GOOD BYE.</p>`)
        expect(await getLLMCache(message(LOADED))).toBe(again)
    })

    it('still finds entries stored under the raw text before masking existed', async () => {
        const legacy = '<p>옛 번역</p>'
        store.set('cache/llm-translate/' + message(LOADED), { key: message(LOADED), value: legacy })
        expect(await getLLMCache(message(LOADED))).toBe(legacy)
        expect(await translateHTML(message(LOADED), false, '', -1)).toBe(legacy)
        expect(requestChatData).not.toHaveBeenCalled()
    })

    it('an edited translation saved with setLLMCache is what the next display shows', async () => {
        fakeTranslation()
        await translateHTML(message(LOADED), false, '', -1)
        await setLLMCache(message(LOADED), `<p>고친 번역</p>\n${LOADED}`)
        expect(await getLLMCache(message(LOADING))).toBe(`<p>고친 번역</p>\n${LOADING}`)
        expect(requestChatData).toHaveBeenCalledTimes(1)
    })

    it('messages without inlays keep their plain cache key', async () => {
        fakeTranslation()
        await translateHTML('<p>Plain</p>', false, '', -1)
        expect(store.has('cache/llm-translate/<p>Plain</p>')).toBe(true)
    })
})
