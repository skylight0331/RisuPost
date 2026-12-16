// ORT's threaded build requests a 4 GiB maximum even with one inference
// thread. Some WebKit hosts charge that reservation against the OS commit
// limit. Bound the import for this fixed q8 E5 pipeline only. This is a
// limit on the shared linear memory, not an up-front buffer allocation.
export const embeddingPages = 6656 // 416 MiB in 64 KiB pages

export async function openInWorker<T>(runtime: Pick<typeof WebAssembly, 'Memory'>, open: () => Promise<T>) {
    const Memory = runtime.Memory
    // Reserve before decoding the tokenizer and weights. Allocating the
    // shared memory on top of both temporary buffers can kill a WebKit
    // tab during a quick reload. Initial committed WASM size is 16 MiB.
    const arena = new Memory({ initial: 256, maximum: embeddingPages, shared: true })
    let taken = false
    class EmbeddingMemory extends Memory {
        constructor(options: WebAssembly.MemoryDescriptor) {
            if (options.shared && options.initial === 256 && options.maximum === 65_536) {
                if (taken) throw Error('engine')
                taken = true
                return arena
            }
            super(options)
        }
    }
    // This helper is used only in the dedicated embedding worker, during
    // initialization. There is no change to the page or any other model.
    if (!Reflect.set(runtime, 'Memory', EmbeddingMemory)) throw Error('engine')
    try {
        return await open()
    } finally {
        Reflect.set(runtime, 'Memory', Memory)
    }
}
