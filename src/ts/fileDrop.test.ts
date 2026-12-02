import { describe, expect, it } from 'vitest'
import { classifyDroppedFiles, dropBlockReason, fileExtension, isExternalFileDrag, readPluginHeader } from './fileDrop'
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
        expect(r.plugins).toEqual([])
        expect(r.unsupported.map((x) => x.name)).toEqual(['notes.txt', 'plugin.js', 'archive.zip', 'noext', 'bot.charx.part'])
    })

    it('takes .js/.ts as plugins only when plugins are on, any case', () => {
        const files = [f('a.js'), f('B.JS'), f('c.ts'), f('d.mjs'), f('e.jsx'), f('bot.charx')]
        const on = classifyDroppedFiles(files, { plugins: true })
        expect(on.plugins.map((x) => x.name)).toEqual(['a.js', 'B.JS', 'c.ts'])
        expect(on.characters.map((x) => x.name)).toEqual(['bot.charx'])
        expect(on.unsupported.map((x) => x.name)).toEqual(['d.mjs', 'e.jsx'])
        const off = classifyDroppedFiles(files, { plugins: false })
        expect(off.plugins).toEqual([])
        expect(off.unsupported.map((x) => x.name)).toEqual(['a.js', 'B.JS', 'c.ts', 'd.mjs', 'e.jsx'])
    })
})

describe('readPluginHeader', () => {
    it('reads name, display name and version', () => {
        const code = '\uFEFF//@name my-plugin\r\n//@display-name My Plugin\r\n//@version 1.2.3\r\n//@api 3.0\r\nconsole.log(1)'
        expect(readPluginHeader(code)).toEqual({ name: 'my-plugin', displayName: 'My Plugin', version: '1.2.3' })
        expect(readPluginHeader('//@name only')).toEqual({ name: 'only', displayName: undefined, version: undefined })
    })
    it('is null for a script that is not a plugin', () => {
        expect(readPluginHeader('console.log("hello")')).toBeNull()
        expect(readPluginHeader('//@name   \nfoo()')).toBeNull()
        expect(readPluginHeader('// @name spaced\nfoo()')).toBeNull()
        expect(readPluginHeader('')).toBeNull()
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
