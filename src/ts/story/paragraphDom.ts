import { matchingParagraphs, paragraphs, type Paragraph } from './passages'
import { sceneWords } from '../postTools/sceneSources'

const selector = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th'
export const interactive =
    'a,button,input,textarea,video,audio,svg,img,iframe,select,[contenteditable=true],[data-risu-art],[data-rp-editor]'
export function blockOf(root: HTMLElement, element: Element) {
    if (!root?.contains(element) || element.closest(interactive)) return
    const block = element.closest<HTMLElement>(selector)
    if (block && root.contains(block)) return block
    let item = element as HTMLElement
    while (item && item !== root && item.parentElement !== root) item = item.parentElement
    if (item && item !== root && !item.querySelector(selector)) return item
}
export function blocks(root: HTMLElement) {
    const children = Array.from(root?.querySelectorAll<HTMLElement>(selector) ?? []).filter(
        (e) => !e.querySelector(selector) && e.textContent?.trim() && !e.closest(interactive)
    )
    if (!children.length && root)
        for (const el of Array.from(root.children)) {
            if (el instanceof HTMLElement && el.textContent?.trim() && !el.matches(interactive)) children.push(el)
        }
    return children
}
export function renderedIndex(parts: Paragraph[], elements: string[], ordinal: number) {
    if (ordinal < 0 || !elements[ordinal]) return -1
    const matches = matchingParagraphs(parts, elements[ordinal])
    if (matches.length === 1) return matches[0]
    if (matches.length < 2 || elements.length !== parts.length || !matches.includes(ordinal)) return -1
    // A complete ordered correspondence disambiguates equal lines. A
    // transformed or incomplete DOM must never silently choose the first.
    return elements.every((text, i) => sceneWords(text) === sceneWords(parts[i].text)) ? ordinal : -1
}
export function pickBlock(root: HTMLElement, block: HTMLElement, raw: string) {
    const all = blocks(root)
    return renderedIndex(
        paragraphs(raw),
        all.map((el) => el.textContent),
        all.indexOf(block)
    )
}
export function atPoint(block: HTMLElement, x: number, y: number) {
    const doc = document as Document & {
        caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    }
    const caret = doc.caretPositionFromPoint?.(x, y)
    const fallback = !caret && doc.caretRangeFromPoint?.(x, y)
    const node = caret?.offsetNode ?? fallback?.startContainer
    if (!node || !block?.contains(node)) return 0
    const range = document.createRange()
    range.selectNodeContents(block)
    range.setEnd(node, caret?.offset ?? fallback?.startOffset ?? 0)
    return range.toString().length
}

export function flash(el: HTMLElement) {
    if (!el?.isConnected) return
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        el.animate?.(
            [
                { background: 'color-mix(in srgb,var(--risu-theme-primary) 30%,transparent)' },
                { background: 'transparent' }
            ],
            { duration: 1700 }
        )
    else {
        const outline = el.style.outline
        el.style.outline = '1px solid var(--risu-theme-primary)'
        setTimeout(() => {
            el.style.outline = outline
        }, 1400)
    }
}

/** Only return glyphs actually inside the viewport. If styling or translation
 * changes the text mapping, an incomplete paragraph is deliberately ignored. */
export function visibleRange(block: HTMLElement, text: string, top: number, bottom: number) {
    const rect = block.getBoundingClientRect()
    if (!rect.height || !rect.width || bottom <= rect.top || rect.bottom <= top) return
    if (rect.top >= top && rect.bottom <= bottom) return { start: 0, end: text.length }
    const raw = block.textContent ?? ''
    if (raw.trim() !== text) return
    const from = raw.length - raw.trimStart().length
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    const nodes: { node: Text; at: number }[] = []
    let at = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        nodes.push({ node: node as Text, at })
        at += node.textContent?.length ?? 0
    }
    const range = document.createRange()
    function first(match: (r: DOMRect) => boolean) {
        let lo = 0,
            hi = text.length
        while (lo < hi) {
            const mid = (lo + hi) >>> 1
            const entry = nodes.findLast((n) => n.at <= from + mid)
            if (!entry) return -1
            const offset = from + mid - entry.at
            range.setStart(entry.node, offset)
            range.setEnd(entry.node, offset + 1)
            const r = range.getBoundingClientRect()
            if (!r.height) return -1
            if (match(r)) hi = mid
            else lo = mid + 1
        }
        return lo
    }
    const start = first((r) => r.top >= top)
    const end = first((r) => r.bottom > bottom)
    if (start >= 0 && end > start) return { start, end }
}
