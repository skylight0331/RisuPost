import { sanitizeScopedHtml } from '../parser/parser.svelte'

export function sanitizeStatsHtml(raw: string) {
    try {
        return raw.trim() ? sanitizeScopedHtml(raw) : ''
    } catch {
        return ''
    }
}
