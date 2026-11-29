import { describe, expect, it } from 'vitest'
import { classifyDroppedFiles, dropBlockReason, fileExtension, isExternalFileDrag } from './fileDrop'
import { RISU_APP_INTERNAL_DRAG_TYPE, RISU_SIDEBAR_DRAG_TYPE } from './dragTypes'

const f = (name: string) => ({ name })

describe('fileExtension', () => {
    it('lowercases and takes the last part', () => {
        expect(fileExtension('Bot.CHARX')).toBe('charx')
        expect(fileExtension('a.b.risum')).toBe('risum')
        expect(fileExtension('noext')).toBe('')
        expect(fileExtension('.charx')).toBe('charx')
    })
})

describe('classifyDroppedFiles', () => {
    it('sorts files by kind and keeps the drop order within a kind', () => {
        const files = [f('b.charx'), f('p.risup'), f('m.risum'), f('a.CHARX'), f('card.png'), f('c.json'), f('x.jpeg'), f('y.jpg')]
        const r = classifyDroppedFiles(files)
        expect(r.characters.map((x) => x.name)).toEqual(['b.charx', 'a.CHARX', 'card.png', 'c.json', 'x.jpeg', 'y.jpg'])
        expect(r.presets.map((x) => x.name)).toEqual(['p.risup'])
        expect(r.modules.map((x) => x.name)).toEqual(['m.risum'])
        expect(r.unsupported).toEqual([])
    })

    it('leaves other files out', () => {
        const r = classifyDroppedFiles([f('notes.txt'), f('plugin.js'), f('archive.zip'), f('noext'), f('bot.charx.part')])
        expect(r.characters).toEqual([])
        expect(r.unsupported.map((x) => x.name)).toEqual(['notes.txt', 'plugin.js', 'archive.zip', 'noext', 'bot.charx.part'])
    })
})

describe('isExternalFileDrag', () => {
    it('needs Files', () => {
        expect(isExternalFileDrag(['Files'])).toBe(true)
        expect(isExternalFileDrag(['text/plain'])).toBe(false)
        expect(isExternalFileDrag(['text/plain', 'text/html'])).toBe(false)
        expect(isExternalFileDrag([])).toBe(false)
        expect(isExternalFileDrag(undefined)).toBe(false)
    })

    it('ignores in-app drags even when they report Files', () => {
        expect(isExternalFileDrag(['Files', RISU_APP_INTERNAL_DRAG_TYPE])).toBe(false)
        expect(isExternalFileDrag(['Files', RISU_SIDEBAR_DRAG_TYPE])).toBe(false)
    })
})

describe('dropBlockReason', () => {
    it('allows a drop when idle', () => {
        expect(dropBlockReason({ ready: true, alertType: 'none', importing: false })).toBeNull()
    })
    it('refuses before load, during an import, or with a dialog open', () => {
        expect(dropBlockReason({ ready: false, alertType: 'none', importing: false })).toBe('notReady')
        expect(dropBlockReason({ ready: true, alertType: 'none', importing: true })).toBe('importing')
        expect(dropBlockReason({ ready: true, alertType: 'wait', importing: false })).toBe('dialog')
        expect(dropBlockReason({ ready: true, alertType: 'ask', importing: false })).toBe('dialog')
        expect(dropBlockReason({ ready: true, alertType: 'error', importing: false })).toBe('dialog')
    })
})
