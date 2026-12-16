import { describe, expect, it } from 'vitest'
import { embeddingPages, openInWorker } from './wasmMemory'

function fixture() {
    const seen: WebAssembly.MemoryDescriptor[] = []
    class TestMemory {
        constructor(d: WebAssembly.MemoryDescriptor) { seen.push(d) }
    }
    const Memory = TestMemory as unknown as typeof WebAssembly.Memory
    return { seen, Memory, runtime: { Memory } }
}

describe('embedding worker memory', () => {
    it('limits ORT shared memory only while initializing the model', async () => {
        const { runtime, Memory, seen } = fixture()
        const descriptor = { initial: 256, maximum: 65_536, shared: true }
        const embedding = await openInWorker(runtime, async () => {
            expect(seen).toEqual([{ initial: 256, maximum: embeddingPages, shared: true }])
            await Promise.resolve()
            new runtime.Memory({ initial: 256, maximum: 512, shared: true })
            new runtime.Memory({ initial: 1, maximum: 65_536, shared: true })
            new runtime.Memory({ initial: 256, maximum: 65_536 })
            const reserved = new runtime.Memory(descriptor)
            expect(() => new runtime.Memory(descriptor)).toThrow('engine')
            return reserved
        })
        expect(embedding).toBeInstanceOf(Memory)
        expect(seen).toEqual([
            { initial: 256, maximum: embeddingPages, shared: true },
            { initial: 256, maximum: 512, shared: true },
            { initial: 1, maximum: 65_536, shared: true },
            { initial: 256, maximum: 65_536 },
        ])
        expect(descriptor.maximum).toBe(65_536)
        expect(embeddingPages * 65536).toBe(416 * 1024 * 1024)
        expect(runtime.Memory).toBe(Memory)
    })

    it('restores the runtime on a failed initialization and fails safely if read-only', async () => {
        const { runtime, Memory } = fixture()
        await expect(openInWorker(runtime, async () => { throw Error('failure') })).rejects.toThrow('failure')
        expect(runtime.Memory).toBe(Memory)
        Object.freeze(runtime)
        await expect(openInWorker(runtime, async () => true)).rejects.toThrow('engine')
    })
})
