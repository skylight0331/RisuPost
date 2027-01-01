import { freshFraming, replaceArt } from './comicArt'
import { type Episode, type Cut, angles, between } from './edition'
import { type Sheet, inPercent } from './comicLayout'
import { actingCards, actingOnPage } from './comicBlocking'
import { framingLine } from './storyboard'
import { artRequest, joinTags, normalizeLook } from '../postTools/illustrations'

export function visualLine(cut: Cut) {
    const shot = angles[cut.shot][2]
    const letter = cut.letters.find((l) => l.text.trim())
    const side = letter ? (letter.y < 50 ? 'upper' : 'lower') + ' ' + (letter.x < 50 ? 'left' : 'right') : ''
    return [
        shot,
        framingLine(cut.composition),
        cut.visual.trim(),
        side ? 'Leave open negative space at the ' + side + ' for later lettering.' : ''
    ]
        .filter(Boolean)
        .join(' ')
}
export function picturePlan(work: Episode, targets: Cut[], page: Sheet | undefined, model: string) {
    const style =
        work.format === 'manga'
            ? 'A black and white Japanese manga illustration. Expressive black inks, high contrast silhouettes, fine screentone.'
            : 'Full-color Korean webtoon illustration, cinematic light, clear silhouettes and expressive faces.'
    const head = page
        ? work.format === 'webtoon'
            ? 'One full-color portrait webtoon sheet with exactly ' +
              targets.length +
              ' distinct panels, read left to right and top to bottom. Match the panel rectangles below, with straight dark borders and narrow white gutters. Keep faces and clothing consistent.'
            : 'One portrait comic page with exactly ' +
              targets.length +
              ' distinct panels, ' +
              (work.rtl ? 'read right to left' : 'read left to right') +
              ' and top to bottom. Match the panel rectangles below, with straight black borders and narrow white gutters. Keep faces and clothing consistent.'
        : 'A single borderless scene, not a grid.'
    const people = actingCards(work, targets, !!page)
    const descriptions = targets.map((cut, i) => {
        const set = work.continuity?.locations.find((s) => s.id === cut.location)
        const view = [visualLine(cut), set?.description?.trim() ? 'Recurring setting. ' + set.description.trim() : '']
            .filter(Boolean)
            .join(' ')
        if (!page) return view
        const b = inPercent(page.frames[i].box, page)
        return (
            'Panel ' +
            (i + 1) +
            ', from left ' +
            Math.round(b.x) +
            '%, from top ' +
            Math.round(b.y) +
            '%, width ' +
            Math.round(b.w) +
            '%, height ' +
            Math.round(b.h) +
            '%. ' +
            [view, actingOnPage(cut, work, people)].filter(Boolean).join(' ')
        )
    })
    const scene = [
        style,
        head,
        ...descriptions,
        'Artwork only. No writing, subtitles, balloons, sound effects or visible lettering.'
    ].join(' ')
    const look = normalizeLook({
        ...work.look,
        composition: 'single',
        shot: 'auto',
        style: 'free',
        negative: joinTags(work.look.negative, 'text, speech bubble, subtitle, watermark, lettering, signature'),
        characters: people,
        orientation: page
            ? 'portrait'
            : targets[0].ratio > 1.12
              ? 'portrait'
              : targets[0].ratio < 0.88
                ? 'landscape'
                : 'square'
    })
    const request = artRequest(scene, look, 'novelai', model)
    const text = JSON.stringify(request)
    const hasLetter =
        targets.some((c) =>
            c.letters.some((l) => [l.text, l.original].some((s) => s.length > 4 && text.includes(s)))
        ) || targets.some((c) => /["“”「」『』]/.test(c.visual))
    return { scene, look, request, hasLetter }
}
export function placePage(cuts: Cut[], sheet: Sheet, ref: string) {
    return cuts.map((c) => {
        const box = sheet.frames.find((f) => f.cut.id === c.id)?.box
        if (!box) return c
        return replaceArt(c, freshFraming(ref, inPercent(box, sheet), true))
    })
}
export function adjustCrop(cut: Cut) {
    if (!cut.crop) return
    cut.crop.w = between(cut.crop.w, 2, 100 - cut.crop.x)
    cut.crop.h = between(cut.crop.h, 2, 100 - cut.crop.y)
}
