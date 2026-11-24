// ZIP export / import of asset files, streamed with the bundled fflate.
//
// Export: files are read one at a time and stored (no recompression: images
// and media are compressed already). Output chunks are folded into a Blob
// every few MB, which browsers may keep on disk, so the whole archive never
// sits in one contiguous buffer. A small `risupost-assets.json` is written
// first; it maps entry file names back to the exact asset names.
//
// Import: the picked File is streamed through fflate's Unzip; only one entry
// is held in memory at a time, and entries over the per-file limit are skipped.

import { Unzip, UnzipInflate, Zip, ZipPassThrough, strFromU8, strToU8 } from 'fflate'
import { nameFromZipEntry, zipEntryName } from './names'
import type { Tuple } from './listOps'

export const ZIP_MANIFEST = 'risupost-assets.json'
/** Per-entry limit on import. */
export const MAX_ENTRY_BYTES = 512 * 1024 * 1024
/** Export size above which the caller should warn first. */
export const EXPORT_WARN_BYTES = 1024 * 1024 * 1024

export const IMPORT_EXTS = ['png', 'webp', 'mp4', 'mp3', 'gif', 'jpeg', 'jpg', 'ttf', 'otf', 'css', 'webm', 'woff', 'woff2', 'svg', 'avif', 'wav', 'ogg', 'm4a']

interface ManifestEntry { file: string; name: string; ext: string }

/** Same mechanism as downloadFile (an <a download> on a blob: URL), for a Blob. */
export function downloadBlob(name: string, blob: Blob) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
}

export interface ExportProgress { done: number; total: number; bytes: number }

/**
 * Builds a ZIP of `items`. `read(path)` returns a file's bytes. Entry names
 * are made unique. Returns the Blob and entries that could not be read.
 */
export async function buildAssetZip(items: readonly Tuple[], read: (path: string) => Promise<Uint8Array | null | undefined>, onProgress?: (p: ExportProgress) => void): Promise<{ blob: Blob; failed: string[] }> {
    let parts: BlobPart[] = []
    let pending: Uint8Array[] = []
    let pendingBytes = 0
    let total = 0
    let error: unknown = null
    let finished = false
    const zip = new Zip((err, chunk, final) => {
        if (err) { error = err; return }
        if (chunk && chunk.length) {
            pending.push(chunk)
            pendingBytes += chunk.length
            total += chunk.length
        }
        if (pendingBytes > 8 * 1024 * 1024 || final) {
            parts = [new Blob([...parts, ...pending] as BlobPart[])]
            pending = []
            pendingBytes = 0
        }
        if (final) finished = true
    })

    const used = new Set<string>()
    const entries: ManifestEntry[] = []
    const fileNames = items.map((t) => {
        const ext = (t[2] || t[1].split('.').pop() || '').toLowerCase()
        let file = zipEntryName(t[0], ext)
        if (used.has(file.toLowerCase())) {
            const dot = file.lastIndexOf('.')
            const stem = dot > 0 ? file.slice(0, dot) : file
            const suffix = dot > 0 ? file.slice(dot) : ''
            let n = 2
            while (used.has(`${stem}_${n}${suffix}`.toLowerCase())) n++
            file = `${stem}_${n}${suffix}`
        }
        used.add(file.toLowerCase())
        entries.push({ file, name: t[0], ext })
        return file
    })

    const manifest = new ZipPassThrough(ZIP_MANIFEST)
    zip.add(manifest)
    manifest.push(strToU8(JSON.stringify({ version: 1, assets: entries }, null, 1)), true)

    const failed: string[] = []
    for (let i = 0; i < items.length; i++) {
        if (error) break
        let data: Uint8Array | null | undefined = null
        try {
            data = await read(items[i][1])
        } catch {
            data = null
        }
        if (!data) { failed.push(items[i][0]); onProgress?.({ done: i + 1, total: items.length, bytes: total }); continue }
        const entry = new ZipPassThrough(fileNames[i])
        zip.add(entry)
        entry.push(data, true)
        onProgress?.({ done: i + 1, total: items.length, bytes: total })
        // Let the page breathe between files.
        if (i % 20 === 19) await new Promise((r) => setTimeout(r, 0))
    }
    zip.end()
    if (error) throw error
    if (!finished) throw new Error('zip did not finish')
    return { blob: new Blob(parts, { type: 'application/zip' }), failed }
}

export interface ImportedEntry {
    /** Asset name (from the manifest when present, else the file name without extension). */
    name: string
    ext: string
    /** Stored file key. */
    path: string
}

export interface ImportResult {
    entries: ImportedEntry[]
    skipped: { file: string; reason: 'type' | 'size' | 'error' }[]
}

/**
 * Streams `file` (a ZIP) and stores every asset entry with `store(bytes, ext)`.
 * Directories, the manifest and hidden files are not assets.
 */
export async function importAssetZip(file: Blob, store: (data: Uint8Array, ext: string) => Promise<string>, onProgress?: (p: { bytes: number; total: number; files: number }) => void): Promise<ImportResult> {
    const result: ImportResult = { entries: [], skipped: [] }
    const stored: { file: string; ext: string; path: string; seq: number }[] = []
    let seqCounter = 0
    let manifest: ManifestEntry[] | null = null
    const work: Promise<void>[] = []
    let failure: unknown = null

    const unzip = new Unzip((entry) => {
        const fileName = entry.name
        if (fileName.endsWith('/')) return
        const isManifest = fileName === ZIP_MANIFEST
        const parsed = nameFromZipEntry(fileName)
        if (!isManifest) {
            if (!parsed || fileName.split('/').some((p) => p === '__MACOSX')) return
            if (!IMPORT_EXTS.includes(parsed.ext)) { result.skipped.push({ file: fileName, reason: 'type' }); return }
            if (entry.originalSize !== undefined && entry.originalSize > MAX_ENTRY_BYTES) { result.skipped.push({ file: fileName, reason: 'size' }); return }
        }
        const chunks: Uint8Array[] = []
        let size = 0
        let tooBig = false
        entry.ondata = (err, chunk, final) => {
            if (err) { result.skipped.push({ file: fileName, reason: 'error' }); return }
            if (!tooBig) {
                size += chunk.length
                if (size > MAX_ENTRY_BYTES) { tooBig = true; chunks.length = 0; result.skipped.push({ file: fileName, reason: 'size' }) }
                else chunks.push(chunk)
            }
            if (!final || tooBig) return
            const data = chunks.length === 1 ? chunks[0] : concat(chunks, size)
            if (isManifest) {
                try {
                    const parsedJson = JSON.parse(strFromU8(data))
                    if (Array.isArray(parsedJson?.assets)) manifest = parsedJson.assets
                } catch { /* not ours: ignore */ }
                return
            }
            const seq = seqCounter++
            work.push(store(data, parsed!.ext).then((path) => {
                stored.push({ file: fileName, ext: parsed!.ext, path, seq })
                onProgress?.({ bytes: read, total: file.size, files: stored.length })
            }, (e) => {
                failure ??= e
                result.skipped.push({ file: fileName, reason: 'error' })
            }))
        }
        entry.start()
    })
    unzip.register(UnzipInflate)

    let read = 0
    const reader = (file.stream() as ReadableStream<Uint8Array>).getReader()
    for (;;) {
        const { done, value } = await reader.read()
        if (done) { unzip.push(new Uint8Array(0), true); break }
        read += value.length
        unzip.push(value, false)
        onProgress?.({ bytes: read, total: file.size, files: stored.length })
        // Keep at most a few stores in flight (each holds one entry's bytes).
        if (work.length > 4) { await Promise.all(work); work.length = 0 }
    }
    await Promise.all(work)

    // Keep the archive order; names from the manifest when it lists the file.
    const byFile = new Map(((manifest ?? []) as ManifestEntry[]).map((m) => [m.file, m]))
    stored.sort((a, b) => a.seq - b.seq)
    for (const s of stored) {
        const m = byFile.get(s.file)
        const fallback = nameFromZipEntry(s.file)!
        result.entries.push({ name: typeof m?.name === 'string' && m.name ? m.name : fallback.name, ext: s.ext, path: s.path })
    }
    if (result.entries.length === 0 && failure) throw failure
    return result
}

function concat(chunks: Uint8Array[], size: number) {
    const out = new Uint8Array(size)
    let o = 0
    for (const c of chunks) { out.set(c, o); o += c.length }
    return out
}
