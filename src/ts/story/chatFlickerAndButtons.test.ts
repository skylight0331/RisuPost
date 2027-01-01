// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

vi.mock('src/ts/story/device', () => ({
    readDevice: vi.fn(async () => ({})),
    writeDevice: vi.fn(async () => {}),
}))

import { shelfFor } from 'src/ts/story/library.svelte'
import { artFloating, setArtChatButtonEnabled, setArtFloatingEnabled } from 'src/ts/postTools/artFloating.svelte'
import { prefs } from 'src/ts/story/preferences'
import { setVnChatButtonEnabled, storyUiState } from 'src/ts/story/storyUiState.svelte'
import { get } from 'svelte/store'

describe('shelfFor same-chat identity stability', () => {
    it('reuses the ready Shelf without flickering when the same chat is replaced by a new object reference', async () => {
        const chatA: any = { id: 'chat-toggle-1', name: 'Chat 1', message: [], scriptstate: { panel: 0 } }
        const first = shelfFor('char-1', chatA)
        expect(first).toBeTruthy()
        await vi.waitFor(() => expect(first!.ready).toBe(true))

        // Simulate setTriggerOriginChat / normalizeChat replacing chats[chatPage] with a new object reference
        const chatB: any = { id: 'chat-toggle-1', name: 'Chat 1', message: [], scriptstate: { panel: 1 } }
        const second = shelfFor('char-1', chatB)
        expect(second).toBe(first)
        expect(second!.ready).toBe(true)

        // Switching to a genuinely different chat still creates a fresh Shelf
        const otherChat: any = { id: 'chat-toggle-2', name: 'Chat 2', message: [] }
        const third = shelfFor('char-1', otherChat)
        expect(third).not.toBe(first)
    })
})

describe('chat VN & illustration button visibility preferences', () => {
    it('persists and toggles VN chat button, art chat button, and art floating button flags', () => {
        setVnChatButtonEnabled(false)
        expect(storyUiState.vnChatButton).toBe(false)
        expect(get(prefs).vnChatButton).toBe(false)
        setVnChatButtonEnabled(true)
        expect(storyUiState.vnChatButton).toBe(true)

        setArtChatButtonEnabled(false)
        expect(artFloating.chatButton).toBe(false)
        expect(localStorage.getItem('risupost:artChatButtonEnabled')).toBe('0')
        setArtChatButtonEnabled(true)
        expect(artFloating.chatButton).toBe(true)

        setArtFloatingEnabled(false)
        expect(artFloating.enabled).toBe(false)
        expect(localStorage.getItem('risupost:artFloatingEnabled')).toBe('0')
        setArtFloatingEnabled(true)
        expect(artFloating.enabled).toBe(true)
    })
})
