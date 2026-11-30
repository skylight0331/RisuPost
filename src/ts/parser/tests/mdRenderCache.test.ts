import { describe, it, expect, vi } from 'vitest'
import { writable } from 'svelte/store'
import { postTranslationParse, _mdRenderCacheSizeForTest } from "../parser.svelte"
import { DBState } from "../../stores.svelte"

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
