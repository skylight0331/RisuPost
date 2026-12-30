import type { ReaderArt } from './inlayArt'
import type { character, Chat } from '../storage/databaseTypes'
import type { Shelf } from './library.svelte'
import type { StoryChapter } from './chapters'
import type { Anchor, Passage } from './passages'
import type { StoryRoute } from './navigation'

export type Desk = {
    chat: Chat
    char: character
    ko: boolean
    shelf: Shelf
    page: StoryRoute
    lines: Passage[]
    end: number
    focus: number
    missing: boolean
}

export type ReaderDesk = Desk & {
    inlays: Map<string, ReaderArt>
    statsHtml: string
    chapters: StoryChapter[]
    chapterPos: number
    focusOffset: number
    fromEnd?: boolean
    returnSpot?: Anchor
    openChapter: (pos: number, options?: { spot?: Anchor; fromEnd?: boolean; returnSpot?: Anchor }) => void
}

export function entryPoint(lines: Passage[], page: StoryRoute, resume: number, end: number) {
    if (page.at != null) {
        const i = lines.findIndex((p) => p.at === page.at && (!page.paragraph || p.paragraph === page.paragraph))
        if (i !== -1) return i
    }
    if (resume >= 0) return resume
    const next = lines.findIndex((p) => p.at > end)
    return next === -1 ? Math.max(0, lines.length - 1) : next
}
