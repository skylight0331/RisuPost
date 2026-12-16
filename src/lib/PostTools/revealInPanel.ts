// Keep the first action in view on small screens. Never scroll the
// underlying chat or move focus into a text field (which opens a keyboard).
export function revealInPanel(el: HTMLElement) {
    const panel = el?.closest<HTMLElement>('.pm-body, .rp-panel')
    if (!panel || panel.hidden) return
    const top = el.getBoundingClientRect().top - panel.getBoundingClientRect().top
    const inset = (panel.querySelector('.pm-segments')?.clientHeight ?? 0) + 12
    if (top < inset || top > panel.clientHeight * .25) panel.scrollTop += top - inset
}
