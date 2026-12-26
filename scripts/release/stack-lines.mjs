// Build-time only. Release packages omit source maps and source bodies.
// For each generated line keep runs of [zero-based column, file id, source
// line]. The first column outside app code ends the preceding run.
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SourceMapConsumer } from 'source-map'

function appFile(source) {
    const file = source?.replaceAll('\\', '/').replace(/^(?:\.\.\/)+/, '')
    return file && /^src\/[\w./-]+\.(?:ts|js|svelte)$/.test(file) && !file.includes('..') ? file : null
}

export async function buildLineIndex(map) {
    if (!map.sources.some(appFile)) return null
    const files = []
    const ids = new Map()
    const lines = Object.create(null)
    await SourceMapConsumer.with(map, null, consumer => {
        for (const source of consumer.sources) {
            const file = appFile(source)
            if (!file) continue
            ids.set(source, files.length)
            files.push(file)
        }
        consumer.eachMapping(m => {
            const id = ids.get(m.source) ?? -1
            const line = id < 0 ? 0 : m.originalLine
            const row = lines[m.generatedLine]
            if (!row && id < 0) return
            if (row && row.at(-2) === id && row.at(-1) === line) return
            ;(lines[m.generatedLine] ??= []).push(m.generatedColumn, id, line)
        })
    })
    return files.length ? { files, lines } : null
}

export async function writeLineIndexes(dir) {
    let count = 0, size = 0
    for (const name of await readdir(dir)) {
        if (!name.endsWith('.js.map')) continue
        const index = await buildLineIndex(JSON.parse(await readFile(path.join(dir, name), 'utf8')))
        if (!index) continue
        const data = JSON.stringify(index)
        await writeFile(path.join(dir, name.slice(0, -4) + '.frames.json'), data)
        count++
        size += Buffer.byteLength(data)
    }
    return { count, size }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const result = await writeLineIndexes(process.argv[2] ?? 'dist/assets')
    if (!result.count) throw new Error('No application stack locations found')
    console.log('Application stack line indexes', result)
}
