import type { FindHit } from './findText'
import { centerRect, paintRange } from './findDom'

type Editor = HTMLInputElement | HTMLTextAreaElement
type Hit = Pick<FindHit<unknown>, 'text' | 'start' | 'end'>

export function fieldOffsets(hit: Hit, kind: 'input' | 'textarea' | 'editable') {
    const normalize = (text: string) =>
        kind === 'input' ? text.replace(/[\r\n]/g, '') : kind === 'textarea' ? text.replace(/\r\n?/g, '\n') : text
    const start = normalize(hit.text.slice(0, hit.start)).length
    const value = normalize(hit.text.slice(hit.start, hit.end))
    return { start, end: start + value.length, value }
}

function editorRange(element: HTMLElement, hit: Hit) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let offset = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const limit = offset + (node.nodeValue?.length || 0)
        if (hit.start >= offset && hit.start < limit) range.setStart(node, hit.start - offset)
        if (hit.end > offset && hit.end <= limit) {
            range.setEnd(node, hit.end - offset)
            return range
        }
        offset = limit
    }
    return null
}

/** Textareas do not expose a DOM Range. Measure a temporary, hidden copy with
 * the same wrapping, padding and font, without modifying the live value or undo history. */
function measure(control: Editor, start: number, end: number) {
    const mirror = document.createElement('div')
    const style = getComputedStyle(control)
    const single = control instanceof HTMLInputElement
    mirror.style.cssText =
        'position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;margin:0;border:0;box-sizing:border-box;'
    for (const key of [
        'font-family',
        'font-size',
        'font-weight',
        'font-style',
        'font-variant',
        'font-stretch',
        'line-height',
        'letter-spacing',
        'word-spacing',
        'text-transform',
        'text-indent',
        'padding',
        'tab-size',
        'word-break',
        'overflow-wrap',
        'text-align',
        'direction',
        'white-space'
    ]) {
        mirror.style.setProperty(key, style.getPropertyValue(key))
    }
    mirror.style.width = control.clientWidth + 'px'
    if (single) mirror.style.whiteSpace = 'pre'
    else if (control.wrap !== 'off') {
        mirror.style.whiteSpace = 'pre-wrap'
        mirror.style.overflowWrap = 'break-word'
    }
    mirror.textContent = control.value
    document.body.appendChild(mirror)
    try {
        const range = document.createRange()
        range.setStart(mirror.firstChild!, start)
        range.setEnd(mirror.firstChild!, end)
        const origin = mirror.getBoundingClientRect()
        return Array.from(range.getClientRects(), (rect) => ({
            x: rect.left - origin.left,
            y: single ? (control.clientHeight - rect.height) / 2 : rect.top - origin.top,
            width: rect.width,
            height: rect.height
        }))
    } finally {
        mirror.remove()
    }
}

export function selectEditorText(editor: Editor, hit: Hit) {
    return showControl(editor, editor, hit, true)
}

function showControl(control: Editor, field: HTMLElement, hit: Hit, edit: boolean) {
    const single = control instanceof HTMLInputElement
    const { start, end, value } = fieldOffsets(hit, single ? 'input' : 'textarea')
    if (!value || control.value.slice(start, end) !== value) return
    if (edit) control.focus({ preventScroll: true })
    control.setSelectionRange(start, end)
    const rects = measure(control, start, end)
    const rect = rects[0]
    if (!rect) return
    control.scrollTop = Math.max(0, rect.y + rect.height / 2 - control.clientHeight / 2)
    control.scrollLeft = Math.max(0, rect.x + Math.min(rect.width, control.clientWidth) / 2 - control.clientWidth / 2)
    if (edit) return () => {}
    // A native selection is normally invisible while the caret remains in Ctrl+F.
    const layer = document.createElement('span')
    layer.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden;z-index:51'
    layer.ariaHidden = 'true'
    field.appendChild(layer)
    const draw = () => {
        const box = control.getBoundingClientRect(),
            outer = field.getBoundingClientRect()
        Object.assign(layer.style, {
            left: box.left - outer.left + control.clientLeft + 'px',
            top: box.top - outer.top + control.clientTop + 'px',
            width: control.clientWidth + 'px',
            height: control.clientHeight + 'px'
        })
        layer.replaceChildren()
        for (const r of rects) {
            const x = r.x - control.scrollLeft,
                y = r.y - control.scrollTop
            if (y > control.clientHeight || y + r.height < 0) continue
            const mark = document.createElement('span')
            mark.style.cssText =
                'position:absolute;pointer-events:none;background:#ffbe2775;border-bottom:2px solid #df9c13'
            Object.assign(mark.style, { left: x + 'px', top: y + 'px', width: r.width + 'px', height: r.height + 'px' })
            layer.appendChild(mark)
        }
    }
    draw()
    control.addEventListener('scroll', draw)
    return () => {
        layer.remove()
        control.removeEventListener('scroll', draw)
    }
}

export function showEditorMatch(field: HTMLElement, hit: Hit, edit: boolean) {
    const editor = field.querySelector<HTMLElement>('input:not([type=hidden]),textarea,[contenteditable=true]')
    if (!editor) return
    if (editor instanceof HTMLInputElement || editor instanceof HTMLTextAreaElement)
        return showControl(editor, field, hit, edit)
    const range = editorRange(editor, hit)
    if (!range || range.toString() !== hit.text.slice(hit.start, hit.end)) return
    if (edit) {
        editor.focus({ preventScroll: true })
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
    }
    centerRect(editor, range.getBoundingClientRect())
    return edit ? () => {} : paintRange('rp-find-lore', range, editor)
}

/** Only move the owning pane. scrollIntoView also scrolls the app shell in a WebView. */
export function revealInPane(element: HTMLElement, sticky?: HTMLElement) {
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
        if (node.scrollHeight <= node.clientHeight || !/^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY))
            continue
        const top = sticky && node.contains(sticky) ? sticky.offsetHeight + 8 : 8
        const box = node.getBoundingClientRect()
        const rect = element.getBoundingClientRect()
        if (rect.top < box.top + top || rect.bottom > box.bottom - 8) {
            if (rect.height + top >= box.height) node.scrollTop += rect.top - box.top - top
            else centerRect(node, rect, top)
        }
        return
    }
}
