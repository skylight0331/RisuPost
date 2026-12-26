// Host-side cancellation. A plugin can throw the same text and its error must
// still be reported. Keep this separate from factory.ts for script-only users.
export class SandboxTerminatedError extends Error {
    constructor() {
        super('Sandbox terminated')
        this.name = 'SandboxTerminatedError'
    }
}

// Each iframe owns its cleanups, including while an old and a new instance
// have the same plugin name. Late registration must never survive its owner.
export class SandboxLifetime {
    private callbacks: Array<() => unknown> | null = []

    get closed() { return this.callbacks === null }

    add(callback: () => unknown) {
        if (this.callbacks) this.callbacks.push(callback)
        else callback()
    }

    close() {
        const callbacks = this.callbacks ?? []
        this.callbacks = null
        return callbacks
    }
}
