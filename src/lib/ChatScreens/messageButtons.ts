// A second copy of a message's button row at its bottom (0.7.5): for very long
// messages in New UI on a computer, so reroll / swipe / copy are reachable
// after reading to the end without scrolling back up. Pure rules; the row is
// rendered in Chat.svelte from the same snippet as the top row.

/**
 * Whether the theme puts the buttons on top. '' (NodeOnly Standard) puts them
 * in a footer under the text; cardboard pins them to the card's corner;
 * mobilechat has none; customHTML places them where the user's HTML says.
 * Every other theme value falls through to the shared layout with the row on top.
 */
export function themeHasTopButtonRow(theme: string | undefined | null): boolean {
    const t = theme ?? ''
    if (t === '' || t === 'cardboard' || t === 'mobilechat' || t === 'customHTML') return false
    return true
}

/** The text area counts as long once it is taller than this share of the window. */
export const LONG_BODY_SHARE = 0.75
/** Before the first size report (or while editing): a character count stands in. */
export const LONG_MESSAGE_CHARS = 3000

export interface BottomRowInput {
    /** New RisuPost UI is in use. */
    newUi: boolean
    /** Window at least 720px wide (not New UI's phone layout). */
    desktop: boolean
    theme: string | undefined | null
    /** No text (greeting placeholder) or a comment marker. */
    blank: boolean
    comment: boolean
    /** Rendered height of the message box (ResizeObserver), 0 when unknown. */
    bodyHeight: number
    viewportHeight: number
    /** Length of the message source, the fallback measure. */
    textLength: number
    /** Developer debug mode: also enable the bottom button row on narrow/mobile layouts. */
    allowMobile?: boolean
}

export function bottomButtonsWanted(i: BottomRowInput): boolean {
    if (!i.newUi || (!i.desktop && !i.allowMobile) || i.blank || i.comment) return false
    if (!themeHasTopButtonRow(i.theme)) return false
    if (i.bodyHeight > 0 && i.viewportHeight > 0) return i.bodyHeight > i.viewportHeight * LONG_BODY_SHARE
    return i.textLength > LONG_MESSAGE_CHARS
}
