import type { Message } from '../../storage/databaseTypes'

/** Coordinates of the original conversation for a single send, before
 * scripts and omission of disabled turns. Strings are immutable references.
 * They can disqualify a stale result but never supply text for a prompt. */
export type HistoryOrigins = {
    offsets: number[]
    data: string[]
    roles: Message['role'][]
    ignored: Set<string>
}

export function historyOrigins(): HistoryOrigins {
    return { offsets: [], data: [], roles: [], ignored: new Set() }
}

export function originCurrent(origins: HistoryOrigins, messages: Message[], at: number, id: string) {
    const m = messages?.[origins.offsets[at]]
    return !!m && !m.disabled && !m.isComment && m.chatId === id && m.role === origins.roles[at] &&
        m.data === origins.data[at] && !origins.ignored.has(id)
}
