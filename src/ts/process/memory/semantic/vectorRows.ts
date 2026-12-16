import { maxDocumentsPerBatch } from './documents'
import { validateDocs, type IndexedDoc } from './vectors'

type Save = (room: string, records: IndexedDoc[][], remove: string[]) => Promise<void>

/** The original store used one key per document. New writes share a key
 * per inference batch, avoiding a WebKit storage request for every turn.
 * Each record is keyed by its first document. A partial deletion replaces
 * the record under the first surviving key in the very same transaction. */
export class VectorRows {
    readonly docs: Map<string, IndexedDoc>
    private readonly groups = new Map<string, IndexedDoc[]>()

    constructor(private readonly room: string, records: unknown[], private readonly save: Save) {
        const rows = records.map(record => Array.isArray(record) ? record : [record])
            .filter(row => row.length > 0 && row.length <= maxDocumentsPerBatch)
        this.docs = validateDocs(rows.flat())
        for (const row of rows) {
            if (row.length < 2) continue
            // A damaged record cannot safely be re-keyed in parts.
            if (row.every(doc => doc && this.docs.get(doc.key) === doc)) this.link(row)
            else for (const doc of row) {
                if (doc && this.docs.get(doc.key) === doc) this.docs.delete(doc.key)
            }
        }
    }

    private link(row: IndexedDoc[]) {
        if (row.length > 1) for (const doc of row) this.groups.set(doc.key, row)
    }

    async add(docs: IndexedDoc[]) {
        if (!docs.length) return
        if (docs.length > maxDocumentsPerBatch || new Set(docs.map(doc => doc.key)).size !== docs.length ||
            docs.some(doc => this.docs.has(doc.key))) throw Error('index')
        await this.save(this.room, [docs], [])
        for (const doc of docs) this.docs.set(doc.key, doc)
        this.link(docs)
    }

    async remove(keys: string[]) {
        const removed = new Set(keys)
        const changed = new Set<IndexedDoc[]>()
        const deletes: string[] = []
        let passages = 0
        for (const key of removed) {
            const doc = this.docs.get(key)
            if (!doc) continue
            passages += doc.parts.length
            const group = this.groups.get(key)
            if (group) changed.add(group)
            else deletes.push(key)
        }
        const writes: IndexedDoc[][] = []
        for (const group of changed) {
            deletes.push(group[0].key)
            const kept = group.filter(doc => !removed.has(doc.key))
            if (kept.length) writes.push(kept)
        }
        if (!deletes.length) return 0
        await this.save(this.room, writes, deletes)
        for (const group of changed) for (const doc of group) this.groups.delete(doc.key)
        for (const key of removed) this.docs.delete(key)
        for (const row of writes) this.link(row)
        return passages
    }
}
