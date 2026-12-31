import { literalMatcher, type FindHit } from './findText'

type TextHit = Pick<FindHit<unknown>, 'text' | 'start' | 'end' | 'occurrence' | 'occurrences'>
type Chunk = { node: Text; start: number }

/** Keep DOM offsets through Markdown's split text nodes. Never wrap or rewrite
 * the message: plugins, selections and the paragraph editor own that DOM. */
function textMap(root: HTMLElement) {
    const chunks: Chunk[] = []
    let text = ''
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
        acceptNode(node) {
            if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT
            const element = node as HTMLElement
            if (
                element.matches(
                    'script,style,noscript,template,svg,textarea,button,select,[hidden],[aria-hidden="true"],[data-rp-editor],.hidden'
                ) ||
                element.style?.display === 'none' ||
                element.style?.visibility === 'hidden'
            )
                return NodeFilter.FILTER_REJECT
            return /^(BR|P|DIV|LI|TR|PRE|H[1-6])$/.test(element.tagName)
                ? NodeFilter.FILTER_ACCEPT
                : NodeFilter.FILTER_SKIP
        }
    })
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType !== Node.TEXT_NODE) {
            if (text && !text.endsWith('\n')) text += '\n'
        } else if (node.nodeValue) {
            chunks.push({ node: node as Text, start: text.length })
            text += node.nodeValue
        }
    }
    return { text, chunks }
}

function makeRange(chunks: Chunk[], start: number, end: number) {
    const range = document.createRange()
    let from = false
    for (const chunk of chunks) {
        const limit = chunk.start + chunk.node.length
        if (!from && start >= chunk.start && start < limit) {
            range.setStart(chunk.node, start - chunk.start)
            from = true
        }
        if (from && end > chunk.start && end <= limit) {
            range.setEnd(chunk.node, end - chunk.start)
            return range
        }
    }
    return null
}

function nearby(text: string, pos: number, direction: 1 | -1) {
    const section = direction === 1 ? text.slice(pos, pos + 64) : text.slice(Math.max(0, pos - 64), pos)
    const chars = Array.from(section.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
    return (direction === -1 ? chars.reverse() : chars).slice(0, 18)
}

/** If markup, plugin commands, etc. changed the number of hits, only accept a
 * unique contextual match. Do not silently jump to another copy of the word. */
export function renderedOffset(hit: TextHit, rendered: string) {
    if (hit.end <= hit.start || !rendered) return -1
    if (rendered === hit.text) return hit.start
    const word = hit.text.slice(hit.start, hit.end)
    const offsets: number[] = []
    const matcher = literalMatcher(word)
    let match: RegExpExecArray | null
    while ((match = matcher.exec(rendered))) offsets.push(match.index)
    if (offsets.length === hit.occurrences) return offsets[hit.occurrence] ?? -1
    if (!offsets.length) return -1
    const prefix = nearby(hit.text, hit.start, -1),
        suffix = nearby(hit.text, hit.end, 1)
    function score(text: string, pos: number, before: string[], after: string[]) {
        const same = (a: string[], b: string[]) => {
            let n = 0
            while (n < a.length && a[n] === b[n]) n++
            return n
        }
        return same(before, nearby(text, pos, -1)) + same(after, nearby(text, pos + word.length, 1))
    }
    let best = -1,
        max = 1
    for (const pos of offsets) {
        const value = score(rendered, pos, prefix, suffix)
        if (value > max) {
            best = pos
            max = value
        } else if (value === max) best = -1
    }
    if (best === -1) return -1
    // A hidden occurrence can have a similar prefix to a visible one.
    const left = nearby(rendered, best, -1),
        right = nearby(rendered, best + word.length, 1)
    matcher.lastIndex = 0
    while ((match = matcher.exec(hit.text))) {
        if (match.index !== hit.start && score(hit.text, match.index, left, right) >= max) return -1
    }
    return best
}

export function renderedRange(root: HTMLElement, hit: TextHit) {
    const { text, chunks } = textMap(root)
    const start = renderedOffset(hit, text)
    if (start < 0) return null
    return makeRange(chunks, start, start + hit.end - hit.start)
}

export function centerRect(scroller: HTMLElement, rect: DOMRect, topInset = 0) {
    const box = scroller.getBoundingClientRect()
    const top = box.top + topInset
    const middle = top + Math.max(0, box.height - topInset) * 0.46
    const delta = rect.top + Math.min(20, rect.height / 2) - middle
    if (Math.abs(delta) > 1) scroller.scrollTop += delta
}

export function paintRange(name: 'rp-find-chat' | 'rp-find-lore', range: Range, clip: HTMLElement) {
    if (globalThis.CSS?.highlights && typeof Highlight !== 'undefined') {
        const highlight = new Highlight(range)
        highlight.priority = 100
        CSS.highlights.set(name, highlight)
        return () => {
            if (CSS.highlights.get(name) === highlight) CSS.highlights.delete(name)
        }
    }

    // Older webviews lack Custom Highlight. Draw only the visible rectangles
    // without stealing the selection from the search field.
    const layer = document.createElement('div')
    layer.ariaHidden = 'true'
    layer.style.cssText = 'position:fixed;inset:0;z-index:60;pointer-events:none;overflow:hidden'
    document.body.appendChild(layer)
    const draw = () => {
        layer.replaceChildren()
        if (!clip.isConnected || !range.startContainer.isConnected) return
        const box = clip.getBoundingClientRect()
        for (const rect of Array.from(range.getClientRects())) {
            const x = Math.max(box.left, rect.left),
                y = Math.max(box.top, rect.top)
            const w = Math.min(box.right, rect.right) - x,
                h = Math.min(box.bottom, rect.bottom) - y
            if (w <= 0 || h <= 0) continue
            const mark = document.createElement('i')
            Object.assign(mark.style, {
                position: 'absolute',
                left: x + 'px',
                top: y + 'px',
                width: w + 'px',
                height: h + 'px',
                background: '#ffc23985',
                outline: '1px solid #ed961c'
            })
            layer.appendChild(mark)
        }
    }
    draw()
    window.addEventListener('scroll', draw, true)
    window.addEventListener('resize', draw)
    return () => {
        layer.remove()
        window.removeEventListener('scroll', draw, true)
        window.removeEventListener('resize', draw)
    }
}

// Only editable, visible AI replies register a paragraph editor. A WeakMap
// avoids serializing an edit target or attaching user text to the DOM.
export const paragraphEditors = new WeakMap<HTMLElement, (hit: FindHit<number>, node: Node) => boolean>()

export interface ChatFindTarget {
    valid(): boolean
    reveal(row: HTMLElement, scroller: HTMLElement): boolean
}

/** During a history jump, offscreen placeholders are replaced by measured rows
 * over several frames. Follow the exact Range only for that short transition.
 * Never drag a reader back after a manual scroll or another navigation. */
export function followFindRange(viewport: HTMLElement, row: HTMLElement, range: Range) {
    const events = new AbortController()
    let frame = 0
    let timer: ReturnType<typeof setTimeout>
    let framesLeft = 6
    function measure() {
        if (events.signal.aborted || !row.isConnected || !range.startContainer.isConnected) return
        const rect = range.getBoundingClientRect()
        if (rect.height) centerRect(viewport, rect)
        if (--framesLeft > 0) frame = requestAnimationFrame(measure)
    }
    function schedule() {
        if (events.signal.aborted) return
        cancelAnimationFrame(frame)
        framesLeft = 3
        frame = requestAnimationFrame(measure)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(viewport)
    observer.observe(row)
    const list = viewport.querySelector('[data-rp-turns]')
    if (list) observer.observe(list)
    function stop() {
        events.abort()
        cancelAnimationFrame(frame)
        clearTimeout(timer)
        observer.disconnect()
    }
    const opts = { capture: true, passive: true, signal: events.signal }
    for (const event of ['wheel', 'touchstart', 'pointerdown']) window.addEventListener(event, stop, opts)
    window.addEventListener(
        'keydown',
        (e) => {
            if (['PageUp', 'PageDown', 'Home', 'End', 'ArrowDown', 'ArrowUp', ' '].includes(e.key)) stop()
        },
        opts
    )
    frame = requestAnimationFrame(measure)
    timer = setTimeout(stop, 1200)
    return stop
}
