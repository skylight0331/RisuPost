import { dimensions } from './documents'

// These IDs and the sequence length belong to the pinned multilingual E5
// tokenizer (XLM-R). The tokenizer returns raw IDs without the special tokens.
const maxContent = 510
const bos = 0n, pad = 1n, eos = 2n

// Use actual token counts. A short string can expand to hundreds of
// tokens during normalization. Never pad five small inputs to 512.
export function batchEnd(rows: { tokens: ArrayLike<number> }[], start: number) {
    if (rows[start].tokens.length >= 100) return Math.min(start + 2, rows.length)
    let end = start + 1
    while (end < rows.length && end < start + 6 && rows[end].tokens.length < 100) end++
    return end
}

export function e5Inputs(rows: ArrayLike<number>[]) {
    const lengths = rows.map(row => Math.min(row.length, maxContent) + 2)
    const width = Math.max(...lengths)
    const ids = new BigInt64Array(width * rows.length).fill(pad)
    const mask = new BigInt64Array(ids.length)
    for (let row = 0; row < rows.length; row++) {
        const at = row * width
        const end = at + lengths[row]
        ids[at] = bos
        for (let j = 0; j < lengths[row] - 2; j++) ids[at + 1 + j] = BigInt(rows[row][j])
        ids[end - 1] = eos
        mask.fill(1n, at, end)
    }
    return { ids, mask, lengths, width }
}

/** Pool the attention-masked token vectors, then normalize each passage.
 * No broadcast mask or repeated full [batch, tokens, 384] tensor. */
export function meanPool(hidden: Float32Array, lengths: number[], width: number) {
    if (hidden.length !== lengths.length * width * dimensions) throw Error('model')
    const output = new Float32Array(lengths.length * dimensions)
    const totals = new Float64Array(dimensions)
    for (let row = 0; row < lengths.length; row++) {
        const n = lengths[row]
        if (n < 2 || n > width) throw Error('model')
        totals.fill(0)
        let offset = row * width * dimensions
        for (let token = 0; token < n; token++) {
            for (let d = 0; d < dimensions; d++) totals[d] += hidden[offset++]
        }
        let norm = 0
        const base = row * dimensions
        for (let d = 0; d < dimensions; d++) {
            const value = output[base + d] = Math.fround(totals[d] / n)
            norm += value * value
        }
        if (!Number.isFinite(norm) || !norm) throw Error('model')
        const length = Math.sqrt(norm)
        for (let d = 0; d < dimensions; d++) output[base + d] /= length
    }
    return output
}
