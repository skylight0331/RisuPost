import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { get } from 'svelte/store'

// DevTool's own content is not under test here; it counts tokens on mount.
vi.mock('src/ts/tokenizer', () => ({
    tokenizeAccurate: async () => 0,
    getCharToken: async () => ({ persistant: 0, dynamic: 0 }),
    getChatToken: async () => 0,
}))
// The stores' root effect refreshes modules when the character changes; that
// is not part of this test and trips over the import order here.
vi.mock('src/ts/process/modules', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/modules')>()),
    moduleUpdate: vi.fn(),
}))

import CharConfig from './CharConfig.svelte'
import { CharConfigSubMenu, DBState, selectedCharID } from 'src/ts/stores.svelte'

function chat() {
    return { message: [], note: '', name: 'c', localLore: [], fmIndex: -1, id: 'chat-1' }
}

function setCharacter(type: 'character' | 'group') {
    DBState.db = {
        characters: [{
            type, name: 'n', chaId: 'cha-1', chatPage: 0, chats: [chat()],
            desc: '', firstMessage: '', alternateGreetings: [], emotionImages: [],
            additionalAssets: [], globalLore: [], customscript: [], triggerscript: [],
            bias: [], license: '', characters: [], characterTalks: [], characterActive: [],
        }],
        enableDevTools: false,
    } as any
    selectedCharID.set(0)
}

let app: ReturnType<typeof mount> | undefined
afterEach(() => {
    if (app) unmount(app)
    app = undefined
    document.body.replaceChildren()
    CharConfigSubMenu.set(0)
})

function render(props: Record<string, unknown>) {
    const target = document.createElement('div')
    document.body.appendChild(target)
    app = mount(CharConfig, { target, props })
    flushSync()
    return target
}

// New UI's character editor gets a wrench tab after Share (0.8.6); Classic
// and mobile keep their own sidebar wrench and do not get it.
describe('CharConfig dev tool tab', () => {
    test('New UI (devToolTab): the wrench follows Share before snapshot history, even with Dev Tools off', () => {
        setCharacter('character')
        const target = render({ devToolTab: true })
        const tab = target.querySelector<HTMLButtonElement>('[data-charconfig-devtool-tab]')
        expect(tab).not.toBeNull()
        expect(tab!.previousElementSibling?.getAttribute('aria-label')).toBe('Share & Export')
        expect(tab!.nextElementSibling?.getAttribute('aria-label')).toBe('Character version snapshots')
        tab!.click()
        flushSync()
        expect(get(CharConfigSubMenu)).toBe(7)
        expect(tab!.getAttribute('aria-pressed')).toBe('true')
        expect(target.textContent).toContain('Variables')
    })

    test('New UI, group chat: the wrench is still there', () => {
        setCharacter('group')
        const target = render({ devToolTab: true })
        expect(target.querySelector('[data-charconfig-devtool-tab]')).not.toBeNull()
    })

    test('Classic (no prop): no wrench, and a leftover dev tool tab falls back to the first tab', () => {
        setCharacter('character')
        CharConfigSubMenu.set(7)
        const target = render({})
        expect(target.querySelector('[data-charconfig-devtool-tab]')).toBeNull()
        expect(get(CharConfigSubMenu)).toBe(0)
    })
})
