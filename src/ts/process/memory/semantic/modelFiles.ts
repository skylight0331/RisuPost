import { fileSize, invalidateFile, readModelFile, writeModelFile } from './storage'

// A model download is the only external request in the local semantic
// search path. Lock the revision and verify the exact bytes before caching.
export const modelId = 'Xenova/multilingual-e5-small'
export const revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78'
const files = [
    ['config.json', 658, 'cb99455288675345e1a4f411438d5d0adbba5fbd3a67ea4fb03c015433b996c1'],
    ['tokenizer_config.json', 443, 'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b'],
    ['tokenizer.json', 17082730, '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39'],
    ['onnx/model_quantized.onnx', 118308185, 'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193'],
] as const
export const modelBytes = files.reduce((n,f) => n + f[1], 0)
export const modelUrl = (file: string) => 'https://huggingface.co/' + modelId + '/resolve/' + revision + '/' + file

export function canUseMeaning() {
    return typeof Worker !== 'undefined' && typeof indexedDB !== 'undefined' &&
        !!globalThis.crypto?.subtle && typeof WebAssembly !== 'undefined'
}

async function verify(data: Uint8Array<ArrayBuffer>, expected: string) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
    const hex = Array.from(hash, n => n.toString(16).padStart(2, '0')).join('')
    return hex === expected
}

export async function modelReady() {
    for (const [, size, expected] of files) if (await fileSize(expected) !== size) return false
    return true
}

export async function installModel(progress: (bytes: number) => void) {
    let saved = 0
    for (const [name, size, expected] of files) {
        const url = modelUrl(name)
        if (await fileSize(expected) !== size) {
            const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' })
                .catch(() => { throw Error('download') })
            if (!response.ok || !response.body) throw Error('download')
            const reader = response.body.getReader()
            const data = new Uint8Array(size)
            let offset = 0, next = 0
            while (true) {
                const { done, value } = await reader.read().catch(() => { throw Error('download') })
                if (done) break
                if (offset + value.length > size) { await reader.cancel(); throw Error('integrity') }
                data.set(value, offset)
                offset += value.length
                if (offset >= next) {
                    progress(saved + offset)
                    next = offset + 512_000
                }
            }
            if (offset !== size) throw Error('integrity')
            if (!await verify(data, expected)) throw Error('integrity')
            await writeModelFile(expected, data)
        }
        saved += size
        progress(saved)
    }
}

/** Resolve Transformers.js requests solely from the verified model cache.
 * Never fall back to a remote download on opening a chat or searching. */
export async function localModelCache() {
    if (!await modelReady()) throw Error('missing')
    return {
        match: async (request: string | URL) => {
            const row = files.find(([name]) => String(request).endsWith('/' + modelId + '/' + name))
            if (row) {
                const [name, size, hash] = row
                const data = await readModelFile(hash, size)
                if (!await verify(data, hash)) {
                    await invalidateFile(hash)
                    throw Error('integrity')
                }
                return new Response(data, { headers: {
                    'Content-Length': String(size),
                    'Content-Type': name.endsWith('.json') ? 'application/json' : 'application/octet-stream',
                } })
            }
            return new Response(null, { status: 404 })
        },
        put: async () => {},
    }
}
