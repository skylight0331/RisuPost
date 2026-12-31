import { angles, type Acting, type Episode, type Shot } from './edition'
import { parseActing } from './comicBlocking'
import { cleanString } from './evidence'
import { narrativeText } from './narrative'

/** A provider may return extra fields, metadata or another panel's lines.
 * Project only the checked, drawable instructions to disk. */
export type DirectedPanel = {
    beat: number
    visual: string
    shot: Shot
    actors: number[]
    acting: Acting[]
    space: 'left' | 'right'
    pause: boolean
    turn: boolean
}

export function readPanel(id: number, data: unknown, work: Episode, lines: string[]): DirectedPanel {
    const row = data as Record<string, unknown>
    const visual = cleanString(row?.visual, 1100)
    if (
        !visual ||
        !/[A-Za-z]{3}/.test(visual) ||
        /[“”"「」『』가-힣<>]|(?:negative|image|scene|system)[ _-]?prompt\s*[:=]/i.test(visual) ||
        narrativeText(visual) !== visual ||
        typeof row.shot !== 'string' ||
        !Object.hasOwn(angles, row.shot)
    )
        throw Error('format')
    const actors = row.actors ?? []
    if (
        !Array.isArray(actors) ||
        actors.length > 24 ||
        new Set(actors).size !== actors.length ||
        actors.some((n) => !Number.isSafeInteger(n) || n < 1 || n > 24 || !work.cast[n - 1]?.id)
    )
        throw Error('format')
    const acting = parseActing(row.acting, actors, work)
    if (lines.some((text) => text?.length > 6 && (visual.includes(text) || acting.some((a) => a.pose.includes(text)))))
        throw Error('format')
    return {
        beat: id,
        visual,
        shot: row.shot as Shot,
        actors: row.shot === 'empty' ? [] : actors,
        acting: row.shot === 'empty' ? [] : acting,
        space: row.space === 'right' ? 'right' : 'left',
        pause: row.pause === true,
        turn: row.turn === true
    }
}

/** Do not accept duplicates or replace a previously accepted panel.
 * Keep stable original beat numbers in retries. */
export function readPanels(raw: unknown, count: number, work: Episode, lines: string[], saved: DirectedPanel[] = []) {
    const list = (raw as { panels?: Record<string, unknown>[] })?.panels
    if (!Array.isArray(list) || list.length > 64) throw Error('format')
    const checked = saved.slice()
    for (let id = 1; id <= count; id++) {
        if (checked.some((p) => p.beat === id)) continue
        const rows = list.filter((p) => p?.beat === id)
        if (rows.length !== 1) continue
        try {
            checked.push(readPanel(id, rows[0], work, lines))
        } catch {
            /* Other panels still belong to the user. */
        }
    }
    return checked.sort((a, b) => a.beat - b.beat)
}
