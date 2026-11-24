// Plugin download: the installed script as-is (header metadata included) in a
// .js file that the plugin import accepts. Argument values and plugin storage
// are not part of the script, so they are not exported.

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i

/** A file name safe on Windows, Android and browsers, from the plugin name. */
export function pluginExportFileName(pluginName: string): string {
    let base = (pluginName ?? '')
        .replace(/[<>:"/\\|?*\x00-\x1F\x7F]/g, '_')
        .trim()
        .replace(/[. ]+$/, '')
        .replace(/^\.+/, '')
    // Keep it short; slice by code point so no surrogate pair is cut in half.
    base = Array.from(base).slice(0, 100).join('').trim()
    if (!base) base = 'plugin'
    if (WINDOWS_RESERVED.test(base)) base = `_${base}`
    return `${base}.js`
}
