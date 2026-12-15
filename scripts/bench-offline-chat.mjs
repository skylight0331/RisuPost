// Node 24+; synthetic, in-memory data. No keys or file contents are logged.
// node scripts/bench-offline-chat.mjs [messages] [characters per message]
import { registerHooks } from 'node:module'
import assert from 'node:assert/strict'

const [turns = 100000, size = 32] = process.argv.slice(2).map(Number)
if (![turns, size].every(Number.isSafeInteger) || turns < 1 || turns > 200000 || size < 2 ||
    (size + 90) * turns > 46 * 1024 * 1024) throw Error('Expected 1..200000 turns within the encrypted file limit')
const hook = registerHooks({
    resolve(specifier, ctx, next) {
        if (/^\.\.?\/.*[^.]$/.test(specifier) && !/\.\w+$/.test(specifier)) return next(specifier + '.ts', ctx)
        return next(specifier, ctx)
    }
})
const { packChatCopy, openChatCopy } = await import('../src/ts/sync/offlineChat.ts')
const { sourceOf } = await import('../src/ts/process/memory/memoryBook.ts')
hook.deregister()

const pairs = Array.from({length: turns}, (_, i) => ({
    role: i % 2 ? 'user' : 'char', chatId: 'm' + i, data: String(i).padEnd(size, 'x')
}))
const bot = { chaId: 'fixture', name: 'test' }
const chat = {
    id: 'original', name: 'fixture-chat', message: pairs, note: 'offline',
    bookmarks: [pairs.at(-1).chatId], postMemory: { cards: [], reviewed: { ...sourceOf(pairs[0]), offset: 0 } },
}
async function timed(task) {
    const start = performance.now()
    let last = start, longest = 0
    const tick = () => {
        const now = performance.now()
        longest = Math.max(longest, now - last)
        last = now
    }
    const timer = setInterval(tick, 1)
    try {
        const value = await task()
        tick()
        return { value, times: { elapsed: +(last - start).toFixed(1), maxGap: +longest.toFixed(1) } }
    } finally {
        clearInterval(timer)
    }
}

const pack = await timed(() => packChatCopy(bot, chat))
const bytes = await pack.value.file.arrayBuffer()
const open = await timed(() => openChatCopy(bytes, pack.value.code))
const copy = open.value.chat
assert.equal(copy.message.length, turns)
assert.notEqual(copy.id, chat.id)
assert.equal(copy.postMemory.reviewed.id, copy.message[0].chatId)
assert.equal(copy.bookmarks[0], copy.message.at(-1).chatId)
assert.equal(new Set(copy.message.map(m => m.chatId)).size, turns)
for (let i = 0; i < turns; i++) {
    assert.equal(copy.message[i].data, pairs[i].data)
    assert.notEqual(copy.message[i].chatId, pairs[i].chatId)
}
console.log(JSON.stringify({ turns, size, bytes: bytes.byteLength, pack: pack.times, open: open.times }))
