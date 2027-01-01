import { describe, expect, it, vi } from 'vitest'
import type { Chat } from '../storage/databaseTypes'
import { normalizeLook } from '../postTools/illustrations'
import { storyLines } from './passages'
import { composeEpisode, copy, type Episode } from './edition'
import { inPercent, sheets } from './comicLayout'
import { attachDrawing, emptyFrames, renderQueue, type RenderGroup } from './comicQueue'

function episode(format: Episode['format'] = 'manga') {
    const lines = storyLines(
        {
            message: [
                {
                    role: 'char',
                    chatId: 'wave',
                    data: '파도가 친다.\n\n갈매기가 난다.\n\n조개를 줍는다.\n\n손가락이 떨린다.'
                }
            ]
        } as Chat,
        { char: '윤', user: '나' }
    )
    return composeEpisode('해변', format, lines, normalizeLook(), [], 2, 2, 'auto')
}
function queue() {
    const work = episode()
    const groups = emptyFrames(work, sheets(work), true)
    const controller = new AbortController()
    const saved: Episode[] = []
    const ops = {
        persist: vi.fn(async () => {
            saved.push(copy(work))
            return true
        }),
        active: vi.fn(() => true),
        render: vi.fn(async (group: RenderGroup, valid: () => boolean) => (valid() ? 'ink-' + group.number : '')),
        attach: vi.fn((group: RenderGroup, ref: string) => attachDrawing(work, group, ref)),
        progress: vi.fn()
    }
    return { work, groups, controller, ops, saved, run: () => renderQueue(groups, controller.signal, ops) }
}
describe('batch panel drawing', () => {
    it('protects placed art and text-only panels in both modes, including partially filled pages', () => {
        const { work, groups } = queue()
        work.cuts[0].ref = 'existing'
        work.cuts[2].textOnly = true
        expect(emptyFrames(work, sheets(work), true)).toEqual([])
        expect(emptyFrames(work, sheets(work), false).map((v) => v.number)).toEqual([2, 4])
        expect(() => attachDrawing(work, groups[0], 'ink')).toThrow('changed')
        expect(() => attachDrawing(work, groups[1], 'ink')).toThrow('changed')
        expect(work.cuts[0].ref).toBe('existing')
        work.format = 'webtoon'
        const panels = emptyFrames(work, sheets(work), true)
        expect(panels[0].sheet).toBeUndefined()
        attachDrawing(work, panels[0], 'ink')
        expect(work.cuts[1]).toMatchObject({ ref: 'ink', x: 50, y: 50, zoom: 1 })
        expect(work.cuts[1].crop).toBeUndefined()
    })
    it('saves the episode before a request and each cropped page before the next request', async () => {
        const { groups, work, saved, ops, run } = queue()
        await run()
        expect(saved.map((v) => v.cuts.filter((c) => c.ref).length)).toEqual([0, 2, 4])
        expect(ops.render.mock.invocationCallOrder[1]).toBeGreaterThan(ops.persist.mock.invocationCallOrder[1])
        for (const group of groups)
            for (const frame of group.sheet.frames) {
                const target = work.cuts.find((c) => c.id === frame.cut.id)
                expect(target.ref).toEqual('ink-' + group.number)
                expect(target.crop).toEqual(inPercent(frame.box, group.sheet))
            }
        expect(emptyFrames(work, sheets(work), false)).toHaveLength(0)
    })
    it('retains only completed pages after cancellation, including a provider that ignores abort', async () => {
        const { work, ops, controller, run } = queue()
        ops.render.mockImplementation(async (item) => {
            if (item.number === 2) controller.abort()
            return 'ink'
        })
        await expect(run()).rejects.toMatchObject({ name: 'AbortError' })
        expect(ops.attach).toHaveBeenCalledTimes(1)
        expect(emptyFrames(work, sheets(work), true).map((g) => g.number)).toEqual([2])
    })
    it('never starts on duplicate keys, stale source or failed preflight save', async () => {
        for (const why of ['duplicate', 'stale', 'save']) {
            const { ops, groups, run } = queue()
            if (why === 'duplicate') groups.push(copy(groups[0]))
            if (why === 'save') ops.persist.mockResolvedValue(false)
            if (why === 'stale') ops.active.mockReturnValue(false)
            await expect(run()).rejects.toThrow(why === 'save' ? 'save' : 'changed')
            expect(ops.render).not.toHaveBeenCalled()
        }
    })
    it('refuses an outdated response and stops on an image or persistence failure', async () => {
        for (const why of ['changed', 'image', 'save']) {
            const { ops, run } = queue()
            if (why === 'changed') ops.active.mockReturnValueOnce(true).mockReturnValue(false)
            if (why === 'image') ops.render.mockResolvedValue('')
            if (why === 'save') ops.persist.mockResolvedValueOnce(true).mockResolvedValue(false)
            await expect(run()).rejects.toThrow(why)
            expect(ops.render).toHaveBeenCalledTimes(1)
            expect(ops.attach).toHaveBeenCalledTimes(why === 'changed' ? 0 : 1)
        }
    })
    it('bundles consecutive webtoon panels into balanced 2-4 panel sheets and partial manga pages', () => {
        const lines = storyLines(
            {
                message: [
                    {
                        role: 'char',
                        chatId: 'w',
                        data: Array.from({ length: 8 }, (_, i) => `장면 ${i + 1}이 펼쳐진다.`).join('\n\n')
                    }
                ]
            } as Chat,
            { char: '윤', user: '나' }
        )
        const webWork = composeEpisode('웹툰', 'webtoon', lines, normalizeLook(), [], 1, 6, 'auto')
        const bundled = emptyFrames(webWork, sheets(webWork), true, { bundleWebtoon: true, maxBundle: 4 })
        expect(bundled).toHaveLength(2)
        expect(bundled.map((g) => g.cuts.length)).toEqual([4, 4])
        for (const group of bundled) {
            expect(group.sheet).toBeDefined()
            expect(group.sheet!.frames).toHaveLength(4)
            attachDrawing(webWork, group, 'sheet-' + group.number)
        }
        expect(webWork.cuts.every((c) => !!c.ref && !!c.crop)).toBe(true)

        // Respect already-drawn and text-only panels when bundling partial manga pages
        const mangaWork = composeEpisode('망가', 'manga', lines.slice(0, 4), normalizeLook(), [], 4, 4, 'auto')
        mangaWork.cuts[0].ref = 'already-drawn'
        const partial = emptyFrames(mangaWork, sheets(mangaWork), true, { bundlePartial: true })
        expect(partial).toHaveLength(1)
        expect(partial[0].cuts).toHaveLength(3)
        expect(partial[0].partial).toBe(true)
        attachDrawing(mangaWork, partial[0], 'partial-ink')
        expect(mangaWork.cuts[0].ref).toBe('already-drawn')
        expect(mangaWork.cuts.slice(1).every((c) => c.ref === 'partial-ink' && !!c.crop)).toBe(true)
    })
})
