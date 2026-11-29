// Words of a reply read from the model's own response bytes (0.6.3).
//
// A provider plugin (Yumi and others) fetches the model through the app
// (nativeFetch) and may hand the reply back to the app only at the end, or
// not hand over its thinking at all. The response body it receives still
// passes through the app, so the generation card reads a copy of it on the
// side and pulls the text out of the shapes model APIs stream in:
//  - Gemini / Vertex: SSE (`?alt=sse`) or a streamed JSON array, text in
//    candidates[0].content.parts[].text; a part with `thought: true` is thinking;
//  - OpenAI compatible: choices[0].delta.content (message.content when whole),
//    reasoning_content / reasoning are thinking; Responses API output_text /
//    reasoning deltas;
//  - Anthropic: content_block_delta text_delta / thinking_delta (content blocks
//    when whole).
// Anything else is not counted (the card keeps showing the bytes received).
// The reader only looks: the plugin's own copy of the body is untouched.
import { ReplyCounter, type ReplyCounts } from './replyCounter'

export interface UpstreamCounts extends ReplyCounts {
    /** A known model response shape was seen (the counts mean something). */
    known: boolean
}

/** Give up on a body that showed no known shape in this many characters. */
const DETECT_LIMIT = 256 * 1024
/** One JSON item or SSE event larger than this is skipped (not buffered). */
const ITEM_LIMIT = 8 * 1024 * 1024

type Mode = 'detect' | 'sse' | 'json' | 'off'

export class UpstreamReplyReader {
    private decoder = new TextDecoder()
    private mode: Mode = 'detect'
    private pending = ''
    private seenChars = 0
    // SSE
    private dataLines: string[] = []
    private dataSize = 0
    // JSON item scanner
    private depth = 0
    private inString = false
    private escaped = false
    private topArray = false
    private started = false
    private itemStart = -1
    private skipping = false
    // Text pulled out so far
    private body = ''
    private thinking = ''
    private lastKind: 'body' | 'thinking' | undefined
    private bodyCounter = new ReplyCounter()
    private thinkingCounter = new ReplyCounter()
    known = false

    get active(): boolean {
        return this.mode !== 'off'
    }

    /** Bytes of the response body as they arrive. Never throws. */
    feed(chunk: Uint8Array | undefined): void {
        if (this.mode === 'off' || !chunk || chunk.byteLength === 0) return
        try {
            this.feedText(this.decoder.decode(chunk, { stream: true }))
        } catch {
            this.stop()
        }
    }

    /** The body ended: settle what is still buffered. Never throws. */
    end(): void {
        if (this.mode === 'off') return
        try {
            this.feedText(this.decoder.decode())
            if (this.mode === 'sse') {
                if (this.pending) this.sseLine(this.pending)
                this.pending = ''
                this.dispatchEvent()
            }
        } catch {
            this.stop()
        }
    }

    /** Decoded text (also for tests). */
    feedText(text: string): void {
        if (this.mode === 'off' || !text) return
        this.seenChars += text.length
        if (this.mode === 'detect') {
            this.pending += text
            const m = /\S/.exec(this.pending)
            if (!m) return
            const first = this.pending.charCodeAt(m.index)
            // gzip / zip magic or other binary: not ours to read.
            if (first === 0x1f || first === 0xfffd || first < 9) return this.stop()
            if (first === 91 /* [ */ || first === 123 /* { */) {
                this.mode = 'json'
                const rest = this.pending.slice(m.index)
                this.pending = ''
                this.jsonText(rest)
            } else {
                this.mode = 'sse'
                const rest = this.pending
                this.pending = ''
                this.sseText(rest)
            }
        } else if (this.mode === 'sse') {
            this.sseText(text)
        } else {
            this.jsonText(text)
        }
        if (!this.known && this.seenChars > DETECT_LIMIT) this.stop()
    }

    /** Words so far: answer, and thinking apart. */
    counts(final = false): UpstreamCounts {
        const b = this.bodyCounter.update(this.body, final)
        const t = this.thinkingCounter.update(this.thinking, final)
        return {
            known: this.known,
            bodyWords: b.bodyWords,
            thinkingWords: b.thinkingWords + t.bodyWords + t.thinkingWords,
            bodyChars: b.bodyChars,
            thinkingChars: b.thinkingChars + t.bodyChars + t.thinkingChars,
            thinkingOpen: b.thinkingOpen || (this.lastKind === 'thinking' && b.bodyChars === 0),
        }
    }

    /** The text pulled out so far (tests, debugging). */
    text(): { body: string, thinking: string } {
        return { body: this.body, thinking: this.thinking }
    }

    private stop(): void {
        this.mode = 'off'
        this.pending = ''
        this.dataLines = []
    }

    // ─── SSE ────────────────────────────────────────────────────────────────

    private sseText(text: string): void {
        let buf = this.pending + text
        let start = 0
        for (;;) {
            const nl = buf.indexOf('\n', start)
            if (nl < 0) break
            let line = buf.slice(start, nl)
            if (line.endsWith('\r')) line = line.slice(0, -1)
            this.sseLine(line)
            start = nl + 1
        }
        buf = buf.slice(start)
        // A line this long with no newline is not an event stream we know.
        if (buf.length > ITEM_LIMIT) return this.stop()
        this.pending = buf
    }

    private sseLine(line: string): void {
        if (line === '') return this.dispatchEvent()
        if (line.startsWith('data:')) {
            const value = line.charCodeAt(5) === 32 ? line.slice(6) : line.slice(5)
            // One complete JSON per data line (the usual case, and servers
            // that leave out the blank line between events): read it now.
            if (this.dataLines.length === 0) {
                const parsed = parseIfComplete(value)
                if (parsed !== undefined) { this.read(parsed); return }
            }
            this.dataSize += value.length
            if (this.dataSize > ITEM_LIMIT) { this.dataLines = []; this.dataSize = 0; return }
            this.dataLines.push(value)
        }
        // event:, id:, retry:, comments: nothing to read.
    }

    private dispatchEvent(): void {
        if (this.dataLines.length === 0) return
        const data = this.dataLines.join('\n')
        this.dataLines = []
        this.dataSize = 0
        const trimmed = data.trim()
        if (!trimmed || trimmed === '[DONE]') return
        this.item(trimmed)
    }

    // ─── JSON array / object stream ─────────────────────────────────────────

    private jsonText(text: string): void {
        const base = this.pending.length
        const buf = this.pending + text
        let i = base
        let itemStart = this.itemStart
        for (; i < buf.length; i++) {
            const c = buf.charCodeAt(i)
            if (this.inString) {
                if (this.escaped) this.escaped = false
                else if (c === 92 /* \ */) this.escaped = true
                else if (c === 34 /* " */) this.inString = false
                continue
            }
            if (c === 34) { this.inString = true; continue }
            if (c === 91 /* [ */ || c === 123 /* { */) {
                if (!this.started) {
                    this.started = true
                    if (c === 91) { this.topArray = true; this.depth = 1; continue }
                }
                const itemDepth = this.topArray ? 1 : 0
                if (this.depth === itemDepth && c === 123) { itemStart = i; this.skipping = false }
                this.depth++
                continue
            }
            if (c === 93 /* ] */ || c === 125 /* } */) {
                this.depth = Math.max(0, this.depth - 1)
                const itemDepth = this.topArray ? 1 : 0
                if (this.depth === itemDepth && itemStart >= 0 && c === 125) {
                    if (!this.skipping) this.item(buf.slice(itemStart, i + 1))
                    itemStart = -1
                    this.skipping = false
                }
            }
        }
        // Keep only the item still open (or nothing). An item too big to hold
        // is skipped: its structure is still followed, its text is dropped.
        if (itemStart >= 0 && !this.skipping && buf.length - itemStart > ITEM_LIMIT) this.skipping = true
        if (itemStart >= 0 && !this.skipping) {
            this.pending = buf.slice(itemStart)
            this.itemStart = 0
        } else {
            this.pending = ''
            this.itemStart = itemStart >= 0 ? 0 : -1
        }
    }

    // ─── Shapes ─────────────────────────────────────────────────────────────

    private item(json: string): void {
        let value: unknown
        try { value = JSON.parse(json) } catch { return }
        this.read(value)
    }

    private read(value: unknown): void {
        if (Array.isArray(value)) {
            for (const v of value) this.read(v)
            return
        }
        if (!value || typeof value !== 'object') return
        const o = value as Record<string, any>
        // Gemini / Vertex (also wrapped as { response: {...} })
        const gemini = Array.isArray(o.candidates) ? o : (o.response && Array.isArray(o.response.candidates) ? o.response : null)
        if (gemini) {
            this.known = true
            const parts = gemini.candidates[0]?.content?.parts
            if (Array.isArray(parts)) {
                for (const p of parts) {
                    if (p && typeof p.text === 'string') this.add(p.text, p.thought === true)
                }
            }
            return
        }
        // OpenAI chat completions (stream chunk or whole)
        if (Array.isArray(o.choices)) {
            this.known = true
            const c = o.choices[0]
            const d = c?.delta ?? c?.message
            if (d && typeof d === 'object') {
                const reasoning = typeof d.reasoning_content === 'string' ? d.reasoning_content : typeof d.reasoning === 'string' ? d.reasoning : ''
                if (reasoning) this.add(reasoning, true)
                if (typeof d.content === 'string') this.add(d.content, false)
            } else if (typeof c?.text === 'string') {
                this.add(c.text, false)
            }
            return
        }
        const type = typeof o.type === 'string' ? o.type : ''
        // Anthropic Messages
        if (type === 'content_block_delta') {
            this.known = true
            const d = o.delta
            if (d?.type === 'text_delta' && typeof d.text === 'string') this.add(d.text, false)
            else if (d?.type === 'thinking_delta' && typeof d.thinking === 'string') this.add(d.thinking, true)
            return
        }
        if (type === 'content_block_start') {
            this.known = true
            const b = o.content_block
            if (b?.type === 'text' && typeof b.text === 'string') this.add(b.text, false)
            else if (b?.type === 'thinking' && typeof b.thinking === 'string') this.add(b.thinking, true)
            return
        }
        if (type === 'message_start' || type === 'message_delta' || type === 'message_stop' || type === 'content_block_stop' || type === 'ping') {
            this.known = true
            return
        }
        if (type === 'message' && Array.isArray(o.content)) {
            this.known = true
            for (const b of o.content) {
                if (b?.type === 'text' && typeof b.text === 'string') this.add(b.text, false)
                else if (b?.type === 'thinking' && typeof b.thinking === 'string') this.add(b.thinking, true)
            }
            return
        }
        // OpenAI Responses API
        if (type.startsWith('response.')) {
            this.known = true
            if (type === 'response.output_text.delta' && typeof o.delta === 'string') this.add(o.delta, false)
            else if ((type === 'response.reasoning_summary_text.delta' || type === 'response.reasoning_text.delta') && typeof o.delta === 'string') this.add(o.delta, true)
            return
        }
    }

    private add(text: string, thinking: boolean): void {
        if (!text) return
        if (thinking) this.thinking += text
        else this.body += text
        if (/\S/.test(text)) this.lastKind = thinking ? 'thinking' : 'body'
    }
}

function parseIfComplete(value: string): unknown {
    const s = value.trim()
    if (s.length < 2) return undefined
    const a = s.charCodeAt(0), z = s.charCodeAt(s.length - 1)
    if (!((a === 123 && z === 125) || (a === 91 && z === 93))) return undefined
    try { return JSON.parse(s) } catch { return undefined }
}
