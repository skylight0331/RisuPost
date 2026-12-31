import { appApi, appShellKind } from '../native/shell'
import type { Archive } from './files'

export const desktopTransfer = () => ['linux', 'windows', 'macos'].includes(appShellKind())
export interface Location {
    token: string
    label: string
    path: string
    modified: number
}
type Range = [number, number, number]
async function call(
    op: string,
    token?: string,
    range?: { index: number; offset: number; count: number } | { ranges: Range[] }
) {
    const { ok, data } = await appApi('/api/app/transfer', { op, token, ...range })
    if (!ok) throw new Error(data.error || 'access')
    return data
}
export function discover(pick = false): Promise<{ locations?: Location[]; denied?: boolean; cancelled?: boolean }> {
    return call(pick ? 'pick' : 'discover')
}
// A window of parallel small file reads shares a single authenticated IPC
// request. The shell owns the paths and still checks every opened handle.
function groupedReader(token: string, supported: boolean) {
    type Job = { range: Range; resolve: (data: Uint8Array) => void; reject: (reason: unknown) => void }
    let waiting: Job[] = []
    async function flush() {
        const queue = waiting
        waiting = []
        for (let i = 0; i < queue.length;) {
            let size = 0,
                end = i
            do {
                size += queue[end++].range[2]
            } while (end < queue.length && end - i < 64 && size + queue[end].range[2] <= 4 * 1024 ** 2)
            const group = queue.slice(i, end)
            i = end
            try {
                const [index, offset, count] = group[0].range
                const data =
                    group.length === 1
                        ? await call('read', token, { index, offset, count })
                        : await call('readMany', token, { ranges: group.map((job) => job.range) })
                if (!(data instanceof Uint8Array) || data.byteLength !== size) throw new Error('changed')
                let at = 0
                for (const job of group) {
                    job.resolve(data.subarray(at, at + job.range[2]))
                    at += job.range[2]
                }
            } catch (error) {
                for (const job of group) job.reject(error)
            }
        }
    }
    return (index: number, offset: number, count: number) => {
        if (!supported) return call('read', token, { index, offset, count })
        return new Promise<Uint8Array>((resolve, reject) => {
            if (!waiting.length) queueMicrotask(flush)
            waiting.push({ range: [index, offset, count], resolve, reject })
        })
    }
}

export async function openLocation(loc: Location): Promise<Archive> {
    const { token } = loc
    const { entries, readMany }: { entries: [string, number, number][]; readMany?: boolean } = await call('list', token)
    const read = groupedReader(token, !!readMany)
    return {
        name: loc.path,
        files: new Map(
            entries.map(([key, size, modified], index) => [
                key,
                {
                    size,
                    modified,
                    read: (offset, count) => read(index, offset, count)
                }
            ])
        ),
        verify: () => call('verify', token),
        close: () => call('forget', token)
    }
}
