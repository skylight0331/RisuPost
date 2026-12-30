import { describe, expect, it, vi } from 'vitest'
import type { Chat, character } from '../storage/databaseTypes'
import { buildChapterContent, extractContentFromDisplay as extract } from './renderedPassages'
import { splitChapters } from './chapters'
import { visibleTurns } from './passages'
import { processScriptFull } from '../process/scripts'

vi.mock('../process/generationPin', () => ({ withShownScope: (fn: () => string) => fn() }))
vi.mock('../stores.svelte', () => ({ createSimpleCharacter: (c: unknown) => c }))
vi.mock('./statsSanitize', () => ({ sanitizeStatsHtml: (s: string) => s }))
vi.mock('../process/scripts', () => ({
    risuChatParser: (s: string) => s.replace('{{char}}', 'C'),
    processScriptFull: vi.fn(async (_, s, mode, at) => ({
        data: at === 0 ? s.replace(/<stats>.*?<\/stats>/, '') : s.replace('original', 'retry'),
        emoChanged: false
    }))
}))
const names = { user: 'U', char: 'C' }
const char = { chaId: 'sample' } as character
const chat = (data: string) => ({ id: 'room', message: [
    { chatId: 'a', role: 'char', data },
    { chatId: 'b', role: 'user', data: 'next' }
] }) as Chat
const signal = new AbortController().signal

describe('reader-only display', () => {
    it('keeps text from the first pass and restores a cutoff panel alongside a secondary bar', async () => {
        const room = chat('{{char}} original<lb-info>bar</lb-info><stats>score 1</stats>')
        const before = JSON.stringify(room)
        const { lines, statsHtml } = await buildChapterContent(room, char, [0], names, signal)
        expect(lines.map(p => p.text)).toEqual(['C original'])
        expect(statsHtml).toContain('score 1')
        expect(statsHtml).toContain('bar')
        expect(JSON.stringify(room)).toBe(before)
        expect(vi.mocked(processScriptFull).mock.calls.map(c => [c[3], c[5], c[6], c[7]])).toEqual(
            [0, 1].map(i => [i, undefined, signal, { readOnly: true }]))
    })
    it('does not retry disabled panels or dispatch an aborted render', async () => {
        vi.mocked(processScriptFull).mockClear()
        const room = chat('story<stats>score</stats>')
        expect((await buildChapterContent(room, char, [0], names, signal, false)).statsHtml).toBe('')
        await expect(buildChapterContent(room, char, [0], names, AbortSignal.abort())).rejects.toThrow()
        expect(processScriptFull).toHaveBeenCalledTimes(1)
    })
    it('keeps only the active illustration, excluding popovers and preserving other inlays', () => {
        const out = extract('A<div class="lb-xnai-card"><input class="lb-xnai-page-state"><div class="lb-xnai-page">{{inlay::off}}</div>' +
            '<input class="lb-xnai-page-state" checked><div class="lb-xnai-page">{{inlay::on}}</div>' +
            '<dialog>{{inlay::dialog}}</dialog></div><div popover>{{inlay::copy}}</div>B{{inlayed::other}}')
        expect(out.images.map(x => x.id)).toEqual(['on', 'other'])
    })
    it('separates spoiler text from prose and status blocks', () => {
        const out = extract('A<details class="hidden-Spoiler"><summary>Q</summary>answer</details>' +
            '<details class="status-fold"><summary>Status</summary>value</details>')
        expect(out.spoilers[0]).toMatchObject({ title: 'Q', text: 'answer' })
        expect(out.markedProse).not.toContain('answer')
        expect(out.statsHtml).toContain('value')
        expect(out.statsHtml).not.toContain('answer')
    })
    it('unwraps only a recognized time skip without weakening other modes', () => {
        const room = chat('<Thoughts>#@%#@%\n[TIME_SKIP=T]\n### A\n- B')
        expect(visibleTurns(room)).toEqual([1])
        expect(splitChapters(room, names)[0].turns).toEqual([0])
        expect(extract(room.message[0].data).timeSkips[0].badge).toBe('T')
        room.toolHiddenTurns = ['a']
        expect(splitChapters(room, names)[0].turns).toEqual([1])
        expect(extract('<Thoughts>private').markedProse).toBe('')
        expect(extract('<Thoughts>private<stats>secret</stats>').statsHtml).toBe('')
    })
    it('classifies lock screens and inline dashboards without dropping narrative', () => {
        expect(extract('<div class="rls"><div class="rls__ph">A</div></div>').hasPrimaryStats).toBe(true)
        const out = extract('Text<div style="background:red;border:1px solid">A: 1 | B: 2 | C: 3</div>')
        expect(out.markedProse).toBe('Text')
        expect(out.statsHtml).toContain('B: 2')
    })
})
