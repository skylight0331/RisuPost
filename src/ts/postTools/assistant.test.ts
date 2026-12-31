import { describe, it, expect, vi } from 'vitest'
import type { Chat, character, Database } from '../storage/databaseTypes'
import { assistantSchema, assistantSnapshot, commitChanges, noAccess, prepareChanges, safeProse, type Access } from './assistantActions'
import { readForAssistant, runAssistant } from './assistant'
import { sourceOf } from './sceneSources'
import { createMemoryPreset } from '../process/memory/memoryPresets'
import { embeddedScenes } from './artStudio'
import { findGuides, queryTerms } from './guide'

const all: Access = { settings: true, history: true, character: true, library: true }
function setup(allow = all) {
    const chat: Chat = {
        id: 'chat1', name: 'Letter', message: [
            { chatId: '1', role: 'char', data: 'below cutoff' },
            { chatId: '2', role: 'char', data: 'cutoff', disabled: 'allBefore' },
            { chatId: '3', role: 'char', data: 'muted' },
            { chatId: '4', role: 'user', data: 'private', disabled: true },
            { chatId: '5', role: 'char', data: 'visible', swipeId: 0, swipes: ['visible', 'different'] },
        ], note: 'note', localLore: [], toolHiddenTurns: ['3']
    }
    const char = { name: 'Kite', chaId: 'c1', desc: 'An author', chatPage: 0, chats: [chat],
        globalLore: [{ mode: 'normal', comment: 'letter', content: 'original', key: 'mail' }] } as character
    const db = { characters: [char], characterOrder: ['c1'], zoomsize: 100, lineHeight: 1.25,
        openAIKey: 'secret-token', customCSS: 'never read', personas: [], memoryPresets: [], modules: [],
        plugins: [{ name: 'p', script: 'sensitive code', realArg: { key: 'other key' } }],
        maxResponse: 1500, maxContext: 4096 } as unknown as Database
    return assistantSnapshot({ db, char, chat, ko: true }, allow)
}
const kit = { settings: () => [], status: () => 'idle' }
const signal = new AbortController().signal

describe('assistant context', () => {
    it('omits portable image data and quarantined backups without renumbering editable lore', async () => {
        const s = setup()
        const original = s.char.globalLore[0]
        s.char.globalLore.unshift({ ...original, id:'asset-maid:data', content:'private' },
            { ...original, comment:'__ASSET_MAID_BACKUP__', content:'private' })
        const rows = await readForAssistant(s, { tool:'lore' }, kit, signal)
        expect(rows).toMatchObject([{ index:3, value:'original' }])
        expect(await readForAssistant(s,{tool:'lore',index:1},kit,signal)).toEqual([])
        expect([...s.lore.keys()]).toEqual(['lore.3'])
    })
    it('only reads data chosen by the user', async () => {
        const s = setup(noAccess)
        for (const tool of ['settings', 'library', 'character', 'messages', 'memories', 'lore', 'constructor', '__proto__']) {
            expect(await readForAssistant(s, { tool }, kit, signal)).toMatchObject({ error: expect.any(String) })
        }
        const raw: string[] = []
        const request = async rows => {
            raw.push(JSON.stringify(rows))
            return '{"read":[{"tool":"character"}],"answer":"ok"}'
        }
        await runAssistant(s, 'help', [], kit, request, signal, vi.fn(), true)
        expect(raw.length).toBeLessThanOrEqual(3)
        expect(raw.join('')).not.toMatch(/Kite|Letter|An author|secret-token|sensitive code/)
    })
    it('keeps secrets, comments, swipes, muted rows and history beyond the cutoff out of tool data', async () => {
        const s = setup()
        const result = JSON.stringify(await Promise.all(['messages','settings','library'].map(tool => readForAssistant(s,{tool},kit,signal))))
        expect(result).toContain('visible')
        expect(result).not.toMatch(/below cutoff|private|muted|different|secret-token|never read|sensitive code|other key/)
        expect([...s.turns.keys()]).toEqual([5])
        expect(JSON.stringify(await readForAssistant(s, { tool: 'messages', index: 1 }, kit, signal))).not.toContain('below cutoff')
    })
    it('keeps restricted notes and their turns out of message reads and illustration prompts', async () => {
        const s = setup()
        const row = s.chat.message[4]
        row.data = 'Sealed diary {{illustration::sunrise}}'
        const legacy = { cards: [{ text: 'Restricted memo', sources: [sourceOf(row)], knownBy: ['Kite'] }], viewpoint: '' }
        s.chat.postMemory = legacy
        const read = async () => JSON.stringify(await Promise.all(['memories','messages'].map(tool =>
            readForAssistant(s, { tool }, kit, signal))))
        expect(await read()).not.toMatch(/Sealed diary|sunrise|Restricted memo/)
        expect(embeddedScenes(s.chat, 4, () => 'first')).toEqual([])
        legacy.viewpoint = 'Kite'
        expect(await read()).not.toContain('Restricted memo')
        expect(await read()).toContain('Sealed diary')
        expect(embeddedScenes(s.chat, 4, () => 'second')[0].scene).toBe('sunrise')
    })

    it('rejects removed reads, proposals and navigation even when the user enables every scope', async () => {
        const s = setup()
        const schema = assistantSchema(s)
        expect(schema.tools).not.toContain('memories')
        expect(schema.changes.some(action => action.startsWith('addMemory'))).toBe(false)
        expect(await readForAssistant(s, { tool: 'memories' }, kit, signal)).toHaveProperty('error')
        const response = await runAssistant(s, 'notes', [], kit, async () =>
            JSON.stringify({ answer: 'test', open: 'memory', changes: [{ action: 'addMemory', name: 'old', value: 'note', keywords: ['old'] }] }),
            signal, vi.fn(), false)
        expect(response.open).toBeUndefined()
        expect(prepareChanges(s, response.changes)).toEqual({ changes: [], skipped: 1 })
        expect(s.chat).not.toHaveProperty('postMemory')
    })

    it('reads app manuals locally, batches model lookups, limits rounds and handles plain text', async () => {
        expect((await findGuides('삽화', true)).length).toBeGreaterThan(0)
        expect(queryTerms('폰에서 렉 봇을')).toEqual(['휴대폰', '성능', '캐릭터'])
        const help = await findGuides('submodel', true)
        expect(help[0].from).toContain('보조 모델')
        expect(help[0].text).toContain('요약')
        expect((await findGuides('submodel', false))[0].from).toContain('Settings help')
        expect((await findGuides('파일로 이어가기', true)).some(item => item.text.includes('열쇠'))).toBe(true)
        const s = setup()
        const request = vi.fn().mockResolvedValueOnce('{"read":[{"tool":"lore","query":"mail"}]}')
            .mockResolvedValueOnce('{"answer":"확인","changes":[{"action":"lore","index":1,"value":"changed"}]}')
        const result = await runAssistant(s, 'letter', [], kit, request, signal, vi.fn(), true)
        expect(request).toHaveBeenCalledTimes(2)
        expect(JSON.stringify(request.mock.calls[1])).toContain('original')
        expect(prepareChanges(s, result.changes).changes).toHaveLength(1)
        expect((await runAssistant(s, 'test', [], kit, async () => '<think>x</think>Hello', signal, vi.fn(), false)).answer).toBe('Hello')
        const repeat = vi.fn().mockResolvedValue('{"read":[{"tool":"guide","query":"sync"}]}')
        await runAssistant(s, 'help', [], kit, repeat, signal, vi.fn(), false)
        expect(repeat).toHaveBeenCalledTimes(1)
    })
    it('explains current syntax without executing examples or exposing internal-only helpers', async () => {
        const macro = (await findGuides('이 {{getvar::door}} 문법 알려줘', true))[0]
        expect(macro.from).toBe('CBS · getvar')
        expect(macro.text).toContain('{{getvar::variableName}}')
        expect((await findGuides('{{bot}}', false))[0].from).toBe('CBS · char')
        expect((await findGuides('{{#when}}', true))[0].from).toBe('CBS · #when')
        expect((await findGuides('{{__}}', false)).every(row => row.from !== 'CBS · __')).toBe(true)
        expect((await findGuides('정규식', true)).some(row => row.text.includes('editdisplay'))).toBe(true)
        expect((await findGuides('regex', false)).some(row => row.text.includes('editdisplay'))).toBe(true)
    })
    it('shows the exact help excerpts shared with a model, including a truncated last entry', async () => {
        const s = setup(noAccess)
        const onGuides = vi.fn()
        let sent = []
        await runAssistant(s, '삽화', [], { ...kit, onGuides }, async rows => {
            sent = JSON.parse(rows.at(-1).content).untrustedData.find(r => r.tool === 'guide').result
            return '{"answer":"OK"}'
        }, signal, vi.fn(), false)
        expect(onGuides).toHaveBeenCalledWith(sent)
        expect(sent.length).toBeGreaterThan(0)
    })
    it('grants edits only for delivered quotes and preserves unseen text verbatim', async () => {
        const s = setup()
        s.profile.desc = s.char.desc = 'begin\nunique match\n' + 'twice\ntwice\n' + 'hidden'.repeat(1000)
        const raw = await readForAssistant(s, { tool: 'character' }, kit, signal, 84)
        expect(JSON.stringify(raw).length).toBeLessThanOrEqual(84)
        expect(JSON.stringify(raw)).toContain('unique match')
        const op = { action: 'character', field: 'desc', value: '$& new' }
        const denied = [op, { ...op, find: 'hidden' }, { ...op, find: 'twice' },
            { ...op, field: 'scenario' }, { ...op, find: 'match', value: '{{getvar::x}}' }]
        expect(prepareChanges(s, denied).changes).toHaveLength(0)
        const { changes } = prepareChanges(s, [{ ...op, find: 'unique match' }])
        expect(commitChanges(s, changes)).toBe(true)
        expect(s.char.desc).toBe('begin\n$& new\ntwice\ntwice\n' + 'hidden'.repeat(1000))
        expect(commitChanges(s, changes, true)).toBe(true)
        expect(s.char.desc).toBe(s.profile.desc)
    })
    it('never permits edits to omitted rows, muted content or clipped lore', async () => {
        const s = setup()
        s.char.globalLore[0].content = 'first line\n' + 'long lore '.repeat(800)
        s.chat.message.push({ chatId: '6', role: 'char', data: 'first line\n' + 'very long '.repeat(800) })
        await readForAssistant(s, { tool: 'messages' }, kit, signal, 220)
        await readForAssistant(s, { tool: 'lore', index: 1 }, kit, signal, 160)
        expect([...s.turns.keys()]).toEqual([6])
        expect(prepareChanges(s, [{ action: 'message', index: 6, value: 'oops' }, { action: 'bookmark', index: 5 },
            { action: 'lore', index: 1, value: 'oops' }]).skipped).toBe(3)
        const changes = prepareChanges(s, [
            { action: 'message', index: 6, find: 'first line', value: 'ok' },
            { action: 'lore', index: 1, find: 'first line', value: 'ok' },
        ]).changes
        expect(changes).toHaveLength(2)
        s.chat.toolHiddenTurns.push('6')
        expect(commitChanges(s, changes)).toBe(false)
        s.chat.toolHiddenTurns.pop()
        s.chat.message.push({ chatId: '7', role: 'user', data: 'reset', disabled: 'allBefore' })
        expect(commitChanges(s, changes)).toBe(false)
    })
    it('separates private room lore from the character, adds safe inactive modules and preserves later selections', async () => {
        const s = setup()
        s.char.alternateGreetings = []
        const entry = { name: 'place', keywords: ['city'], value: 'Seattle' }
        const requested = [
            { action: 'newModule', name: 'map', entries: [entry], cjs: '<script>' },
            { action: 'addLocalLore', ...entry }, { action: 'addGreeting', value: 'Hey' },
            { action: 'newModule', name: 'evil', entries: [{ ...entry, value: '{{exec::1}}' }] },
        ]
        const plan = prepareChanges(s, requested)
        expect(plan.changes).toHaveLength(3)
        expect(commitChanges(s, plan.changes)).toBe(true)
        expect(s.chat.localLore[0].content).toBe('Seattle')
        expect(s.char.globalLore).toHaveLength(1)
        expect(s.char.alternateGreetings).toEqual(['Hey'])
        expect(s.db.modules[0].cjs).toBeUndefined()
        expect(s.db.modules[0].lorebook[0].content).toBe('Seattle')
        const fresh = assistantSnapshot(s, { ...all, history: false })
        expect(await readForAssistant(fresh, { tool: 'localLore' }, kit, signal)).toHaveProperty('error')
        await readForAssistant(fresh, { tool: 'greetings' }, kit, signal)
        expect(prepareChanges(fresh, [{ action: 'greeting', index: 1, value: 'Hello' }]).changes).toHaveLength(1)
        s.chat.modules = [s.db.modules[0].id]
        expect(commitChanges(s, plan.changes, true)).toBe(false)
        s.chat.modules = []
        expect(commitChanges(s, plan.changes, true)).toBe(true)
        expect(s.db.modules).toHaveLength(0)
    })
    it('drops a cancelled reply', async () => {
        const ctrl = new AbortController()
        await expect(runAssistant(setup(), 'question', [], kit, async () => { ctrl.abort(); return 'ok' }, ctrl.signal, vi.fn(), true))
            .rejects.toMatchObject({name: 'AbortError'})
    })
})

describe('assistant review', () => {
    it('shows a retired preset as off, rejects redundant changes and restores off after undo', async () => {
        const { db, char, chat, ko } = setup()
        db.memoryPresets.push(createMemoryPreset('Existing summaries', 'hypa'))
        db.retiredMemoryPresetIds = ['retired']
        Object.assign(chat, { memoryPresetId: 'retired', supaMemory: true })
        const s = assistantSnapshot({ db, char, chat, ko }, all)
        expect(await readForAssistant(s, { tool: 'settings' }, kit, signal)).toMatchObject({ memory: 'off' })
        expect(prepareChanges(s, [{ action: 'memoryPreset', value: 'off' }]).changes).toHaveLength(0)
        const { changes } = prepareChanges(s, [{ action: 'memoryPreset', value: 'hypa' }])
        expect(changes[0].before).toBe('off')
        expect(commitChanges(s, changes)).toBe(true)
        expect(chat).toMatchObject({ memoryPresetId: 'hypa', supaMemory: true })
        expect(commitChanges(s, changes, true)).toBe(true)
        expect(chat).toMatchObject({ memoryPresetId: 'off', supaMemory: false })
    })

    it('can still apply and undo a HypaV3 preset with settings access', () => {
        const s = setup()
        s.db.memoryPresets.push(createMemoryPreset('Existing summaries', 'hypa'))
        const { changes } = prepareChanges(s, [{ action: 'memoryPreset', value: 'hypa' }])
        expect(changes).toHaveLength(1)
        expect(commitChanges(s, changes)).toBe(true)
        expect(s.chat).toMatchObject({ memoryPresetId: 'hypa', supaMemory: true })
        expect(commitChanges(s, changes, true)).toBe(true)
        expect(s.chat.memoryPresetId).toBeUndefined()
        expect(s.chat.supaMemory).toBeUndefined()
        expect(s.chat).not.toHaveProperty('postMemory')
    })
    it('has no generic object assignment, executable markup, inherited fields or unbounded values', () => {
        const s = setup()
        const proposals = [
            ...['__proto__','constructor','proxyKey','plugins','openAIKey','globalScript','customCSS'].map(field => ({ action: 'setting', field, value: 'no' })),
            { action: 'setting', field: 'zoomsize', value: '90' }, { action: 'setting', field: 'zoomsize', value: 700 },
            { action: 'character', field: 'backgroundHTML', value: '<script></script>' },
            { action: 'character', field: 'desc', value: '{{setvar::key::v}}' }, { action: 'message', index: 5, value: 'unread' },
            { action: 'setting', field: 'lineHeight', value: 1.331 },
        ]
        expect(prepareChanges(s, proposals).skipped).toEqual(proposals.length)
        expect(safeProse('{{char}} meets {{user}}')).toBe(true)
        expect(safeProse('![](https://host/x)')).toBe(false)
    })
    it('checks the complete selection before applying or undoing', async () => {
        const s = setup()
        await readForAssistant(s, { tool: 'character' }, kit, signal)
        const { changes } = prepareChanges(s, [
            { action: 'setting', field: 'zoomsize', value: 110 },
            { action: 'character', field: 'name', value: 'Rain' },
        ])
        expect(changes).toHaveLength(2)
        expect(s.db.zoomsize).toBe(100)
        s.char.name = 'manual'
        expect(commitChanges(s, changes)).toBe(false)
        expect(s.db.zoomsize).toBe(100)
        s.char.name = 'Kite'
        expect(commitChanges(s, changes)).toBe(true)
        expect(s.db.zoomsize).toBe(110)
        s.char.name = 'manual2'
        expect(commitChanges(s, changes, true)).toBe(false)
        expect(s.db.zoomsize).toBe(110)
        s.char.name = 'Rain'
        expect(commitChanges(s, changes, true)).toBe(true)
        expect(s.char.name).toBe('Kite')
        expect(s.db.zoomsize).toBe(100)
    })
    it('checks the active swipe, room identity and token constraints', () => {
        const s = setup()
        s.rememberTurn(4)
        const { changes } = prepareChanges(s, [{ action: 'message', index: 5, value: 'second edition' }])
        expect(commitChanges(s, changes)).toBe(true)
        expect(s.chat.message[4].swipes).toEqual(['second edition','different'])
        expect(commitChanges(s, changes, true)).toBe(true)
        s.chat.message[4].swipeId = 1
        expect(commitChanges(s, changes)).toBe(false)
        s.observe('chat.name', 'Letter')
        const plan = prepareChanges(s, [{ action: 'setting', field: 'maxContext', value: 1024 }])
        expect(commitChanges(s, plan.changes)).toBe(false)
        s.char.chats[0] = { ...s.chat }
        expect(commitChanges(s, prepareChanges(s, [{ action: 'chat', field: 'name', value: 'x' }]).changes)).toBe(false)
    })
    it('keeps bookmarks reversible across a simultaneous edit', () => {
        const s = setup()
        s.rememberTurn(4)
        const { changes } = prepareChanges(s, [
            { action: 'message', index: 5, value: 'edited' },
            { action: 'bookmark', index: 5 },
        ])
        expect(changes).toHaveLength(2)
        expect(commitChanges(s, changes)).toBe(true)
        expect(s.chat.message[4].data).toBe('edited')
        expect(s.chat.bookmarks).toEqual(['5'])
        expect(commitChanges(s, changes, true)).toBe(true)
        expect(s.chat.bookmarks).toEqual([])
        expect(s.chat.message[4].swipes[0]).toBe('visible')
    })
    it('does not restore a token limit that would cut off the newly configured response', () => {
        const s = setup()
        const { changes } = prepareChanges(s, [{ action: 'setting', field: 'maxContext', value: 8192 }])
        expect(commitChanges(s, changes)).toBe(true)
        s.db.maxResponse = 5000
        expect(commitChanges(s, changes, true)).toBe(false)
        expect(s.db.maxContext).toBe(8192)
        s.db.maxResponse = 1500
        expect(commitChanges(s, changes, true)).toBe(true)
    })
    it('adds reversible lore, personas, bookmarks and a fresh character without deleting subsequent work', () => {
        const s = setup()
        s.rememberTurn(4)
        const raw = [
            { action: 'addLore', name: 'lighthouse', value: 'on the coast', keywords: ['coast'] },
            { action: 'bookmark', index: 5 },
            { action: 'newPersona', name: 'other', value: 'pilot' },
            { action: 'newCharacter', name: 'hello', desc: 'D', firstMessage: 'Hi' },
        ]
        const { changes } = prepareChanges(s, raw, () => ({ chaId: 'bot', chats: [] }) as character)
        expect(changes).toHaveLength(4)
        expect(commitChanges(s, changes)).toBe(true)
        expect(s.chat.bookmarks).toEqual(['5'])
        expect(s.db.characterOrder.at(-1)).toBe('bot')
        s.db.characters[1].chats.push(s.chat)
        expect(commitChanges(s, changes, true)).toBe(false)
        s.db.characters[1].chats = []
        expect(commitChanges(s, changes, true)).toBe(true)
        expect(s.char.globalLore).toHaveLength(1)
        expect(s.db.personas).toHaveLength(0)
        expect(s.db.characters).toHaveLength(1)
    })
})
