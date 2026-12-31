import { describe, expect, it } from 'vitest'
import { FindIndex, excerpt, findShortcut, lineOf, nextResult, originalHit } from './findText'
import { renderedOffset } from './findDom'
import { fieldOffsets } from './findEditor'
import { chatLoreSources, describeLore, findLore, lorePath } from './findLore'
import type { loreBook } from '../storage/databaseTypes'

const field = (values: Partial<loreBook>): loreBook => ({
    mode: 'normal',
    comment: '',
    content: '',
    key: '',
    secondkey: '',
    alwaysActive: true,
    selective: false,
    insertorder: 50,
    ...values
})

describe('literal Find', () => {
    it('groups offsets by source, including more than 40 hits in one turn', () => {
        const index = new FindIndex<number>(' 등대 ')
        index.add(-1, '등대 옆')
        index.add(0, '빈 메시지')
        index.add(1, '등대. '.repeat(8000))
        index.add(2, '바닷가의 등대')
        expect(index.total).toBe(8002)
        expect(index.get(0)).toMatchObject({ ref: -1, start: 0, end: 2 })
        expect(index.get(7510)).toMatchObject({ ref: 1, start: 4 * 7509, occurrence: 7509, occurrences: 8000 })
        expect(index.get(8001)).toMatchObject({ ref: 2, start: 5, occurrence: 0 })
        expect(index.get(-1)).toBeNull()
        expect(index.get(8002)).toBeNull()
        expect(nextResult(0, index.total, -1)).toBe(8001)
        expect(nextResult(8001, index.total, 1)).toBe(0)
        expect(nextResult(0, 0, -1)).toBe(0)
    })
    it('treats punctuation and inline commands as literals and preserves original UTF-16 offsets', () => {
        const needle = '[A+].*($)?|\\^{{x}}'
        const index = new FindIndex(needle)
        const prefix = 'İ 🗝️ 함정 '
        index.add('key', prefix + needle.toLowerCase() + '!')
        expect(index.total).toBe(1)
        expect(index.get(0)?.start).toBe(prefix.length)
        expect(excerpt(index.get(0)!)).toEqual({ before: prefix, match: needle.toLowerCase(), after: '!' })
        expect(lineOf('a\r\nb\nc\rd', 7)).toBe(4)
    })
    it('does not manufacture a blank hit unless an explicit filter needs it', () => {
        const index = new FindIndex('   ')
        expect(index.add(1, 'abc')).toBe(false)
        expect(index.add(2, '', { includeEmpty: true })).toBe(true)
        expect(index.get(0)).toMatchObject({ ref: 2, start: 0, end: 0 })
    })
    it('maps markdown and hidden plugin words to the correct visible copy', () => {
        const index = new FindIndex('등대')
        index.add(0, '<memo>등대</memo>\\n바닷가의 **등대**에 불이 켜졌다. 그 뒤편 등대는 어두웠다.')
        const display = '바닷가의 등대에 불이 켜졌다. 그 뒤편 등대는 어두웠다.'
        expect(renderedOffset(index.get(0)!, display)).toBe(-1)
        expect(renderedOffset(index.get(1)!, display)).toBe(display.indexOf('등대'))
        expect(renderedOffset(index.get(2)!, display)).toBe(display.lastIndexOf('등대'))
        expect(renderedOffset(index.get(1)!, 'different text')).toBe(-1)
        expect(renderedOffset(index.get(0)!, '등대')).toBe(-1)
    })
    it('searches each visible phrase across emphasis without losing the raw selection or duplicating matches', () => {
        const index = new FindIndex<number>('은색 나침반')
        const source = '💧*표지판* · 은색 **나침반**. **은색** 나침반. 은색 나침반. <b>은색</b> 나침반.'
        const screen = '💧표지판 · 은색 나침반. 은색 나침반. 은색 나침반. 은색 나침반.'
        index.add(0, source, { message: {} })
        expect(index.total).toBe(4)
        const expected = ['은색 **나침반**', '**은색** 나침반', '은색 나침반', '<b>은색</b> 나침반']
        for (let i = 0; i < expected.length; i++) {
            const hit = index.get(i)!
            expect(renderedOffset(hit, screen)).toBe([...screen.matchAll(/은색 나침반/g)][i].index)
            const raw = originalHit(hit, source)!
            expect(source.slice(raw.start, raw.end)).toBe(expected[i])
        }
        expect(originalHit(index.get(0)!, source + ' 수정')).toBeNull()
        const part = new FindIndex('은색 나침')
        part.add(0, source, { message: {} })
        expect(originalHit(part.get(0)!, source)).toBeNull()
    })
    it('keeps lorebook content, inline code and deliberate markup searches literal', () => {
        const index = new FindIndex('은색 나침반')
        index.add(0, '은색 **나침반**')
        index.add(1, '`은색 **나침반**`', { message: {} })
        expect(index.total).toBe(0)
        const raw = new FindIndex('**나침반**')
        raw.add(0, '은색 **나침반**', { message: {} })
        expect(raw.get(0)).toMatchObject({ start: 3, end: 10 })
    })
    it('reuses projections between queries but invalidates on message edits and keeps markup literal', () => {
        const cache = new WeakMap()
        const message = { data: '🌊(a+) **꿈** 다음' }
        const count = (query: string) => {
            const index = new FindIndex(query, cache)
            index.add(0, message.data, { message })
            return index.total
        }
        expect(count('다음')).toBe(1)
        expect(cache.has(message)).toBe(false)
        expect(count('🌊(A+) 꿈')).toBe(1)
        const entry = cache.get(message)
        expect(count('꿈 다음')).toBe(1)
        expect(cache.get(message)).toBe(entry)
        message.data = '꿈**은** 계속된다.'
        expect(count('꿈 다음')).toBe(0)
        expect(count('꿈은 계속')).toBe(1)
        expect(cache.get(message)).not.toBe(entry)
        const long = '숨은 섬으로'.repeat(10)
        message.data = long + '**도착**'
        expect(count(long + '도착')).toBe(1)
    })
    it('handles identical contextual scores conservatively', () => {
        const index = new FindIndex('위치')
        index.add(0, '우리 위치 표시')
        expect(renderedOffset(index.get(0)!, '우리 위치 표시 / 우리 위치 표시')).toBe(-1)
    })
    it('corrects CRLF and carriage returns before selecting in HTML inputs', () => {
        const index = new FindIndex('하늘')
        const text = '💧\r\n비\r\n하늘'
        index.add(0, text)
        const hit = index.get(0)!
        expect(fieldOffsets(hit, 'textarea')).toMatchObject({ value: '하늘', start: 5, end: 7 })
        expect(fieldOffsets(hit, 'input')).toMatchObject({ value: '하늘', start: 3, end: 5 })
        expect(fieldOffsets(hit, 'editable')).toMatchObject({ value: '하늘', start: 7, end: 9 })
    })
    it('handles control, command, F3 and Korean IME without swallowing other shortcuts', () => {
        const key = (key: string, more: Partial<KeyboardEvent> = {}) => findShortcut({ key, ...more } as KeyboardEvent)
        expect(key('f', { ctrlKey: true })).toBe('find')
        expect(key('ㄹ', { metaKey: true, code: 'KeyF' })).toBe('find')
        expect(key('F3', { shiftKey: true })).toBe('previous')
        expect(key('g', { metaKey: true })).toBe('next')
        expect(key('F3', { isComposing: true })).toBeUndefined()
        expect(key('f', { ctrlKey: true, shiftKey: true })).toBeUndefined()
        expect(key('Escape', { defaultPrevented: true })).toBeUndefined()
    })
})

describe('lorebook search', () => {
    it('includes dormant fields and disabled entries, preserving ancestor paths without changing data', () => {
        const root = field({ mode: 'folder', comment: '열쇠와 문', key: '열쇠-폴더-id' })
        const folder = field({ mode: 'folder', comment: '새벽섬', folder: root.key, key: '2' })
        const entry = field({
            comment: '열쇠',
            key: '열쇠 두 개',
            secondkey: '열쇠구멍',
            content: '바다\n열쇠와 열쇠',
            folder: folder.key,
            disabled: true
        })
        const other = field({ comment: '무관' })
        const books = [entry, folder, root, other, field({ mode: 'child', content: '열쇠' })]
        const before = JSON.stringify(books)
        const { index, visible } = findLore([{ label: '캐릭터', books }], '열쇠')
        expect(index.total).toBe(6)
        expect(visible).toEqual(new Set([entry, folder, root]))
        expect(Array.from({ length: 6 }, (_, i) => index.get(i)?.ref.field)).toEqual([
            'comment',
            'key',
            'secondkey',
            'content',
            'content',
            'comment'
        ])
        const hit = index.get(4)!
        expect(describeLore(hit, true)).toContain('열쇠와 문 › 새벽섬 › 열쇠')
        expect(describeLore(hit, true)).toContain('2행')
        expect(lorePath(hit.ref)).toEqual(new Set([entry, folder, root]))
        expect(JSON.stringify(books)).toBe(before)
    })
    it('terminates for corrupt folder cycles and keeps identical ids in different sources apart', () => {
        const a = field({ mode: 'folder', key: 'a', folder: 'b' })
        const b = field({ mode: 'folder', key: 'b', folder: 'a' })
        const z = field({ mode: 'folder', key: 'a' })
        const entry = field({ content: '찾기', folder: 'a' })
        const { index, visible } = findLore(
            [
                { label: 'a', books: [a, b, entry] },
                { label: 'b', books: [z] }
            ],
            '찾기'
        )
        expect(visible).toEqual(new Set([a, b, entry]))
        expect(lorePath(index.get(0)!.ref).size).toBe(3)
    })
    it('respects privacy, distinct chat/global/module sources, and shared references', () => {
        const one = [field({ comment: '공통' })],
            two = [...one],
            three = [...one],
            four = [...one]
        const sources = (license: string) =>
            chatLoreSources(
                { license, globalLore: one },
                { localLore: two },
                [{ name: '설정', data: three }],
                [
                    { name: '부속', lorebook: four },
                    { name: '다른 경로', lorebook: four }
                ],
                true
            )
        expect(sources('').map((s) => s.label)).toEqual(['캐릭터', '이 채팅', '전역 · 설정', '모듈 · 부속'])
        expect(sources('private').map((s) => s.books)).toEqual([three, four])
        expect(findLore(sources(''), '공통').index.total).toBe(4)
    })
})
