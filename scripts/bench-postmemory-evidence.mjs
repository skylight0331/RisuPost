// Node 24+. An offline diagnostic of source inclusion on synthetic Korean dialogue.
// No provider, tokenizer service, profile, or personal conversation is used.
import { registerHooks } from 'node:module'
import assert from 'node:assert/strict'
import { evidenceFixture } from './bench-postmemory-fixtures.mjs'

const hook = registerHooks({
    resolve(specifier, ctx, next) {
        if (/^\.\.?\/.*[^.]$/.test(specifier) && !/\.\w+$/.test(specifier)) return next(specifier + '.ts', ctx)
        return next(specifier, ctx)
    },
})
const { planRecall } = await import('../src/ts/process/memory/recallPlan.ts')
const { sourceOf } = await import('../src/ts/process/memory/memoryBook.ts')
const { compress, prepareCorpus, nearest } = await import('../src/ts/process/memory/semantic/vectors.ts')
const { turnStamp, turnKey, strongClues, broadClues } = await import('../src/ts/process/memory/semantic/documents.ts')
hook.deregister()

// --suite town (10k), city (520) or mixed (896, Korean & English).
const suiteArg = process.argv.indexOf('--suite')
const suite = suiteArg < 0 ? 'town' : process.argv[suiteArg + 1]
const { cases, noise, n, absent, positions } = evidenceFixture(suite)
console.log('Fixture', suite, n)
const turns = Array.from({ length: n }, (_, i) => ({
    role: i % 2 ? 'user' : 'char',
    chatId: 'm' + i,
    data: noise[i % noise.length] + (suite === 'town' ? ' 기록 ' + i : ''),
}))
const cards = cases.map(([fact, , , keywords], i) => {
    const source = turns[positions[i]]
    source.data = fact
    return {
        id: 'n' + i, kind: 'fact', title: '마을 기록 ' + (i + 1), text: fact, keywords,
        state: 'related', sources: [sourceOf(source)], updated: 1700000000000 + i,
    }
})
for (let i = n - 3; i < n; i++) turns[i].data = '잠시 생각했다.'
const history = turns.map(m => ({
    role: m.role === 'user' ? 'user' : 'assistant', memo: m.chatId, content: m.data,
}))
const options = {
    history, cut: n - 24, costs: history.map(() => 30), remaining: 1500, context: 32768,
    mode: 'balanced', model: 'generic', measure: async s => Math.ceil(s.length / 2), alive: () => true,
}

// The last group deliberately supplies vocabulary from the indirect questions.
// It measures the benefit of curation, not generalization to unseen synonyms.
for (const [label, query, withCards] of [
    ['Shared terms', 1, false],
    ['Indirect', 2, false],
    ['Indirect + manually tagged notes', 2, true],
]) {
    if (withCards && suite !== 'town') continue
    const misses = []
    let withOtherSources = 0
    for (const [i, example] of cases.entries()) {
        history.at(-1).content = turns.at(-1).data = example[query]
        const marks = withCards ? { message: turns, postMemory: { cards } } : { message: turns }
        const result = await planRecall({ ...options, marks })
        assert.ok(result.tokens <= result.profile.cap)
        const isTarget = row => row.at === positions[i] || row.cardId === cards[i].id
        if (!result.selected.some(isTarget) || !result.content.includes(example[0])) misses.push(i + 1)
        if (result.selected.some(row => !isTarget(row))) withOtherSources++
    }
    console.log(label, { hits: cases.length - misses.length, total: cases.length, misses, withOtherSources })
}

let falsePositives = 0
const marks = { message: turns }
for (const question of absent) {
    history.at(-1).content = turns.at(-1).data = question
    const result = await planRecall({ ...options, marks })
    if (result.selected.length) falsePositives++
    assert.ok(result.tokens <= result.profile.cap)
}
console.log('No answer (words)', { falsePositives, total: absent.length })

// Optional: --semantic <directory containing Xenova/multilingual-e5-small>.
// Reads a local q8 model only. Separate the vocabulary and paraphrase tasks
// from controls where the conversation never answers the question.
const flag = process.argv.indexOf('--semantic')
if (flag !== -1) {
    const { resolve, sep } = await import('node:path')
    const { env, pipeline } = await import('@huggingface/transformers')
    env.allowRemoteModels = false
    env.useFSCache = false
    env.localModelPath = resolve(process.argv[flag + 1]) + sep
    const start = performance.now()
    const engine = await pipeline('feature-extraction', 'Xenova/multilingual-e5-small', {
        device: 'cpu', dtype: 'q8', local_files_only: true, session_options: { intraOpNumThreads: 2 },
    })
    const encode = async items => (await engine(items, { pooling: 'mean', normalize: true })).data
    try {
        const docs = []
        for (let i = 0; i < options.cut; i += 6) {
            const block = history.slice(i, Math.min(i + 6, options.cut))
            const vectors = await encode(block.map(m => 'passage: ' + m.content))
            for (const [j, m] of block.entries()) {
                const v = compress(vectors.subarray(j * 384, (j + 1) * 384))
                docs.push({ key: turnKey(m.memo), stamp: turnStamp(m.role, m.content),
                    parts: [{ start: 0, end: m.content.length, v }] })
            }
        }
        const corpus = prepareCorpus(docs)
        console.log('Local E5', { indexed: docs.length, ms: Math.round(performance.now() - start) })
        for (const [label, questions] of [
            ['Same wording', cases.map(c => c[1])], ['Indirect', cases.map(c => c[2])], ['No answer', absent],
        ]) {
            const times = []
            const modes = ['Words', 'Strong clues', 'Broad']
            const rows = modes.map(mode => ({ mode, target: 0, total: questions.length, extra: 0, semanticExtra: 0 }))
            for (const [i, text] of questions.entries()) {
                history.at(-1).content = turns.at(-1).data = text
                const started = performance.now()
                const hits = nearest(corpus, await encode(['query: ' + text]))
                times.push(performance.now() - started)
                const target = row => questions !== absent && row.at === positions[i] && row.text.includes(cases[i][0])
                for (const [j, r] of rows.entries()) {
                    const semantic = j ? async () => ({ state: 'ready',
                        scope: j === 1 ? 'careful' : 'wide',
                        hits: j === 1 ? strongClues(hits) : broadClues(hits) }) : undefined
                    const result = await planRecall({ ...options, marks, semantic })
                    assert.ok(result.tokens <= result.profile.cap)
                    if (result.selected.some(target)) r.target++
                    if (result.selected.some(row => !target(row))) r.extra++
                    if (result.selected.some(row => row.reason === 'semantic' && !target(row))) r.semanticExtra++
                }
            }
            console.log(label, 'median query ms', Math.round(times.sort((a,b) => a-b)[Math.floor(times.length / 2)]))
            console.table(rows)
        }
    } finally { await engine.dispose() }
}
