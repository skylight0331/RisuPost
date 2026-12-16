// Imported only by the dedicated worker. Use the existing JS tokenizer
// so only the inference engine needs a WebAssembly heap on mobile devices.
import { XLMRobertaTokenizer } from '@huggingface/transformers'
import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import script from 'ort-dist/ort-wasm-simd-threaded.mjs?url'
import binary from 'ort-dist/ort-wasm-simd-threaded.wasm?url'
import { e5Inputs, meanPool } from './e5Inputs'
import { dimensions } from './documents'
import { loadModel } from './modelFiles'
import { openInWorker } from './wasmMemory'

export async function openE5(install?: (bytes: number) => void) {
    env.wasm.numThreads = 1
    env.wasm.proxy = false
    env.wasm.wasmPaths = {
        mjs: new URL(script, import.meta.url).href,
        wasm: new URL(binary, import.meta.url).href,
    }
    // Direct construction uses the pinned, verified local JSON files. It
    // never consults the global Transformers.js cache or a model endpoint.
    const parse = (data: ArrayBuffer) => JSON.parse(new TextDecoder().decode(data))
    return openInWorker(WebAssembly, async () => {
        const { tokenizer, weights } = await loadModel((data, settings) =>
            new XLMRobertaTokenizer(parse(data), parse(settings)), install)
        const session = await InferenceSession.create(weights, { executionProviders: ['wasm'] })
        return encoder(tokenizer, session)
    })
}

// Retain only the tokenizer and session, never the downloaded buffers.
function encoder(tokenizer: XLMRobertaTokenizer, session: InferenceSession) {
    const tokenize = (text: string) => tokenizer.encode(text, { add_special_tokens: false })
    const run = async (tokens: ArrayLike<number>[]) => {
        const { ids, mask, lengths, width } = e5Inputs(tokens)
        const tensor = (data: BigInt64Array) => new Tensor('int64', data, [tokens.length, width])
        const feeds = {
            input_ids: tensor(ids), attention_mask: tensor(mask),
            token_type_ids: tensor(new BigInt64Array(ids.length)),
        }
        const outputs = await session.run(feeds)
        try {
            const hidden = outputs.last_hidden_state
            if (!(hidden?.data instanceof Float32Array) || hidden.dims.length !== 3 ||
                hidden.dims[0] !== tokens.length || hidden.dims[1] !== width ||
                hidden.dims[2] !== dimensions) throw Error('model')
            return meanPool(hidden.data, lengths, width)
        } finally {
            for (const value of Object.values(outputs)) value.dispose()
        }
    }
    return { tokenize, run }
}
