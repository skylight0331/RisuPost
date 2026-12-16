import { describe, it, expect } from 'vitest'
import { get } from 'svelte/store'
import { beginTool, activeTools, toolsBusy, closeWarning } from './activity'
import { openPostPanel, closePostPanel, requestPostClose, postPanel, memoryEditorDirty } from './panel'

describe('independent tool windows', () => {
    it('keeps a changed memory mounted until save or explicit discard, including system back', () => {
        openPostPanel('memory')
        memoryEditorDirty.set(true)
        expect(requestPostClose()).toBe(true)
        expect(get(closeWarning)).toBe(true)
        openPostPanel('illustration')
        expect(get(postPanel)?.tab).toBe('memory')
        expect(closePostPanel(true)).toBe(true)
        expect(get(memoryEditorDirty)).toBe(false)
    })
    it('keeps a native work lease until all requests and their nested saves finish', () => {
        const controller = new AbortController()
        const a = beginTool('assistant', controller.signal)
        const b = beginTool('illustration')
        const c = beginTool('illustration')
        expect(get(toolsBusy)).toBe(true)
        expect(get(activeTools)).toEqual(new Set(['assistant','illustration']))
        controller.abort()
        a()
        b()
        expect(get(activeTools)).toEqual(new Set(['illustration']))
        c()
        expect(get(toolsBusy)).toBe(false)
        beginTool('memory', controller.signal)()
        expect(get(toolsBusy)).toBe(false)
    })
    it('warns before closing a paid request and clears the warning on completion', () => {
        openPostPanel('memory')
        const complete = beginTool('memory')
        expect(requestPostClose()).toBe(true)
        expect(get(closeWarning)).toBe(true)
        expect(get(postPanel)).not.toBeNull()
        expect(closePostPanel()).toBe(false)
        complete()
        expect(get(closeWarning)).toBe(false)
        expect(requestPostClose()).toBe(true)
        expect(get(postPanel)).toBeNull()
        expect(requestPostClose()).toBe(false)
    })
})
