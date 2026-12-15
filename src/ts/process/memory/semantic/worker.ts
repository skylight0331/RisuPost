import type { FeatureExtractionPipeline } from '@huggingface/transformers'
import { dimensions, maxPassages, splitPassages, type SemanticInput } from './documents'
import { installModel, localModelCache, modelId } from './modelFiles'
import type { Job, Reply, WorkerResult } from './protocol'
import { readIndex, updateIndex } from './storage'
import { compress, nearest, prepareCorpus, validateDocs, type IndexedDoc, type Corpus } from './vectors'

let engine: FeatureExtractionPipeline | undefined
let room = ''
let docs = new Map<string, IndexedDoc>()
let corpus: Corpus | undefined
let passages = 0

const report = (message: WorkerResult) => self.postMessage(message)

async function init() {
    const cache = await localModelCache()
    const { env, pipeline } = await import('@huggingface/transformers')
    // This worker has a private Transformers.js environment. In particular,
    // don't change the VITS or Hypa embedding backend used by the app.
    env.allowLocalModels = true
    env.allowRemoteModels = false
    env.useBrowserCache = env.useFSCache = false
    env.useCustomCache = true
    env.customCache = cache
    env.localModelPath = '/postmemory-local/'
    const wasm = env.backends.onnx.wasm
    wasm.numThreads = 1
    wasm.proxy = false
    wasm.wasmPaths = undefined // use the bundled ORT binary, never the CDN
    engine = await pipeline<'feature-extraction'>('feature-extraction', modelId, {
        device: 'wasm', dtype: 'q8', local_files_only: true,
    })
}

// One inference at a time. Yield between small batches so a chat query
// can use the last committed snapshot while a long build is running.
let queue = Promise.resolve()
function encode(texts: string[]) {
    const output = queue.then(async () => {
        const result = await engine!(texts, { pooling: 'mean', normalize: true })
        if (!(result.data instanceof Float32Array) || result.data.length !== dimensions * texts.length) throw Error('model')
        return result.data
    })
    queue = output.then(() => {}, () => {})
    return output
}

async function add(inputs: SemanticInput[]) {
    const changes: IndexedDoc[] = []
    const pending: { doc: IndexedDoc, start: number, end: number, text: string }[] = []
    let roomLeft = maxPassages - passages
    for (const input of inputs) {
        const parts = splitPassages(input.text)
        if (!parts.length || parts.length > roomLeft || docs.has(input.key)) continue
        roomLeft -= parts.length
        const doc = { key: input.key, stamp: input.stamp, parts: [] }
        changes.push(doc)
        for (const { start, end } of parts) pending.push({ doc, start, end, text: input.text.slice(start, end) })
    }
    if (!changes.length) return
    // Group similar lengths to avoid padding a batch of short turns to
    // the length of a single long one. Inputs never leave this worker.
    pending.sort((a,b) => a.text.length - b.text.length)
    for (let i = 0; i < pending.length;) {
        const block = pending.slice(i, i + (pending[i].text.length < 100 ? 6 : 2))
        const vectors = await encode(block.map(row => 'passage: ' + row.text))
        for (let j = 0; j < block.length; j++) {
            const { doc, start, end } = block[j]
            const v = compress(vectors.subarray(j * dimensions, (j + 1) * dimensions))
            doc.parts.push({ start, end, v })
        }
        i += block.length
        if (i < pending.length) await new Promise(r => setTimeout(r, 0))
    }
    await updateIndex(room, changes)
    for (const doc of changes) docs.set(doc.key, doc)
    passages += pending.length
    corpus = undefined
}

const stats = () => ({ count: docs.size, passages })
async function dispatch(job: Job, seq: number): Promise<Reply> {
    if (job.type === 'open') {
        // The client only rebinds a fully idle worker. Drop the old
        // corpus before taking any input for the next room.
        docs.clear()
        passages = 0
        corpus = undefined
        room = job.room
        if (job.install) await installModel(progress => report({ seq, progress }))
        if (!engine) await init()
        docs = validateDocs(await readIndex(room))
        for (const doc of docs.values()) passages += doc.parts.length
        return { ...stats(), entries: [...docs].map(([k, v]) => [k, v.stamp, v.parts.length]) }
    }
    if (!engine || !room) throw Error('missing')
    if (job.type === 'query') {
        if (!docs.size) return { ...stats(), hits: [] }
        const vector = await encode(['query: ' + job.text])
        corpus ??= prepareCorpus(docs.values())
        return { ...stats(), hits: nearest(corpus, vector) }
    }
    if (job.type === 'add') await add(job.batch)
    if (job.type === 'drop') {
        await updateIndex(room, [], job.keys)
        for (const key of job.keys) {
            const doc = docs.get(key)
            if (!doc) continue
            docs.delete(key)
            passages -= doc.parts.length
        }
        corpus = undefined
    }
    return stats()
}

self.onmessage = async (event: MessageEvent<{ seq: number, job: Job }>) => {
    const { seq, job } = event.data
    try {
        report({ seq, reply: await dispatch(job, seq) })
    } catch (e) {
        const code = e instanceof DOMException && e.name === 'QuotaExceededError' ? 'quota' :
            e instanceof Error && ['integrity', 'download', 'missing'].includes(e.message) ? e.message : 'engine'
        report({ seq, error: code })
    }
}
