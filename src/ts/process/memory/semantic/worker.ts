import { openE5 } from './e5'
import { batchEnd } from './e5Inputs'
import { dimensions, maxPassages, splitPassages, type SemanticInput } from './documents'
import { ensureInstalled } from './modelFiles'
import type { Job, Reply, WorkerResult } from './protocol'
import { readIndex, updateIndex } from './storage'
import { VectorRows } from './vectorRows'
import { compress, nearest, prepareCorpus, type IndexedDoc, type Corpus } from './vectors'

let engine: Awaited<ReturnType<typeof openE5>> | undefined
let index: VectorRows | undefined
let corpus: Corpus | undefined
let passages = 0

const report = (message: WorkerResult) => self.postMessage(message)

// One inference at a time. Yield between small batches so a chat query
// can use the last committed snapshot while a long build is running.
let queue = Promise.resolve()
function encode(tokens: ArrayLike<number>[]) {
    const output = queue.then(() => engine!.run(tokens))
    queue = output.then(() => {}, () => {})
    return output
}

async function add(inputs: SemanticInput[]) {
    const changes: IndexedDoc[] = []
    const pending: { doc: IndexedDoc, start: number, end: number, tokens: ArrayLike<number> }[] = []
    let roomLeft = maxPassages - passages
    for (const input of inputs) {
        const parts = splitPassages(input.text)
        if (!parts.length || parts.length > roomLeft || index.docs.has(input.key)) continue
        roomLeft -= parts.length
        const doc = { key: input.key, stamp: input.stamp, parts: [] }
        changes.push(doc)
        for (const { start, end } of parts) {
            const tokens = engine.tokenize('passage: ' + input.text.slice(start, end))
            pending.push({ doc, start, end, tokens })
        }
    }
    if (!changes.length) return
    // Group similar lengths to avoid padding a batch of short turns to
    // the length of a single long one. Inputs never leave this worker.
    pending.sort((a,b) => a.tokens.length - b.tokens.length)
    for (let i = 0; i < pending.length;) {
        const block = pending.slice(i, batchEnd(pending, i))
        const vectors = await encode(block.map(row => row.tokens))
        for (let j = 0; j < block.length; j++) {
            const { doc, start, end } = block[j]
            const v = compress(vectors.subarray(j * dimensions, (j + 1) * dimensions))
            doc.parts.push({ start, end, v })
        }
        i += block.length
        if (i < pending.length) await new Promise(r => setTimeout(r, 0))
    }
    await index.add(changes)
    passages += pending.length
    corpus = undefined
}

const stats = () => ({ count: index.docs.size, passages })
async function dispatch(job: Job, seq: number): Promise<Reply> {
    if (job.type === 'open') {
        // The client only rebinds a fully idle worker. Drop the old
        // corpus before taking any input for the next room.
        index = undefined
        passages = 0
        corpus = undefined
        const install = job.install ? (progress: number) => report({ seq, progress }) : undefined
        if (!engine) engine = await openE5(install)
        else if (install) await ensureInstalled(install)
        index = new VectorRows(job.room, await readIndex(job.room), updateIndex)
        const docs = index.docs
        for (const doc of docs.values()) passages += doc.parts.length
        return { ...stats(), entries: [...docs].map(([k, v]) => [k, v.stamp, v.parts.length]) }
    }
    if (!engine || !index) throw Error('missing')
    const docs = index.docs
    if (job.type === 'query') {
        if (!docs.size) return { ...stats(), hits: [] }
        const vector = await encode([engine.tokenize('query: ' + job.text)])
        corpus ??= prepareCorpus(docs.values())
        return { ...stats(), hits: nearest(corpus, vector) }
    }
    if (job.type === 'add') await add(job.batch)
    if (job.type === 'drop') {
        passages -= await index.remove(job.keys)
        corpus = undefined
    }
    return stats()
}

// A failed WASM initialization may reject a separate internal promise,
// leaving session creation unresolved. Tell the owner to stop this worker.
let opening: number | undefined
self.addEventListener('unhandledrejection', event => {
    if (opening === undefined) return
    event.preventDefault()
    report({ seq: opening, error: 'engine' })
})

self.onmessage = async (event: MessageEvent<{ seq: number, job: Job }>) => {
    const { seq, job } = event.data
    if (job.type === 'open') opening = seq
    try {
        report({ seq, reply: await dispatch(job, seq) })
    } catch (e) {
        const code = e instanceof DOMException && e.name === 'QuotaExceededError' ? 'quota' :
            e instanceof Error && ['integrity', 'download', 'missing'].includes(e.message) ? e.message : 'engine'
        report({ seq, error: code })
    } finally {
        if (opening === seq) opening = undefined
    }
}
