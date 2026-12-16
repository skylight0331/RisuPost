// Export a synthetic v1.1 library with the real Rust backup writer.
// The server can only see its disposable, empty data directory.
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { startServer, shellLogin, writeDb, RISUSAVE_MAGIC, packr } from './bench-lib.mjs'

export async function nativeBackup() {
    const port = 17712
    const prefix = path.join(os.tmpdir(), 'risupost-web-fixture-')
    const data = await mkdtemp(prefix)
    let server
    try {
        server = await startServer({ port, data, appRoot: path.resolve('.') })
        const jwt = await shellLogin(port, server.shellToken)
        const make = (id, n) => ({
            id, name: 'Room ' + id, note: '', localLore: [], lastDate: 1800000000000, fmIndex: -1,
            message: Array.from({ length: n }, (_, i) => ({
                chatId: id + '-' + i, role: i % 2 ? 'char' : 'user', time: 1700000000000 + i,
                data: 'Web message ' + id + ' ' + i + (i === n - 1 ? ' {{inlay::img-web}}' : ''),
            }))
        })
        const char = { chaId: 'web-char', name: '테스트 캐릭터', type: 'character', firstMessage: 'Welcome', desc: '',
            image: 'assets/web.png', personality: '', scenario: '', alternateGreetings: [], tags: [], chatPage: 0,
            chatFolders: [], emotionImages: [], additionalAssets: [], globalLore: [], customscript: [], triggerscript: [],
            chats: [make('main', 1050),make('other', 2)], lastInteraction: 1800000000000 }
        const db = { characters: [char], botPresets: [], botPresetsId: 0, modules: [], enabledModules: [], username: 'private-probe',
            language: 'ko', didFirstSetup: true, aiModel: 'echo_model', subModel: 'echo_model', echoMessage: 'Web reply 927',
            echoDelay: 0, plugins: [], pluginCustomStorage: { 'web-test/데이터': { value: 8 } }, personas: [], zoomsize: 100 }
        await writeDb(port, jwt, Buffer.concat([RISUSAVE_MAGIC, packr().pack(db)]))
        const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
        const write = async (k, value) => {
            const res = await fetch('http://127.0.0.1:' + port + '/api/write', { method: 'POST',
                headers: { 'risu-auth': jwt, 'content-type': 'application/octet-stream', 'file-path': Buffer.from(k).toString('hex') },
                body: value })
            assert.equal(res.status, 200)
        }
        await write('assets/web.png', Buffer.from(png, 'base64'))
        await write('inlay/img-web', JSON.stringify({ data: 'data:image/png;base64,' + png, type:'image', ext:'png', width:1, height:1, name:'Tiny' }))
        const res = await fetch('http://127.0.0.1:' + port + '/api/backup/export', { headers: { 'risu-auth': jwt } })
        assert.equal(res.status, 200)
        const bytes = Buffer.from(await res.arrayBuffer())
        assert.ok(bytes.includes('database.risudat') && bytes.includes('inlay/img-web') && bytes.includes('web.png'))
        return bytes
    } finally {
        if (server) await server.stop()
        if (data.startsWith(prefix) && path.dirname(data) === path.resolve(os.tmpdir())) await rm(data, { recursive: true, force: true })
    }
}
