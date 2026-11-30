// Evaluated once in the app page (after __risupostTest.golden exists). Defines
// globalThis.__G: thin helpers over the real app modules. It only captures
// sinks (file downloads, the stream-saver file writer, alerts); the code that
// reads, converts and writes cards, modules and presets is the app's own.
(async () => {
    if (globalThis.__G) return true
    const T = globalThis.__risupostTest
    const g = await T.golden()
    const b64ToU8 = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0))
    const u8ToB64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s) }
    const sha = async (u) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', u))].map((x) => x.toString(16).padStart(2, '0')).join('')

    // --- sinks ---
    const downloads = []
    const origClick = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function () {
        if (this.download && this.href.startsWith('blob:')) {
            const name = this.download
            downloads.push(fetch(this.href).then((r) => r.arrayBuffer()).then((b) => ({ name, bytes: new Uint8Array(b) })))
            return
        }
        // 0.8.0: an export the server assembled is downloaded from its URL (session cookie)
        if (this.download && this.href.startsWith(location.origin + '/api/containers/export/')) {
            const name = this.download
            downloads.push(fetch(this.href).then(async (r) => {
                if (!r.ok) throw new Error(`container download HTTP ${r.status}`)
                return { name, bytes: new Uint8Array(await r.arrayBuffer()) }
            }))
            return
        }
        return origClick.call(this)
    }
    // LocalWriter normally streams to a file through stream-saver (a service
    // worker page on another host, blocked here); keep the bytes instead.
    const LW = g.globalApi.LocalWriter.prototype
    LW.init = async function (name = 'Binary', ext = ['bin']) {
        const parts = []; const fileName = name + '.' + ext[0]
        this.writer = { write: async (d) => { parts.push(new Uint8Array(d)) }, close: async () => {
            let n = 0; for (const p of parts) n += p.length
            const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length }
            downloads.push(Promise.resolve({ name: fileName, bytes: out }))
        } }
        return true
    }
    const alerts = []
    g.stores.alertStore.subscribe((v) => { if (v && !['none', 'wait', 'progress', 'wait2'].includes(v.type)) alerts.push({ type: v.type, msg: String(v.msg ?? '').slice(0, 300) }) })
    const takeAlerts = () => { const a = alerts.splice(0); g.alert.alertStore.set({ type: 'none', msg: '' }); return a }
    const takeDownloads = async () => { const d = await Promise.all(downloads.splice(0)); return d }
    const db = () => T.DBState.db

    // RIFF/WEBP chunk walk (same rule as normalize.mjs webpInfo): lossy = has a 'VP8 ' chunk
    function webpInfo(b) {
        const s4 = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])
        if (b.length < 20 || s4(0) !== 'RIFF' || s4(8) !== 'WEBP') return null
        const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
        let o = 12, lossy = false, w = 0, h = 0
        while (o + 8 <= b.length) {
            const cc = s4(o), len = dv.getUint32(o + 4, true), d = o + 8
            if (cc === 'VP8X' && d + 10 <= b.length) { w = 1 + (b[d + 4] | b[d + 5] << 8 | b[d + 6] << 16); h = 1 + (b[d + 7] | b[d + 8] << 8 | b[d + 9] << 16) }
            if (cc === 'VP8 ') { lossy = true; if (!w && d + 10 <= b.length) { w = dv.getUint16(d + 6, true) & 0x3fff; h = dv.getUint16(d + 8, true) & 0x3fff } }
            o = d + len + (len & 1)
        }
        return { lossy, w, h }
    }
    // --- asset resolution: every 'assets/...' string -> content sha-256 + size ---
    const assetRe = /^(assets\/[^\s"]+\.[A-Za-z0-9]+)$/
    async function resolveAssets(value) {
        const found = new Set()
        const walk = (v) => {
            if (typeof v === 'string') { if (assetRe.test(v)) found.add(v); return }
            if (Array.isArray(v)) { v.forEach(walk); return }
            if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k])
        }
        walk(value)
        const map = {}
        for (const p of found) {
            let data = null
            try { data = await g.globalApi.loadAsset(p) } catch (e) { data = null }
            if (data && !(data instanceof Uint8Array)) data = new Uint8Array(data)
            map[p] = data ? { sha256: await sha(data), size: data.length, webp: webpInfo(data) } : { missing: true }
        }
        return map
    }
    const plain = (v) => JSON.parse(JSON.stringify(v ?? null))

    async function importCard(name, b64) {
        takeAlerts(); const before = db().characters.length
        let ret, error
        try { ret = await g.cards.importCharacterProcess({ name, data: b64ToU8(b64) }) } catch (e) { error = String(e?.message ?? e).slice(0, 300) }
        try { g.globalApi.checkCharOrder() } catch { /* */ }
        const after = db().characters.length
        const out = { returned: ret === undefined ? 'undefined' : ret === null ? 'null' : typeof ret, added: after - before, error, alerts: takeAlerts() }
        if (after > before) {
            const ch = await g.cards.hydrateCharacterAssets(db().characters[after - 1])
            out.character = plain(ch)
            out.index = after - 1
        }
        return out
    }
    async function importByName(name, b64) {
        takeAlerts(); const before = db().characters.length; const mods = db().modules.length; const pres = db().botPresets.length
        let ret, error
        try { ret = await g.cards.importFileByName(name, b64ToU8(b64)) } catch (e) { error = String(e?.message ?? e).slice(0, 300) }
        return { returned: ret, error, characters: db().characters.length - before, modules: db().modules.length - mods, presets: db().botPresets.length - pres, alerts: takeAlerts() }
    }
    async function exportCard(index, type, spec) {
        takeAlerts(); await takeDownloads()
        const ch = db().characters[index]
        let bytes = null, fileName = null, error
        try {
            if (type === 'json') {
                await g.cards.exportCharacterCard(ch, 'json', { spec, onProgress: () => {} })
                const d = await takeDownloads(); if (d[0]) { bytes = d[0].bytes; fileName = d[0].name }
            } else {
                const w = new g.globalApi.VirtualWriter()
                await g.cards.exportCharacterCard(ch, type, { spec, writer: w, onProgress: () => {} })
                bytes = w.buf.buffer
            }
        } catch (e) { error = String(e?.message ?? e).slice(0, 300) }
        return { error, fileName, b64: bytes ? u8ToB64(bytes) : null, size: bytes?.length ?? 0, alerts: takeAlerts() }
    }
    async function readModuleFile(b64) {
        takeAlerts(); let m, error
        try { m = await g.modules.readModule(b64ToU8(b64)) } catch (e) { error = String(e?.message ?? e).slice(0, 300) }
        return { error, module: plain(m), alerts: takeAlerts() }
    }
    async function exportModuleFile(module, kind) {
        takeAlerts(); await takeDownloads(); let error
        try {
            if (kind === 'risum') await g.modules.exportModuleLegacy(module, { alertEnd: false })
            else await g.modules.exportModule(module, { alertEnd: false })
        } catch (e) { error = String(e?.message ?? e).slice(0, 300) }
        const d = await takeDownloads()
        return { error, files: d.map((x) => ({ name: x.name, b64: u8ToB64(x.bytes), size: x.bytes.length })), alerts: takeAlerts() }
    }
    async function importModuleFile(name, b64) {
        takeAlerts(); const before = db().modules.length; let error, ret
        try { ret = await g.modules.importModuleFiles([{ name, data: b64ToU8(b64) }]) } catch (e) { error = String(e?.message ?? e).slice(0, 300) }
        const after = db().modules.length
        return { error, returned: plain(ret), added: after - before, module: after > before ? plain(await g.modules.hydrateModuleAssets(db().modules[after - 1])) : null, index: after - 1, alerts: takeAlerts() }
    }
    function convert(kind, value) {
        const c = g.interchange
        if (kind === 'm2c') return plain(c.convertModuleToCharacter(value))
        if (kind === 'c2m') return plain(c.convertCharacterToModule(value))
        if (kind === 'm2c2m') return plain(c.convertCharacterToModule(c.convertModuleToCharacter(value)))
        throw new Error('kind ' + kind)
    }
    async function importPresetFile(name, b64) {
        takeAlerts(); const before = db().botPresets.length; let error
        try { await g.database.importPreset({ name, data: b64ToU8(b64) }) } catch (e) { error = String(e?.message ?? e).slice(0, 300) }
        const after = db().botPresets.length
        return { error, added: after - before, preset: after > before ? plain(db().botPresets[after - 1]) : null, index: after - 1, alerts: takeAlerts() }
    }
    async function exportPresetFile(index, type) {
        takeAlerts(); await takeDownloads(); let error, ret
        // like the preset list's export button: downloadPreset first saves the active preset into its own slot, then exports slot `index`
        try { ret = await g.database.downloadPreset(index, type) } catch (e) { error = String(e?.message ?? e).slice(0, 300) }
        const d = await takeDownloads()
        return { error, files: d.map((x) => ({ name: x.name, b64: u8ToB64(x.bytes), size: x.bytes.length })), alerts: takeAlerts() }
    }
    globalThis.__G = { g, T, db, sha, b64ToU8, u8ToB64, resolveAssets, importCard, importByName, exportCard, readModuleFile, exportModuleFile, importModuleFile, convert, importPresetFile, exportPresetFile, takeAlerts, takeDownloads, plain }
    return true
})()
