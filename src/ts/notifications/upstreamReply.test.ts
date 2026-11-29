import { describe, expect, it } from 'vitest'
import { UpstreamReplyReader } from './upstreamReply'

const enc = new TextEncoder()

/** Feed `text` as bytes cut every `step` bytes (cuts land inside UTF-8 characters and JSON). */
function feedBytes(r: UpstreamReplyReader, text: string, step: number) {
    const bytes = enc.encode(text)
    for (let i = 0; i < bytes.length; i += step) r.feed(bytes.subarray(i, i + step))
}

function read(text: string, step = 7) {
    const r = new UpstreamReplyReader()
    feedBytes(r, text, step)
    r.end()
    return r
}

const gem = (parts: { text: string, thought?: boolean }[], extra = {}) => ({ candidates: [{ content: { role: 'model', parts }, index: 0 }], ...extra })

const geminiEvents = [
    gem([{ text: '**생각 정리**\n\n사용자는 인사를 했다', thought: true }]),
    gem([{ text: ' 짧게 답하자', thought: true }]),
    gem([{ text: '안녕하세요! 오늘 ' }]),
    gem([{ text: '기분은 어떠세요?' }]),
    gem([{ text: '' }], { usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 8, thoughtsTokenCount: 40 } }),
]

describe('upstream reply reader: Gemini / Vertex', () => {
    it('SSE (alt=sse): thought parts are thinking, the rest is the answer', () => {
        const sse = geminiEvents.map(e => `data: ${JSON.stringify(e)}\r\n\r\n`).join('')
        for (const step of [1, 3, 7, 64, 100000]) {
            const r = read(sse, step)
            const c = r.counts(true)
            expect(c.known).toBe(true)
            expect(r.text().thinking).toBe('**생각 정리**\n\n사용자는 인사를 했다 짧게 답하자')
            expect(r.text().body).toBe('안녕하세요! 오늘 기분은 어떠세요?')
            expect(c.thinkingWords).toBe(7)
            expect(c.bodyWords).toBe(4)
        }
    })

    it('streamed JSON array (no alt=sse)', () => {
        const arr = '[' + geminiEvents.map(e => JSON.stringify(e, null, 2)).join('\r\n,\r\n') + ']'
        for (const step of [1, 5, 33, 100000]) {
            const r = read(arr, step)
            expect(r.counts(true)).toMatchObject({ known: true, bodyWords: 4, thinkingWords: 7 })
        }
    })

    it('whole generateContent response and the { response } wrapper', () => {
        expect(read(JSON.stringify(gem([{ text: '생각', thought: true }, { text: '한 번에 온 답' }]))).counts(true))
            .toMatchObject({ known: true, bodyWords: 4, thinkingWords: 1 })
        expect(read(`data: ${JSON.stringify({ response: gem([{ text: '감싼 답' }]) })}\n\n`).counts(true))
            .toMatchObject({ known: true, bodyWords: 2 })
    })

    it('live phase: thinking open while only thought parts came', () => {
        const r = new UpstreamReplyReader()
        r.feedText(`data: ${JSON.stringify(geminiEvents[0])}\n\n`)
        expect(r.counts()).toMatchObject({ known: true, thinkingOpen: true, bodyChars: 0 })
        r.feedText(`data: ${JSON.stringify(geminiEvents[2])}\n\n`)
        expect(r.counts()).toMatchObject({ thinkingOpen: false, bodyWords: 2 })
    })

    it('a chunk cut in the middle of an event counts only what is complete', () => {
        const r = new UpstreamReplyReader()
        const e1 = `data: ${JSON.stringify(gem([{ text: '첫 조각 ' }]))}\n\n`
        const e2 = `data: ${JSON.stringify(gem([{ text: '둘째 조각 입니다' }]))}\n\n`
        r.feedText(e1 + e2.slice(0, 30))
        expect(r.counts().bodyWords).toBe(2)
        r.feedText(e2.slice(30))
        expect(r.counts().bodyWords).toBe(5)

        const a = new UpstreamReplyReader()
        const arr = '[' + JSON.stringify(gem([{ text: '하나 둘 ' }])) + ',' + JSON.stringify(gem([{ text: '셋 "넷" {다섯}' }])) + ']'
        const cut = arr.indexOf('셋') + 3
        a.feedText(arr.slice(0, cut))
        expect(a.counts().bodyWords).toBe(2)
        a.feedText(arr.slice(cut))
        expect(a.counts().bodyWords).toBe(5)
    })
})

describe('upstream reply reader: OpenAI compatible', () => {
    const chunk = (delta: object) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`
    it('reasoning_content / reasoning, then content, [DONE]', () => {
        const sse = chunk({ role: 'assistant' }) + chunk({ reasoning_content: '생각 하나 ' }) + chunk({ reasoning: '둘 ' })
            + chunk({ content: 'Hello there, ' }) + chunk({ content: '친구야' }) + 'data: [DONE]\n\n'
        const c = read(sse, 9).counts(true)
        expect(c).toMatchObject({ known: true, thinkingWords: 3, bodyWords: 3 })
    })
    it('content with inline <think> (DeepSeek style) counts as thinking', () => {
        const c = read(chunk({ content: '<think>속 생각</think>' }) + chunk({ content: '겉 답' })).counts(true)
        expect(c).toMatchObject({ thinkingWords: 2, bodyWords: 2 })
    })
    it('whole chat.completion and the Responses API', () => {
        expect(read(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '통째 답 세 단어', reasoning_content: '생각' } }] })).counts(true))
            .toMatchObject({ known: true, bodyWords: 4, thinkingWords: 1 })
        const resp = [
            { type: 'response.created', response: {} },
            { type: 'response.reasoning_summary_text.delta', delta: '요약 생각' },
            { type: 'response.output_text.delta', delta: '응답 본문' },
        ].map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('')
        expect(read(resp).counts(true)).toMatchObject({ known: true, thinkingWords: 2, bodyWords: 2 })
    })
})

describe('upstream reply reader: Anthropic', () => {
    it('thinking_delta then text_delta', () => {
        const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`
        const sse = ev('message_start', { message: {} })
            + ev('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '' } })
            + ev('content_block_delta', { index: 0, delta: { type: 'thinking_delta', thinking: 'Let me think ' } })
            + ev('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'abc' } })
            + ev('content_block_stop', { index: 0 })
            + ev('content_block_start', { index: 1, content_block: { type: 'text', text: '' } })
            + ev('content_block_delta', { index: 1, delta: { type: 'text_delta', text: '네, 알겠습니다.' } })
            + ev('message_stop', {})
        expect(read(sse, 11).counts(true)).toMatchObject({ known: true, thinkingWords: 3, bodyWords: 2 })
    })
})

describe('upstream reply reader: not ours', () => {
    it('unknown JSON, plain text, HTML and errors are not counted', () => {
        expect(read(JSON.stringify({ error: { code: 429, message: 'Resource exhausted words words' } })).counts(true)).toMatchObject({ known: false, bodyWords: 0 })
        expect(read('Hello this is just text\n').counts(true)).toMatchObject({ known: false, bodyWords: 0 })
        expect(read('<html><body>Bad gateway</body></html>').counts(true)).toMatchObject({ known: false, bodyWords: 0 })
        expect(read('data: {"foo":"bar"}\n\n').counts(true).known).toBe(false)
    })
    it('binary (gzip magic) stops the reader', () => {
        const r = new UpstreamReplyReader()
        r.feed(new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0]))
        expect(r.active).toBe(false)
        expect(r.counts(true).known).toBe(false)
    })
    it('gives up after a long body with no known shape', () => {
        const r = new UpstreamReplyReader()
        r.feedText('x'.repeat(300 * 1024))
        expect(r.active).toBe(false)
    })
    it('a broken event does not stop later ones', () => {
        const r = read('data: {"candidates":[{"content":{"parts":[{"text":"깨진\n\ndata: ' + JSON.stringify(gem([{ text: '멀쩡한 답' }])) + '\n\n')
        expect(r.counts(true)).toMatchObject({ known: true, bodyWords: 2 })
    })
})

describe('upstream reply reader: cost', () => {
    it('a long Gemini stream fed in small pieces stays cheap', () => {
        const r = new UpstreamReplyReader()
        const started = process.hrtime.bigint()
        for (let i = 0; i < 20000; i++) {
            r.feed(enc.encode(`data: ${JSON.stringify(gem([{ text: `단어${i} ` }]))}\r\n\r\n`))
            if (i % 50 === 0) r.counts()
        }
        r.end()
        expect(r.counts(true).bodyWords).toBe(20000)
        expect(Number(process.hrtime.bigint() - started) / 1e6).toBeLessThan(3000)
    })
})
