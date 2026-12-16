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

type ModelFile = typeof files[number]
type Progress = (bytes: number) => void

async function download([name, size, expected]: ModelFile, progress: Progress) {
    const response = await fetch(modelUrl(name), { credentials: 'omit', referrerPolicy: 'no-referrer' })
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
            progress(offset)
            next = offset + 512_000
        }
    }
    if (offset !== size || !await verify(data, expected)) throw Error('integrity')
    await writeModelFile(expected, data)
    return data
}

async function verified([, size, hash]: ModelFile) {
    const bytes = await readModelFile(hash, size)
    if (!await verify(bytes, hash)) {
        await invalidateFile(hash)
        throw Error('integrity')
    }
    return bytes
}

/** Only an explicit install gets a progress callback and permission to
 * fetch missing files. Otherwise every byte must come from local storage.
 * On WebKit the tokenizer needs to initialize before allocating the 118 MB
 * weights. Hand the verified bytes directly to the consumer on first use. */
export async function loadModel<T>(openTokenizer: (data: ArrayBuffer, settings: ArrayBuffer) => T | Promise<T>, install?: Progress) {
    const [config, settings, tokenizerFile, weightsFile] = files
    let saved = 0
    async function load(file: ModelFile) {
        const bytes = install && await fileSize(file[2]) !== file[1]
            ? await download(file, offset => install(saved + offset)) : await verified(file)
        saved += file[1]
        install?.(saved)
        return bytes
    }
    await load(config)
    const options = await load(settings)
    const tokenizer = await openTokenizer((await load(tokenizerFile)).buffer, options.buffer)
    const weights = await load(weightsFile)
    return { tokenizer, weights }
}

/** A live worker already has the model. Reuse it across rooms without
 * reading 135 MB again, repairing evicted files only on an explicit install. */
export async function ensureInstalled(progress: Progress) {
    let saved = 0
    for (const file of files) {
        if (await fileSize(file[2]) !== file[1]) await download(file, offset => progress(saved + offset))
        saved += file[1]
        progress(saved)
    }
}
