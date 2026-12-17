import type { Card, Reference } from './library'
import type { Query } from './search'

// The standalone entry never imports RisuPost's app graph.
export interface RegionHost {
    expanded?: boolean
    toggleExpanded?: () => void
    reload?: number
    load: (query: Query, page: number, nsfw: boolean, signal: AbortSignal) => Promise<Card[]>
    installed: ReadonlyMap<string, number>
    image: (card: Card) => string | undefined
    description: (card: Card) => string
    open: (card: Card, tag: (name: string) => void, move: (direction: number) => void) => void
    openRef: (item: Reference) => void
    openChat: (index: number) => void
    importById: () => void
    manageBlocks: () => void
    blocked: ReadonlySet<string>
    dialogOpen: boolean
    notice?: string
}
