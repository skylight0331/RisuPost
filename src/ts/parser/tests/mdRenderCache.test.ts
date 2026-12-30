import { describe, it, expect, vi } from 'vitest'
import { writable } from 'svelte/store'
import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'
import { sanitizeScopedHtml, ParseMarkdown, postTranslationParse, trimMarkdown, releaseMarkdownDraft, _mdRenderCacheSizeForTest, _markdownCacheStatsForTest } from "../parser.svelte"
import { DBState } from "../../stores.svelte"
import { lowSpecState } from '../../gui/lowSpec.svelte'
import { runMemoryTrim } from '../../memoryTrim'

//#region module mocks

vi.mock(
  import('../../storage/database.svelte'),
  () =>
    ({
      appVer: '1234.5.67',
      getCurrentCharacter: () => ({}),
      getDatabase: () => ({}),
    } as typeof import('../../storage/database.svelte'))
)

vi.mock(import('../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: () => Promise.resolve(''),
}))

vi.mock(import('../../stores.svelte'), () => {
  return {
    DBState: {
      db: {
        characters: [
          {
            chatPage: 0,
            chats: [{}],
            defaultVariables: '',
          },
        ],
        globalChatVariables: {},
        templateDefaultVariables: '',
      },
    },
    selIdState: {
      selId: 0,
    },
    selectedCharID: writable(0),
  } as typeof import('../../stores.svelte')
})

//#endregion

const long = (tag: string) => `# ${tag}\n\n` + Array.from({ length: 80 }, (_, i) => `line ${i} "quoted" *em* text`).join('\n\n')

describe('rendered markdown cache', () => {
  it('does not store Markdown or sanitize a frame aborted while highlighting', async () => {
    runMemoryTrim()
    const controller = new AbortController()
    const sanitize = vi.spyOn(DOMPurify, 'sanitize')
    try {
      const running = ParseMarkdown(long('cancelled'), null, 'normal', 0, {}, undefined, controller.signal)
      controller.abort()
      expect(await running).toBe('')
      expect(_mdRenderCacheSizeForTest()).toBe(0)
      expect(sanitize).not.toHaveBeenCalled()
    } finally {
      sanitize.mockRestore()
    }
  })

  it('returns the same output for the same input and settings, from the cache', async () => {
    const before = _mdRenderCacheSizeForTest()
    const a = await postTranslationParse(long('same'))
    const mid = _mdRenderCacheSizeForTest()
    const b = await postTranslationParse(long('same'))
    expect(b).toBe(a)
    expect(mid).toBe(before + 1)
    expect(_mdRenderCacheSizeForTest()).toBe(mid)
  })

  it('does not cache short texts', async () => {
    const before = _mdRenderCacheSizeForTest()
    await postTranslationParse('short *text*')
    expect(_mdRenderCacheSizeForTest()).toBe(before)
  })

  it('keeps a streamed answer out of both history caches, then stores its final render', async () => {
    const oldMode = lowSpecState.on
    const stream = {}
    try {
      lowSpecState.on = true
      runMemoryTrim()
      // Cache all 100 rows through both stages, including the smaller
      // 750k HTML budget. These paragraphs are unchanged by the sanitizer.
      for (let i = 0; i < 100; i++) {
        const old = await ParseMarkdown(String(i).padStart(4, '0') + 'A'.repeat(3996), null, 'notrim')
        trimMarkdown(old)
      }
      let html = ''
      for (let step = 1; step <= 80; step++) {
        const marked = await ParseMarkdown('B'.repeat(step * 250), null, 'notrim', 1, {}, stream)
        html = trimMarkdown(marked, stream)
      }
      expect(_markdownCacheStatsForTest(stream)).toEqual({
        markdown: 100, html: 100, draftMarkdownChars: 20_000, draftHtmlChars: html.length,
      })
      const completed = releaseMarkdownDraft(stream, true)
      // The loading placeholder can still show while the final render resolves.
      expect(trimMarkdown('<p>pending</p>', stream)).toContain('pending')
      expect(_markdownCacheStatsForTest(stream)).toEqual({
        markdown: 100, html: 100, draftMarkdownChars: 0, draftHtmlChars: 0,
      })
      const render = vi.spyOn(MarkdownIt.prototype, 'render')
      const sanitize = vi.spyOn(DOMPurify, 'sanitize')
      try {
        const marked = await ParseMarkdown('B'.repeat(20_000), null, 'notrim', 1, {}, completed)
        expect(trimMarkdown(marked)).toBe(html)
        for (let i = 0; i < 20; i++) {
          const text = String(i).padStart(4, '0') + 'A'.repeat(3996)
          expect(trimMarkdown(await ParseMarkdown(text, null, 'notrim'))).toContain(text)
        }
        expect(render).not.toHaveBeenCalled()
        expect(sanitize).not.toHaveBeenCalled()
      } finally {
        render.mockRestore()
        sanitize.mockRestore()
      }
      expect(_markdownCacheStatsForTest(stream)).toMatchObject({ markdown: 101, html: 101 })
    } finally {
      lowSpecState.on = oldMode
      runMemoryTrim()
    }
  })

  it('uses only verified identical HTML for compact entries and preserves changed and empty results', () => {
    runMemoryTrim()
    const rows = ['<p>sample</p>', '<p onclick="discard()">sample</p>', '<script>discard()</script>']
    const sanitize = vi.spyOn(DOMPurify, 'sanitize')
    try {
      for (let i = 0; i < 3; i++) {
        expect(rows.map(row => trimMarkdown(row))).toEqual(['<p>sample</p>', '<p>sample</p>', ''])
      }
      expect(sanitize).toHaveBeenCalledTimes(3)
    } finally {
      sanitize.mockRestore()
      runMemoryTrim()
    }
  })

  it('checks the final input and current settings before promoting a finished draft', async () => {
    const stream = {}
    const db = DBState.db
    const original = { hideAllImages: db.hideAllImages, customQuotes: db.customQuotes, customQuotesData: db.customQuotesData }
    try {
      runMemoryTrim()
      db.hideAllImages = false
      db.customQuotes = false
      const text = long('draft-final') + '\n\n<img src="sensitive.png">'
      await ParseMarkdown(text, null, 'normal', 1, {}, stream)
      const first = releaseMarkdownDraft(stream, true)
      const edited = await ParseMarkdown(text + 'final edit', null, 'normal', 1, {}, first)
      expect(edited).toContain('final edit')
      expect(_markdownCacheStatsForTest(first).draftMarkdownChars).toBe(0)
      await ParseMarkdown(text, null, 'normal', 1, {}, stream)
      const second = releaseMarkdownDraft(stream, true)
      db.hideAllImages = true
      db.customQuotes = true
      db.customQuotesData = ['«', '»', '‹', '›']
      const actual = await ParseMarkdown(text, null, 'normal', 1, {}, second)
      expect(actual).toContain('«')
      expect(actual).not.toContain('sensitive.png')
      runMemoryTrim()
      expect(actual).toBe(await ParseMarkdown(text))
    } finally {
      Object.assign(db, original)
      runMemoryTrim()
    }
  })

  it('respects quote and image settings in a draft, including sanitized styles', async () => {
    const stream = {}
    const db = DBState.db
    const body = long('draft') + '\n\n<style>.box{color:red}</style><img src="image.png" onerror="oops">'
    const original = { customQuotes: db.customQuotes, customQuotesData: db.customQuotesData, hideAllImages: db.hideAllImages }
    try {
      db.customQuotes = false
      db.hideAllImages = false
      const a = await ParseMarkdown(body, null, 'normal', 1, {}, stream)
      expect(a).toContain('image.png')
      expect(a).not.toContain('onerror')
      expect(a).toContain('.chattext .x-risu-box')
      expect(await ParseMarkdown(body, null, 'normal', 1, {}, stream)).toBe(a)
      db.hideAllImages = true
      expect(await ParseMarkdown(body, null, 'normal', 1, {}, stream)).not.toContain('image.png')
      db.customQuotes = true
      db.customQuotesData = ['«', '»', '‹', '›']
      const updated = await ParseMarkdown(body, null, 'normal', 1, {}, stream)
      expect(updated).toContain('«')
      expect(updated).toBe(await ParseMarkdown(body))
      runMemoryTrim()
      expect(_markdownCacheStatsForTest(stream)).toEqual({
        markdown: 0, html: 0, draftMarkdownChars: 0, draftHtmlChars: 0,
      })
    } finally {
      Object.assign(db, original)
      runMemoryTrim()
    }
  })

  it('cannot restore a late draft after a newer chunk, stop or memory trim', async () => {
    const stream = {}
    const code = long('stale') + '\n\n```rust\nlet x = 1;\n```\n'
    const old = ParseMarkdown(code, null, 'normal', 1, {}, stream)
    const latest = 'Z'.repeat(2456)
    const result = await ParseMarkdown(latest, null, 'normal', 1, {}, stream)
    await old
    expect(_markdownCacheStatsForTest(stream)).toMatchObject({ draftMarkdownChars: latest.length, draftHtmlChars: result.length })
    const late = ParseMarkdown(code, null, 'normal', 1, {}, stream)
    releaseMarkdownDraft(stream)
    expect(await late).toBe(await ParseMarkdown(code))
    expect(_markdownCacheStatsForTest(stream)).toMatchObject({ draftMarkdownChars: 0, draftHtmlChars: 0 })
    const pending = ParseMarkdown(latest, null, 'normal', 1, {}, stream)
    runMemoryTrim()
    await pending
    expect(_markdownCacheStatsForTest(stream)).toMatchObject({ draftMarkdownChars: 0, draftHtmlChars: 0 })
  })

  it('does not file a result under settings that changed while it rendered', async () => {
    const db = DBState.db as any
    db.customQuotes = false
    await postTranslationParse(long('warm'))   // settles the cache key
    const before = _mdRenderCacheSizeForTest()
    // a code block makes the render wait for the highlight.js language module
    const text = long('race') + '\n\n```javascript\nconst x = 1\n```\n'
    const p = postTranslationParse(text)
    db.customQuotes = true
    db.customQuotesData = ['«', '»', '‹', '›']
    // another render under the new settings re-keys the cache meanwhile
    await postTranslationParse(long('other'))
    const raced = await p
    expect(raced).not.toContain('«')
    // rendered again under the new settings: uses them, not the raced result
    const fresh = await postTranslationParse(text)
    expect(fresh).toContain('«')
    expect(fresh).not.toBe(raced)
    expect(before).toBeGreaterThan(0)
    db.customQuotes = false
    delete db.customQuotesData
  })
})

it('sanitizes reader panels and scopes their styles before shadow rendering', () => {
    const result = sanitizeScopedHtml('<style>.panel { color: red }</style><div class="panel" onclick="bad()">OK</div><iframe>frame</iframe><script>bad()</script>')
    expect(result).toContain('OK')
    expect(result).toContain('.chattext')
    expect(result).not.toMatch(/onclick|iframe|script|bad\(\)/i)
})
