/** LRU bounded by both entry count and estimated payload bytes. */
export class WeightedCache<T> {
    private entries = new Map<string, { value: T, size: number }>()
    private bytes = 0

    constructor(private limit: number, private capacity: number, private measure: (value: T) => number) {}

    get(key: string) {
        const entry = this.entries.get(key)
        if (!entry) return undefined
        this.entries.delete(key)
        this.entries.set(key, entry)
        return entry.value
    }

    delete(key: string) {
        const entry = this.entries.get(key)
        if (entry) {
            this.bytes -= entry.size
            this.entries.delete(key)
        }
    }

    set(key: string, value: T) {
        const size = key.length * 2 + this.measure(value)
        this.delete(key)
        if (size > this.limit || this.capacity <= 0) return
        while (this.entries.size >= this.capacity || this.bytes + size > this.limit) {
            this.delete(this.entries.keys().next().value!)
        }
        this.entries.set(key, { value, size })
        this.bytes += size
    }

    clear() {
        this.entries.clear()
        this.bytes = 0
    }

    *[Symbol.iterator](): IterableIterator<[string, T]> {
        for (const [key, entry] of this.entries) yield [key, entry.value]
    }
}
