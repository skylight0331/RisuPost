// Asset name references inside card text, scripts and chat messages.
//
// Pure: no app state. The grammar follows what the renderer actually resolves
// (parser.svelte.ts `assetRegex`, process/index.svelte.ts `asset_prompt`,
// ChatBody.svelte `checkImg` for `<img src="name">`):
//
//   {{raw|path|img|image|video|audio|bgm|bg|asset|video-img::NAME}}
//       keyword lowercase only (the renderer's regex has no `i` flag), NAME is
//       everything up to the first `}}` and is compared case-insensitively,
//       untrimmed. `emotion` (emotion images) and `source` (char/user icon)
//       are not additional assets and are never touched.
//   {{asset_prompt::NAME}} / {{assetprompt::NAME}}
//       keyword case-insensitive (the renderer uses the `i` flag).
//   <img ... src="NAME"> / src='NAME' / src=NAME
//       the "new image handling" path: NAME compared case-insensitively. A
//       value `NAME.ext` whose stem is NAME also counts when no asset is named
//       `NAME.ext` exactly (the renderer falls back to the stem prefix there).
//
// Only exact (case-insensitive) matches are rewritten. Names that are built at
// render time ({{image::smile_{{getvar::n}}}}) and near-miss names the
// renderer resolves by edit distance cannot be followed.

export const ASSET_REF_KEYWORDS = ['raw', 'path', 'img', 'image', 'video', 'audio', 'bgm', 'bg', 'asset', 'video-img'] as const

// The renderer's own alternation order matters for `video-img` vs `video`:
// `{{video-img::x}}` must not be read as keyword `video` (it cannot be, since
// `::` has to follow the keyword, but keep the longer one first anyway).
const CBS_RE = /\{\{(video-img|raw|path|img|image|video|audio|bgm|bg|asset)::(.+?)\}\}/gs
const PROMPT_RE = /\{\{(asset_?prompt)::(.+?)\}\}/gisu
// An <img ...> start tag; attributes are scanned separately so `data-src`
// or `srcset` never count as `src`.
const IMG_TAG_RE = /<img\b[^>]*>/gi
const SRC_ATTR_RE = /(\s)(src)(\s*=\s*)("([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi

export interface RefContext {
    /** Every asset name of the owner, lowercased (for the `<img src>` stem rule). */
    allNames?: ReadonlySet<string>
}

function lower(s: string) {
    return s.toLocaleLowerCase()
}

/** The asset name an <img src> value points at, or null when it is not a name. */
function imgSrcTarget(value: string, wanted: ReadonlyMap<string, unknown> | ReadonlySet<string>, ctx: RefContext): { key: string; suffix: string } | null {
    const v = lower(value)
    // checkImg skips these: URLs, data, absolute paths and over-long values.
    if (v.length > 200 || v.includes(':') || v.startsWith('/')) return null
    if (wanted.has(v)) return { key: v, suffix: '' }
    const dot = value.lastIndexOf('.')
    if (dot <= 0) return null
    // An asset named exactly `stem.ext` wins over the stem.
    if (ctx.allNames?.has(v)) return null
    const stem = lower(value.slice(0, dot))
    if (wanted.has(stem)) return { key: stem, suffix: value.slice(dot) }
    return null
}

function rewriteImgTags(text: string, map: ReadonlyMap<string, string>, ctx: RefContext, onHit: (key: string) => void): string {
    return text.replace(IMG_TAG_RE, (tag) => tag.replace(SRC_ATTR_RE, (full, sp, attr, eq, quoted, dq, sq, bare) => {
        const value = dq ?? sq ?? bare ?? ''
        const target = imgSrcTarget(value, map, ctx)
        if (!target) return full
        onHit(target.key)
        const next = map.get(target.key)! + target.suffix
        const q = dq !== undefined ? '"' : sq !== undefined ? "'" : ''
        // A bare value that now needs quotes (a space in the new name) gets them.
        const needQuote = !q && /[\s"'=<>`]/.test(next)
        const qq = q || (needQuote ? '"' : '')
        return `${sp}${attr}${eq}${qq}${next}${qq}`
    }))
}

export interface ReplaceResult {
    text: string
    /** Number of references rewritten. */
    count: number
}

/**
 * Rewrites references to the old names in `map` (keys lowercased old names,
 * values the new names as they should be written). All renames are applied in
 * one pass, so swaps (a→b, b→a) work.
 */
export function replaceAssetRefs(text: string, map: ReadonlyMap<string, string>, ctx: RefContext = {}): ReplaceResult {
    if (!text || map.size === 0) return { text, count: 0 }
    let count = 0
    const hit = () => { count++ }
    let out = text
    if (out.includes('{{')) {
        out = out.replace(CBS_RE, (full, kw: string, name: string) => {
            const next = map.get(lower(name))
            if (next === undefined) return full
            hit()
            return `{{${kw}::${next}}}`
        })
        out = out.replace(PROMPT_RE, (full, kw: string, name: string) => {
            const next = map.get(lower(name))
            if (next === undefined) return full
            hit()
            return `{{${kw}::${next}}}`
        })
    }
    if (/<img\b/i.test(out)) out = rewriteImgTags(out, map, ctx, hit)
    return { text: out, count }
}

/**
 * Counts references per name (lowercased) in `names`. Returns only names that
 * occur.
 */
export function countAssetRefs(text: string, names: ReadonlySet<string>, ctx: RefContext = {}, into: Map<string, number> = new Map()): Map<string, number> {
    if (!text || names.size === 0) return into
    const add = (key: string) => into.set(key, (into.get(key) ?? 0) + 1)
    if (text.includes('{{')) {
        for (const m of text.matchAll(CBS_RE)) {
            const key = lower(m[2])
            if (names.has(key)) add(key)
        }
        for (const m of text.matchAll(PROMPT_RE)) {
            const key = lower(m[2])
            if (names.has(key)) add(key)
        }
    }
    if (/<img\b/i.test(text)) {
        for (const tag of text.matchAll(IMG_TAG_RE)) {
            for (const a of tag[0].matchAll(SRC_ATTR_RE)) {
                const value = a[5] ?? a[6] ?? a[7] ?? ''
                const target = imgSrcTarget(value, names, ctx)
                if (target) add(target.key)
            }
        }
    }
    return into
}

/** True when `text` references any name in `names`. */
export function hasAssetRefs(text: string, names: ReadonlySet<string>, ctx: RefContext = {}): boolean {
    return countAssetRefs(text, names, ctx).size > 0
}
