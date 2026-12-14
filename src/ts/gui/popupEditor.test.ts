import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { PopupEditorState } from './popupEditorState.svelte'
import { openPopupEditorSession, toSingleLine } from './popupEditor'

describe('toSingleLine', () => {
    test('drops trailing line breaks and turns inner ones into spaces', () => {
        expect(toSingleLine('name\n')).toBe('name')
        expect(toSingleLine('a\nb\r\nc\rd\n\n')).toBe('a b c d')
        expect(toSingleLine('plain')).toBe('plain')
        expect(toSingleLine('')).toBe('')
    })
})

describe('openPopupEditorSession', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    test('fills the store and reports the edited value once after close', () => {
        const store = new PopupEditorState()
        const onClose = vi.fn()
        openPopupEditorSession(store, { value: 'start', language: 'lua', onClose })
        expect(store).toMatchObject({ open: true, value: 'start', language: 'lua', mode: 'default' })

        store.value = 'edited'
        expect(vi.getTimerCount()).toBe(0)
        expect(onClose).not.toHaveBeenCalled()

        store.open = false
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(onClose).toHaveBeenCalledWith('edited')
    })

    test('cancel stops the session from reporting', () => {
        const store = new PopupEditorState()
        const onClose = vi.fn()
        const cancel = openPopupEditorSession(store, { value: 'x', onClose })
        cancel()
        store.open = false
        expect(onClose).not.toHaveBeenCalled()
    })

    test('a quick reopen hands the earlier session its own value first', () => {
        const store = new PopupEditorState()
        const first = vi.fn()
        const second = vi.fn()
        openPopupEditorSession(store, { value: 'a', onClose: first })
        store.value = 'a-edited'
        store.open = false
        openPopupEditorSession(store, { value: 'b', onClose: second })
        expect(first).toHaveBeenCalledWith('a-edited')
        expect(store.value).toBe('b')

        store.value = 'b-edited'
        store.open = false
        expect(first).toHaveBeenCalledTimes(1)
        expect(second).toHaveBeenCalledWith('b-edited')
    })
})
