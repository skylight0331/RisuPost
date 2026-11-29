import { describe, expect, it } from 'vitest'
import { countReply, phaseFromCounts, ReplyCounter, type ReplyCounts, type ReplyPhase } from './replyCounter'

describe('word rules', () => {
    it('counts space separated runs (Korean eojeol, English words)', () => {
        expect(countReply('안녕하세요 오늘은 날씨가 맑네요.').bodyWords).toBe(4)
        expect(countReply('Hello there,  world\nagain').bodyWords).toBe(4)
        expect(countReply('').bodyWords).toBe(0)
    })

    it('counts each Han / kana character as a word', () => {
        expect(countReply('你好世界').bodyWords).toBe(4)
        expect(countReply('こんにちは').bodyWords).toBe(5)
        // Mixed: "東京に" = 3 characters, "行く" = 2
        expect(countReply('東京に 行く').bodyWords).toBe(5)
        // Hangul stays one word per eojeol
        expect(countReply('한국어는 띄어쓰기로').bodyWords).toBe(2)
    })

    it('does not count symbol-only runs or markup', () => {
        expect(countReply('하나 --- 둘 ** …').bodyWords).toBe(2)
        expect(countReply('<p>하나 둘</p> <b>셋</b>').bodyWords).toBe(3)
        expect(countReply('*웃으며* "안녕"').bodyWords).toBe(2)
        expect(countReply('하나<!-- pm:think:v1:s:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA -->둘').bodyWords).toBe(2)
    })

    it('keeps a plain "<" as text', () => {
        expect(countReply('a < b').bodyWords).toBe(2)
        expect(countReply('3 <3 하트').bodyWords).toBe(3)
    })
})

describe('thinking apart from the answer', () => {
    it('Gemini / built-in style closed <Thoughts> block', () => {
        const c = countReply('<Thoughts>\n\n생각 하나 둘\n\n</Thoughts>\n\n답은 이것')
        expect(c).toMatchObject({ thinkingWords: 3, bodyWords: 2, thinkingOpen: false })
    })

    it('Anthropic / Yumi style open block while thinking', () => {
        const c = countReply('<Thoughts>\n\nstill thinking here')
        expect(c).toMatchObject({ thinkingWords: 3, bodyWords: 0, thinkingOpen: true })
    })

    it('<think> tags and the plugin chain-of-thought <details>', () => {
        expect(countReply('<think>a b</think>c').thinkingWords).toBe(2)
        const yumi = '<details data-pm-thinking="v1" data-pm-think-id="x"><summary>생각의 사슬</summary>\n\n도구를 <details><summary>s</summary>안</details> 부른다\n\n</details>\n\n답'
        const c = countReply(yumi)
        expect(c.bodyWords).toBe(1)
        expect(c.thinkingWords).toBe(6) // 생각의 사슬 도구를 s 안 부른다
        expect(c.thinkingOpen).toBe(false)
        // An ordinary <details> is part of the answer
        expect(countReply('<details><summary>요약</summary>본문</details>').bodyWords).toBe(2)
    })
})

describe('incremental counting', () => {
    function stream(parts: string[]): ReplyCounts[] {
        const c = new ReplyCounter()
        let text = ''
        return parts.map(p => { text += p; return c.update(text) })
    }

    it('matches a one-shot count while the text grows chunk by chunk', () => {
        const full = '<Thoughts>\n\n먼저 상황을 본다. ' + '생각 '.repeat(3000) + '\n</Thoughts>\n\n' + '본문 단어 '.repeat(5000) + '東京'
        const c = new ReplyCounter()
        let last: ReplyCounts | undefined
        for (let i = 0; i < full.length; i += 37) last = c.update(full.slice(0, i))
        last = c.finish(full)
        expect(last).toEqual(countReply(full))
    })

    it('waits for a tag that is still arriving', () => {
        const counts = stream(['하나 <Tho', 'ughts>둘'])
        expect(counts[0]).toMatchObject({ bodyWords: 1, thinkingWords: 0 })
        expect(counts[1]).toMatchObject({ bodyWords: 1, thinkingWords: 1, thinkingOpen: true })
    })

    it('handles a rewritten tail (Gemini closes the block on every chunk)', () => {
        const c = new ReplyCounter()
        const g = (thoughts: string, content: string) => (thoughts ? `<Thoughts>\n\n${thoughts}\n\n</Thoughts>\n\n` : '') + content
        let thoughts = ''
        for (let i = 0; i < 2000; i++) {
            thoughts += `생각${i} `
            c.update(g(thoughts, ''))
        }
        expect(c.counts()).toMatchObject({ thinkingWords: 2000, bodyWords: 0 })
        let content = ''
        for (let i = 0; i < 2000; i++) {
            content += `답${i} `
            c.update(g(thoughts, content))
        }
        expect(c.counts()).toEqual(countReply(g(thoughts, content)))
        // A completely different text starts over.
        expect(c.update('새 글').bodyWords).toBe(2)
    })
})

describe('phase transitions: waiting -> thinking -> responding -> (end)', () => {
    function phases(parts: string[]): ReplyPhase[] {
        const c = new ReplyCounter()
        let text = ''
        let phase: ReplyPhase = 'waiting'
        let prev: ReplyCounts | undefined
        const out: ReplyPhase[] = []
        for (const p of parts) {
            text += p
            const counts = c.update(text)
            phase = phaseFromCounts(prev, counts, phase)
            prev = counts
            out.push(phase)
        }
        return out
    }

    it('stream with thinking then answer', () => {
        expect(phases(['<Thoughts>\n\n', '생각 ', '더 생각', '\n</Thoughts>\n\n', '답', ' 계속'])).toEqual([
            'thinking', 'thinking', 'thinking', 'thinking', 'responding', 'responding',
        ])
    })

    it('stream without thinking goes straight to responding', () => {
        expect(phases(['', '안녕', '하세요'])).toEqual(['waiting', 'responding', 'responding'])
    })

    it('thinking hidden by the provider: nothing until the answer', () => {
        expect(phases(['', '', '답'])).toEqual(['waiting', 'waiting', 'responding'])
    })

    it('Gemini rewrite keeps thinking while only thoughts grow', () => {
        const c = new ReplyCounter()
        const steps = ['<Thoughts>\n\n가\n\n</Thoughts>\n\n', '<Thoughts>\n\n가 나\n\n</Thoughts>\n\n', '<Thoughts>\n\n가 나\n\n</Thoughts>\n\n답']
        let phase: ReplyPhase = 'waiting'
        let prev: ReplyCounts | undefined
        const seen: ReplyPhase[] = []
        for (const s of steps) {
            const n = c.update(s)
            phase = phaseFromCounts(prev, n, phase)
            prev = n
            seen.push(phase)
        }
        expect(seen).toEqual(['thinking', 'thinking', 'responding'])
    })
})
