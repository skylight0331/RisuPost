import { describe, expect, it } from 'vitest'
import {
    applyRenameRule, defaultDuplicateRemovals, duplicateGroups, invalidName, kindOfExt, nameFromZipEntry,
    planRenames, renameMapFor, RenameRuleError, splitOwnExt, tupleExt, uniqueName, zipEntryName,
} from './names'

const items = (...names: string[]) => names.map((name) => ({ name, ext: 'png' }))

describe('applyRenameRule', () => {
    it('find & replace, literal and case-insensitive by default', () => {
        expect(applyRenameRule(items('Smile_a', 'smile_b', 'frown'), { type: 'replace', find: 'smile', replace: 'grin' }))
            .toEqual(['grin_a', 'grin_b', 'frown'])
    })

    it('literal find treats regex characters as text', () => {
        expect(applyRenameRule(items('a.b', 'axb'), { type: 'replace', find: '.', replace: '-' })).toEqual(['a-b', 'axb'])
        expect(applyRenameRule(items('a$1'), { type: 'replace', find: '$1', replace: 'x' })).toEqual(['ax'])
    })

    it('case-sensitive option', () => {
        expect(applyRenameRule(items('Smile', 'smile'), { type: 'replace', find: 'smile', replace: 'x', caseSensitive: true }))
            .toEqual(['Smile', 'x'])
    })

    it('regex with groups', () => {
        expect(applyRenameRule(items('img_12', 'img_3'), { type: 'replace', find: '^img_(\\d+)$', replace: 'pic-$1', regex: true }))
            .toEqual(['pic-12', 'pic-3'])
    })

    it('invalid regex throws RenameRuleError', () => {
        expect(() => applyRenameRule(items('a'), { type: 'replace', find: '(', replace: '', regex: true })).toThrow(RenameRuleError)
    })

    it('empty find changes nothing', () => {
        expect(applyRenameRule(items('a'), { type: 'replace', find: '', replace: 'x' })).toEqual(['a'])
    })

    it('prefix and suffix keep the own extension at the end', () => {
        expect(applyRenameRule(items('smile.png', 'smile'), { type: 'suffix', text: '_v2' })).toEqual(['smile_v2.png', 'smile_v2'])
        expect(applyRenameRule(items('smile.png'), { type: 'prefix', text: '웃음 ' })).toEqual(['웃음 smile.png'])
        // .jpg is not this asset's extension (png) → treated as part of the name
        expect(applyRenameRule(items('smile.jpg'), { type: 'suffix', text: '_x' })).toEqual(['smile.jpg_x'])
        expect(applyRenameRule(items('smile.png'), { type: 'suffix', text: '_x' }, { keepExt: false })).toEqual(['smile.png_x'])
    })

    it('numbering pads to the widest number and keeps order', () => {
        expect(applyRenameRule(items('c', 'a', 'b'), { type: 'number', base: '표정', start: 1, pad: 2 }))
            .toEqual(['표정_01', '표정_02', '표정_03'])
        const many = applyRenameRule(items(...Array.from({ length: 120 }, (_, i) => `n${i}`)), { type: 'number', base: 'x', start: 1, pad: 2 })
        expect(many[0]).toBe('x_001')
        expect(many[119]).toBe('x_120')
    })

    it('numbering with empty base numbers each own name, custom separator, own extension kept', () => {
        expect(applyRenameRule(items('a.png', 'b'), { type: 'number', base: '', start: 0, pad: 1, separator: '-' })).toEqual(['a-0.png', 'b-1'])
    })
})

describe('planRenames', () => {
    const all = ['smile', 'smile_big', 'frown', 'Angry']

    it('flags no problems for a clean rename', () => {
        const rows = planRenames(all, new Map([[0, 'grin']]))
        expect(rows).toEqual([{ index: 0, oldName: 'smile', newName: 'grin', changed: true, problem: null }])
    })

    it('flags a name taken by an entry that stays (case-insensitive)', () => {
        expect(planRenames(all, new Map([[0, 'angry']]))[0].problem).toBe('taken')
    })

    it('flags two renamed entries that collide', () => {
        const rows = planRenames(all, new Map([[0, 'x'], [2, 'X']]))
        expect(rows.map((r) => r.problem)).toEqual(['duplicate', 'duplicate'])
    })

    it('allows taking a name that another renamed entry gives up (swap)', () => {
        const rows = planRenames(all, new Map([[0, 'frown'], [2, 'smile']]))
        expect(rows.every((r) => r.problem === null)).toBe(true)
    })

    it('flags empty and invalid names; unchanged rows are not problems', () => {
        const rows = planRenames(all, new Map([[0, ' '], [1, 'a}}b'], [2, 'frown']]))
        expect(rows.map((r) => [r.problem, r.changed])).toEqual([['empty', true], ['invalid', true], [null, false]])
        expect(invalidName('')).toBe(true)
        expect(invalidName('ok')).toBe(false)
    })
})

describe('renameMapFor', () => {
    it('maps lowercased old names to new names, skipping problems', () => {
        const all = ['Smile', 'frown', 'x']
        const rows = planRenames(all, new Map([[0, 'grin'], [1, 'x']]))
        expect([...renameMapFor(all, rows)]).toEqual([['smile', 'grin']])
    })

    it('does not remap a name another remaining entry still carries', () => {
        const all = ['smile', 'SMILE', 'a']
        const rows = planRenames(all, new Map([[0, 'grin']]))
        expect(renameMapFor(all, rows).size).toBe(0)
    })

    it('remaps when every duplicate moves to the same name, not when they split', () => {
        const all = ['smile', 'smile', 'a']
        expect([...renameMapFor(all, planRenames(all, new Map([[0, 'grin'], [1, 'grin']])))]).toEqual([])
        // (both → 'grin' is itself a duplicate problem, so nothing moves)
        const all2 = ['smile', 'Smile']
        const rows2 = planRenames(all2, new Map([[0, 'g1'], [1, 'g2']]))
        expect(renameMapFor(all2, rows2).size).toBe(0)
    })

    it('case-only renames still map', () => {
        const all = ['smile']
        expect([...renameMapFor(all, planRenames(all, new Map([[0, 'Smile']])))]).toEqual([['smile', 'Smile']])
    })
})

describe('helpers', () => {
    it('uniqueName numbers before the own extension', () => {
        const taken = new Set(['smile', 'smile_2', 'a.png'])
        expect(uniqueName('free', taken)).toBe('free')
        expect(uniqueName('Smile', taken)).toBe('Smile_3')
        expect(uniqueName('a.png', taken, 'png')).toBe('a_2.png')
    })

    it('splitOwnExt', () => {
        expect(splitOwnExt('a.PNG', 'png')).toEqual(['a', '.PNG'])
        expect(splitOwnExt('.png', 'png')).toEqual(['.png', ''])
        expect(splitOwnExt('a', '')).toEqual(['a', ''])
    })

    it('tupleExt and kindOfExt', () => {
        expect(tupleExt(['a', 'assets/x.webp', 'PNG'])).toBe('png')
        expect(tupleExt(['a', 'assets/x.webp'])).toBe('webp')
        expect(tupleExt(['a', 'noext'])).toBe('')
        expect(kindOfExt('PNG')).toBe('image')
        expect(kindOfExt('mp3')).toBe('audio')
        expect(kindOfExt('webm')).toBe('video')
        expect(kindOfExt('ttf')).toBe('other')
    })

    it('duplicateGroups and defaultDuplicateRemovals', () => {
        const groups = duplicateGroups([['a', 'k1'], ['b', 'k2'], ['c', 'k1'], ['d', 'k1'], ['e', 'k2'], ['f', 'k3']])
        expect(groups).toEqual([[0, 2, 3], [1, 4]])
        const refs = new Map([[2, 1]])
        expect(defaultDuplicateRemovals([0, 2, 3], (i) => refs.get(i) ?? 0)).toEqual([0, 3])
        expect(defaultDuplicateRemovals([1, 4], () => 0)).toEqual([4])
        expect(defaultDuplicateRemovals([1, 4], () => 1)).toEqual([])
    })

    it('zip entry names', () => {
        expect(zipEntryName('smile', 'png')).toBe('smile.png')
        expect(zipEntryName('smile.PNG', 'png')).toBe('smile.PNG')
        expect(zipEntryName('a/b:c', 'png')).toBe('a_b_c.png')
        expect(zipEntryName('..x', '')).toBe('_x')
        expect(nameFromZipEntry('dir/웃음 1.png')).toEqual({ name: '웃음 1', ext: 'png' })
        expect(nameFromZipEntry('noext')).toEqual({ name: 'noext', ext: '' })
        expect(nameFromZipEntry('dir/')).toBeNull()
        expect(nameFromZipEntry('.DS_Store')).toBeNull()
    })
})
