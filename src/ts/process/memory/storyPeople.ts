import { storyKey } from './memoryStory'
import type { storyBoard } from './storyBoard'

type Row = ReturnType<typeof storyBoard>['rows'][number]
export type Person = { key: string, name: string, rows: Row[], known: Row[], profile?: Row }

/** Dossiers are projections of verified notes, never independent copies.
 * Being named in a scene does not make a character a witness. */
export function dossiers(board: ReturnType<typeof storyBoard>) {
    const people = new Map<string, Person>()
    function get(name: string) {
        const key = storyKey(name)
        if (!people.has(key)) people.set(key, { name, key, rows: [], known: [] })
        return people.get(key)
    }
    for (const r of board.rows) {
        if (r.stale || r.hidden) continue
        const c = r.card
        const names = new Set<string>()
        for (const name of [c.kind === 'person' ? c.title : '', ...c.people ?? []]) {
            const key = storyKey(name)
            if (!key || names.has(key)) continue
            names.add(key)
            const p = get(name)
            p.rows.push(r)
            if (!p.profile && c.kind === 'person' && key === storyKey(c.title)) p.profile = r
        }
        for (const name of c.knownBy ?? []) get(name).known.push(r)
    }
    return [...people.values()].sort((a,b) => b.rows.length - a.rows.length || b.known.length - a.known.length)
}

export function contacts(person: Person) {
    const links = new Map<string, { name: string, rows: Row[], bond?: Row }>()
    for (const r of person.rows) for (const name of r.card.people ?? []) {
        const key = storyKey(name)
        if (key === person.key || !key) continue
        if (!links.has(key)) links.set(key, { name, rows: [] })
        const edge = links.get(key)
        edge.rows.push(r)
        if (r.card.kind === 'relationship' && !edge.bond) edge.bond = r
    }
    return [...links.values()].sort((a,b) => Number(!!b.bond) - Number(!!a.bond) || b.rows.length - a.rows.length)
}
