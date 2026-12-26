// @vitest-environment node

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { beforeAll, expect, test, vi } from 'vitest'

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

let runScripted: typeof import('./scriptings').runScripted
let runLuaInteractionTrigger: typeof import('./scriptings').runLuaInteractionTrigger
let runLuaEditTrigger: typeof import('./scriptings').runLuaEditTrigger

beforeAll(async () => {
  const jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
  vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
  const scriptings = await import('./scriptings')
  runScripted = scriptings.runScripted
  runLuaInteractionTrigger = scriptings.runLuaInteractionTrigger
  runLuaEditTrigger = scriptings.runLuaEditTrigger
})

test('passes detached chat tables to Lua with normal one-based indexing, ranges and legacy JSON helpers', async () => {
  const chat = { message: [
    { role: 'user', data: '첫 줄', chatId: 'not public' },
    { role: 'char', data: 'two', time: 12 },
    { role: 'user', data: 'three' },
  ] }
  const { res } = await runScripted(`
    function onOutput(id)
      local a = getFullChat(id)
      local b = getRecentChats(id, 2)
      local c = getChatRange(id, 1, 1)
      local d = getChatRange(id, -1, 3)
      local old = json.decode(getFullChatMain(id))
      a[2].data = 'edited'
      return table.concat({#a, a[1].data, a[1].time, tostring(a[1].chatId), b[1].role,
        c[1].data, #c, d[1].data, #d, #getRecentChats(id, 0), #getChatRange(id, 99, 1),
        #getRecentChats(id, 9), old[2].time, getFullChat(id)[2].data}, '|')
    end
  `, { mode: 'output', chat: chat as never })
  expect(res).toBe('3|첫 줄|0|nil|char|two|1|three|1|0|0|3|12|two')
  expect(chat.message[1].data).toBe('two')
})

test('retains embedded NUL bytes in Lua history', async () => {
  const { res } = await runScripted('function onOutput(id) return #getFullChat(id)[1].data end', {
    mode: 'output', chat: { message: [{ role: 'char', data: 'a\0b' }] } as never,
  })
  expect(res).toBe(3)
})

test('expires display write ids even on an exception in a cached Lua listener', async () => {
  const code = `
    local old
    listenEdit('editDisplay', function(id, value, meta)
      if old then setChatVar(old, 'stale', 'bad') end
      old = id
      setChatVar(id, 'current', value)
      if value == 'error' then error('expected') end
      return value
    end)
  `
  const setVar = vi.fn()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    for (const data of ['ok', 'error', 'done']) {
      await runScripted(code, { mode: 'editDisplay', data, setVar, chat: { message: [] } as never })
    }
    expect(setVar.mock.calls).toEqual([['current', 'ok'], ['current', 'error'], ['current', 'done']])
  } finally { log.mockRestore() }
})

test('does not stop generation when setStateChanged is a no-op', async () => {
  const result = await runScripted(
    `
      function onStart(id)
        return setStateChanged(id, "unchanged", "value")
      end
    `,
    {
      char: {} as never,
      chat: { message: [] } as never,
      setVar: () => false,
      getVar: () => 'null',
      mode: 'start',
    }
  )

  expect(result.stopSending).toBe(false)
  expect(result.res).toBeNull()
})

test('keeps explicit false as the generation stop signal', async () => {
  const result = await runScripted('function onStart() return false end', {
    char: {} as never,
    chat: { message: [] } as never,
    mode: 'start',
  })

  expect(result.res).toBe(false)
  expect(result.stopSending).toBe(true)
})

test.each(['editDisplay', 'editInput', 'editOutput', 'editRequest'])(
  'skips %s without listeners after initializing the script once',
  async (mode) => {
    const getVar = vi.fn(() => 'initialized')
    const code = `
      getChatVar('', 'initialization')
      json.decode = function() error('Unexpected listener dispatch') end
      json.encode = function() error('Unexpected listener dispatch') end
    `
    const data = mode === 'editRequest' ? [{ content: 'hello', role: 'user' as const }] : 'hello'

    for (let index = 0; index < 2; index++) {
      const result = await runScripted(code, {
        char: {} as never,
        chat: { message: [] } as never,
        data,
        getVar,
        meta: {},
        mode,
      })

      expect(result.res).toBe(data)
      expect(result.stopSending).toBe(false)
    }
    expect(getVar).toHaveBeenCalledExactlyOnceWith('initialization')
  }
)

test.each(['editDisplay', 'editInput', 'editOutput', 'editRequest'])(
  'executes registered %s listeners',
  async (mode) => {
    const result = await runScripted(
      `
        local event = '${mode}'
        listenEdit(event, function(id, value, meta)
          return value .. meta.suffix
        end)
      `,
      {
        char: {} as never,
        chat: { message: [] } as never,
        data: 'hello',
        meta: { suffix: ' world' },
        mode,
      }
    )

    expect(result.res).toBe('hello world')
  }
)

test('runs editDisplay without JSON-encoding its value or result', async () => {
  const data = '"quoted"\nline'
  const result = await runScripted(
    `
      listenEdit('editDisplay', function(id, value)
        json.encode = function() error('Unexpected JSON encoding') end
        return value .. ' edited'
      end)
    `,
    {
      char: {} as never,
      chat: { message: [] } as never,
      data,
      meta: {},
      mode: 'editDisplay',
    }
  )

  expect(result.res).toBe(`${data} edited`)
})

test('clears listener registration when script replacement recreates the engine', async () => {
  const options = {
    char: {} as never,
    chat: { message: [] } as never,
    data: 'original',
    mode: 'editDisplay',
  }
  const registered = await runScripted(
    `
      listenEdit('editDisplay', function() return 'edited' end)
    `,
    options
  )
  expect(registered.res).toBe('edited')

  const unregistered = await runScripted(
    `
      json.decode = function() error('Stale listener registration') end
    `,
    options
  )
  expect(unregistered.res).toBe('original')
})

test('tracks a listener registered after initialization', async () => {
  let register: () => void = () => {
    throw new Error('Missing registration callback')
  }
  const code = `
    getChatVar('', function()
      listenEdit('editDisplay', function(id, value) return value .. ' edited' end)
    end)
  `
  const options = {
    char: {} as never,
    chat: { message: [] } as never,
    data: 'original',
    getVar: vi.fn((callback: unknown) => {
      register = callback as () => void
      return ''
    }),
    mode: 'editDisplay',
  }

  const before = await runScripted(code, options)
  expect(before.res).toBe('original')
  register()
  const after = await runScripted(code, options)
  expect(after.res).toBe('original edited')
})

test('passes API results to Lua as plain tables without JS constructors', async () => {
  const result = await runScripted(
    `
      onStart = async(function(id)
        local response = simpleLLM(id, "prompt"):await()
        return { type = type(response), hasConstructor = response.constructor ~= nil }
      end)
    `,
    {
      char: { type: 'character' } as never,
      chat: { message: [] } as never,
      lowLevelAccess: true,
      mode: 'start',
    }
  )

  expect(result.res).toEqual({ type: 'table', hasConstructor: false })
})

test.each(['button', 'form'] as const)('keeps a %s script on the chat it started on', async (type) => {
  const started = { message: [], scriptstate: {} }
  const opened = { message: [], scriptstate: {} }
  const { getCurrentChat } = await import('../storage/database.svelte')
  vi.mocked(getCurrentChat).mockReturnValue(opened as never)
  const code = `
    function onButtonClick(id, data)
      setChatVar(id, 'picked', data .. ':' .. getChatVar(id, 'fallback'))
      addChat(id, 'char', 'clicked')
    end
    function onFormSubmit(id, data)
      onButtonClick(id, data)
    end
  `
  const char = {
    type: 'character',
    defaultVariables: 'fallback=default',
    triggerscript: [{ comment: '', type: 'manual', conditions: [], effect: [{ type: 'triggerlua', code }] }],
  }

  const result = await runLuaInteractionTrigger(type, char as never, 'A', undefined, started as never)

  expect(started.scriptstate).toEqual({ $picked: 'A:default' })
  expect(started.message).toEqual([{ role: 'char', data: 'clicked' }])
  expect(opened).toEqual({ message: [], scriptstate: {} })
  expect(result.chat).toBe(started)
})

// 0.7.2 pin review: while a reply generates in chat A, "the current chat" is A
// (process/generationPin.ts). The screen's display script for chat B must
// still read and write B's variables, never A's.
test('editDisplay scripts keep their variables in the chat on screen', async () => {
  const generating = { id: 'a', message: [], scriptstate: { $__seen: '"A"' } }
  const shown = { id: 'b', message: [], scriptstate: { $__seen: '"B0"' } }
  const db = await import('../storage/database.svelte')
  vi.mocked(db.getCurrentChat).mockReturnValue(generating as never)
  vi.mocked(db.getShownChat).mockReturnValue(shown as never)
  vi.mocked(db.getShownCharacter).mockReturnValue({ defaultVariables: '' } as never)
  const code = `
    listenEdit('editDisplay', function(id, value)
      local before = getState(id, 'seen')
      setState(id, 'seen', 'B1')
      return value .. ':' .. tostring(before)
    end)
  `
  const char = {
    type: 'character',
    triggerscript: [{ comment: '', type: 'manual', conditions: [], effect: [{ type: 'triggerlua', code }] }],
  }

  const out = await runLuaEditTrigger(char as never, 'editdisplay', 'text')

  expect(out).toBe('text:B0')
  expect(shown.scriptstate).toEqual({ $__seen: '"B1"' })
  expect(generating.scriptstate).toEqual({ $__seen: '"A"' })
})

// 0.8.5 review #1: a script of a send that Stop force-released may still
// finish later, when "the current chat" can be another chat's. Its variable
// writes are then dropped instead of landing there.
test('a script of a force-released send drops its variable writes', async () => {
  const pin = await import('./generationPin')
  pin.resetGenerationPins()
  const writes: string[] = []
  await pin.runPinned({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 }, undefined, async (hold) => {
    await runScripted(
      `
        function onStart(id)
          setChatVar(id, "before", "1")
          getChatVar(id, "x")
          setChatVar(id, "after", "1")
        end
      `,
      {
        char: {} as never,
        chat: { message: [] } as never,
        // Stands in for Stop's force release landing while the script runs.
        getVar: () => { hold.lane.dead = true; return 'null' },
        setVar: (key: string) => { writes.push(key); return true },
        mode: 'start',
        owner: hold,
      }
    )
  })
  expect(writes).toEqual(['before'])
  pin.resetGenerationPins()
})

// 0.8.5 second review A2: an editRequest script of a send Stop force-released
// runs after the send wakes up, while another chat's send holds the lock.
// Without an owner it read "the current chat" (that other chat) and wrote
// its variables there; the send now names itself, so nothing runs for it.
async function twoChats() {
  const pin = await import('./generationPin')
  const gs = await import('./generationState')
  const stores = await import('../stores.svelte')
  const db = await import('../storage/database.svelte')
  pin.resetGenerationPins()
  const chatA = { id: 'a1', message: [], scriptstate: {} as Record<string, string> }
  const chatB = { id: 'b1', message: [], scriptstate: {} as Record<string, string> }
  const code = `
    listenEdit('editRequest', function(id, value)
      setChatVar(id, 'wrote', 'A')
      return value
    end)
  `
  const charA = {
    chaId: 'A', type: 'character', chatPage: 0, chats: [chatA], defaultVariables: '',
    triggerscript: [{ comment: '', type: 'manual', conditions: [], effect: [{ type: 'triggerlua', code }] }],
  }
  const charB = { chaId: 'B', type: 'character', chatPage: 0, chats: [chatB], defaultVariables: '', triggerscript: [] }
  const before = stores.DBState.db
  ;(stores.DBState as any).db = { characters: [charA, charB], templateDefaultVariables: '' }
  vi.mocked(db.getCurrentChat).mockImplementation(() => pin.activeChat())
  vi.mocked(db.getCurrentCharacter).mockImplementation(() => pin.activeCharacter())
  const restore = () => {
    ;(stores.DBState as any).db = before
    vi.mocked(db.getCurrentChat).mockReset().mockReturnValue({ message: [] } as never)
    vi.mocked(db.getCurrentCharacter).mockReset().mockReturnValue({} as never)
    gs.endAllGenerations()
    pin.resetGenerationPins()
  }
  return { pin, gs, chatA, chatB, charA, restore }
}

test('an editRequest script of a force-released send does not run as the chat holding the lock', async () => {
  const { pin, gs, chatA, chatB, charA, restore } = await twoChats()
  try {
    const refA = { chaId: 'A', chatId: 'a1' }
    const atA = { charIndex: 0, chatIndex: 0 }
    gs.startGeneration('a1', 'gen-a')
    pin.tagLaneGeneration(refA, atA, 'gen-a')
    let netA!: () => void
    let holdA: any
    const runA = pin.runPinned(refA, atA, undefined, async (hold) => {
      holdA = hold
      await pin.yieldLane(hold, () => new Promise<void>((r) => { netA = r }))
    }).catch((e) => e)
    await new Promise((r) => setTimeout(r, 0))
    let outcome: unknown
    await pin.runPinned({ chaId: 'B', chatId: 'b1' }, { charIndex: 1, chatIndex: 0 }, undefined, async () => {
      gs.stopGeneration('a1', { graceMs: 0 })
      await new Promise((r) => setTimeout(r, 5))
      expect(holdA.lane.dead).toBe(true)
      // A wakes now and runs its editRequest scripts (sendChatPinned passes its hold).
      outcome = await runLuaEditTrigger(charA as never, 'editRequest', [{ role: 'user', content: 'x' }] as never, undefined, holdA)
        .then(() => 'ran', (e) => e)
    })
    netA()
    await runA
    expect(outcome).toBeInstanceOf(pin.LaneReleasedError)
    expect(chatB.scriptstate).toEqual({})
    expect(chatA.scriptstate).toEqual({})
  } finally {
    restore()
  }
})

test('a script given its send works on that send\'s chat even when another chat is current', async () => {
  const { pin, chatA, chatB, charA, restore } = await twoChats()
  try {
    let netA!: () => void
    let holdA: any
    const runA = pin.runPinned({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 }, undefined, async (hold) => {
      holdA = hold
      await pin.yieldLane(hold, () => new Promise<void>((r) => { netA = r }))
    })
    await new Promise((r) => setTimeout(r, 0))
    await pin.runPinned({ chaId: 'B', chatId: 'b1' }, { charIndex: 1, chatIndex: 0 }, undefined, async () => {
      expect(pin.activeChat()).toBe(chatB)
      await runLuaEditTrigger(charA as never, 'editRequest', [{ role: 'user', content: 'x' }] as never, undefined, holdA)
    })
    netA()
    await runA
    expect(chatA.scriptstate).toEqual({ $wrote: 'A' })
    expect(chatB.scriptstate).toEqual({})
  } finally {
    restore()
  }
})

