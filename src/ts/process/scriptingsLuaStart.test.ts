// @vitest-environment node

import { expect, test, vi } from 'vitest'

// A Lua engine that cannot start (here: its first file mount fails).
vi.mock('wasmoon', () => ({
  LuaFactory: class {
    async mountFile() { await new Promise((r) => setTimeout(r, 5)); throw new Error('wasm load failed') }
    async createEngine() { throw new Error('not reached') }
  },
}))

vi.mock('../parser/parser.svelte', () => ({
  hasher: vi.fn(),
  risuChatParser: vi.fn(),
}))

vi.mock('../alert', () => ({
  alertConfirm: vi.fn(),
  alertError: vi.fn(),
  alertInput: vi.fn(),
  alertNormal: vi.fn(),
  alertSelect: vi.fn(),
}))

vi.mock('../globalApi.svelte', () => ({ fetchNative: vi.fn(), readImage: vi.fn() }))
vi.mock('../tokenizer', () => ({ tokenize: vi.fn() }))
vi.mock('../util', () => ({
  asBuffer: vi.fn(),
  getPersonaPrompt: vi.fn(),
  getUserIcon: vi.fn(),
  getUserName: vi.fn(),
  parseKeyValue: (template?: string) =>
    template ? template.split('\n').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]) : [],
}))

vi.mock('../storage/database.svelte', () => ({
  getCurrentCharacter: vi.fn(() => ({})),
  getCurrentChat: vi.fn(() => ({ message: [] })),
  getShownCharacter: vi.fn(() => ({})),
  getShownChat: vi.fn(() => ({ message: [] })),
  getDatabase: vi.fn(() => ({ characters: [] })),
  setDatabase: vi.fn(),
}))

vi.mock('../stores.svelte', () => ({
  DBState: { db: {} },
  ReloadChatPointer: { update: vi.fn() },
  ReloadGUIPointer: { update: vi.fn() },
  selectedCharID: { subscribe: (run: (value: number) => void) => (run(0), () => undefined) },
}))

vi.mock('./modules', () => ({
  getModuleLorebooks: vi.fn(() => []),
  getModuleTriggers: vi.fn(() => []),
}))

vi.mock('./files/inlays', () => ({ getInlayAsset: vi.fn(), writeInlayImage: vi.fn() }))
vi.mock('./lorebook.svelte', () => ({ loadLoreBookV3Prompt: vi.fn() }))
vi.mock('./memory/hypamemory', () => ({ HypaProcesser: vi.fn() }))
vi.mock('./request/request', () => ({ requestChatData: vi.fn(async () => ({ type: 'success', result: 'ok' })) }))
vi.mock('./stableDiff', () => ({ generateAIImage: vi.fn() }))


// Two scripts started together share the first one's engine start-up. When
// that start-up fails, the one that waited must fail with a clear error, not
// run on without an engine (it used to throw a TypeError on luaFactory).
test('a call waiting on a failed Lua start-up fails clearly', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 200 })))
  const { runScripted } = await import('./scriptings')
  const first = runScripted('function onStart() end', { mode: 'onStart' })
  const second = runScripted('function onStart() end', { mode: 'onStart' })
  await expect(first).rejects.toThrow('wasm load failed')
  await expect(second).rejects.toThrow('Lua engine failed to start')
}, 30_000) // the first import of scriptings.ts transforms a large graph
