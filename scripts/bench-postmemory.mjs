// Offline workload. Run with Node 24+. Accept no profile or chat data.
// Usage: node scripts/bench-postmemory.mjs [turns] [notes] [warm runs]
import { registerHooks } from 'node:module'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const [turns = 10000, notes = 2000, runs = 5] = process.argv.slice(2).map(Number)
if (![turns, notes, runs].every(Number.isSafeInteger) || turns < 250 || turns > 200000 ||
    notes < 1 || notes > turns - 5 || runs < 1 || runs > 100) throw Error('Expected 250..200000 turns, 1..turns-5 notes and 1..100 runs')
const hook = registerHooks({
    resolve(specifier, ctx, next) {
        if (/^\.\.?\/.*[^.]$/.test(specifier) && !/\.\w+$/.test(specifier)) return next(specifier + '.ts', ctx)
        return next(specifier, ctx)
    }
})
const { planRecall } = await import('../src/ts/process/memory/recallPlan.ts')
const { sourceOf } = await import('../src/ts/process/memory/memoryBook.ts')
hook.deregister()

const message = Array.from({length: turns}, (_, i) => ({
    role: i % 2 ? 'user' : 'char',
    chatId: 't' + i, data: i === turns - 1 ? '정원사가 약속한 유리 온실 열쇠는 어디 있지?' :
        (i === 23 ? '은서가 유리 온실 열쇠를 첫 서랍에 맡겼어. ' : i % 9 === 0 ? '유리 공방까지. ' : '') +
        '기록 ' + i + ' ' + ('노을을 등지고 서서 오래된 성벽의 담쟁이를 바라본다. 서편 탑에는 오래전 바다로 떠난 사람들의 이름이 남아 있다. ').repeat(6)
}))
const cards = Array.from({ length: notes }, (_, i) => ({
    id: 'c'+i, kind: i ? 'event' : 'person', title: i ? '성벽의 사건 ' + i : '은서',
    text: i ? '사건 ' + i + '에는 별다른 일이 없었다. 호숫가의 기둥에 편지를 두고 갔다.' : '은서는 유리 온실 열쇠의 관리자다.',
    keywords: i ? ['탑', '사건'+i] : ['정원사'], state: 'related',
    sources: [sourceOf(message[i ? i : 23])], updated: 1700000000000 + i,
}))
const history = message.map(m => ({role: m.role === 'user' ? 'user' : 'assistant', content:m.data, memo:m.chatId}))
const request = {
    history, costs: history.map(() => 160), cut: turns-32, remaining: 1600, context: 32768,
    mode: 'balanced', model: 'generic', marks: { message, postMemory: {cards} },
    measure: async input => Math.ceil(input.length / 2), alive: () => true
}
async function sample() {
    let last = performance.now(), longest = 0
    const observe = () => {
        const t = performance.now()
        longest = Math.max(longest, t - last)
        last = t
    }
    const timer = setInterval(observe, 1)
    const start = performance.now()
    try {
        const result = await planRecall(request)
        observe()
        assert.ok(result.selected.some(r => r.cardId === 'c0'), 'missing alias note')
        assert.ok(result.selected.some(r => r.at === 23), 'missing linked quote')
        assert.ok(result.tokens <= result.profile.cap)
        return { ms: +(last - start).toFixed(1), longest: +longest.toFixed(1),
            hash: createHash('sha256').update(result.content).digest('hex').slice(0,16) }
    } finally { clearInterval(timer) }
}
const first = await sample()
const warm = []
for (let i=0; i<runs; i++) {
    await pause(15)
    const row = await sample()
    assert.equal(row.hash, first.hash)
    warm.push(row)
}
const median = key => [...warm].sort((a,b)=>a[key] - b[key])[Math.floor(warm.length / 2)][key]
console.log(JSON.stringify({turns, notes, runs, first, warmMs:median('ms'), longestMs:median('longest'), warm}))
