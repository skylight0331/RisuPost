import { describe, expect, it } from 'vitest'
import { pluginExportFileName } from './pluginExport'

describe('pluginExportFileName', () => {
    it('keeps a plain name and adds .js', () => {
        expect(pluginExportFileName('My Plugin')).toBe('My Plugin.js')
        expect(pluginExportFileName('한글 플러그인')).toBe('한글 플러그인.js')
    })

    it('replaces characters that are not allowed in file names', () => {
        expect(pluginExportFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j.js')
        expect(pluginExportFileName('tab\there')).toBe('tab_here.js')
    })

    it('handles empty, dotted and reserved names', () => {
        expect(pluginExportFileName('')).toBe('plugin.js')
        expect(pluginExportFileName('  ...  ')).toBe('plugin.js')
        expect(pluginExportFileName('..hidden.')).toBe('hidden.js')
        expect(pluginExportFileName('CON')).toBe('_CON.js')
    })

    it('limits the length without splitting characters', () => {
        const name = pluginExportFileName('😀'.repeat(150))
        expect(Array.from(name.slice(0, -3))).toHaveLength(100)
        expect(name.endsWith('😀.js')).toBe(true)
    })
})
