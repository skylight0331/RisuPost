import type { Acting, Cut, Episode } from './edition'
import { positions, type CastMember } from '../postTools/artCast'
import { cleanString } from './evidence'
import { narrativeText } from './narrative'
import { gazes } from './storyboard'

// One independent instruction for each actor, local to this panel. Never
// mutate a reusable cast card, or let the model point to a file or card key.
export const emptyActing = (actor: string): Acting => ({ actor, position: 'auto', gaze: 'none', pose: '' })
export function parseActing(value: unknown, ids: number[], work: Episode): Acting[] {
    if (value === undefined) return []
    if (!Array.isArray(value) || value.length > ids.length) throw Error('format')
    const used = new Set<number>()
    return value.map((row) => {
        const id = row?.actor
        const actor = work.cast[id - 1]
        if (!Number.isSafeInteger(id) || !ids.includes(id) || used.has(id) || !actor?.id) throw Error('format')
        used.add(id)
        const pose = cleanString(row.pose, 240)
        if (
            pose &&
            (!/[a-zA-Z]{2}/.test(pose) ||
                /["“”「」『』\n<>{}#]|(?:negative|image|system|scene)[ _-]?prompt\s*[:=]/i.test(pose) ||
                narrativeText(pose) !== pose)
        )
            throw Error('format')
        const outfit = Number.isSafeInteger(row.outfit) ? actor.outfits?.[row.outfit - 1]?.id : undefined
        return {
            actor: actor.id,
            position: positions.includes(row.position) ? row.position : 'auto',
            gaze: typeof row.gaze === 'string' && Object.hasOwn(gazes, row.gaze) ? row.gaze : 'none',
            pose,
            outfit
        }
    })
}

export function actingSummary(cut: Cut, work: Episode) {
    return cut.acting
        ?.filter((a) => cut.actors.includes(a.actor))
        .flatMap((a) => {
            const index = work.cast.findIndex((c) => c.id === a.actor)
            if (index < 0) return []
            const person = work.cast[index]
            return [
                {
                    actor: index + 1,
                    position: a.position,
                    gaze: a.gaze,
                    pose: a.pose.slice(0, 220),
                    outfit: person.outfits?.findIndex((o) => o.id === a.outfit) + 1 || undefined
                }
            ]
        })
}
export function actorNotes(a: Acting) {
    const gaze = {
        left: 'looking to the left',
        right: 'looking to the right',
        up: 'looking up',
        down: 'looking down',
        toward: 'looking at the viewer',
        away: 'looking away',
        none: ''
    }[a.gaze]
    return [a.pose?.trim(), gaze].filter(Boolean).join(', ')
}
export function actingCards(work: Episode, targets: Cut[], page: boolean): CastMember[] {
    const ids = new Set(targets.flatMap((c) => c.actors))
    return work.cast
        .filter((p) => p.enabled && ids.has(p.id))
        .map((person) => {
            // The same person can look in different directions across a single
            // NAI page. Place that instruction in the panel, never page-wide.
            if (page) return { ...person, position: 'auto' }
            const cut = targets[0]
            const a = cut.acting?.find((a) => a.actor === person.id)
            if (!a) return person
            return {
                ...person,
                position: a.position === 'auto' ? person.position : a.position,
                outfit: a.outfit && person.outfits?.some((o) => o.id === a.outfit) ? a.outfit : person.outfit,
                prompt: [person.prompt?.trim(), actorNotes(a)].filter(Boolean).join(', ')
            }
        })
}
export function actingOnPage(cut: Cut, work: Episode, people: CastMember[]) {
    const result: string[] = []
    for (const a of cut.acting ?? []) {
        const index = people.findIndex((p) => p.id === a.actor)
        if (index < 0 || !cut.actors.includes(a.actor)) continue
        const outfit = work.cast.find((p) => p.id === a.actor)?.outfits?.find((o) => o.id === a.outfit)
        const notes = [a.position === 'auto' ? '' : 'on the ' + a.position, actorNotes(a), outfit?.tags].filter(Boolean)
        if (notes.length) result.push('Character ' + (index + 1) + ', ' + notes.join(', ') + '.')
    }
    return result.join(' ')
}
export function positionBalloons(cut: Cut, work: Episode) {
    for (const letter of cut.letters) {
        if (letter.auto === false || !letter.who || !letter.text.trim()) continue
        const people = work.cast.filter((c) => c.name === letter.who && cut.actors.includes(c.id))
        if (people.length !== 1) continue
        const actor = cut.acting?.find((a) => a.actor === people[0].id)
        const pos = actor?.position === 'auto' || !actor?.position ? people[0].position : actor.position
        if (pos && pos !== 'auto') letter.tailX = { left: 29, center: 50, right: 71 }[pos]
    }
}
