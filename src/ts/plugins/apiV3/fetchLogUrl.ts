/**
 * Strips query parameters, hash fragments, and credentials from a logged URL
 * before exposing it to V3 plugins via `getFetchLogs()`.
 *
 * Custom provider plugins record synthetic URLs like `plugin://[PM] Google: ...`
 * (containing brackets, spaces, or colons) which throw in `new URL()` — notably
 * in WebKit/Safari — and non-special schemes that do parse produce `origin === 'null'`.
 * Falling back to stripping `?` and `#` keeps all fetch logs readable without
 * leaking query-string secrets (e.g. `?key=...`).
 */
export function sanitizeFetchLogUrl(rawUrl: unknown): string {
    if (typeof rawUrl !== 'string' || !rawUrl) {
        return '';
    }
    try {
        const parsed = new URL(rawUrl);
        if (parsed.origin && parsed.origin !== 'null') {
            return parsed.origin + parsed.pathname;
        }
    } catch {
        // Non-standard or custom-scheme URLs cannot always be parsed by `new URL()`.
    }
    return rawUrl.split(/[?#]/, 1)[0];
}
