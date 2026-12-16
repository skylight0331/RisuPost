import { describe, expect, it } from 'vitest'
import type { Chat, Message } from '../../storage/databaseTypes'
import { queueSweep, sweepArchive } from './storySweep'
import { receiptRows } from './receiptEvidence'
import { locateSources, memoryTimeline, putCard, readBook, sourceOf, type MemoryCard } from './memoryBook'
import { turnKey, turnStamp } from './semantic/documents'
import { exportCards, parseCards } from './memoryTransfer'
import { beatCurrent, outline } from './storyOutline'
import { beatCard, chapterInput, checkedDigest, digestDraft, selectedChapter } from './storyChapter'
import { storyBoard } from './storyBoard'
import { contacts, dossiers } from './storyPeople'
import { localSuggestions } from './memorySuggestions'
import { planReview } from './memoryReview'
import { previewRecall } from './previewRecall'
import { planRecall } from './recallPlan'

const row = (id: string, data: string, role: Message['role'] = 'char'): Message => ({ chatId: id, role, data })
const room = (message: Message[], cards: MemoryCard[] = []) => ({ id:'r', message, postMemory:{ cards } } as Chat)
const card = (id: string, text: string, extra: Partial<MemoryCard> = {}): MemoryCard => ({
    id, text, state:'related', kind:'fact', title:'', sources:[], keywords:[], updated: 1, ...extra,
})
function read(chat: Chat, tail = false) {
    const book = readBook(chat.postMemory)
    return outline(chat, book, locateSources(chat.message, book.cards, book.excluded), () => true, tail)
}
const uuid = () => 'new'
const first = '리아와 세라는 다음 주에 다시 만나기로 약속했다.'
const last = '다음 날 리아는 빗소리 때문에 불안했다.'
const pair = ['리아', '세라']
const profiles = pair.map(name => card(name, name + '의 기록', { kind: 'person', title: name }))

describe('chapter reader and original passages', () => {
    it('keeps unrelated facts searchable after a whole-chat sweep and honors the reviewed status', async () => {
        const plan = '은서는 내일 5시에 마중 나오기로 약속했다.'
        const fact = '무화과 창고의 출입 암호는 단풍잎이다.'
        const source = row('mixed', plan + ' ' + fact)
        const chat = room([source])
        const alive = () => true
        const sweep = await sweepArchive(chat, 6, alive)
        expect(sweep.passages[0]).toMatchObject({ text: plan, kind: 'promise' })
        queueSweep(chat, sweep.passages, uuid)
        const note = chat.postMemory.pending[0]
        expect(putCard(chat, note)).toBe(true)
        const current = '지금 무화과 창고의 출입 암호는 뭐야?'
        const threads = '아직 남은 마중 약속이 뭐야?'
        const ask = (q: string, content = source.data) => planRecall({
            history: [{ memo: source.chatId, role: 'assistant', content }, { memo: 'q', role: 'user', content: q }],
            cut: 1, marks: chat, costs: [], remaining: 1600, mode: 'balanced', context: 8192, model: 'claude',
            measure: async x => Math.ceil(x.length / 3), alive,
        })
        expect((await previewRecall(chat, current, alive)).map(r => r.text)).toEqual([fact])
        const packet = await ask(current)
        expect(packet.content).toContain(fact)
        expect(packet.content).not.toContain('마중')
        expect((await ask(current, 'edited ' + source.data)).selected).toEqual([])
        expect((await ask(threads)).selected).toEqual([])
        expect((await previewRecall(chat, threads, alive))).toEqual([])
        expect(putCard(chat, { ...note, kind: 'promise', pastEvent: undefined, phase: 'open' })).toBe(true)
        expect((await ask(threads)).selected.some(r => r.cardId === note.id)).toBe(true)
        expect(putCard(chat, { ...note, kind: 'promise', pastEvent: undefined, phase: 'resolved' })).toBe(true)
        expect((await ask(threads)).selected).toEqual([])
        chat.postMemory.excluded = [source.chatId]
        expect((await ask(current)).selected).toEqual([])
    })

    it('does not let a vector or a second card restore a historical clause in the same turn', async () => {
        const old = '첫 번째 보관처는 금빛 언덕이 아니었다.'
        const valid = '둘째 보관처는 푸른 골짜기다.'
        const source = row('mixed', old + ' ' + valid)
        const ref = sourceOf(source)
        const note = card('past', old, { kind: 'event', pastEvent: true, sources: [{ ...ref, span: [7, 11] }] })
        const chat = room([source], [note, card('current', valid, { sources: [ref] })])
        const semantic = (start: number) => async () => ({ state: 'ready' as const, hits: [
            { key: turnKey(ref.id), stamp: turnStamp('assistant', source.data), score: .95, start, end: source.data.length },
        ] })
        const find = (start: number) => previewRecall(chat, '지금 금빛 언덕의 장소는 어디야?', () => true, semantic(start))
        expect((await find(0)).some(r => r.text.includes('언덕') || r.reason === 'semantic')).toBe(false)
        expect((await find(old.length + 1)).some(r => r.reason === 'semantic' && r.text.includes('골짜기'))).toBe(true)
        note.sources = [ref]
        expect((await find(old.length + 1)).some(r => r.reason === 'semantic')).toBe(false)
    })
    it('samples distinct periods for review, revalidates before queueing and never auto-approves', async () => {
        const chat = room(Array.from({ length:180 }, (_, i) => row('id'+i, i % 30 === 2 ?
            '열쇠 ' + i + '번을 건넸다.' : '긴 책상을 발견했다.')))
        chat.postMemory.excluded = ['id32']
        chat.message[62].isComment = true
        const result = await sweepArchive(chat, 6, () => true)
        expect(result.passages.map(b => b.at)).toEqual([2,92,122,152])
        const target = chat.message[2], old = target.data
        target.data = '다른 내용'
        let next = 0
        expect(queueSweep(chat, result.passages, () => 'key' + next++)).toBeUndefined()
        target.data = old
        expect(queueSweep(chat, result.passages, () => 'key' + next++)).toMatchObject({ added:4 })
        expect(chat.postMemory.cards).toEqual([])
        expect(chat.postMemory.pending.every(c => c.pastEvent)).toBe(true)
        expect((await sweepArchive(chat, 6, () => true)).passages).toEqual([])
        expect(await sweepArchive(chat, 6, () => false)).toBeUndefined()
    })
    it('uses the active branch, ignores duplicate ids, hidden facts, OOC and resets, and rechecks edits', async () => {
        const sec = row('secret', '숨겨진 섬으로 이사했다.')
        const chat = room([row('old', '오래전 약속이었다.'), { ...row('reset', ''), disabled:'allBefore' },
            sec, row('dup', '다시 건넸다.'), row('dup', '문을 열기로 약속했다.'),
            row('o','(OOC: 약속을 요약해 줘)', 'user'), row('r','새벽에 만나기로 약속했다.'),
            { ...row('c', '나타났다.'), isComment:true }, row('ok', first), row('end', last)],
            [card('hidden', sec.data, { knownBy:['리나'], sources:[sourceOf(sec)] })])
        const data = await read(chat)
        expect(data).toMatchObject({ turns:2, count:2 })
        const c = data.chapters[0]
        expect(chapterInput(chat, c).map(l => l.at)).toEqual([8,9])
        const beat = c.scenes[1].beats[0]
        expect(beatCurrent(chat, beat)).toBe(true)
        expect(beatCard(beat, uuid)).toMatchObject({ pastEvent:true, cause:last, feeling:last })
        expect(beatCard(c.scenes[0].beats[0], uuid, false)).toMatchObject({ kind:'promise' })
        chat.message[9].data = '다른 결말'
        expect(beatCurrent(chat, beat)).toBe(false)
        expect(digestDraft(chat, c, '도시', uuid)).toBeUndefined()
    })
    it('sends just chosen passages, stores only cited details and forbids a recap of a replaced turn', async () => {
        const chat = room([row('a', first), row('b', last)])
        const c = selectedChapter((await read(chat)).chapters[0], [0])
        const lines = chapterInput(chat, c)
        expect(lines.map(l => l.text)).toEqual([last])
        const result = [{ kind:'event', title:'비', text:last, feeling:'불안했다', place:'홍대',
            evidence:[{ turn:2, quote:last }], cause:'빗소리 때문에' }]
        const note = checkedDigest(chat, lines, '비가 오던 날', result, uuid)
        expect(note).toMatchObject({ chapter:'비가 오던 날', pastEvent:true, cause:'빗소리 때문에', feeling:'불안했다' })
        expect(note.place).toBeUndefined()
        expect(parseCards(exportCards({ cards:[note] }))[0]).toEqual(note)
        expect(() => checkedDigest(chat, lines, '비', [{ ...result[0], evidence:[{ turn:1, quote:first }] }], uuid)).toThrow()
        chat.postMemory.excluded = ['b']
        expect(checkedDigest(chat, lines, '비', result, uuid)).toBeUndefined()
    })
    it('limits overview work, preserves complete turns and removes repeated boilerplate from recaps', async () => {
        const chat = room(Array.from({ length: 110 }, (_, i) => row(String(i), '정원에는 비가 내렸다.')))
        expect((await read(chat, true)).turns).toBe(64)
        const full = await read(chat)
        expect(full.chapters.map(c => c.scenes.length)).toEqual([6,1])
        const c = selectedChapter(full.chapters[0])
        expect(chapterInput(chat, c)).toHaveLength(1)
        expect(digestDraft(chat, c, '첫 장', uuid)?.text).toBe('정원에는 비가 내렸다.')
        expect(localSuggestions(planReview(room([row('r', last)]))[0].lines, [], uuid)[0]).toMatchObject({ cause:last, feeling:last })
    })
})

describe('people, knowledge and recall across scenes', () => {
    it('separates known facts, people in the scene and changes to a relationship', () => {
        const book = readBook({ cards: [...profiles, card('meeting', first, { people:pair, knownBy:['리아'] }),
            card('encounter', '두 사람이 마주쳤다.', { people:pair }),
            card('veto', '연인이 되었다.', { kind:'relationship', people:pair, knownBy:['시온'] })], viewpoint:'리아' })
        const people = dossiers(storyBoard(book, new Map()))
        const a = people.find(p => p.name === '리아')
        expect(a.known.map(r => r.card.id)).toEqual(['meeting'])
        expect(people.find(p => p.name === '세라').known).toHaveLength(0)
        expect(contacts(a)[0].rows).toHaveLength(2)
        expect(contacts(a)[0].bond).toBeUndefined()
    })
    it('requires both named participants and a stated action and respects the setting', async () => {
        const chat = room([row('b1','리아와 세라는 오해가 풀렸기 때문에 화해했다.'),
            row('b2','리아와 주현은 소풍 덕분에 화해했다.'), row('b3','리아는 화해했다. 세라는 이사했다.')], profiles)
        const result = await previewRecall(chat,'리아와 세라는 왜 화해했어?', () => true)
        expect(result.map(r => r.at)).toEqual([0])
        expect(result[0].reason).toBe('episode')
        chat.postMemory.sceneRecall = false
        expect((await previewRecall(chat,'리아와 세라는 왜 화해했어?', () => true)).some(r => r.reason === 'episode')).toBe(false)
    })
    it('sends chronological highlights only for a recap and invalidates the cache when a turn is edited', async () => {
        const chat = room(Array.from({length: 160}, (_,i) => row('m'+i, i === 1 ? first : i === 149 ? last : '하늘은 맑았다.')))
        async function recap() {
            const history = chat.message.map(m => ({ role:'assistant' as const, content:m.data, memo:m.chatId }))
            return planRecall({ history:[...history, { role:'user', memo:'u', content:'지금까지 이야기 요약해 줘' }],
                costs:[], marks:chat, cut:history.length, remaining:2000, context:8192, mode:'balanced',
                model:'claude', alive:() => true, measure:async s => Math.ceil(s.length / 3) })
        }
        const packet = await recap()
        const answer = packet.content
        const inspect = () => {
            const book = readBook(chat.postMemory)
            const links = locateSources(chat.message, [{ sources: packet.hits.map(h => ({ id:h.source, hash:h.stamp })) }])
            return receiptRows(packet.hits, book, links, memoryTimeline(book.cards), new Set(book.excluded))
        }
        expect(inspect().filter(Boolean)).toHaveLength(2)
        expect(answer).toContain(first)
        expect(answer.indexOf(last)).toBeGreaterThan(answer.indexOf(first))
        chat.message[1].data = '하늘은 맑았다.'
        chat.postMemory.excluded = ['m149']
        expect(inspect().filter(Boolean)).toHaveLength(0)
        expect((await recap()).content).toBe('')
    })
})
