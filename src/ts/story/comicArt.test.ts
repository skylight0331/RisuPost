import { describe, it, expect } from 'vitest'
import { composeEpisode, episodePins } from './edition'
import { storyLines } from './passages'
import { sheets } from './comicLayout'
import { placePage } from './printPlan'
import { freshFraming, keepAlternative, replaceArt, relatedFrames, sampleFrame, camera, historySize } from './comicArt'
import { normalizeLook } from '../postTools/illustrations'
import type { Chat } from '../storage/databaseTypes'

const ref = (n: number) => '{{inlay::5b011d25-5b37-4b78-8abf-ab98af6791' + n.toString().padStart(2, '0') + '}}'
function work() {
    const chat = {
        message: [1, 2, 3, 4].map((i) => ({ role: 'char', data: '“문은 닫았나?” ' + i, chatId: 'm' + i }))
    } as Chat
    return composeEpisode(
        '봄비',
        'manga',
        storyLines(chat, { char: '경비원', user: '나' }),
        normalizeLook(),
        [],
        2,
        4,
        'auto'
    )
}
describe('comic art histories', () => {
    it('retains the source crop, placement and new dialogue after a round trip without retaining any prompt', () => {
        const episode = work()
        const first = placePage(episode.cuts, sheets(episode)[0], ref(1))[0]
        first.zoom = 1.45
        first.x = 21
        first.y = 82
        const next = replaceArt(first, freshFraming(ref(2)))
        next.letters[0].text = '수정한 말풍선'
        next.visual = 'My custom private prompt'
        expect(next.past).toHaveLength(1)
        const old = JSON.parse(JSON.stringify(next)).past[0]
        expect(Object.keys(old).sort()).toEqual(['crop', 'fit', 'ref', 'x', 'y', 'zoom'])
        const result = replaceArt(next, old)
        expect(camera(result)).toEqual(camera(first))
        expect(result.letters[0].text).toBe('수정한 말풍선')
        expect(result.visual).toBe('My custom private prompt')
        expect(result.past).toEqual([camera(next)])
        old.crop.x = 999
        expect(result.crop.x).not.toBe(999)
        expect(replaceArt(result, camera(first)).past).toEqual(result.past)
    })
    it('groups only the old page crops on the current page and excludes text panels', () => {
        const episode = work()
        episode.cuts = placePage(episode.cuts, sheets(episode)[0], ref(1))
        episode.cuts = placePage(episode.cuts, sheets(episode)[0], ref(2))
        const sheet = sheets(episode)[0],
            cut = episode.cuts[0]
        expect(relatedFrames(sheet, cut, cut.past[0]).size).toBe(4)
        episode.cuts[1].textOnly = true
        episode.cuts[2].past[0].crop = undefined
        const links = relatedFrames(sheet, cut, cut.past[0])
        expect([...links.keys()]).toEqual([cut.id, episode.cuts[3].id])
        expect(relatedFrames(sheet, cut, freshFraming('untrusted')).size).toBe(0)
        const frame = sampleFrame(sheet, cut, cut.past[0], false)
        expect(frame.frames[0].cut.letters).toEqual([])
        expect(cut.letters.length).toBeGreaterThan(0)
        expect(frame.frames[0].box.w).toBe(Math.round(sheet.frames[0].box.w))
    })
    it('keeps rejected versions and removed artwork protected until history is cleared or expires', () => {
        const episode = work()
        const cut = episode.cuts[0]
        cut.ref = ref(1)
        for (let i = 0; i < 2; i++) keepAlternative(cut, freshFraming(ref(2)))
        expect(cut.past).toHaveLength(1)
        const blank = (episode.cuts[0] = replaceArt(cut))
        expect(blank.ref).toBeUndefined()
        const before = episodePins({}, [], [episode])
        expect(before[episode.id]).toEqual([ref(1), ref(2)])
        for (let i = 3; i <= historySize + 2; i++) keepAlternative(blank, freshFraming(ref(i)))
        const after = episodePins(before, [episode], [episode])
        expect(after[episode.id]).toHaveLength(historySize)
        expect(after[episode.id]).not.toContain(ref(2))
        expect(episodePins(after, [episode], [])).toEqual({})
    })
})
