import type { character, Chat, Message } from '../storage/databaseTypes'
import type { CbsConditions } from '../parser/parser.svelte'
import { processScriptFull, risuChatParser } from '../process/scripts'
import { createSimpleCharacter } from '../stores.svelte'
import { hash64 } from '../storage/chatFingerprint'
import {
    paragraphs,
    safeText,
    sourceKey,
    readerCard,
    linesForTurns,
    type Passage,
    type StoryImageRef,
    type StorySpoilerRef,
    type StoryTimeSkipRef,
    type StoryTimeSkipSection,
} from './passages'
import { withShownScope } from '../process/generationPin'
import { sanitizeStatsHtml } from './statsSanitize'

const IMG_SENTINEL_RE = /\uE000STORY_IMG:(\d+)\uE001/g
const SPOILER_SENTINEL_RE = /\uE000STORY_SPOILER:(\d+)\uE001/g
const TIMESKIP_SENTINEL_RE = /\uE000STORY_TIMESKIP:(\d+)\uE001/g
const ANY_SENTINEL_RE = /\uE000STORY_(IMG|SPOILER|TIMESKIP):(\d+)\uE001/g
const INLAY_MACRO_RE = /\{\{(inlay|inlayed|inlayeddata)::([^{}]+?)\}\}/gi
const LB_XNAI_SELF_CLOSING_RE = /<lb-xnai\b(?:[^>"']|"[^"]*"|'[^']*')*\/>/gi
const LB_XNAI_BLOCK_RE = /<lb-xnai\b(?![^>]*\/>)([^>]*)>([\s\S]*?)<\/lb-xnai\s*>/gi
const IMG_TAG_SRC_RE = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>/gi
const DATA_INLAY_ID_RE = /\bdata-inlay-id\s*=\s*(?:"([^"]+)"|'([^']+)')/gi
const STYLE_TAG_RE = /<style\b[^>]*>[\s\S]*?<\/style\s*>/gi
const RAW_HIDDEN_SPOILER_RE =
    /@(?:Hidden|히든|숨겨진)[^@]*@[^:]*:\s*([^\n]*)\s*[^:]*:\s*([^@]*(?:@(?!END|끝@)[^@]*)*)@(?:END|끝)@/gi
const RAW_BRACKET_TIMESKIP_RE =
    /(?:^|\n)[ \t]*\[TIME_SKIP\s*=\s*([^\]]+)\][ \t]*\n([\s\S]+?)(?=\n[ \t]*\[TIME_SKIP\s*=|$)/gi
const RAW_AT_TIMESKIP_RE =
    /(?:^|\n)[ \t]*@(?:Time\s*Skip|타임\s*스킵)@[ \t]*\n([\s\S]+?)(?:\n?[ \t]*@(?:END|끝)@|$)/gi
const HIDDEN_SPOILER_ATTR_RE = /(?:^|[\s_-])hidden-?spoiler(?:$|[\s_-])/i

const PERMANENT_NOISE_TAGS = new Set([
    'style', 'script', 'noscript', 'template', 'iframe', 'svg', 'object', 'embed',
    'canvas', 'audio', 'video', 'form', 'button', 'input', 'select', 'textarea',
    'nav', 'dialog',
    'think', 'thinking', 'thought', 'thoughts', 'reasoning', 'analysis',
    'ooc', 'system', 'meta', 'log', 'debug', 'hidden',
])

const STATS_CUSTOM_TAGS = new Set([
    'stats', 'stat', 'status', 'statusbar', 'state', 'hud', 'infobox', 'infoblock', 'npc-list',
])

const PERMANENT_NOISE_ATTR_RE =
    /(?:^|[\s_-])(?:ooc|system-?msg|meta-?box|tooltip|badge|thinking|thought|reasoning|hidden-?spoiler|spoiler)(?:$|[\s_-])/i

const STATS_ATTR_RE =
    /(?:^|[\s_-])(?:status|statusbar|stat-?bar|stat-?card|stat-?box|stats|stat|hud|infobox|info-?box|lightboard|lb|inventory|character-?sheet|widget|ui-?panel)(?:$|[\s_-])/i

const NON_STATS_SUMMARY_RE =
    /^(?:thought|thinking|reasoning|analysis|chain\s+of\s+thought|cot|hidden\s*spoiler|spoiler|생각|추론|사고\s*과정|스포일러|히든)/i

const STATS_SUMMARY_RE =
    /(?:상태|스테이터스|status|stats?\b|hud|인벤토리|inventory|호감도|정보|📋)/i

const TIME_SKIP_ATTR_RE = /(?:^|\s)(?:ts2|ts2-cmd|time-?skip|timeskip)(?:$|\s)/i
const TIME_SKIP_SUMMARY_RE = /(?:time\s*skip|타임\s*스킵|시간\s*경과)/i
const TIME_SKIP_CHROME_RE = /(?:^|[\s_-])(?:ts2-foot|ts2-chevron|ts2-icon|ts2-glyph|ts2-cmd-mark)(?:$|[\s_-])/i

const ILLUSTRATION_CONTAINER_RE = /(?:^|[\s_-])(?:lb-?xnai|xnai|risu-inlay-image)(?:$|[\s_-])/i

const HIDDEN_STYLE_RE = /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s*;|$)/i
const CARD_STYLE_RE = /background(?:-color|-image)?\s*:|border(?:-radius|-left|-top|-bottom|-right)?\s*:|display\s*:\s*(?:grid|flex)/i

function isIllustrationContainer(el: Element): boolean {
    const tag = el.tagName.toLowerCase()
    if (tag === 'lb-xnai') return true
    const cls = el.getAttribute('class') ?? ''
    const id = el.getAttribute('id') ?? ''
    return (!!cls && ILLUSTRATION_CONTAINER_RE.test(cls)) || (!!id && ILLUSTRATION_CONTAINER_RE.test(id))
}

function isLikelyBase64Blob(text: string): boolean {
    const trimmed = text.trim()
    return trimmed.length >= 64 && /^[A-Za-z0-9+/=_-]+$/.test(trimmed)
}

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
}

function isTimeSkipElement(el: Element): boolean {
    if (el.hasAttribute('data-ts2')) return true
    const cls = el.getAttribute('class') ?? ''
    const id = el.getAttribute('id') ?? ''
    if ((cls && TIME_SKIP_ATTR_RE.test(cls)) || (id && TIME_SKIP_ATTR_RE.test(id))) {
        return true
    }
    if (el.tagName.toLowerCase() === 'details') {
        const summary = (el.querySelector('summary')?.textContent ?? '').trim()
        if (summary && TIME_SKIP_SUMMARY_RE.test(summary)) return true
    }
    return false
}

function isStatsDetails(el: Element): boolean {
    const cls = el.getAttribute('class') ?? ''
    const id = el.getAttribute('id') ?? ''
    if ((cls && PERMANENT_NOISE_ATTR_RE.test(cls)) || (id && PERMANENT_NOISE_ATTR_RE.test(id))) {
        return false
    }
    if (el.classList.contains('rls__isl')) return true
    const summary = (el.querySelector('summary')?.textContent ?? '').trim()
    if (summary && NON_STATS_SUMMARY_RE.test(summary)) return false
    if ((cls && STATS_ATTR_RE.test(cls)) || (id && STATS_ATTR_RE.test(id))) return true
    if (summary && STATS_SUMMARY_RE.test(summary)) return true
    if (el.querySelector('table, [class*="status"], [class*="stat-"], [class*="stats"], [class*="char-list"]')) {
        return true
    }
    return false
}

function isPermanentNoiseElement(el: Element): boolean {
    const tag = el.tagName.toLowerCase()
    if (PERMANENT_NOISE_TAGS.has(tag)) return true
    if (tag === 'lb-lazy' || tag.startsWith('risu-')) return true
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return true
    if (el.hasAttribute('risu-trigger') || el.hasAttribute('risu-btn') || el.hasAttribute('risu-form')) return true

    const style = el.getAttribute('style') ?? ''
    if (style && HIDDEN_STYLE_RE.test(style)) return true

    const cls = el.getAttribute('class') ?? ''
    const id = el.getAttribute('id') ?? ''
    if ((cls && PERMANENT_NOISE_ATTR_RE.test(cls)) || (id && PERMANENT_NOISE_ATTR_RE.test(id))) {
        return true
    }

    // Reasoning/thinking/spoiler <details> (and any non-stats, non-timeskip <details>) stay out of prose & stats
    if (tag === 'details') {
        const summary = (el.querySelector('summary')?.textContent ?? '').trim()
        if (summary && NON_STATS_SUMMARY_RE.test(summary)) return true
        if (!isStatsDetails(el)) return true
    }

    return false
}

const INLINE_DASHBOARD_STYLE_RE = /background(?:-color|-image)?\s*:[\s\S]*?(?:border|box-shadow)\s*:|(?:border|box-shadow)\s*:[\s\S]*?background(?:-color|-image)?\s*:/i

function isLightBoardNonStatusEl(el: Element): boolean {
    const tag = el.tagName.toLowerCase()
    const cls = el.getAttribute('class') ?? ''
    const id = el.getAttribute('id') ?? ''
    const combined = `${tag} ${cls} ${id}`
    const isLb = /(?:^|[\s_-])(?:lb|lightboard)(?:$|[\s_-])/i.test(combined)
    if (!isLb) return false
    return !/(?:^|[\s_-])(?:status|statusbar|stat-?bar|stat-?card|stat-?box|stats|hud|infobox|rls)(?:$|[\s_-])/i.test(
        combined
    )
}

function isStatsElement(el: Element): boolean {
    const tag = el.tagName.toLowerCase()
    if (tag === 'lb-xnai' || tag === 'lb-lazy') return false
    if (tag === 'details') return isStatsDetails(el)
    if (STATS_CUSTOM_TAGS.has(tag) || tag === 'table') return true
    if (tag.startsWith('lb-') || tag.startsWith('lightboard')) return true

    const cls = el.getAttribute('class') ?? ''
    const id = el.getAttribute('id') ?? ''
    if ((cls && STATS_ATTR_RE.test(cls)) || (id && STATS_ATTR_RE.test(id))) {
        return true
    }

    // Lockscreen-style status window (.rls with .rls__ph / .rls__isl)
    if (el.classList.contains('rls') && el.querySelector('.rls__ph, .rls__isl')) {
        return true
    }

    // Heuristic for inline-styled status/info boxes without semantic class names:
    // 1) Compact styled containers lacking sentence-like narrative punctuation, OR
    // 2) Structured dashboard cards (background + border/shadow + multiple key:value / pipe metrics)
    const style = el.getAttribute('style') ?? ''
    if (
        (tag === 'div' || tag === 'section' || tag === 'aside' || tag === 'header' || tag === 'footer') &&
        style &&
        CARD_STYLE_RE.test(style)
    ) {
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
        if (text.length > 0 && !text.includes('\uE000STORY_')) {
            if (text.length < 260 && !/[.!?。！？…"”」』]/.test(text)) {
                return true
            }
            if (text.length < 1600 && INLINE_DASHBOARD_STYLE_RE.test(style) && !/[“”「」『』]/.test(text)) {
                const kvSignals = (text.match(/(?::\s*\S|\||\/\d{2,3}|\d+%)/g) ?? []).length
                if (kvSignals >= 3) {
                    return true
                }
            }
        }
    }
    return false
}

function restoreImageSentinelsToHtml(html: string, images: StoryImageRef[]): string {
    return html.replace(IMG_SENTINEL_RE, (_m, idxStr: string) => {
        const ref = images[Number(idxStr)]
        if (!ref) return ''
        if (ref.kind === 'inlay' && ref.id) return `{{inlay::${ref.id}}}`
        if (ref.kind === 'url' && ref.url) return `<img src="${escapeHtml(ref.url)}" alt="${escapeHtml(ref.alt ?? '')}" />`
        return ''
    })
}

function serializeStatsElement(el: Element, images: StoryImageRef[]): string | null {
    el = el.cloneNode(true) as Element
    for (const child of el.querySelectorAll('details, [hidden], [aria-hidden="true"], script, iframe')) {
        if (child.tagName.toLowerCase() !== 'details' || isHiddenSpoilerElement(child) || !isStatsDetails(child)) child.remove()
    }
    const rawText = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!rawText && !el.querySelector('img, [data-inlay-id]')) return null
    if (rawText && isLikelyBase64Blob(rawText)) return null

    const tag = el.tagName.toLowerCase()
    const isCustomTag = STATS_CUSTOM_TAGS.has(tag) || tag.startsWith('lb-') || tag.startsWith('lightboard')

    if (isCustomTag) {
        if (el.children.length === 0) {
            const label = tag.replace(/^lb-/, '').toUpperCase()
            const plain = restoreImageSentinelsToHtml((el.textContent ?? '').trim(), images)
            return `<div class="story-stats-plain"><div class="story-stats-plain-label">${escapeHtml(label)}</div><div class="story-stats-plain-text">${escapeHtml(plain)}</div></div>`
        }
        const inner = restoreImageSentinelsToHtml(el.innerHTML, images)
        return `<div class="story-stats-block" data-stats-tag="${escapeHtml(tag)}">${inner}</div>`
    }

    if (tag === 'details') {
        const clone = el.cloneNode(true) as Element
        clone.setAttribute('open', '')
        return restoreImageSentinelsToHtml(clone.outerHTML, images)
    }

    return restoreImageSentinelsToHtml(el.outerHTML, images)
}

const BLOCK_TAGS = new Set([
    'p', 'div', 'section', 'article', 'blockquote', 'li', 'ul', 'ol',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'pre', 'figure',
])

function registerImage(images: StoryImageRef[], ref: Omit<StoryImageRef, 'key'>): number {
    const key = ref.kind === 'inlay' ? `inlay:${ref.id}` : `url:${ref.url}`
    const idx = images.length
    images.push({ ...ref, key })
    return idx
}

function makeSentinel(idx: number): string {
    return `\n\n\uE000STORY_IMG:${idx}\uE001\n\n`
}

function makeSpoilerSentinel(idx: number): string {
    return `\n\n\uE000STORY_SPOILER:${idx}\uE001\n\n`
}

function makeTimeSkipSentinel(idx: number): string {
    return `\n\n\uE000STORY_TIMESKIP:${idx}\uE001\n\n`
}

function cleanTimeSkipLine(text: string): string {
    return cleanMarkdownToProse(
        text.replace(IMG_SENTINEL_RE, '').replace(SPOILER_SENTINEL_RE, '').replace(TIMESKIP_SENTINEL_RE, '')
    )
        .replace(/^[ \t]*[-*•·][ \t]+/, '')
        .replace(/\s+/g, ' ')
        .trim()
}

function parseMarkdownTimeSkipSections(raw: string): StoryTimeSkipSection[] {
    const sections: StoryTimeSkipSection[] = []
    let current: StoryTimeSkipSection | null = null
    const ensureSection = () => {
        if (!current) {
            current = { items: [] }
            sections.push(current)
        }
        return current
    }
    const lines = raw.replace(/\r\n?/g, '\n').split('\n')
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim()
        if (!line) continue
        if (/^(?:[-*_]\s*){3,}$/.test(line)) continue
        const headingMatch = /^#{1,6}[ \t]+(.+)$/.exec(line)
        if (headingMatch) {
            const heading = cleanTimeSkipLine(headingMatch[1])
            if (heading) {
                current = { heading, items: [] }
                sections.push(current)
            }
            continue
        }
        const bulletMatch = /^[-*•][ \t]+(.+)$/.exec(line)
        if (bulletMatch) {
            const item = cleanTimeSkipLine(bulletMatch[1])
            if (item) ensureSection().items.push(item)
            continue
        }
        // Short standalone label line followed by bullet items (e.g. `@Time Skip@` section title)
        const nextLine = lines[i + 1]?.trim() ?? ''
        if (line.length <= 36 && !/[.!?。！？]$/.test(line) && /^[-*•][ \t]+/.test(nextLine)) {
            const heading = cleanTimeSkipLine(line)
            if (heading) {
                current = { heading, items: [] }
                sections.push(current)
                continue
            }
        }
        const item = cleanTimeSkipLine(line)
        if (item) ensureSection().items.push(item)
    }
    return sections.filter((s) => s.heading || s.items.length > 0)
}

function registerTimeSkip(
    timeSkips: StoryTimeSkipRef[],
    data: Omit<StoryTimeSkipRef, 'id'>
): number | null {
    const sections = data.sections.filter((s) => s.heading || s.items.length > 0)
    if (!sections.length && !data.title && !data.badge) return null
    const idx = timeSkips.length
    const eyebrow = (data.eyebrow || 'TIME SKIP').replace(/\s+/g, ' ').trim()
    const badge = data.badge?.replace(/\s+/g, ' ').trim() || undefined
    const title = data.title?.replace(/\s+/g, ' ').trim() || undefined
    const sig = `${idx}|${eyebrow}|${badge ?? ''}|${title ?? ''}|${sections[0]?.items[0]?.slice(0, 60) ?? ''}`
    timeSkips.push({
        id: hash64(sig),
        eyebrow,
        badge,
        title,
        sections,
    })
    return idx
}

function extractSectionsFromTimeSkipNode(root: Element): StoryTimeSkipSection[] {
    const sections: StoryTimeSkipSection[] = []
    let current: StoryTimeSkipSection | null = null
    const ensureSection = () => {
        if (!current) {
            current = { items: [] }
            sections.push(current)
        }
        return current
    }

    const walk = (node: Node) => {
        if (node.nodeType === 3 /* TEXT_NODE */) {
            const raw = (node.textContent ?? '').trim()
            if (!raw) return
            const parsed = parseMarkdownTimeSkipSections(raw)
            for (const sec of parsed) {
                if (sec.heading) {
                    current = { heading: sec.heading, items: [...sec.items] }
                    sections.push(current)
                } else {
                    ensureSection().items.push(...sec.items)
                }
            }
            return
        }
        if (node.nodeType !== 1 /* ELEMENT_NODE */) return
        const el = node as Element
        const tag = el.tagName.toLowerCase()
        const cls = el.getAttribute('class') ?? ''
        if (el.getAttribute('aria-hidden') === 'true') return
        if (cls && TIME_SKIP_CHROME_RE.test(cls)) return
        if (tag === 'summary' || tag === 'style' || tag === 'script') return

        if (
            /^h[1-6]$/.test(tag) ||
            /(?:^|[\s_-])(?:ts2-sec-title|ts2-sec-head|ts2-heading|section-title)(?:$|[\s_-])/i.test(cls)
        ) {
            const heading = cleanTimeSkipLine(el.textContent ?? '')
            if (heading) {
                current = { heading, items: [] }
                sections.push(current)
            }
            return
        }

        if (tag === 'li' || tag === 'p') {
            const item = cleanTimeSkipLine(el.textContent ?? '')
            if (item) ensureSection().items.push(item)
            return
        }

        for (const child of el.childNodes) {
            walk(child)
        }
    }

    for (const child of root.childNodes) {
        walk(child)
    }
    return sections.filter((s) => s.heading || s.items.length > 0)
}

function isTimeSkipCardElement(el: Element): boolean {
    if (el.hasAttribute('data-ts2')) return true
    const cls = el.getAttribute('class') ?? ''
    if (/(?:^|\s)ts2-cmd(?:\s|$)/i.test(cls)) return false
    if (/(?:^|\s)(?:ts2|time-?skip|timeskip)(?:\s|$)/i.test(cls)) return true
    if (el.tagName.toLowerCase() === 'details') {
        const summary = (el.querySelector('summary')?.textContent ?? '').trim()
        if (summary && TIME_SKIP_SUMMARY_RE.test(summary)) return true
    }
    return false
}

function cleanSpoilerBodyText(rawBody: string): string {
    let text = rawBody
    if (typeof DOMParser !== 'undefined' && (rawBody.includes('<') || rawBody.includes('&'))) {
        try {
            const doc = new DOMParser().parseFromString(rawBody, 'text/html')
            const chunks: string[] = []
            const walk = (node: Node) => {
                if (node.nodeType === 3) {
                    chunks.push(node.textContent ?? '')
                    return
                }
                if (node.nodeType !== 1) return
                const el = node as Element
                const t = el.tagName.toLowerCase()
                if (t === 'script' || t === 'style' || t === 'button' || t === 'svg') return
                if (t === 'br') {
                    chunks.push('\n')
                    return
                }
                const isBlock = BLOCK_TAGS.has(t)
                if (isBlock) chunks.push('\n\n')
                for (const c of el.childNodes) walk(c)
                if (isBlock) chunks.push('\n\n')
            }
            walk(doc.body)
            text = chunks.join('')
        } catch {
            text = safeText(rawBody)
        }
    } else {
        text = safeText(rawBody)
    }
    // Also strip any inline image sentinels that may have been substituted before DOMParser ran
    return cleanMarkdownToProse(text.replace(IMG_SENTINEL_RE, '').replace(SPOILER_SENTINEL_RE, ''))
}

function registerSpoiler(spoilers: StorySpoilerRef[], rawTitle: string, rawBody: string): number | null {
    const text = cleanSpoilerBodyText(rawBody)
    if (!text) return null
    const title = rawTitle.replace(/\s+/g, ' ').trim() || '히든 스포일러'
    const idx = spoilers.length
    spoilers.push({
        id: hash64(`${idx}|${title}|${text.slice(0, 120)}`),
        title,
        text,
    })
    return idx
}

function isHiddenSpoilerElement(el: Element): boolean {
    if (el.tagName.toLowerCase() !== 'details') return false
    const cls = el.getAttribute('class') ?? ''
    const id = el.getAttribute('id') ?? ''
    if ((cls && HIDDEN_SPOILER_ATTR_RE.test(cls)) || (id && HIDDEN_SPOILER_ATTR_RE.test(id))) {
        return true
    }
    return false
}

function extractImagesFromSnippet(snippet: string, images: StoryImageRef[], scene?: string): string {
    let m: RegExpExecArray | null

    // lb-xnai keeps the active variation at index 1; emit only the first valid image.
    INLAY_MACRO_RE.lastIndex = 0
    while ((m = INLAY_MACRO_RE.exec(snippet)) !== null) {
        const id = m[2].trim()
        if (id) {
            return makeSentinel(registerImage(images, { kind: 'inlay', id, scene }))
        }
    }

    DATA_INLAY_ID_RE.lastIndex = 0
    while ((m = DATA_INLAY_ID_RE.exec(snippet)) !== null) {
        const id = (m[1] || m[2] || '').trim()
        if (id) {
            return makeSentinel(registerImage(images, { kind: 'inlay', id, scene }))
        }
    }

    IMG_TAG_SRC_RE.lastIndex = 0
    while ((m = IMG_TAG_SRC_RE.exec(snippet)) !== null) {
        const url = (m[1] || m[2] || m[3] || '').trim()
        if (url && !url.startsWith('javascript:')) {
            return makeSentinel(registerImage(images, { kind: 'url', url, scene }))
        }
    }

    return '\n\n'
}

function stripAndExtractBlocks(
    raw: string,
    images: StoryImageRef[],
    styles: string[],
    spoilers: StorySpoilerRef[],
    timeSkips: StoryTimeSkipRef[]
): string {
    // 1. Strip LightBoard trailer blocks ([LBDATA START]...[LBDATA END]), <lb-lazy .../>, and self-closing <lb-xnai .../>
    let s = raw
        .replace(/<dialog\b[^>]*>[\s\S]*?(?:<\/dialog\s*>|$)/gi, '')
        .replace(/\[LBDATA START\][\s\S]*?(?:\[LBDATA END\]|$)/gi, '\n\n')
        .replace(/<lb-lazy\b[^>]*\/?>/gi, '\n\n')
        .replace(LB_XNAI_SELF_CLOSING_RE, '\n\n')

    // Never expose arbitrary hidden text from unfinished reasoning.
    s = readerCard(s) ?? s
    s = s.replace(/<((?:think|thinking|thought|thoughts|reasoning|analysis|ooc|system|meta|log|debug|hidden|script|noscript|template))\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '\n\n')

    // 2. Capture <style> tags so extracted stats panels keep their bot styling, then remove from prose
    s = s.replace(STYLE_TAG_RE, (match) => {
        styles.push(match)
        return '\n\n'
    })

    // 2b. Fallback: extract raw @Hidden Spoiler@ ... @END@ blocks if editdisplay didn't convert them
    s = s.replace(RAW_HIDDEN_SPOILER_RE, (_full, rawTitle: string, rawBody: string) => {
        const idx = registerSpoiler(spoilers, rawTitle || '', rawBody || '')
        return idx === null ? '\n\n' : makeSpoilerSentinel(idx)
    })

    // 2c. Fallback: extract raw [TIME_SKIP=...] and @Time Skip@ blocks if Lua/editdisplay didn't wrap them
    s = s.replace(RAW_BRACKET_TIMESKIP_RE, (_full, rawBadge: string, rawBody: string) => {
        const sections = parseMarkdownTimeSkipSections(rawBody || '')
        const idx = registerTimeSkip(timeSkips, {
            eyebrow: 'TIME SKIP',
            badge: rawBadge,
            sections,
        })
        return idx === null ? '\n\n' : makeTimeSkipSentinel(idx)
    })
    s = s.replace(RAW_AT_TIMESKIP_RE, (_full, rawBody: string) => {
        let title: string | undefined
        let badge: string | undefined
        const bodyLines: string[] = []
        for (const line of (rawBody || '').replace(/\r\n?/g, '\n').split('\n')) {
            const titleM = /^Title\s*:\s*(.+)$/i.exec(line.trim())
            if (titleM && !title) {
                title = titleM[1].trim()
                continue
            }
            const skipM = /^Skip\s*:\s*(.+)$/i.exec(line.trim())
            if (skipM && !badge) {
                badge = skipM[1].trim()
                continue
            }
            bodyLines.push(line)
        }
        const sections = parseMarkdownTimeSkipSections(bodyLines.join('\n'))
        const idx = registerTimeSkip(timeSkips, {
            eyebrow: 'TIME SKIP',
            badge,
            title,
            sections,
        })
        return idx === null ? '\n\n' : makeTimeSkipSentinel(idx)
    })

    // 3. Extract <lb-xnai ...>...</lb-xnai> BEFORE any generic tag filtering
    s = s.replace(LB_XNAI_BLOCK_RE, (_full, attrs: string, inner: string) => {
        const sceneMatch = /\bscene\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(attrs || '')
        const scene = sceneMatch ? (sceneMatch[1] || sceneMatch[2] || sceneMatch[3]) : undefined
        return extractImagesFromSnippet(inner || '', images, scene)
    })

    // 4. Convert remaining inlay macros into sentinels so later CBS cleanup doesn't erase them
    s = s.replace(INLAY_MACRO_RE, (_full, _kind: string, rawId: string) => {
        const id = rawId.trim()
        if (!id) return ''
        return makeSentinel(registerImage(images, { kind: 'inlay', id }))
    })

    return s
}

function isInactiveXnaiPage(el: Element): boolean {
    if (!el.classList.contains('lb-xnai-page')) return false
    const prev = el.previousElementSibling
    if (!prev || prev.tagName.toLowerCase() !== 'input' || !prev.classList.contains('lb-xnai-page-state')) {
        return false
    }
    if (prev.hasAttribute('checked')) return false
    // Only skip inactive pages when the radio group actually declares a checked page
    return !!el.parentElement?.querySelector(':scope > input.lb-xnai-page-state[checked]')
}

function collectOnlyIllustrations(
    node: Node,
    out: string[],
    images: StoryImageRef[],
    state: { emitted: boolean } = { emitted: false }
) {
    if (state.emitted) return
    if (node.nodeType === 3 /* TEXT_NODE */) {
        const val = node.textContent ?? ''
        IMG_SENTINEL_RE.lastIndex = 0
        const m = IMG_SENTINEL_RE.exec(val)
        if (m) {
            out.push(`\n\n\uE000STORY_IMG:${m[1]}\uE001\n\n`)
            state.emitted = true
        }
        return
    }
    if (node.nodeType !== 1 /* ELEMENT_NODE */) return
    const el = node as Element
    const tag = el.tagName.toLowerCase()
    if (tag === 'dialog' || el.hasAttribute('popover') || isInactiveXnaiPage(el)) {
        return
    }
    const inlayId = el.getAttribute('data-inlay-id')?.trim()
    if (inlayId) {
        out.push(makeSentinel(registerImage(images, { kind: 'inlay', id: inlayId })))
        state.emitted = true
        return
    }
    if (tag === 'img') {
        const src = el.getAttribute('src')?.trim()
        if (src && !src.startsWith('javascript:')) {
            const alt = el.getAttribute('alt')?.trim() || undefined
            out.push(makeSentinel(registerImage(images, { kind: 'url', url: src, alt })))
            state.emitted = true
        }
        return
    }
    for (const child of el.childNodes) {
        if (state.emitted) return
        collectOnlyIllustrations(child, out, images, state)
    }
}

function extractTimeSkipCard(el: Element, timeSkips: StoryTimeSkipRef[]): number | null {
    const summaryEl = el.querySelector(':scope > summary.ts2-summary') ?? el.querySelector(':scope > summary')
    let eyebrow = 'TIME SKIP'
    let badge: string | undefined
    let title: string | undefined

    if (summaryEl) {
        const tsTitle = (summaryEl.querySelector('.ts2-title')?.textContent ?? '').trim()
        const tsName = (summaryEl.querySelector('.ts2-name')?.textContent ?? '').trim()
        const tsBadge = (summaryEl.querySelector('.ts2-badge')?.textContent ?? '').trim()
        if (tsTitle || tsName || tsBadge) {
            if (tsTitle) eyebrow = tsTitle
            if (tsName) title = tsName
            if (tsBadge) badge = tsBadge
        } else {
            const plainSummary = (summaryEl.textContent ?? '').replace(/\s+/g, ' ').trim()
            if (plainSummary && !/^time\s*skip$/i.test(plainSummary)) {
                title = plainSummary
            }
        }
    }

    const bodyRoot = el.querySelector('.ts2-body') ?? el.querySelector('.ts2-panel') ?? el
    const sections = extractSectionsFromTimeSkipNode(bodyRoot)
    return registerTimeSkip(timeSkips, { eyebrow, badge, title, sections })
}

function collectTimeSkipProse(
    el: Element,
    out: string[],
    images: StoryImageRef[],
    statsBlocks: string[],
    spoilers: StorySpoilerRef[],
    timeSkips: StoryTimeSkipRef[],
    statsMeta: { hasPrimary: boolean }
) {
    const cls = el.getAttribute('class') ?? ''
    if (cls && TIME_SKIP_CHROME_RE.test(cls)) return

    if (isTimeSkipCardElement(el)) {
        const idx = extractTimeSkipCard(el, timeSkips)
        if (idx !== null) {
            out.push(makeTimeSkipSentinel(idx))
        }
        return
    }

    // Compact user `.ts2-cmd` chip stays clean text
    out.push('\n\n')
    for (const child of el.childNodes) {
        if (child.nodeType === 1) {
            const childEl = child as Element
            const childCls = childEl.getAttribute('class') ?? ''
            if (childCls && TIME_SKIP_CHROME_RE.test(childCls)) continue
            if (childEl.getAttribute('aria-hidden') === 'true') continue
        }
        walkDomToText(child, out, images, statsBlocks, spoilers, timeSkips, statsMeta)
    }
    out.push('\n\n')
}

function walkDomToText(
    node: Node,
    out: string[],
    images: StoryImageRef[],
    statsBlocks: string[],
    spoilers: StorySpoilerRef[],
    timeSkips: StoryTimeSkipRef[],
    statsMeta: { hasPrimary: boolean }
) {
    if (node.nodeType === 3 /* TEXT_NODE */) {
        out.push(node.textContent ?? '')
        return
    }
    if (node.nodeType !== 1 /* ELEMENT_NODE */) return
    const el = node as Element
    const tag = el.tagName.toLowerCase()

    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('popover') ||
        HIDDEN_STYLE_RE.test(el.getAttribute('style') ?? '')) return

    // 1. Preserve lb-xnai / risu-inlay illustration containers while dropping any UI buttons/captions inside them
    if (isIllustrationContainer(el)) {
        collectOnlyIllustrations(el, out, images)
        return
    }

    // 1b. Extract <details class="hidden-Spoiler"> into inline spoiler chips (out of prose & stats)
    if (isHiddenSpoilerElement(el)) {
        const title = (el.querySelector('summary')?.textContent ?? '').trim()
        const clone = el.cloneNode(true) as Element
        clone.querySelectorAll('summary').forEach((s) => s.remove())
        const idx = registerSpoiler(spoilers, title, clone.innerHTML)
        if (idx !== null) {
            out.push(makeSpoilerSentinel(idx))
        }
        return
    }

    // 2. Preserve Time Skip narrative summaries as dedicated editorial cards
    if (isTimeSkipElement(el)) {
        collectTimeSkipProse(el, out, images, statsBlocks, spoilers, timeSkips, statsMeta)
        return
    }

    const inlayId = el.getAttribute('data-inlay-id')?.trim()
    if (inlayId) {
        out.push(makeSentinel(registerImage(images, { kind: 'inlay', id: inlayId })))
        return
    }

    if (tag === 'img') {
        const src = el.getAttribute('src')?.trim()
        const cls = el.getAttribute('class') ?? ''
        if (src && !src.startsWith('javascript:') && !/\b(?:icon|avatar|emoji|badge)\b/i.test(cls)) {
            const alt = el.getAttribute('alt')?.trim() || undefined
            out.push(makeSentinel(registerImage(images, { kind: 'url', url: src, alt })))
        }
        return
    }

    // 2. Permanent noise is always dropped from both prose and end-page stats
    if (isPermanentNoiseElement(el)) return

    // 3. Stats-series blocks are removed from prose AND collected for the chapter-end status panel
    if (isStatsElement(el)) {
        const serialized = serializeStatsElement(el, images)
        if (serialized) {
            statsBlocks.push(serialized)
            if (!isLightBoardNonStatusEl(el)) {
                statsMeta.hasPrimary = true
            }
        }
        return
    }

    if (tag === 'br') {
        out.push('\n')
        return
    }
    if (tag === 'hr') {
        out.push('\n\n')
        return
    }
    const isBlock = BLOCK_TAGS.has(tag)
    if (isBlock) out.push('\n\n')
    for (const child of el.childNodes) {
        walkDomToText(child, out, images, statsBlocks, spoilers, timeSkips, statsMeta)
    }
    if (isBlock) out.push('\n\n')
}

function cleanMarkdownToProse(text: string): string {
    return text
        .replace(/(?:^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]*\1[^\n]*|$)/g, '\n\n')
        .replace(/!\[[^\]\n]*\]\([^\n]*?\)|data:\S+/gi, '')
        .replace(/\[([^\]\n]+)\]\((?:[^)\n]*)\)/g, '$1')
        .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, '')
        .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
        .replace(/^[ \t]*>[ \t]?/gm, '')
        .replace(/\*\*\*([^*\n]+?)\*\*\*/g, '$1')
        .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
        .replace(/__([^_\n]+?)__/g, '$1')
        .replace(/~~([^~\n]+?)~~/g, '$1')
        .replace(/(^|[\s(["'“‘「『])\*([^*\n]+?)\*(?=$|[\s.,!?;:)\]}"'”’」』])/g, '$1$2')
        .replace(/\{\{[^{}]*\}\}/g, '')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
}

export interface ExtractedDisplayContent {
    /** Prose text with optional inline image/spoiler/timeskip sentinels (stripped in `extractProseFromDisplay`) */
    markedProse: string
    images: StoryImageRef[]
    /** Hidden Spoiler cards extracted from this turn (kept out of prose & stats) */
    spoilers: StorySpoilerRef[]
    /** Structured Time Skip editorial cards extracted from this turn */
    timeSkips: StoryTimeSkipRef[]
    /** Sanitized HTML of stats/status blocks extracted from this turn (empty if none) */
    statsHtml: string
    /** True when at least one non-LightBoard primary status card was captured */
    hasPrimaryStats: boolean
}

/**
 * Convert CBS + editdisplay rendered message output into clean novel prose,
 * preserve `lb-xnai` / inlay illustrations, Hidden Spoiler chips, and Time Skip
 * editorial cards at their exact narrative spots, and collect stats/status blocks
 * separately for optional rendering on the chapter-end page.
 */
export function extractContentFromDisplay(rendered: string): ExtractedDisplayContent {
    if (!rendered || !rendered.trim()) {
        return {
            markedProse: '',
            images: [],
            spoilers: [],
            timeSkips: [],
            statsHtml: '',
            hasPrimaryStats: false,
        }
    }
    const images: StoryImageRef[] = []
    const spoilers: StorySpoilerRef[] = []
    const timeSkips: StoryTimeSkipRef[] = []
    const styles: string[] = []
    const statsBlocks: string[] = []
    const statsMeta = { hasPrimary: false }
    const preCleaned = stripAndExtractBlocks(rendered.replace(/[\uE000\uE001]/g, ''), images, styles, spoilers, timeSkips)
    let text = preCleaned
    if (typeof DOMParser !== 'undefined' && (preCleaned.includes('<') || preCleaned.includes('&'))) {
        try {
            const doc = new DOMParser().parseFromString(preCleaned, 'text/html')
            const chunks: string[] = []
            walkDomToText(doc.body, chunks, images, statsBlocks, spoilers, timeSkips, statsMeta)
            text = chunks.join('')
        } catch {
            text = safeText(preCleaned)
        }
    } else {
        text = safeText(preCleaned)
    }

    const rawStatsHtml = statsBlocks.length
        ? [...styles, ...statsBlocks].join('\n').trim()
        : ''
    const statsHtml = rawStatsHtml ? sanitizeStatsHtml(rawStatsHtml) : ''

    let markedProse = cleanMarkdownToProse(text)
    let compactImages = images
    let compactSpoilers = spoilers
    let compactTimeSkips = timeSkips
    if (images.length > 0 || spoilers.length > 0 || timeSkips.length > 0) {
        const remappedImages: StoryImageRef[] = []
        const imgIndexMap = new Map<number, number>()
        const remappedSpoilers: StorySpoilerRef[] = []
        const spIndexMap = new Map<number, number>()
        const remappedTimeSkips: StoryTimeSkipRef[] = []
        const tsIndexMap = new Map<number, number>()
        markedProse = markedProse.replace(ANY_SENTINEL_RE, (_m, kind: string, idxStr: string) => {
            const oldIdx = Number(idxStr)
            if (kind === 'IMG') {
                let newIdx = imgIndexMap.get(oldIdx)
                if (newIdx === undefined) {
                    const ref = images[oldIdx]
                    if (!ref) return ''
                    newIdx = remappedImages.length
                    remappedImages.push(ref)
                    imgIndexMap.set(oldIdx, newIdx)
                }
                return `\uE000STORY_IMG:${newIdx}\uE001`
            }
            if (kind === 'SPOILER') {
                let newIdx = spIndexMap.get(oldIdx)
                if (newIdx === undefined) {
                    const ref = spoilers[oldIdx]
                    if (!ref) return ''
                    newIdx = remappedSpoilers.length
                    remappedSpoilers.push(ref)
                    spIndexMap.set(oldIdx, newIdx)
                }
                return `\uE000STORY_SPOILER:${newIdx}\uE001`
            }
            let newIdx = tsIndexMap.get(oldIdx)
            if (newIdx === undefined) {
                const ref = timeSkips[oldIdx]
                if (!ref) return ''
                newIdx = remappedTimeSkips.length
                remappedTimeSkips.push(ref)
                tsIndexMap.set(oldIdx, newIdx)
            }
            return `\uE000STORY_TIMESKIP:${newIdx}\uE001`
        })
        compactImages = remappedImages
        compactSpoilers = remappedSpoilers
        compactTimeSkips = remappedTimeSkips
    }

    return {
        markedProse,
        images: compactImages,
        spoilers: compactSpoilers,
        timeSkips: compactTimeSkips,
        statsHtml,
        hasPrimaryStats: statsMeta.hasPrimary,
    }
}

const RAW_PRIMARY_STATS_HINT_RE =
    /<(?:stats|stat|status|statusbar|hud|infobox)\b|(?:^|\n)[ \t]*(?:☆|★)[ \t]*\[Date:|\[NPC_LIST\||\[INTIMATE(?:_3P)?_STATUS:|\[📅[^\]]*환경/i
const RAW_STATS_HINT_RE =
    /<(?:stats|stat|status|statusbar|hud|infobox|lb-(?!xnai\b|lazy\b)[\w-]+)\b|\[LBDATA START\]|(?:^|\n)[ \t]*(?:☆|★)[ \t]*\[Date:|\[NPC_LIST\||\[INTIMATE(?:_3P)?_STATUS:|\[📅[^\]]*환경/i
const RAW_STATS_FALLBACK_RE = /<(stats|stat|status|statusbar|hud|infobox)\b[^>]*>[\s\S]*?<\/\1\s*>/gi

function splitMarkedProseIntoPassages(
    content: ExtractedDisplayContent,
    meta: {
        source: ReturnType<typeof sourceKey>
        speaker: string
        at: number
        role: Message['role']
    }
): Passage[] {
    const segments: Array<
        | { kind: 'text'; value: string }
        | { kind: 'img'; ref: StoryImageRef }
        | { kind: 'spoiler'; ref: StorySpoilerRef }
        | { kind: 'timeskip'; ref: StoryTimeSkipRef }
    > = []
    const text = content.markedProse
    ANY_SENTINEL_RE.lastIndex = 0
    let lastPos = 0
    let m: RegExpExecArray | null
    while ((m = ANY_SENTINEL_RE.exec(text)) !== null) {
        const before = text.slice(lastPos, m.index).trim()
        if (before) segments.push({ kind: 'text', value: before })
        if (m[1] === 'IMG') {
            const ref = content.images[Number(m[2])]
            if (ref) segments.push({ kind: 'img', ref })
        } else if (m[1] === 'SPOILER') {
            const ref = content.spoilers[Number(m[2])]
            if (ref) segments.push({ kind: 'spoiler', ref })
        } else {
            const ref = content.timeSkips[Number(m[2])]
            if (ref) segments.push({ kind: 'timeskip', ref })
        }
        lastPos = m.index + m[0].length
    }
    const tail = text.slice(lastPos).trim()
    if (tail) segments.push({ kind: 'text', value: tail })

    const result: Passage[] = []
    const leadingImages: StoryImageRef[] = []
    const leadingSpoilers: StorySpoilerRef[] = []
    let paragraphNo = 0

    for (const seg of segments) {
        if (seg.kind === 'img') {
            if (result.length > 0) {
                const prev = result[result.length - 1]
                prev.images = prev.images ? [...prev.images, seg.ref] : [seg.ref]
            } else {
                leadingImages.push(seg.ref)
            }
        } else if (seg.kind === 'spoiler') {
            if (result.length > 0) {
                const prev = result[result.length - 1]
                prev.spoilers = prev.spoilers ? [...prev.spoilers, seg.ref] : [seg.ref]
            } else {
                leadingSpoilers.push(seg.ref)
            }
        } else if (seg.kind === 'timeskip') {
            paragraphNo++
            result.push({
                start: 0,
                end: 0,
                text: '',
                guarded: false,
                ...meta.source,
                speaker: meta.speaker,
                at: meta.at,
                role: meta.role,
                paragraph: paragraphNo,
                offset: 0,
                line: hash64(`timeskip:${seg.ref.id}`),
                timeSkips: [seg.ref],
            })
        } else {
            const list = paragraphs(seg.value)
            for (const p of list) {
                paragraphNo++
                const passage: Passage = {
                    ...p,
                    ...meta.source,
                    speaker: meta.speaker,
                    at: meta.at,
                    role: meta.role,
                    paragraph: paragraphNo,
                    offset: 0,
                    line: hash64(p.text),
                }
                if (leadingImages.length > 0 && result.length === 0) {
                    passage.images = [...leadingImages]
                    leadingImages.length = 0
                }
                if (leadingSpoilers.length > 0 && result.length === 0) {
                    passage.spoilers = [...leadingSpoilers]
                    leadingSpoilers.length = 0
                }
                result.push(passage)
            }
        }
    }

    if (
        result.length === 0 &&
        (leadingImages.length > 0 || leadingSpoilers.length > 0)
    ) {
        result.push({
            start: 0,
            end: 0,
            text: '',
            guarded: false,
            ...meta.source,
            speaker: meta.speaker,
            at: meta.at,
            role: meta.role,
            paragraph: 1,
            offset: 0,
            line: hash64(
                [
                    ...leadingImages.map((img) => img.key),
                    ...leadingSpoilers.map((sp) => `spoiler:${sp.id}`),
                ].join('|')
            ),
            ...(leadingImages.length > 0 ? { images: leadingImages } : {}),
            ...(leadingSpoilers.length > 0 ? { spoilers: leadingSpoilers } : {}),
        })
    }

    return result
}

export interface ChapterContent {
    lines: Passage[]
    statsHtml: string
}

// A speculative pass never invokes display plugins, Lua, or mutating actions.
// Keep the real message identity even when re-evaluating an old status cutoff.
export async function buildChapterContent(chat: Chat, char: character, turns: number[],
    names: Parameters<typeof linesForTurns>[1], signal: AbortSignal, showStats = true): Promise<ChapterContent> {
    const simple = createSimpleCharacter(char)
    const latest = chat.message.length - 1
    const lines: Passage[] = []
    let statsHtml = ''
    for (const at of turns) {
        signal.throwIfAborted()
        const message = chat.message[at]
        const speaker = message.name || names.members?.get(message.saying) || names[message.role]
        const cbsConditions: CbsConditions = { firstmsg: false, chatRole: message.role }
        const render = async (chatID: number) => {
            const text = withShownScope(() => risuChatParser(message.data, {
                chara: speaker, chatID, rmVar: true, visualize: true, cbsConditions
            }))
            const script = await processScriptFull(simple, text, 'editdisplay', chatID,
                cbsConditions, undefined, signal, { readOnly: true })
            signal.throwIfAborted()
            return extractContentFromDisplay(script.data)
        }
        const original = linesForTurns(chat, names, [at])
        let content: ExtractedDisplayContent
        try {
            content = await render(at)
        } catch {
            signal.throwIfAborted()
            lines.push(...original)
            continue
        }
        if (showStats) {
            const primary = !content.hasPrimaryStats && RAW_PRIMARY_STATS_HINT_RE.test(message.data)
            let panel = content
            if (at < latest && (primary || (!content.statsHtml && RAW_STATS_HINT_RE.test(message.data)))) {
                try {
                    const retry = await render(latest)
                    if (retry.statsHtml && (retry.hasPrimaryStats || !content.statsHtml)) panel = retry
                } catch {
                    signal.throwIfAborted()
                }
            }
            if (primary && !panel.hasPrimaryStats) {
                const blocks = !/<(?:think|thoughts?|reasoning|analysis|hidden|details)\b/i.test(message.data) && message.data.match(RAW_STATS_FALLBACK_RE)
                if (blocks && blocks.length) statsHtml = extractContentFromDisplay(blocks.join('\n')).statsHtml + panel.statsHtml
                else if (panel.statsHtml) statsHtml = panel.statsHtml
            } else if (panel.statsHtml) statsHtml = panel.statsHtml
        }
        const result = splitMarkedProseIntoPassages(content, { at, role: message.role, source: sourceKey(message), speaker })
        // Exact correspondence is required before exposing paragraph edits or attaching postArt.
        const identical = original.length === result.length && original.every((p, i) => p.text === result[i].text)
        const unique = new Map<string, Passage>()
        const duplicates = new Set<string>()
        if (!identical) {
            const seen = new Set<string>()
            for (const source of original) {
                if (unique.has(source.text)) duplicates.add(source.text)
                unique.set(source.text, source)
            }
            for (const line of result) {
                if (seen.has(line.text)) duplicates.add(line.text)
                seen.add(line.text)
            }
        }
        for (const [i, p] of result.entries()) {
            const source = identical ? original[i] : unique.get(p.text)
            if (source && !duplicates.has(p.text)) {
                p.sourceParagraph = source.paragraph
                p.start = source.start
                p.end = source.end
                p.guarded = source.guarded
            }
            lines.push(p)
        }
    }
    return { lines, statsHtml }
}
