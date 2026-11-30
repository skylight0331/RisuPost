import { beforeEach, describe, expect, test, vi } from 'vitest'

// Review 0.7.5 (A-4): a chat menu acts on the chat it was opened for, found
// again when an item runs — not on whatever sits at that index by then.
const calls = vi.hoisted(() => ({ changeChatTo: [] as number[], exportChat: [] as number[], confirm: true, input: 'Renamed' }))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { DBState: { db: { characters: [], characterOrder: [] } }, ReloadGUIPointer: writable(0), folderSettingsTarget: writable(null), selectedCharID: writable(0) }
})
vi.mock('src/ts/characters', () => ({ addCharacter: vi.fn(), changeChar: vi.fn(), exportChat: (i: number) => { calls.exportChat.push(i) }, removeChar: vi.fn() }))
vi.mock('src/ts/characterCards', () => ({ exportChar: vi.fn() }))
vi.mock('src/ts/characterArchive', () => ({ activateCharacter: vi.fn(), archiveCharacter: vi.fn(), promptActivateCharacter: vi.fn(), trashDeactivatedCharacter: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({ changeChatTo: (i: number) => { calls.changeChatTo.push(i) }, checkCharOrder: vi.fn(), createChatCopyName: (n: string) => n + ' (Copy)', requestImmediateSave: vi.fn() }))
vi.mock('src/ts/alert', () => ({
    alertConfirm: async () => calls.confirm, alertError: vi.fn(), alertInput: async () => calls.input, alertSelect: vi.fn(),
    notifyError: vi.fn(), notifySuccess: vi.fn(), notifyWarning: vi.fn(),
}))
vi.mock('src/ts/util', () => ({ findCharacterIndexbyId: () => -1 }))
vi.mock('src/ts/storage/chatStorage', () => ({ ensureChatHydrated: vi.fn() }))
vi.mock('src/ts/chatClone', () => ({ reissueMessageIds: (c: any) => c }))
vi.mock('src/ts/chatManage/actions.svelte', () => ({ togglePin: vi.fn() }))

import { buildChatMenu } from './actions.svelte'
import { DBState } from 'src/ts/stores.svelte'
import type { MenuAction } from 'src/lib/UI/ContextMenu/menuModel'

const run = (list: any[], id: string) => (list.find((e) => e.id === id) as MenuAction).onSelect!()

function makeChara() {
    const chats = [
        { id: 'c1', name: 'One', message: [] },
        { id: 'c2', name: 'Two', message: [] },
        { id: 'c3', name: 'Three', message: [] },
    ]
    const chara: any = { chaId: 'x', chatPage: 0, chats, pinnedChats: [] }
    ;(DBState.db as any).characters = [chara]
    return chara
}

beforeEach(() => {
    calls.changeChatTo = []; calls.exportChat = []; calls.confirm = true; calls.input = 'Renamed'
})

describe('chat row menu follows the chat, not the index', () => {
    test('open / export after a new chat was put in front', () => {
        const chara = makeChara()
        const menu = buildChatMenu(chara, 1) // "Two"
        chara.chats.unshift({ id: 'c0', name: 'New', message: [] })
        run(menu, 'open')
        run(menu, 'export')
        expect(calls.changeChatTo).toEqual([2])
        expect(calls.exportChat).toEqual([2])
    })

    test('delete removes that chat even after the list shifted', async () => {
        const chara = makeChara()
        const menu = buildChatMenu(chara, 2) // "Three"
        chara.chats.splice(0, 1)
        await run(menu, 'delete')
        expect(chara.chats.map((c: any) => c.name)).toEqual(['Two'])
    })

    test('rename hits that chat; a chat gone meanwhile is left alone', async () => {
        const chara = makeChara()
        const menu = buildChatMenu(chara, 1)
        chara.chats.reverse()
        await run(menu, 'rename')
        expect(chara.chats.map((c: any) => c.name)).toEqual(['Three', 'Renamed', 'One'])
        const gone = buildChatMenu(chara, 0)
        chara.chats.splice(0, 1)
        await run(gone, 'rename')
        await run(gone, 'delete')
        run(gone, 'export')
        expect(chara.chats.map((c: any) => c.name)).toEqual(['Renamed', 'One'])
        expect(calls.exportChat).toEqual([])
    })

    test('copies with the same id: the one the menu was opened on', async () => {
        const chara = makeChara()
        chara.chats[2].id = 'c1' // a copy that kept the id
        const menu = buildChatMenu(chara, 2)
        await run(menu, 'rename')
        expect(chara.chats.map((c: any) => c.name)).toEqual(['One', 'Two', 'Renamed'])
    })
})
