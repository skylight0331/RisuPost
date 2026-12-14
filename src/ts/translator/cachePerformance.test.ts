import { expect, test, vi } from 'vitest'
import { clearLLMCache, exportLLMCacheAsJSON, searchLLMCache, translate, setLLMCache } from './translator'
import { requestChatData } from '../process/request/request'
import { readPersistentJsonMany } from '../storage/persistentKv'

const rows = vi.hoisted(() => new Map<string, { key: string, value: string }>())
vi.mock('../storage/persistentKv', () => ({
    listPersistentKeys: async () => Array.from(rows.keys()),
    clearPersistentPrefix: async () => rows.clear(),
    makeHashedStorageKey: async (_prefix: string, key: string) => key,
    readPersistentJson: async (key: string) => rows.get(key),
    writePersistentJson: async (key: string, value: any) => rows.set(key, value),
    readPersistentJsonMany: vi.fn(async (keys: string[]) => new Map(keys.map(k => [k, rows.get(k)]))),
}))
vi.mock('../storage/database.svelte', () => ({ getDatabase: () => ({ aiModel: 'a', translator: 'ko', translatorType: 'llm', characters: [] }) }))
vi.mock('../stores.svelte', async () => ({ selectedCharID: (await import('svelte/store')).writable(-1) }))
vi.mock('../process/request/request', () => ({ requestChatData: vi.fn(async () => ({ type: 'success', result: '  ' })) }))
vi.mock('./presets', () => ({ getCurrentTranslatorPresetFromState: () => ({ prompt: 'translate' }) }))
vi.mock('../parser/chatML', () => ({ parseChatML: () => null }))
vi.mock('../parser/parser.svelte', () => ({}))
vi.mock('../globalApi.svelte', () => ({}))
vi.mock('../process/generationPin', () => ({}))
vi.mock('../process/modules', () => ({}))
vi.mock('../process/scripts', () => ({}))
vi.mock('../notificationSound', () => ({}))
vi.mock('../util', () => ({}))
vi.mock('../alert', () => ({}))

test('blank replies keep the original visible and do not bill twice or overwrite manual edits', async () => {
    await clearLLMCache()
    rows.set('hello', { key: 'hello', value: ' ' })
    expect(await translate('hello', false)).toBe('hello')
    expect(await translate('hello', false)).toBe('hello')
    expect(requestChatData).toHaveBeenCalledTimes(1)
    await setLLMCache('hello', 'edited')
    expect(await translate('hello', false)).toBe('edited')
})

test('bulk cache searches and exports skip empty entries and prioritize fresh results', async () => {
    await clearLLMCache()
    for (let i = 0; i < 201; i++) rows.set(String(i), { key: String(i), value: 'test' })
    await setLLMCache('0', 'new')
    rows.set('0', { key: '0', value: 'old' })
    rows.set('blank', { key: 'blank', value: '' })
    expect(await searchLLMCache('')).toHaveLength(201)
    expect(readPersistentJsonMany).toHaveBeenCalledTimes(3)
    const result = await exportLLMCacheAsJSON()
    expect(result['0']).toBe('new')
    expect(result).not.toHaveProperty('blank')
})
