import { expect, it } from 'vitest'
import { rankEvidence } from './recall'
import type { OpenAIChat } from '../index.svelte'

// Deliberately similar distractors. Ground truth is a source message, not a
// model-generated answer. These fixtures are synthetic and use no personal data.
const scenarios = [
    ['열쇠', '유리 온실의 열쇠는 화분 밑에 숨겼다.', '온실 열쇠를 어디에 뒀더라?'],
    ['약속', '세린과의 약속은 목요일 자정으로 정했다.', '세린의 약속 시간을 확인해 줘.'],
    ['계약', '하늘항구 계약의 위약금은 사파이어 세 개였다.', '하늘항구 계약을 깨면?'],
    ['비밀번호', '별빛 금고 비밀번호는 0461이다.', '별빛 금고의 비밀번호가 뭐지?'],
    ['여행', '흑요석 섬으로 여행을 떠난 날은 8월이었다.', '흑요석 섬에 여행 갔던 때는?'],
    ['passport', 'One scarlet passport belonged to Esme.', 'Where was the scarlet passport?'],
    ['code', 'Case AB-071 uses code 5541.', 'Look up the code for AB-071.'],
    ['약속', 'The archivist accepted the promise. 약속 문서는 회색이다.', 'archivist 약속 문서 색은?'],
    ['지도', '붉은 지도를 숨긴 서랍은 잠겨 있었다.', '붉은 지도는 누가 가져갔지?'],
    ['鍵', '図書館の鍵は青い箱にある。', '図書館の鍵はどこ？'],
    ['桥', '白石桥下埋着一枚银币。', '白石桥下面有什么？'],
    ['ticket', 'Mara lost the brass ticket in the storm.', 'Who lost the brass ticket?'],
]
it('measures source recall against repetitive dialogue', async () => {
    let first = 0, found = 0
    const missed: string[] = []
    for (const [topic, fact, query] of scenarios) {
        const messages: OpenAIChat[] = Array.from({ length: 400 }, (_, i) => ({
            role: 'assistant', memo: String(i), content: '도서관에서 ' + topic + ' 이야기를 하다가 창밖을 바라보았다. ' + i,
        }))
        messages[21].content = fact
        messages.push({ role: 'user', memo: 'question', content: query })
        const ranked = await rankEvidence(messages, 400, {}, 3)
        if (ranked[0]?.at === 21) first++
        if (ranked.some(r => r.at === 21)) found++
        else missed.push(query)
    }
    expect(first).toBe(scenarios.length)
    expect(found).toBe(scenarios.length)
    expect(missed).toEqual([])
})
it('looks across ten thousand messages and suppresses a common-term miss', async () => {
    const history: OpenAIChat[] = Array.from({ length: 10000 }, (_, i) => ({
        memo: String(i), role: 'assistant', content: '시장 골목을 지나가는 사람들 사이로 빛이 비쳤다. '.repeat(6) + i,
    }))
    history[10].content = '달빛 금고 열쇠는 남쪽 서랍에 있다.'
    history.push({ role: 'user', content: '달빛 금고 열쇠는?', memo: 'query' })
    const selected = await rankEvidence(history, 10000, {}, 5)
    expect(selected[0].at).toBe(10)
    history[10000].content = '시장 골목을 지나가는 사람들'
    expect(await rankEvidence(history, 10000, {}, 5)).toEqual([])
})

it('does not satisfy a new question with a prior topic, common actor or one fragment of a different identifier', async () => {
    const history: OpenAIChat[] = Array.from({ length: 300 }, (_, i) => ({
        role: 'assistant', memo: String(i), content: i % 10 ? '복도에서 마주 보고 웃었다. ' + i : '태윤은 교실에서 분필 가루를 털었다. ' + i,
    }))
    history[8].content = '소풍 계획은 연기되었다.'
    history[14].content = '전산실 교대 코드 KL-318은 폐기되었다.'
    history[22].content = '사과문을 받은 뒤 돌아갔어요.'
    history.push({ role: 'assistant', memo: 'prev', content: '태윤은 교실에서 분필 가루를 털었다.' },
        { role: 'user', memo: 'q', content: '' })
    const owner = {}
    const ask = async (q: string) => {
        history.at(-1)!.content = q
        return rankEvidence(history, 300, owner, 3)
    }
    for (const question of ['급식표는?', '태윤이 다니는 학원은 어디야?', 'KL-941', '사과를 어디에 뒀지?']) {
        expect((await ask(question)).map(r => r.at), question).toEqual([])
    }
    expect((await ask('소풍은?'))[0]?.at).toBe(8)
    expect((await ask('KL-318'))[0]?.at).toBe(14)
    expect((await ask('태윤이 교실에서 뭐 했지?'))[0]?.at).toBe(290)
    history[3].content = '과일 바구니에 사과를 넣었다.'
    expect((await ask('사과를 어디에 뒀지?'))[0]?.at).toBe(3)
})

it('keeps an explicit person alias even in the last bit of the bounded search mask', async () => {
    const rows: OpenAIChat[] = Array.from({ length: 140 }, (_, i) => ({
        role: 'assistant', memo: String(i), content: 'ordinary text ' + i,
    }))
    rows[3].content = 'Delta found a treasure.'
    rows.push({ role: 'assistant', memo: 'prev', content: 'one two three four five six seven eight nine ten' },
        { role: 'user', memo: 'q', content: 'AA1 AA2 AA3 AA4 ' + Array.from({length:16}, (_,i) => 'name' + i).join(' ') })
    const cards = ['Alpha','Beta','Gamma','Delta'].map((title, i) => ({
        id:'id' + i, title, text: 'identity', kind:'person' as const, state:'related' as const, sources: [], keywords:['AA' + (i+1)], updated:i,
    }))
    expect(await rankEvidence(rows, 140, { postMemory: { cards } }, 4)).toMatchObject([{ at:3, reason:'alias' }])
})

it('uses a single-syllable noun to corroborate a rare topic without arbitrary prefix matches', async () => {
    const rows: OpenAIChat[] = Array.from({ length: 180 }, (_, i) => ({
        role: 'assistant', memo: String(i), content: 'hallway scene ' + i,
    }))
    rows[32].content = '도서관에서 책을 대출했다.'
    rows[41].content = '도서관에서 책상에 앉았다.'
    rows.push({ role: 'user', memo:'q', content: '도서관에서 빌렸던 책은 어디에 있어?' })
    expect((await rankEvidence(rows, 180, {}, 4)).map(r => r.at)).toEqual([32])
})

it('never substitutes a different reference number in a tempting match', async () => {
    const rows: OpenAIChat[] = [
        { role:'assistant', memo:'a', content:'Case RN-527 was dismissed on Friday.' },
        { role:'assistant', memo:'b', content:'Case RN-531 was rescheduled on Wednesday.' },
        { role:'user', memo:'q', content:'When was case RN-527 handled?' },
    ]
    expect((await rankEvidence(rows, 2, {}, 3)).map(r => r.at)).toEqual([0])
})
