import type { Chat, Message } from '../storage/databaseTypes'
import { glyphs, sceneOffsets, type ReadingPoint } from './chatScenery'

type Row = Pick<Message, 'role' | 'data'>
type Anchor = { offset: number; range: Range }

// Build glyph ranges only for the current multi-scene reply. This also
// handles several tags inside a single markdown paragraph. No nodes are
// inserted in the editable message, so copy, translation and anchors agree.
function anchors(root: HTMLElement, row: Row, infer: boolean): Anchor[] {
    const plan = sceneOffsets(row.data, infer, row)
    if (!plan?.prose) return []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const nodes: { node: Text; at: number }[] = []
    let rendered = ''
    for (let it = walker.nextNode(); it; it = walker.nextNode()) {
        if (
            it.parentElement?.closest(
                'script,style,pre,code,button,textarea,[hidden],[data-rp-editor],[aria-hidden="true"]'
            )
        )
            continue
        const text = glyphs(it.textContent || '')
        if (!text) continue
        nodes.push({ node: it as Text, at: rendered.length })
        rendered += text
    }
    if (!rendered) return []
    const result: Anchor[] = []
    const exact = rendered === plan.prose
    let start = 0,
        entry = 0,
        index = 0,
        at = 0
    for (const { offset } of plan.cues) {
        if (!offset || offset >= plan.prose.length) continue
        // For a plugin-decorated message use an ordered, exact phrase.
        // If the display is translated, do not guess a paragraph by height.
        const pos = exact ? offset : rendered.indexOf(plan.prose.slice(offset, offset + 24), start)
        if (pos < 0) continue
        start = pos + 1
        while (entry + 1 < nodes.length && nodes[entry + 1].at <= pos) {
            entry++
            index = 0
            at = nodes[entry].at
        }
        const { node } = nodes[entry]
        while (index < node.length) {
            const letter = String.fromCodePoint(node.data.codePointAt(index))
            if (glyphs(letter)) {
                if (at >= pos) {
                    const range = document.createRange()
                    range.setStart(node, index)
                    range.setEnd(node, index + letter.length)
                    result.push({ offset, range })
                    break
                }
                at += letter.length
            }
            index += letter.length
        }
    }
    return result
}

function lastThrough<T>(list: T[], past: (value: T) => boolean) {
    let lo = 0,
        hi = list.length
    while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (past(list[mid])) lo = mid + 1
        else hi = mid
    }
    return list[lo - 1]
}

/** Only observe the mounted row list, the selected message and the chat
 * viewport. Reverse flex order is independent of history/page offsets. */
export function followScenes(
    viewport: HTMLElement,
    chat: Chat,
    greeting: Row,
    infer: boolean,
    report: (point: ReadingPoint) => void
) {
    let rows: HTMLElement[] = []
    let current: HTMLElement | undefined
    let marks: Anchor[] = []
    let timer: ReturnType<typeof setTimeout>,
        frame = 0
    const list = viewport.querySelector<HTMLElement>('[data-rp-turns]')
    const content = new MutationObserver(() => {
        current = undefined
        queue()
    })
    const size = new ResizeObserver(() => queue())
    function sample() {
        if (!viewport.isConnected || !rows.length || document.hidden) return
        const box = viewport.getBoundingClientRect()
        if (!box.height) return
        const y = box.top + box.height * 0.42
        const bottom = Math.abs(viewport.scrollTop) < 2
        const el = bottom ? rows.at(-1) : (lastThrough(rows, (e) => e.getBoundingClientRect().top <= y) ?? rows[0])
        const turn = Number(el.dataset.risuRow ?? el.dataset.chatIndex)
        if (!Number.isInteger(turn)) return
        if (current !== el) {
            content.disconnect()
            current = el
            const row = turn === -1 ? greeting : chat.message[turn]
            const root = el.querySelector<HTMLElement>('.chattext')
            marks = []
            if (row?.data && !(turn === chat.message.length - 1 && chat.isStreaming)) {
                content.observe(root ?? el, { childList: true, subtree: true, characterData: true })
                if (root) marks = anchors(root, row, infer)
            }
        }
        const active = bottom
            ? undefined
            : lastThrough(marks, (m) => {
                  const rect = m.range.getBoundingClientRect()
                  return rect.height > 0 && rect.top <= y
              })
        report({ turn, offset: bottom ? Infinity : (active?.offset ?? 0) })
    }
    function queue(delay = 60) {
        clearTimeout(timer)
        cancelAnimationFrame(frame)
        timer = setTimeout(() => {
            frame = requestAnimationFrame(sample)
        }, delay)
    }
    function scroll() {
        // Match pixel-bg plugin's calm 220ms scroll debounce so flicking through
        // chat history never churns intermediate rasterizations.
        queue(220)
    }
    function refresh() {
        const first = viewport.querySelector<HTMLElement>('.risu-chat[data-chat-index="-1"]')
        rows = Array.from(list?.querySelectorAll<HTMLElement>(':scope > [data-risu-row]') ?? []).reverse()
        if (first) rows.unshift(first)
        size.disconnect()
        size.observe(viewport)
        if (list) size.observe(list)
        if (first) size.observe(first)
        current = undefined
        content.disconnect()
        queue()
    }
    const mounted = new MutationObserver(refresh)
    if (list) mounted.observe(list, { childList: true })
    viewport.addEventListener('scroll', scroll, { passive: true })
    document.addEventListener('visibilitychange', scroll)
    refresh()
    return () => {
        clearTimeout(timer)
        cancelAnimationFrame(frame)
        viewport.removeEventListener('scroll', scroll)
        document.removeEventListener('visibilitychange', scroll)
        mounted.disconnect()
        content.disconnect()
        size.disconnect()
    }
}
