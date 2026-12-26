import { standaloneWeb } from './web/standalone'

export interface StackTraceTranslationResult {
    stackTrace: string
    didTranslate: boolean
}

interface LineIndex {
    files: string[]
    lines: Record<string, number[]>
}

interface Resolver {
    resolve(line: number, column: number): string | null
    destroy?(): void
}

// Generated columns in the index and in source maps are zero-based. Browser
// stacks use one-based columns. Only the app's own source lines are indexed.
export function lookupAppLine(index: LineIndex, line: number, column: number): string | null {
    const row = index?.lines?.[line]
    if (!Array.isArray(row) || !row.length || row.length % 3 || column < 1 || line < 1) return null
    let lo = 0, hi = row.length / 3
    while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (row[mid * 3] < column) lo = mid + 1
        else hi = mid
    }
    if (!lo) return null
    const offset = (lo - 1) * 3
    const file = index.files?.[row[offset + 1]]
    const original = row[offset + 2]
    if (!file || !file.startsWith('src/') || !Number.isSafeInteger(original) || original < 1) return null
    return file + ':' + original
}

function localFrame(line: string) {
    const match = line.match(/(https?:\/\/[^\s)]+\.js):(\d+):(\d+)/)
    if (!match) return null
    try {
        const url = new URL(match[1])
        if (url.origin !== location.origin || url.username || url.password || url.hash || url.search ||
            !/\/assets\/[\w.-]+\.js$/.test(url.pathname)) return null
        return { url: url.href, line: Number(match[2]), column: Number(match[3]) }
    } catch { return null }
}

async function loadResolver(url: string): Promise<Resolver | null> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 3_000)
    try {
        const res = await fetch(url + (import.meta.env.PROD ? '.frames.json' : '.map'), {
            method: 'GET', signal: controller.signal, mode: 'same-origin', redirect: 'error',
        })
        if (!res.ok) return null
        const data = await res.json()
        if (import.meta.env.PROD) {
            return { resolve: (line, column) => lookupAppLine(data, line, column) }
        }
        // Dev builds have the full maps. Keep the optional decoder local too.
        const { SourceMapConsumer } = await import('source-map')
        const { default: wasm } = await import('source-map/lib/mappings.wasm?url')
        // @ts-expect-error initialize is a static method but typed as instance method
        SourceMapConsumer.initialize({ 'lib/mappings.wasm': wasm })
        const consumer = await new SourceMapConsumer(data)
        return {
            resolve(line, column) {
                const p = consumer.originalPositionFor({ line, column: Math.max(0, column - 1) })
                if (!p.source) return null
                const where = p.source + ':' + p.line + ':' + p.column
                return p.name ? p.name + ' (' + where + ')' : where
            },
            destroy: () => consumer.destroy(),
        }
    } catch { return null }
    finally { clearTimeout(timeout) }
}

export async function translateStackTrace(stackTrace: string): Promise<StackTraceTranslationResult> {
    if (!stackTrace || standaloneWeb) return { stackTrace: stackTrace || '', didTranslate: false }
    const lines = stackTrace.split('\n')
    const frames = lines.map(localFrame)
    const urls = new Set<string>()
    for (const frame of frames) {
        if (frame) urls.add(frame.url)
        if (urls.size >= 12) break
    }
    let didTranslate = false
    // Translate all occurrences together and release the index immediately.
    await Promise.all([...urls].map(async url => {
        const resolver = await loadResolver(url)
        if (!resolver) return
        try {
            frames.forEach((frame, i) => {
                if (frame?.url !== url) return
                const where = resolver.resolve(frame.line, frame.column)
                if (!where) return
                lines[i] = '    at ' + where
                didTranslate = true
            })
        } catch { /* retain any already resolved frames */ }
        finally { resolver.destroy?.() }
    }))
    return { stackTrace: lines.join('\n'), didTranslate }
}
