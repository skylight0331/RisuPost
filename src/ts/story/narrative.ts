import { coverArt } from './artBlocks'
import { transcript, hiddenField } from './transcript'
import { styledText, picturePattern } from './stageNotation'

// Mask with spaces, retaining UTF-16 offsets and all line breaks. No raw HTML,
// macros, private reasoning or code is interpreted in any of the story views.
const mask = (s: string) => s.replace(/[^\n\r]/g, ' ')
const privateTags = new Set([
    'think',
    'thinking',
    'thought',
    'thoughts',
    'analysis',
    'script',
    'style',
    'reasoning',
    'details',
    'hidden',
    'iframe',
    'template',
    'noscript',
    'object',
    'svg',
    'textarea',
    'button',
    'select',
    'audio',
    'video',
    'canvas',
    'dm-memo',
    'dm_memo',
    'dmmemo',
    'gm-memo',
    'memo',
    'scratchpad',
    'private',
    'internal',
    'instruction',
    'instructions',
    'system',
    'ooc',
    'prompt',
    'negative_prompt',
    'negative-prompt',
    'image_prompt',
    'scene_prompt',
    'image-prompt',
    'asset_prompt',
    'illustration',
    'imgprompt',
    'director',
    'tool_call',
    'tool_result',
    'function_call',
    'status',
    'statusbar',
    'status-window',
    'status_window',
    'statblock',
    'hud',
    'stats',
    'inventory',
    'quest-log',
    'questlog',
    '상태창',
    '상태표',
    '소지품',
    'metadata',
    'memory',
    'summary',
    'lorebook',
    'updatevariable',
    'variableupdate',
    'variables',
    'choices',
    'options',
    'suggestions',
    'reply-options',
    'plugin',
    's2d',
    's2d-vn',
    'vn-scene',
    'fx',
    'sfx',
    'bg',
    'bgm',
    'sound',
    'soundeffect',
    'asset'
])
const voidTags = new Set([
    'br',
    'hr',
    'img',
    'input',
    'meta',
    'link',
    'source',
    'embed',
    'area',
    'base',
    'col',
    'param',
    'track',
    'wbr'
])
// Pair nested hidden elements and macros before reading paragraphs. A single
// non-greedy regex resumes in the middle of a nested thought or conditional.
// Incomplete blocks stay masked through the end (also while a reply streams).
function maskRegions(text: string, pattern: RegExp, token: (match: RegExpExecArray, stack: string[]) => void | false) {
    const result: string[] = []
    const stack: string[] = []
    let start = 0,
        pos = 0
    for (const match of text.matchAll(pattern)) {
        if (!stack.length) start = match.index
        if (token(match, stack) === false || stack.length) continue
        const end = match.index + match[0].length
        result.push(text.slice(pos, start), mask(text.slice(start, end)))
        pos = end
    }
    result.push(text.slice(pos, stack.length ? start : text.length))
    if (stack.length) result.push(mask(text.slice(start)))
    return result.join('')
}
// Recognise escaped tag delimiters without decoding the surrounding prose.
// The padding keeps source coordinates stable, even across a mixed raw/escaped
// pair. Avoid passing synthetic markup to any HTML parser.
function maskEscaped(text: string) {
    if (!text.includes('&')) return text
    const tags =
        /&(?:lt|#0*60|#x0*3c);(\/?)([\p{L}][\p{L}\d_.:-]{0,120})(?=[\s/&])((?:(?!&(?:gt|#0*62|#x0*3e);)[^<>\n]){0,1500})&(?:gt|#0*62|#x0*3e);/giu
    return text.replace(tags, (raw, closing, tag, attrs) => {
        const token = '<' + closing + tag + (/\/\s*$/.test(attrs) ? '/>' : '>')
        return token.padEnd(raw.length)
    })
}
function maskMarkup(text: string) {
    if (!text.includes('<')) return text
    const paired = new Set(Array.from(text.matchAll(/<\/([\p{L}][\p{L}\d_:.-]*)\s*>/gu), (m) => m[1].toLowerCase()))
    // Opening tags may contain a quoted ">" or a multiline attribute.
    const pattern =
        /<!--[\s\S]*?(?:-->|$)|<(\/?)([\p{L}][\p{L}\d_:.-]*)(?=[\s/>]|$)(?:[^<>"']|"[^"]*"|'[^']*')*(?:>|$)|<![^>]*>/giu
    return maskRegions(text, pattern, ([raw, end, tag], stack) => {
        if (!tag) return
        const name = tag.toLowerCase()
        if (end) {
            if (stack.at(-1) === name) stack.pop()
            return
        }
        if (voidTags.has(name) || /\/\s*>$/.test(raw)) return
        if (
            privateTags.has(name) ||
            (!proseElements.has(name) && (paired.has(name) || /^\w+[-_:][\w:.-]+$/.test(name))) ||
            /^(?:dm|gm|risu|s2d|plugin)[-_:](?:memo|note|state|status|config|prompt|data|cmd|command|meta|sys|log|scene|effect|memory|info)\b/.test(
                name
            ) ||
            /(?:class|id|data-type)\s*=\s*["'][^"']*\b(?:dm-memo|status(?:[-_]?(?:bar|window|panel|box|screen|card|hud))?|plugin-data|hidden-prompt|s2d-vn)\b/i.test(
                raw
            ) ||
            stack.at(-1) === name ||
            /\shidden(?:\s|>|=)|aria-hidden\s*=\s*["']?true|display\s*:\s*none|visibility\s*:\s*hidden/i.test(raw)
        )
            stack.push(name)
    })
}
function maskPluginFrames(text: string) {
    if (!/(?:<\||<<|\{%|<%|\{\{\/)/.test(text)) return text
    // Pair controls before ordinary HTML and macros consume their delimiters.
    // Keep each syntax in its own namespace, including inside another frame.
    const frame =
        /(<\||<<|\{%|<%|\{\{)[ \t]*(\/|#|end[ \t]+)?([\p{L}][\p{L}\d_.:-]{0,90})(?:[ \t|=][^<>{}\r\n]{0,800}?)?[ \t]*(\|>|>>|%\}|%>|\}\})/giu
    const pairs = { '<|': '|>', '<<': '>>', '{%': '%}', '<%': '%>', '{{': '}}' }
    const closes = new Set<string>()
    const key = (tag: string, name: string) => tag + name.toLowerCase()
    for (const [, tag, slash, name, close] of text.matchAll(frame)) {
        if (slash && slash !== '#' && pairs[tag] === close) closes.add(key(tag, name))
    }
    return maskRegions(text, frame, ([, tag, slash, name, close], stack) => {
        const id = key(tag, name)
        if (pairs[tag] !== close) return false
        // Leave ordinary inline macros and block macros to the balanced
        // reader below; they may contain arbitrary nested expressions.
        if (tag === '{{' && (!closes.has(id) || slash === '#' || (stack.at(-1) !== id && slash))) return false
        if (slash && slash !== '#') {
            if (stack.at(-1) === id) stack.pop()
        } else if (closes.has(id) && !proseElements.has(name.toLowerCase())) stack.push(id)
    })
}
function maskMacros(text: string) {
    if (!text.includes('{{')) return text
    const closed = new Set(Array.from(text.matchAll(/\{\{\/([\p{L}\d_.-]+)(?=::|\s|\})/gu), (m) => m[1].toLowerCase()))
    return maskRegions(text, /\{\{(?:([#/])([\p{L}\d_.-]+)(?=::|\s|\}))?|\}\}/gu, ([raw, mark, command], stack) => {
        if (raw === '}}') {
            if (stack.at(-1) === '{') stack.pop()
            return
        }
        const key = command?.toLowerCase()
        if (
            mark === '#' &&
            (closed.has(key) ||
                [
                    'if',
                    'when',
                    'each',
                    'unless',
                    'pure',
                    'func',
                    'function',
                    'for',
                    'if_pure',
                    'if_keep',
                    'each_pure'
                ].includes(key))
        )
            stack.push(key)
        if (mark === '/' && stack.at(-1) === key) stack.pop()
        stack.push('{')
    })
}

// A plugin can choose any namespace. Recognize envelopes and machine syntax,
// without a dictionary of plugin IDs. HTML formatting and prose containers
// retain their body. Unknown paired elements are data, not visible markup.
const proseElements = new Set(
    (
        'p br div span a em strong i s b u ins del strike q cite mark small ruby rt rp rb code pre sup sub time bdi bdo kbd samp var ' +
        'article main aside header footer section nav figure figcaption address label abbr dfn blockquote lg line table caption thead tbody tfoot tr th td ' +
        'ul ol li dl dt dd h1 h2 h3 h4 h5 h6 center font picture html body big summary dialog story novel passage ' +
        'text content prose output response narrative narration narrator action description dialogue dialogue-line speech say speaker quote char user message chat scene chapter ' +
        '서술 독백 묘사 대사 지문 본문 행동 소설 문자 속마음'
    ).split(' ')
)
/** Only allow user-selected extra status labels on opaque extension
 * envelopes. Never promote an editorial, private or narrative container. */
export function validExtraPanelTag(name: string) {
    const key = name?.trim().toLowerCase()
    if (!key || !/^[\p{L}][\p{L}\d_:.-]{1,47}$/u.test(key)) return false
    return (
        !privateTags.has(key) &&
        !proseElements.has(key) &&
        !voidTags.has(key) &&
        !/(?:private|prompt|secret|system|thought|analysis|reason|internal|hidden|think|memo|instruct|metadata|memory|command|script|tool|ooc|(?:^|[-_])[dg]m[-_]|비밀|메모|생각|명령|지시|기억|시스템)/i.test(
            key
        )
    )
}
function maskEnvelopes(text: string) {
    if (text.includes('[') || text.includes('【')) {
        // Look for paired, optionally parameterised frames rather than
        // enumerating plugin names. A lone [문자] or [시점] is part of a story.
        const pattern =
            /(?:\[{1,2}|【)(\/?)([\p{L}][\p{L}\d_:.-]{0,92})(?:[ \t]+([^\[\]【】\r\n]{0,1500}))?(?:\]{1,2}|】)/gu
        const closes = new Set<string>()
        for (const [, end, name, attrs] of text.matchAll(pattern)) {
            if (end || /^(?:stop|end)$/i.test(attrs?.trim())) closes.add(name.toLowerCase())
        }
        text = maskRegions(text, pattern, ([, end, tag, params], stack) => {
            const name = tag.toLowerCase()
            const attrs = params?.trim() ?? ''
            const opening = /^(?:start|begin)$/i.test(attrs)
            const closing = !!end || /^(?:stop|end)$/i.test(attrs)
            if (proseElements.has(name)) return closes.has(name) ? undefined : false
            if (!closes.has(name) && !opening && !closing) {
                if (!/^(?:[\w.:-]+\s*=\s*\S+|--?[a-z]\w*\b)/i.test(attrs)) return false
            } else if (closing) {
                if (stack.at(-1) === name) stack.pop()
            } else if (!/\/$/.test(attrs)) stack.push(name)
        })
    }
    return text
        .replace(
            /\[\[[^\]\n]{1,1800}\]\]|(?:\[|【)\s*[@$#!]?[a-z][\w.:-]{1,62}(?:\s*(?:::|=>|=|\||\/|@|;|->)\s*[^】\]\n]+|\s*:\s*(?:[a-z0-9_./#,-]+(?:[ \t,]+[a-z0-9_./#,-]+)*|[^】\]\n]*=[^】\]\n]*))\s*(?:\]|】)/gi,
            mask
        )
        .replace(
            /(?:\*{1,2}|\x60)(?:[a-z][\w.]{0,52}(?:[-_:|=/#@][a-z0-9_./+,:=-]+)+(?:[|: \t=][^*\x60\r\n]{0,1000})?|[a-z][\w.:-]{0,45}\([^\r\n*)]{0,700}\))(?:\*{1,2}|\x60)/gi,
            mask
        )
        .replace(
            /(?:<\|[^|\n]{1,256}\|>|(?:\{\%|\(\(|\[\:)[@#/]?[a-z][\w.:-]*(?:[|=:/ \t][^\n]{0,800}?)?(?:\%\}|\)\)|\:\]))/gi,
            mask
        )
        .replace(
            /^[ \t]*(?:\/[a-z][\w:-]{1,52}(?:[ \t]+\S.*)?|[A-Za-z][A-Za-z0-9]*(?:[-_:.][A-Za-z0-9]+)+[ \t]*(?:=|:|->|\|)[^\r\n]*|[@!#$]?[A-Z][A-Z\d_]{2,40}(?:\.[a-z_]+)?[ \t]*(?:\([^()\n]*\)|=>[^\n]+|::[^\r\n]+|=[^\r\n]+)|[A-Za-z][\w.-]{1,48}[ \t]+[\w.-]+=(?:"[^"\n]*"|'[^'\n]*'|\S+)[^\r\n]*)[ \t]*$/gm,
            mask
        )
}

// Match *commands*, not arbitrary English or italic prose. Quoted dialogue,
// foreign proper names and Korean *roleplay* must survive unchanged.
const stageToken =
    /(?:\*{1,2}|<em>)(?:fx|sfx|sound|bgm|bg|camera|sprite|emotion|face|item|scene|pose|voice|asset|image|music|vfx)(?:[-_:|=][^*\r\n<>]{1,1024})?(?:\*{1,2}|<\/em>)/gi
const directive =
    /(?:\[{1,2}|【|<\|)\s*\/?(?:fx|vfx|sfx|bgm|bg|sound|music|scene[-_ ]?prompt|image[-_ ]?prompt|negative[-_ ]?prompt|illustration|img|asset|emotion|camera|sprite|char[-_ ]?prompt|prompt|director|ooc|dm[-_ ]?memo|system|plugin|metadata|status(?:bar)?|tool[-_ ]?call|setvar|instruction|endoftext|상태창|보조\s*지시)(?:\s*[:=|/-][^\]\r\n】<>]{0,4000})?\s*(?:\]{1,2}|】|\|>)/gi
const controlLine =
    /^[ \t]*(?:#{1,6}[ \t]*|[-*>][ \t]+)?(?:\*{0,2}(?:(?:system|developer|plugin|image|scene|asset|negative|visual|director|character|comfyui|nai|sd)[-_ ]?(?:instructions?|notes?|prompt|commands?|tags?|data)|dm[-_ ]?(?:memo|notes?)|ooc|prompt|sfx|vfx|bgm|fx|setvar|updatevariable|[A-Za-z]+_(?:command|prompt|directive))\*{0,2}[ \t]*[:：=|].*|\/(?:imagine|genimage|image|setvar|sfx|fx|bgm|sound|asset|emotion|bg|prompt|sendas|sys|note|trigger|cmd)(?:[ \t]+.*)?|(?:⏱️?|🕒)[ \t]*\[[^\r\n\]]*\]|<\|[a-z_]+\|>.*)[ \t]*$/gim
const metaBlock =
    /^[ \t]*#{1,6}[ \t]*(?:인풋\s*개선(?!\s*완료)|(?:director|plugin|system|image)[-_ ](?:notes?|instructions?|prompt)\b)[^\n]*\n[\s\S]*?(?=^[ \t]*#{1,6}\s|(?![\s\S]))/gim

function maskDirectives(text: string) {
    return text
        .replace(stageToken, mask)
        .replace(/<(상태창|상태표|명령어|메모|시스템메모)(?:\s[^>]*)?>[\s\S]*?(?:<\/\1\s*>|$)/gi, mask)
        .replace(metaBlock, mask)
        .replace(/^[ \t]*#{1,6}[ \t]*인풋\s*개선\s*완료.*$/gm, mask)
        .replace(controlLine, mask)
        .replace(directive, mask)
        .replace(/!\[[^\]\n]*\]\([^\n]*?\)|data:\S+|<\|[a-z_]+\|>/gi, mask)
        .replace(/\[([^\]\n]+)\]\(([^)\n]*)\)/g, (m, label) => ' ' + label + ' '.repeat(m.length - label.length - 1))
}

// Suppress JSON tool payloads amid prose without stripping ordinary braces.
// Scan each code unit once, including quoted braces inside a command.
function maskObjects(text: string) {
    if (!text.includes('{')) return text
    const slices: string[] = []
    let pos = 0
    const open = /\{[ \t\r\n]*"[^"\r\n]{1,128}"\s*:/g
    let match: RegExpExecArray
    while ((match = open.exec(text))) {
        let i = open.lastIndex,
            depth = 1,
            quote = false
        for (; i < text.length && depth; i++) {
            const c = text[i]
            if (quote && c === '\\') i++
            else if (c === '"') quote = !quote
            else if (!quote && c === '{') depth++
            else if (!quote && c === '}') depth--
        }
        slices.push(text.slice(pos, match.index), mask(text.slice(match.index, i)))
        pos = open.lastIndex = i
    }
    return slices.length ? slices.join('') + text.slice(pos) : text
}

export function safeText(raw: string) {
    if (!raw) return ''
    const content = scriptRows(raw)
    if (content) {
        const slices: string[] = []
        let pos = 0
        for (const { start, end, text } of content) {
            slices.push(mask(raw.slice(pos, start)), text.padEnd(end - start))
            pos = end
        }
        return slices.join('') + mask(raw.slice(pos))
    }
    return plain(raw)
}

function plain(raw: string) {
    const text = coverArt(raw).replace(
        /(?:^|\n)[ \t]*(\x60{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:(?:^|\n)[ \t]*\1[^\n]*|$)|$)/g,
        mask
    )
    const unstyled = styledText(text, (body, _tokens, _start, head) => ' '.repeat(head) + body + '  ')
    const markup = maskMarkup(
        maskPluginFrames(maskEscaped(unstyled.replace(stageToken, mask).replace(picturePattern, mask)))
    )
    return maskDirectives(maskEnvelopes(maskObjects(maskMacros(markup))))
}

/** Inline styling has zero width in prose. Never reintroduce characters
 * from the untrusted source. Remove only padding at known format markers. */
export function readableCopy(source: string, masked: string) {
    if (!source.includes('<') && !source.includes('[[')) return masked
    const markers: { from: number; to: number }[] = []
    for (const match of source.matchAll(
        /<\/?(?:i|b|u|em|strong|span|ruby|sup|sub|mark|small|s|del|ins|font)(?:[ \t]+[^<>]*)?>/gi
    ))
        markers.push({ from: match.index, to: match.index + match[0].length })
    styledText(source, (body, _keys, from, head) => {
        markers.push({ from, to: from + head }, { from: from + head + body.length, to: from + head + body.length + 2 })
        return body
    })
    if (!markers.length) return masked
    let start = 0
    const parts: string[] = []
    for (const { from, to } of markers.sort((a, b) => a.from - b.from)) {
        if (from < start || /\S/.test(masked.slice(from, to))) continue
        parts.push(masked.slice(start, from))
        start = to
    }
    return parts.join('') + masked.slice(start)
}

/** For builders that don't need to map text back to editor offsets. */
export function narrativeText(raw: string) {
    if (!raw) return ''
    const entries = scriptRows(raw)
    return entries
        ? entries.map((row) => row.text).join('\n')
        : readableCopy(raw, plain(raw))
              .replace(/[^\S\r\n]+/g, ' ')
              .replace(/[ \t]*\r?\n[ \t]*/g, '\n')
              .replace(/\n{3,}/g, '\n\n')
              .trim()
}

export type ScriptRow = {
    start: number
    end: number
    text: string
    speaker?: string
    guarded: true
    script: true
    scriptIndex: number
    category?: string
    image?: string
    background?: string
}

// Deliberately accept only explicit transcript fields. Never recursively walk
// state, instructions or a tool's response for things resembling dialogue.
export function scriptRows(
    raw: string,
    visit?: (row: Record<string, unknown>, value: string, entry: ScriptRow) => void
): ScriptRow[] | null {
    if (!raw) return null
    if (!raw.includes('{')) return null
    const fields = transcript(coverArt(raw), plain)
    if (!fields) return null
    const entries: ScriptRow[] = []
    for (const { row, scriptIndex, value, start, end } of fields) {
        const source =
            row.vnSpeaker ??
            row.source ??
            row.SOURCE ??
            row.Source ??
            row.speaker ??
            row.name ??
            (typeof row.type === 'string' && /^(?:narrat(?:or|ion)|지문|서술|地の文|旁白)$/i.test(row.type)
                ? row.type
                : undefined)
        if ([row.role, row.type, source].some(hiddenField)) continue
        const text = readableCopy(value, plain(value))
            .replace(/[ \t]+/g, ' ')
            .trim()
        if (!text) continue
        const speaker =
            typeof source === 'string' && /^[\p{L}\p{N} .·_()\-]{1,48}$/u.test(source) ? source.trim() : undefined
        const kind = row.category ?? row.skillCategory ?? row.school
        const category = typeof kind === 'string' && /^[\p{L} _-]{1,32}$/u.test(kind) ? kind : undefined
        const asset = (value: unknown) =>
            typeof value === 'string' && value.length <= 180 && !/[<>\r\n]/.test(value) ? value : undefined
        const image = asset(row.image ?? row.IMAGE ?? row.Image ?? row.expression)
        const background = asset(row.vnBackground ?? row.background ?? row.Background)
        entries.push({
            scriptIndex,
            image,
            background,
            start,
            end,
            text,
            speaker,
            guarded: true,
            script: true,
            category
        })
        visit?.(row, value, entries.at(-1))
    }
    return entries
}
