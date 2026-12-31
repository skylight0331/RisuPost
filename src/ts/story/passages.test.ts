import { describe, it, expect } from 'vitest'
import type { Chat, Message } from '../storage/databaseTypes'
import {
    paragraphs,
    readEnd,
    markThrough,
    markProgress,
    readSlices,
    storyLines,
    anchor,
    locate,
    visibleTurns,
    safeText
} from './passages'
import { patch, rebase, targetFor } from './patches'
import { renderedIndex } from './paragraphDom'
import { arrivalFor, homeExcerpt } from './returning'
import { sourceOf } from '../postTools/sceneSources'

const room = (...texts: string[]) =>
    ({ id: 'test', message: texts.map((data, i) => ({ role: 'char', chatId: String(i + 1), data })) }) as Chat
const names = { char: 'Narrator', user: 'Me' }
describe('story source boundaries', () => {
    it('keeps Unicode, repeated passages and all whitespace in an 8,000 word reply', () => {
        const list = Array.from({ length: 240 }, (_, i) =>
            Array.from({ length: i < 80 ? 34 : 33 }, (_, k) => '표식' + i + '-' + k).join(' ')
        )
        for (const i of [36, 136, 216]) {
            for (let j = -1; j <= 1; j++)
                list[i + j] = ['시계가 두 시를 가리켰다.', '저 멀리 등대의 불빚이 두 번 깜빡였다.', '분명히 보았다.'][
                    j + 1
                ]
        }
        list[0] += ' 어절'.repeat(8000 - list.join(' ').split(' ').length)
        const raw = '  ' + list.join('\r\n\r\n') + '\n'
        expect(raw.trim().split(/\s+/)).toHaveLength(8000)
        const chat = room(raw),
            m = chat.message[0]
        m.swipes = ['another', raw, 'other']
        m.swipeId = 1
        const parts = paragraphs(raw)
        expect(parts).toHaveLength(240)
        expect(renderedIndex(parts, list, 136)).toBe(136)
        expect(renderedIndex(parts, list.slice(1), 135)).toBe(-1)
        const tx = targetFor(chat, m, parts[136])
        const ok = patch(chat, tx, parts[136].text.replace('빚', '빛'))
        if (!ok.ok) throw Error('must save')
        expect(paragraphs(m.data).filter((p) => p.text.includes('빚'))).toHaveLength(2)
        expect(m.swipes).toEqual(['another', m.data, 'other'])
        chat.message.push({ chatId: 'extra', role: 'user', data: 'a new reply' })
        expect(patch(chat, ok.undo, ok.previous).ok).toBe(true)
        expect(m.data).toBe(raw)
        expect(chat.message[1].data).toBe('a new reply')
    })
    it('preserves changes outside the selected paragraph, refuses concurrent changes and swipes', () => {
        const chat = room('aa\n\nmiddle\n\nzz'),
            m = chat.message[0]
        const target = targetFor(chat, m, paragraphs(m.data)[1])
        m.data = 'a much longer text\n\nmiddle\n\nzz'
        const done = patch(chat, target, 'fixed')
        expect(done.ok).toBe(true)
        expect(m.data).toBe('a much longer text\n\nfixed\n\nzz')
        expect(patch(chat, target, 'oops').ok).toBe(false)
        m.swipeId = 1
        m.data = target.old
        expect(patch(chat, target, 'oops').ok).toBe(false)
        expect(rebase('abc', 'abcabc', { start: 0, end: 3 })).toBeNull()
        expect(rebase('😀x', '😀x', { start: 1, end: 2 })).toBeNull()
        expect(rebase('a\u0301', 'a\u0301', { start: 0, end: 1 })).toBeNull()
    })
    it('retains an earlier picture but does not point a changed picture at new text', () => {
        const chat = room('one\n\ntwo\n\nthree'),
            m = chat.message[0]
        chat.postArt = { items: [1, 3].map((paragraph) => ({ source: sourceOf(m), paragraph, attached: true })) } as any
        patch(chat, targetFor(chat, m, paragraphs(m.data)[2]), 'new')
        expect(chat.postArt.items[0].source.hash).toBe(sourceOf(m).hash)
        expect(chat.postArt.items[1].source.hash).not.toBe(sourceOf(m).hash)
    })
    it('moves a saved plan with unchanged prose and leaves edited paragraphs out', () => {
        const chat = room('one\n\ntwo\n\nthree'),
            m = chat.message[0]
        const beats = [1, 2, 3].map((paragraph) => ({
            paragraph,
            scene: String(paragraph),
            people: [],
            shot: 'auto',
            light: 'auto',
            seed: ''
        }))
        chat.postArt = { items: [], studies: [{ source: sourceOf(m), beats }] }
        expect(patch(chat, targetFor(chat, m, paragraphs(m.data)[1]), 'new\n\nparagraph').ok).toBe(true)
        expect(chat.postArt.studies[0].source).toEqual(sourceOf(m))
        expect(chat.postArt.studies[0].beats.map((b) => [b.scene, b.paragraph])).toEqual([
            ['1', 1],
            ['3', 4]
        ])
    })
    it('omits restricted data before making passages and maintains source offsets', () => {
        const c = room(
            'old',
            'cut',
            'excluded',
            '<think>private\nthoughts</think>\n\nOK\n\n{{secret}}\n\n```\ncode\n```',
            'notes'
        )
        c.message[1].disabled = 'allBefore'
        c.toolHiddenTurns = ['3']
        c.message[4].isComment = true
        expect(visibleTurns(c)).toEqual([3])
        const lines = storyLines(c, names)
        expect(lines.map((p) => p.text)).toEqual(['OK'])
        expect(c.message[3].data.slice(lines[0].start, lines[0].end)).toBe('OK')
        expect(safeText('x<think>y\nz').trim()).toBe('x')
        expect(safeText('a{{#if random}}b{{/if}}c')).not.toContain('random')
    })
    it('masks nested private fields and unfinished control blocks without moving UTF-16 positions', () => {
        const secrets = [
            '<Thoughts>first<thoughts>second</thoughts>third</Thoughts>',
            '<details><details>hidden</details>still hidden</details>',
            '<section\nhidden><section>🤫</section>private</section>',
            '<div style="display: none;">hidden</div>',
            '{{#if::true}}{{#if::test}}yes{{/if}}secret{{/if}}',
            '{{setvar::a::{{user}}private}}',
            '<!-- {{#if}}comment -->'
        ]
        for (const secret of secrets) {
            const input = '열림\n\n' + secret + '\n\n닫힘'
            const safe = safeText(input)
            expect(safe.length).toBe(input.length)
            expect(safe.indexOf('닫힘')).toBe(input.indexOf('닫힘'))
            expect(paragraphs(input).map((p) => p.text)).toEqual(['열림', '닫힘'])
        }
        expect(safeText('a {{#if::true}}b {{#if::x}}c{{/if}} d').trim()).toBe('a')
        expect(safeText('a <think>x <think>y</think> z').trim()).toBe('a')
        expect(safeText('a {{char}} and {{user}}.').trim()).toContain('and')
    })
    it('reports every newly read message on the same page in order, never a gap', () => {
        const c = room('a', 'b', 'cc', 'd')
        const lines = storyLines(c, names)
        const finished: typeof lines = []
        readSlices(
            c,
            {},
            lines.map((p) => ({ p, start: 0, end: 1, last: true })),
            100,
            finished
        )
        expect(finished.map((p) => p.at)).toEqual([0, 1])
    })
    it('carries a continuous position between VN and ebook without counting skipped text', () => {
        const c = room('<think>private</think>', 'first line\n\nabcdefgh\n\nlast', 'after')
        const [p0, p1, p2, p3] = storyLines(c, names)
        const part = readSlices(c, {}, [
            { p: p0, start: 0, end: p0.text.length, last: false },
            { p: p1, start: 0, end: 4, last: false }
        ])
        expect(readEnd(c, part)).toBe(-1)
        const skipped = readSlices(c, part, [
            { p: p1, start: 6, end: 8, last: false },
            { p: p2, start: 0, end: 4, last: true }
        ])
        expect(readEnd(c, skipped)).toBe(-1)
        expect(skipped.partial.offset).toBe(4)
        const resumed = readSlices(c, JSON.parse(JSON.stringify(skipped)), [
            { p: p1, start: 3, end: 8, last: false },
            { p: p2, start: 0, end: 4, last: true }
        ])
        expect(readEnd(c, resumed)).toBe(1)
        expect(resumed.partial).toBeUndefined()
        expect(readEnd(c, readSlices(c, resumed, [{ p: p3, start: 0, end: 5, last: true }]))).toBe(2)
        c.message[1].data = 'changed'
        expect(
            readEnd(
                c,
                readSlices(c, part, [
                    { p: p1, start: 4, end: 8, last: false },
                    { p: p2, start: 0, end: 4, last: true }
                ])
            )
        ).toBe(-1)
    })
    it('preserves an authenticated prefix after a swipe, edit or deletion above the marker', () => {
        const c = room(...Array.from({ length: 180 }, (_, i) => 'Turn ' + i))
        const lines = storyLines(c, names)
        const mark = readSlices(
            c,
            {},
            lines.map((p) => ({ p, start: 0, end: p.text.length, last: true }))
        )
        expect(readEnd(c, mark)).toBe(179)
        expect(mark.through.earlier.length).toBeLessThanOrEqual(48)
        c.message[176].swipeId = 1
        expect(readEnd(c, mark)).toBe(175)
        delete c.message[176].swipeId
        c.message[179].data = 'replacement'
        expect(readEnd(c, mark)).toBe(178)
        c.message.splice(172)
        expect(readEnd(c, mark)).toBe(171)
        c.message[43].data = 'new information'
        expect(readEnd(c, mark)).toBeLessThan(43)
        expect(readEnd(c, mark)).toBeGreaterThanOrEqual(30)
        c.message.unshift({ ...c.message[0], chatId: 'new' })
        expect(readEnd(c, mark)).toBe(-1)
    })
    it('separates current page from read boundary and drops stale permission', () => {
        const c = room('title', 'opening\n\nfirst', 'unread')
        const lines = storyLines(c, names)
        const mark = markProgress(c, {}, lines[0], 3, true)
        const later = markProgress(c, mark, lines[3], 1, true)
        expect(readEnd(c, later)).toBe(0)
        expect(locate(lines, later.cursor)).toBe(3)
        const mark2 = { through: markThrough(c, 1) }
        expect(readEnd(c, mark2)).toBe(1)
        const old = anchor(lines[1])
        c.message[0].data = 'new'
        expect(readEnd(c, mark2)).toBe(-1)
        c.message[1].swipeId = 3
        expect(locate(storyLines(c, names), old)).toBe(-1)
    })
})

describe('returning to a conversation', () => {
    const settings = { remember: true, briefDays: 7 }
    const time = Date.UTC(2026, 0, 10)
    const next = time + 7 * 86400000
    it('uses elapsed time and a single offer for each absence, without inferring progress from imports', () => {
        const chat = room('인사', '사건', '반전')
        chat.lastDate = time
        const mark = { through: markThrough(chat, 1), visited: time }
        expect(arrivalFor(chat, {}, mark, settings, next - 1)).toBeNull()
        expect(arrivalFor(chat, {}, mark, settings, next)).toEqual({ days: 7, limit: 2 })
        expect(arrivalFor(chat, { dismissed: next }, mark, settings, next + 86400000)).toBeNull()
        expect(arrivalFor(chat, { visitedAt: next }, mark, settings, next + 86400000)).toBeNull()
        expect(arrivalFor(chat, { automatic: false }, mark, settings, next)).toBeNull()
        expect(arrivalFor(chat, { briefDays: 0 }, mark, settings, next)).toBeNull()
        expect(arrivalFor(chat, {}, mark, settings, time - 1)).toBeNull()
        expect(arrivalFor(chat, {}, {}, settings, next)).toEqual({ days: 0 })
        expect(arrivalFor(chat, { introduced: true }, {}, settings, next)).toBeNull()
        expect(arrivalFor(room(), {}, {}, settings, next)).toBeNull()
        expect(homeExcerpt(chat, mark)).toBe('')
        expect(homeExcerpt(chat, { through: markThrough(chat, 2) })).toBe('반전')
        chat.message[1].data = '다른 후보'
        expect(arrivalFor(chat, {}, mark, settings, next)).toEqual({ days: 7, limit: 1 })
    })

    it('hides the current message until even its last paragraph has been read', () => {
        const chat = room('알려진 내용', '지문\n\n반전')
        const line = storyLines(chat, names)
        const mark = { through: markThrough(chat, 1), visited: time, cursor: anchor(line[1], 2) }
        expect(arrivalFor(chat, {}, mark, settings, next)).toEqual({ days: 7, limit: 1 })
        expect(homeExcerpt(chat, mark)).toBe('')
        mark.cursor = anchor(line[2], 2)
        expect(homeExcerpt(chat, mark)).toBe('지문 반전')
        expect(arrivalFor(chat, {}, mark, settings, next)).toEqual({ days: 7 })
    })
})
