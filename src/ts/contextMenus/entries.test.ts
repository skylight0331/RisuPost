import { describe, expect, test, vi } from 'vitest'
import type { MenuAction, MenuEntry } from 'src/lib/UI/ContextMenu/menuModel'
import {
    addMenuEntries, characterMenuEntries, chatMenuEntries, folderMenuEntries, generationCardMenuEntries, messageMenuEntries, notificationMenuEntries, withSelectEntry,
    type MessageMenuContext,
} from './entries'

const ids = (list: MenuEntry[]) => list.map((e) => (e.type === 'separator' ? '-' : (e as MenuAction).id))
const byId = (list: MenuEntry[], id: string) => list.find((e) => e.type !== 'separator' && (e as MenuAction).id === id) as MenuAction | undefined
const noop = () => {}
const charActions = { open: noop, edit: noop, moveToFolder: noop, moveUp: noop, moveDown: noop, hide: noop, exportCard: noop, deactivate: noop, activate: noop, trash: noop }

describe('character menu', () => {
    test('a live character: every existing action, trash last and red', () => {
        const list = characterMenuEntries({ kind: 'char', generating: false, canEdit: true, order: { first: false, last: false }, canMoveToFolder: true, canHide: true }, charActions)
        expect(ids(list)).toEqual(['open', 'edit', '-', 'move-folder', 'move-up', 'move-down', 'hide', '-', 'export', 'deactivate', '-', 'trash'])
        expect(byId(list, 'trash')).toMatchObject({ danger: true, disabled: false })
    })

    test('while one of its chats generates: trash and deactivate are disabled with the reason', () => {
        const list = characterMenuEntries({ kind: 'char', generating: true, canMoveToFolder: true }, charActions)
        expect(byId(list, 'trash')).toMatchObject({ disabled: true })
        expect(byId(list, 'trash')!.hint).toBeTruthy()
        expect(byId(list, 'deactivate')).toMatchObject({ disabled: true })
        // Opening and exporting stay possible.
        expect(byId(list, 'open')!.disabled).toBeFalsy()
        expect(byId(list, 'export')!.disabled).toBeFalsy()
    })

    test('order moves only where the list shows the user order; edges disable', () => {
        expect(byId(characterMenuEntries({ kind: 'char', generating: false, order: null }, charActions), 'move-up')).toBeUndefined()
        const list = characterMenuEntries({ kind: 'char', generating: false, order: { first: true, last: true } }, charActions)
        expect(byId(list, 'move-up')!.disabled).toBe(true)
        expect(byId(list, 'move-down')!.disabled).toBe(true)
    })

    test('a deactivated character: activate instead of open, no export or deactivate', () => {
        const list = characterMenuEntries({ kind: 'archived', generating: false, canMoveToFolder: true }, charActions)
        expect(ids(list)).toEqual(['activate', '-', 'move-folder', '-', 'trash'])
    })
})

describe('folder, add and chat menus', () => {
    test('folder menu', () => {
        const list = folderMenuEntries({ open: true, order: { first: true, last: false } }, { toggle: noop, settings: noop, moveUp: noop, moveDown: noop, remove: noop })
        expect(ids(list)).toEqual(['toggle', 'settings', '-', 'move-up', 'move-down', '-', 'delete-folder'])
        expect(byId(list, 'move-up')!.disabled).toBe(true)
        expect(byId(list, 'delete-folder')!.danger).toBe(true)
    })

    test('"+" offers a character or a folder', () => {
        const addCharacter = vi.fn()
        const list = addMenuEntries({ addCharacter, addFolder: noop })
        expect(ids(list)).toEqual(['add-character', 'add-folder'])
        ;(list[0] as MenuAction).onSelect!()
        expect(addCharacter).toHaveBeenCalled()
    })

    const chatActions = { open: noop, togglePin: noop, rename: noop, duplicate: noop, exportChat: noop, remove: noop }
    test('chat row: delete refused for the only chat and a generating chat', () => {
        const base = { pinned: false, hasId: true, generating: false, onlyChat: false, current: false }
        expect(ids(chatMenuEntries(base, chatActions))).toEqual(['open', 'pin', 'rename', 'duplicate', 'export', '-', 'delete'])
        expect(byId(chatMenuEntries(base, chatActions), 'delete')!.disabled).toBe(false)
        expect(byId(chatMenuEntries({ ...base, generating: true }, chatActions), 'delete')).toMatchObject({ disabled: true })
        expect(byId(chatMenuEntries({ ...base, onlyChat: true }, chatActions), 'delete')).toMatchObject({ disabled: true })
        // The open chat has no "Open"; a chat without an id cannot be pinned.
        expect(ids(chatMenuEntries({ ...base, current: true, hasId: false }, chatActions))).toEqual(['rename', 'duplicate', 'export', '-', 'delete'])
        expect(byId(chatMenuEntries({ ...base, pinned: true }, chatActions), 'pin')!.label).not.toBe(byId(chatMenuEntries(base, chatActions), 'pin')!.label)
    })
})

describe('message menu', () => {
    const actions = { copy: noop, edit: noop, translate: noop, reroll: noop, prevSwipe: noop, nextSwipe: noop, deleteSwipe: noop, tts: noop, bookmark: noop, branch: noop, toggleDisabled: noop, toggleCutAbove: noop, remove: noop }
    const base: MessageMenuContext = {
        stored: true, blank: false, comment: false, streaming: false, canTranslate: false, translated: false, editing: false, editDisabled: false,
        canReroll: false, canSwipe: false, hasSwipes: false, canTts: false, bookmarks: false, bookmarked: false, disabled: false,
    }

    test('a plain stored message', () => {
        const list = messageMenuEntries(base, actions)
        expect(ids(list)).toEqual(['copy', 'edit', '-', 'message-manage', '-', 'delete'])
        expect(ids(byId(list, 'message-manage')!.submenu!)).toEqual(['branch', '-', 'toggle-disabled', 'cut-above'])
    })

    test('the direct illustration command uses the selected message action and cannot start a second run', () => {
        const draw = vi.fn()
        const illustration = { label: '삽화 생성', comic: false, busy: false, run: draw }
        const list = messageMenuEntries(base, { ...actions, illustration })
        expect(ids(list).slice(0,3)).toEqual(['copy','edit','illustration'])
        const item = byId(list, 'illustration')!
        expect(item).toMatchObject({ label: '삽화 생성', disabled: false })
        item.onSelect()
        expect(draw).toHaveBeenCalledTimes(1)
        const busy = { ...illustration, label: '다음 컷 그리기', comic: true, busy: true }
        expect(byId(messageMenuEntries(base, { ...actions, illustration:busy }), 'illustration'))
            .toMatchObject({ label: '다음 컷 그리기', disabled: true })
        for (const change of [{stored:false},{blank:true},{streaming:true},{comment:true},{disabled:true},{editing:true}]) {
            expect(byId(messageMenuEntries({ ...base,...change }, { ...actions,illustration }), 'illustration')).toBeUndefined()
        }
    })

    test('full menu retains every action exactly once and keeps paragraph editing and drawing one click away', () => {
        const compose = vi.fn()
        const review = vi.fn()
        const list = messageMenuEntries({ ...base, canTranslate: true, canReroll: true, canSwipe: true, hasSwipes: true, canTts: true, bookmarks: true }, {
            ...actions,
            storyActions: { ko: true, open: noop, edit: noop, review, direct: true },
            illustration: { label: '삽화 생성', comic: false, busy: false, run: noop, composeLabel: '이 문단에 삽화 그리기', compose },
        })
        expect(ids(list)).toEqual(['copy', 'edit', 'edit-paragraph', 'illustration', 'reroll', '-', 'message-reading', 'message-manage', '-', 'delete'])
        const reading = byId(list, 'message-reading')!.submenu!
        expect(ids(reading)).toEqual(['story-tools', 'review-passage', 'illustration-paragraph', '-', 'translate', 'tts', 'bookmark'])
        byId(reading, 'illustration-paragraph')!.onSelect!()
        byId(reading, 'review-passage')!.onSelect!()
        expect(compose).toHaveBeenCalledOnce()
        expect(review).toHaveBeenCalledOnce()
        const all = ids([...list,...reading,...byId(list,'message-manage')!.submenu!]).filter(id => id !== '-')
        expect(new Set(all).size).toBe(all.length)
    })

    test('the last reply with swipes, translation, TTS and bookmarks', () => {
        const list = messageMenuEntries({ ...base, canTranslate: true, canReroll: true, canSwipe: true, hasSwipes: true, canTts: true, bookmarks: true }, actions)
        expect(ids(list)).toEqual(['copy', 'edit', 'reroll', '-', 'message-reading', 'message-manage', '-', 'delete'])
        expect(ids(byId(list, 'message-reading')!.submenu!)).toEqual(['translate', 'tts', 'bookmark'])
        expect(ids(byId(list, 'message-manage')!.submenu!)).toEqual(['prev-swipe', 'next-swipe', 'branch', '-', 'toggle-disabled', 'cut-above', '-', 'delete-swipe'])
        expect(byId(list, 'delete')!.danger).toBe(true)
    })

    test('the greeting (not stored): copy and greeting swipes only', () => {
        expect(ids(messageMenuEntries({ ...base, stored: false, canSwipe: true }, actions))).toEqual(['copy', '-', 'prev-swipe', 'next-swipe'])
    })

    test('a message being streamed cannot be edited; a comment only deletes', () => {
        expect(byId(messageMenuEntries({ ...base, streaming: true }, actions), 'edit')).toBeUndefined()
        expect(ids(messageMenuEntries({ ...base, comment: true }, actions))).toEqual(['delete'])
        expect(messageMenuEntries({ ...base, comment: true, stored: false }, actions)).toEqual([])
    })

    test('labels follow the state (disabled message, cut, editing, translated)', () => {
        const a = messageMenuEntries({ ...base, disabled: true, editing: true, canTranslate: true }, actions)
        const b = messageMenuEntries({ ...base, disabled: 'allBefore', canTranslate: true, translated: true }, actions)
        const left = byId(a, 'message-manage')!.submenu!
        const right = byId(b, 'message-manage')!.submenu!
        expect(byId(left, 'toggle-disabled')!.label).not.toBe(byId(right, 'toggle-disabled')!.label)
        expect(byId(left, 'cut-above')!.label).not.toBe(byId(right, 'cut-above')!.label)
        expect(byId(a, 'translate')!.disabled).toBe(true)
        expect(byId(b, 'translate')!.label).not.toBe(byId(a, 'translate')!.label)
    })
})

describe('notification and generation card menus', () => {
    test('notification row', () => {
        expect(ids(notificationMenuEntries({ read: false, hasTarget: true }, { open: noop, toggleRead: noop, remove: noop }))).toEqual(['open', 'toggle-read', '-', 'delete'])
        expect(ids(notificationMenuEntries({ read: true, hasTarget: false }, { open: noop, toggleRead: noop, remove: noop }))).toEqual(['toggle-read', '-', 'delete'])
    })
    test('generation card: stop only while running', () => {
        const a = { open: noop, stop: noop, toggleCollapse: noop, dismiss: noop }
        expect(ids(generationCardMenuEntries({ finished: false, hasChat: true, collapsed: false }, a))).toEqual(['open', 'stop', 'collapse', '-', 'dismiss'])
        expect(ids(generationCardMenuEntries({ finished: true, hasChat: false, collapsed: true }, a))).toEqual(['collapse', '-', 'dismiss'])
    })
})

describe('"Select" (long press on lists with a selection mode)', () => {
    const chat = () => chatMenuEntries({ pinned: false, hasId: true, generating: false, onlyChat: false, current: false }, { open: noop, togglePin: noop, rename: noop, duplicate: noop, exportChat: noop, remove: noop })
    test('first, then a separator, then the menu as it was', () => {
        const pick = vi.fn()
        const list = withSelectEntry(chat(), pick)
        expect(ids(list)).toEqual(['select', '-', ...ids(chat())])
        byId(list, 'select')!.onSelect!()
        expect(pick).toHaveBeenCalledTimes(1)
    })
    test('not shown (mouse, selection mode already on): the menu unchanged; nothing to add to an empty menu', () => {
        expect(ids(withSelectEntry(chat(), noop, false))).toEqual(ids(chat()))
        expect(withSelectEntry([], noop)).toEqual([])
        expect(withSelectEntry(null, noop)).toEqual([])
    })
})
