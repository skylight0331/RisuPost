import { dimensions, maxPassages, maxPerDocument, type DocRef, type Passage, type SemanticHit } from './documents'

// Store 384 signed bytes per passage. The norm is recomputed on load rather
// than trusting cached scores or distances from a different corpus.
export type Fragment = Passage & { v: Int8Array }
export type IndexedDoc = DocRef & { parts: Fragment[] }
type VectorRow = DocRef & Fragment & { norm: number, center: number }
export type Corpus = { rows: VectorRow[], centroid: Float64Array, norm2: number }

export function compress(input: Float32Array) {
    if (input.length !== dimensions) throw Error('Invalid embedding dimension')
    let top = 0
    for (const n of input) top = Math.max(top, Math.abs(n))
    if (!(top > 0) || !Number.isFinite(top)) throw Error('Invalid embedding')
    const result = new Int8Array(dimensions)
    for (let i = 0; i < dimensions; i++) result[i] = Math.round(input[i] * 127 / top)
    return result
}

function dot(a: ArrayLike<number>, b: ArrayLike<number>) {
    let n = 0
    for (let i = 0; i < dimensions; i++) n += a[i] * b[i]
    return n
}

export function validateDocs(data: unknown) {
    const docs = new Map<string, IndexedDoc>()
    if (!Array.isArray(data) || data.length > maxPassages) return docs
    let count = 0
    for (const doc of data) {
        if (!doc || typeof doc.key !== 'string' || !/^[tn][a-f0-9]{16}$/.test(doc.key) ||
            typeof doc.stamp !== 'string' || !/^[a-f0-9]{16}$/.test(doc.stamp) ||
            !Array.isArray(doc.parts) || !doc.parts.length || doc.parts.length > maxPerDocument ||
            doc.parts.some((p: Fragment) => !p || !(p.v instanceof Int8Array) || p.v.length !== dimensions ||
                !Number.isSafeInteger(p.start) || !Number.isSafeInteger(p.end) ||
                p.start < 0 || p.end <= p.start || p.end - p.start > 400)) continue
        if (count + doc.parts.length > maxPassages) break
        count += doc.parts.length
        docs.set(doc.key, doc)
    }
    return docs
}

/** Center within one chat to discount a recurring setting, character or
 * writing style. Keep raw cosine as an independent guard for small corpora. */
export function prepareCorpus(docs: Iterable<IndexedDoc>): Corpus {
    const rows: VectorRow[] = []
    const centroid = new Float64Array(dimensions)
    for (const doc of docs) for (const { start, end, v } of doc.parts) {
        const norm = Math.sqrt(dot(v, v))
        if (!norm) continue
        for (let j = 0; j < dimensions; j++) centroid[j] += v[j] / norm
        rows.push({ key: doc.key, stamp: doc.stamp, start, end, v, norm, center: 0 })
    }
    if (rows.length) for (let j = 0; j < dimensions; j++) centroid[j] /= rows.length
    for (const r of rows) r.center = dot(centroid, r.v) / r.norm
    return { rows, centroid, norm2: dot(centroid, centroid) }
}

export function nearest(corpus: Corpus, query: Float32Array, limit = 48): SemanticHit[] {
    const { rows, centroid, norm2 } = corpus
    if (!rows.length || query.length !== dimensions || !Number.isSafeInteger(limit) || limit < 1) return []
    const norm = Math.sqrt(dot(query, query))
    if (!norm || !Number.isFinite(norm)) return []
    const q = dot(centroid, query) / norm
    const q2 = 1 - 2 * q + norm2
    if (q2 <= 0 && rows.length >= 6) return []
    const candidates: SemanticHit[] = []
    let sum = 0, squares = 0
    for (const { key, stamp, start, end, v, norm: length, center } of rows) {
        const raw = dot(query, v) / norm / length
        const divisor = Math.sqrt(q2 * Math.max(0, 1 - 2 * center + norm2))
        const contrast = divisor ? (raw - q - center + norm2) / divisor : 0
        sum += contrast
        squares += contrast * contrast
        if (raw < .73 || (raw < .86 && (rows.length < 6 || contrast < .15))) continue
        const score = rows.length < 6 ? raw - .6 : contrast * .8 + (raw - .7) * .5
        if (score <= 0 || (candidates.length === limit && score <= candidates[limit - 1].score)) continue
        const at = candidates.findIndex(c => c.key === key)
        if (at >= 0) {
            if (candidates[at].score >= score) continue
            candidates.splice(at, 1)
        }
        let pos = candidates.length
        while (pos > 0 && candidates[pos-1].score < score) pos--
        candidates.splice(pos, 0, { key, stamp, start, end, score })
        if (candidates.length > limit) candidates.pop()
    }
    const mean = sum / rows.length
    const spread = Math.sqrt(Math.max(0, squares / rows.length - mean * mean))
    // These are guardrails on outliers, not confidence probabilities.
    const floor = rows.length < 32 ? .17 : Math.max(.17, .8 * (mean + 1.9 * spread) + .035)
    return candidates.filter(r => r.score >= floor)
}
