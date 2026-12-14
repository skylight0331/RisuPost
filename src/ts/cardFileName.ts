/** Keep the full extension and a whole UTF-8 code point at the file-system limit. */
export function cardFileName(name: string, ext: 'png' | 'charx' | 'jpeg' | 'json') {
    const suffix = ext === 'json' ? '_export.json' : '.' + ext
    const clean = (name ?? '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim()
    const encoder = new TextEncoder()
    let stem = ''
    let left = 255 - suffix.length
    for (const ch of clean) {
        left -= encoder.encode(ch).length
        if (left < 0) break
        stem += ch
    }
    stem = stem.replace(/[ .]+$/, '')
    if (!stem || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) stem = 'Character'
    return stem + suffix
}
