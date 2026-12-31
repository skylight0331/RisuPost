import type { ReadDatabase, Row } from './sqlite'

// Nest and Kei address a chat by (character, room), not just the room ID.
// Bind the exact pairs. Two independent IN lists would select unrelated rooms.
export function pairs<T>(db: ReadDatabase, items: T[], ids: (item: T) => [string, string]) {
    const list = items.map((_, i) => '(' + i + ',?,?)').join(',')
    const args = items.flatMap(ids)
    const prefix = 'WITH pick(n,owner,room) AS (VALUES ' + list + ') SELECT pick.n AS _pick,'
    return async (statement: string, ...values: (string | number)[]) => {
        // Statement fragments and column names are fixed by the adapters.
        const rows = await db.rows(prefix + statement, ...args, ...values)
        const result = new Map<T, Row[]>()
        for (const row of rows) {
            const key = items[row._pick]
            const entries = result.get(key)
            if (entries) entries.push(row)
            else result.set(key, [row])
        }
        return result
    }
}
