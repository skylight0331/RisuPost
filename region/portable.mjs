// A double-clickable build, independent of a local development server.
import { build } from 'vite'
import { mkdir, writeFile } from 'node:fs/promises'

const result = await build({
    configFile: 'vite.region.config.ts',
    build: {
        write: false,
        assetsInlineLimit: 1_000_000,
        cssCodeSplit: false,
        modulePreload: false,
        rolldownOptions: { output: { codeSplitting: false } }
    },
})
const { output } = Array.isArray(result) ? result[0] : result
const js = output.filter(file => file.type === 'chunk')
const css = output.filter(file => file.fileName.endsWith('.css'))
const index = output.find(file => file.fileName === 'index.html')
if (js.length !== 1 || css.length !== 1 || !index) throw Error('Expected a self-contained JS and CSS bundle')
let html = String(index.source)
    .replace(/<script type="module"[^>]*src="[^"]+"[^>]*><\/script>/, () =>
        '<script type="module">' + js[0].code.replace(/<\/script/gi, '<\\/script') + '</script>')
    .replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + String(css[0].source).replace(/<\/style/gi, '<\\/style') + '</style>')
for (const file of output.filter(f => f.fileName.endsWith('.svg'))) {
    const data = 'data:image/svg+xml;base64,' + Buffer.from(file.source).toString('base64')
    html = html.replaceAll('./' + file.fileName, data)
    if (html.includes(file.fileName.split('/').at(-1))) throw Error('Unresolved asset: ' + file.fileName)
}
if (!html.includes('<script type="module">') || /\b(?:href|src)="\.\/assets\/|url\(\.?\/assets\//.test(html)) {
    throw Error('Portable build referenced external assets')
}
await mkdir('dist-region-file', { recursive: true })
await writeFile('dist-region-file/RisuRegion.html', html)
console.log('RisuRegion.html', Buffer.byteLength(html), 'bytes')
