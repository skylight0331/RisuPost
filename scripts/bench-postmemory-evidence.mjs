// Node 24+. An offline diagnostic of source inclusion on synthetic Korean dialogue.
// No provider, tokenizer service, profile, or personal conversation is used.
import { registerHooks } from 'node:module'
import assert from 'node:assert/strict'

const hook = registerHooks({
    resolve(specifier, ctx, next) {
        if (/^\.\.?\/.*[^.]$/.test(specifier) && !/\.\w+$/.test(specifier)) return next(specifier + '.ts', ctx)
        return next(specifier, ctx)
    },
})
const { planRecall } = await import('../src/ts/process/memory/recallPlan.ts')
const { sourceOf } = await import('../src/ts/process/memory/memoryBook.ts')
const { compress, prepareCorpus, nearest } = await import('../src/ts/process/memory/semantic/vectors.ts')
const { turnStamp, turnKey, strongClues } = await import('../src/ts/process/memory/semantic/documents.ts')
hook.deregister()

// Historical fact, question reusing a clue, indirect question, manual indexing terms.
const cases = [
    ['등대에 오르기로 한 날, 하람은 망원경을, 여행자는 따뜻한 차를 준비한다.', '하람과 등대에 가는 날 뭘 준비해?', '아침에 탑을 오를 때 마실 건 누가 챙기지?', ['일출', '아침', '마실 것', '준비물']],
    ['회색 고양이 파도는 종소리를 들으면 침대 밑으로 숨는다.', '고양이 파도는 종소리가 들리면 어떻게 해?', '야옹이가 겁내는 소리는 뭐였지?', ['야옹이', '겁', '소음']],
    ['딸기잼 뚜껑에는 매년 아버지의 생신을 새겼다.', '딸기잼 뚜껑에 무슨 날짜를 새겼지?', '빨간 병 위에 쓴 숫자가 뜻하는 기념일은?', ['기념일', '빨간 병', '숫자']],
    ['유리온실 문을 여는 황동 열쇠를 두 번째 화분에 묻었다.', '유리온실 황동 열쇠의 위치는?', '식물원에 들어가려면 어디를 파야 할까?', ['식물원', '정원', '출입']],
    ['은수가 땅콩 알레르기 때문에 호두 쿠키만 먹었다.', '은수의 알레르기는 뭐야?', '그 친구가 간식을 고를 때 피하는 견과류가 뭐였어?', ['견과류', '간식', '금지 음식']],
    ['금빛 편지의 수신인은 포구에 사는 시계 수리공이었다.', '금빛 편지의 수신인이 누구지?', '노란 봉투를 누구한테 배달해야 했더라?', ['배달', '노란 봉투', '우편']],
    ['모래시장이 비는 날에는 매주 화요일 붉은 다리에서 공연했다.', '모래시장 공연 요일과 장소를 알려 줘.', '주중에 길거리 연주를 하는 곳은 어디지?', ['연주', '거리 공연', '버스킹']],
    ['이솔은 겨울마다 동생의 목도리를 짜다가 첫눈이 오면 편지를 썼다.', '이솔은 첫눈이 오면 뭘 하지?', '하얀 게 내리기 시작하면 언니가 하던 일은?', ['언니', '눈', '겨울 습관']],
    ['해무가 짙어 배가 끊기면 대합실 옆 녹색 창고에서 묵기로 했다.', '배가 끊기면 어느 창고에서 묵기로 했어?', '결항하면 잘 곳이 있나?', ['결항', '숙소', '잠자리']],
    ['재하가 떠나면서 남긴 유품은 바늘이 멎은 회중시계였다.', '재하의 유품은 무엇이었지?', '돌아가신 분의 기념품이 뭐였죠?', ['기념품', '작별', '사망']],
    ['빗길에 다친 왼쪽 무릎 때문에 보라가 계단을 피하곤 했다.', '보라가 계단을 피하는 이유는?', '그 사람이 오르막에서 절뚝이는 건 왜일까?', ['오르막', '절뚝', '부상']],
    ['수선화섬의 입장료는 동전 세 닢이었다.', '수선화섬의 입장료는 얼마였어?', '꽃이 피는 작은 육지에 들어갈 때 가격이 어땠지?', ['가격', '비용', '꽃섬']]
]

const noise = ['바닷바람이 차가워 손바닥을 비볐다.', '두 사람은 서로를 보며 웃었다.', '하람은 먼 등대의 불빛을 바라보았다.', '무슨 일이 있었는지 물었다.', '새벽이 지나면 다 함께 차를 마시자.', '배가 지나가는 동안 해안에서 기다리기로 했다.', '고양이는 방문 앞을 서성였다.', '골목에 작은 상점이 이어졌다.', '이제 어디로 가면 될까?', '시장에서 빵을 사서 언덕으로 돌아갔다.', '여행자가 편지를 열기 전에 창문을 닫았다.', '누군가의 약속을 떠올리며 천천히 손을 흔들었다.']

const n = 10_000
const turns = Array.from({ length: n }, (_, i) => ({
    role: i % 2 ? 'user' : 'char',
    chatId: 'm' + i,
    data: noise[i % noise.length] + ' 기록 ' + i,
}))
const positions = cases.map((_, i) => 22 + i * 608)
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
        const absent = [
            '오늘 저녁 달은 떴나요?', '함대의 마지막 함장은 누구인가?', '내가 그 사람을 사랑했을까?',
            '어젯밤에 어떤 꿈을 꿨지?', '여기 어디야?', '누가 범인이었어?',
            '부장님과 면담하기로 한 시간이 언제였더라?', '친구의 전화번호를 알려 줘.',
            '미술 전시회 입장은 무료인 거 맞지?', '막차는 몇 번 승강장에서 출발할까?',
            '두 사람은 언제 처음 결혼을 약속했지?', '할아버지가 나한테 남겨주신 물건 이름은?',
        ]
        const marks = { message: turns }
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
                    const semantic = j ? async () => ({ state: 'ready', hits: j === 1 ? strongClues(hits) : hits }) : undefined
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
