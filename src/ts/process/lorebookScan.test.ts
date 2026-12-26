import { beforeEach, expect, it, vi } from 'vitest'
import type { loreBook } from '../storage/database.svelte'
import { loadLoreBookV3Prompt } from './lorebook.svelte'

const fixture = vi.hoisted(() => ({ db: {} as any, trace: vi.fn() }))
vi.mock('../stores.svelte', () => ({ DBState: fixture, selectedCharID: {} }))
vi.mock('../parser/chatVar.svelte', () => ({ getChatVarOf: () => '', setChatVarOf: vi.fn() }))
vi.mock('../parser/parser.svelte', () => ({ risuChatParser: (s: string) => s }))
vi.mock('../tokenizer', () => ({ tokenize: async (s: string) => s.length }))
vi.mock('../util', () => ({ findCharacterbyId: () => ({ name: 'Guest' }) }))
vi.mock('../alert', () => ({}))
vi.mock('../../lang', () => ({}))
vi.mock('../globalApi.svelte', () => ({}))
vi.mock('./modules', () => ({ getModuleLorebooks: () => [] }))
vi.mock('./generationPin', () => ({ activeCharIndex: () => 0, activeChatIndexOf: () => 0 }))
vi.mock('../debug/promptInspector.svelte', () => ({ recordLorebookTrace: fixture.trace }))

function lore(key: string, content = 'related', options: Partial<loreBook> = {}): loreBook {
    return { key, content, mode: 'normal', comment: key, alwaysActive: false,
        insertorder: 100, secondkey: '', selective: false, ...options }
}

function setup(lines: string[], entries: loreBook[], recursiveScanning = false) {
    const chat = { localLore: [], message: lines.map(data => ({ role: 'user', data })) }
    fixture.db = {
        characters: [{ name: 'Bot', chats: [chat], globalLore: entries, loreSettings: { recursiveScanning } }],
        username: 'Reader', loreBookDepth: 5, loreBookToken: 500,
    }
    return chat
}

beforeEach(() => fixture.trace.mockClear())

it.each([1, 2, 3, 4, 5, 6, 7])('scans the last five messages of a %i-message chat', async n => {
    setup(['첫 언급', ...Array(n - 1).fill('...')], [lore('첫언급')])
    const { actives, matchLog } = await loadLoreBookV3Prompt()
    expect(actives).toHaveLength(n <= 5 ? 1 : 0)
    if (n <= 5) expect(matchLog[0]).toEqual({
        source: 'message 0 by user', prompt: '\x01{{reader}}:첫 언급\x01', activated: '첫언급',
    })
})

it('keeps raw regex input and folded/whole-word keys separate, even after an edit', async () => {
    const chat = setup(['Alpha Beta {{//Hidden}} {{comment:Secret}}'], [
        lore('alpha beta'), lore('hidden'), lore('SECRET'), lore('alp', '@@match_full_word\nshort'),
        lore('beta', '@@match_full_word\nword'), lore('/Hidden/g', 'raw', { useRegex: true }),
        lore('/Hidden/g', 'again', { useRegex: true }), lore('/[/g', 'invalid', { useRegex: true }),
        lore('alpha', 'both', { selective: true, secondkey: 'beta' }),
    ])
    const result = await loadLoreBookV3Prompt()
    expect(result.actives.map(a => a.prompt).sort()).toEqual(['again', 'both', 'raw', 'related', 'word'])
    expect(result.matchLog.find(m => m.activated === '/Hidden/g')?.prompt).toContain('{{//Hidden}}')
    expect(result.matchLog[0].prompt).not.toContain('hidden')
    chat.message[0].data = 'Another topic'
    expect((await loadLoreBookV3Prompt()).actives).toEqual([])
})

it('keeps recursion, custom depths, exclusions and the budget trace in activation order', async () => {
    setup(['old', 'new'], [
        lore('old', '@@scan_depth 1\nnot visible'),
        lore('chain', '@@scan_depth 0\nend', { insertorder: 1 }),
        lore('chain', '@@no_recursive_search\nnot recursive'),
        lore('new', '@@exclude_keys old\nexcluded'),
        lore('new', 'chain', { comment: 'start' }),
    ], true)
    fixture.db.loreBookToken = 5
    const { actives, matchLog } = await loadLoreBookV3Prompt()
    expect(actives.map(a => a.prompt)).toEqual(['chain'])
    expect(matchLog.filter(m => m.activated === 'chain')).toEqual([
        { source: 'lorebook start', prompt: 'chain', activated: 'chain' },
    ])
    expect(fixture.trace.mock.calls[0][0].map((e: any) => [e.source, e.status])).toEqual([
        ['start', 'included'], ['chain', 'evicted'],
    ])
})
