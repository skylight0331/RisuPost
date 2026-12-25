import type { Card, Reference } from './library'
import type { Query } from './search'

// The standalone entry never imports RisuPost's app graph.
export interface RegionHost {
    hideImages?: boolean
    expanded?: boolean
    toggleExpanded?: () => void
    reload?: number
    load: (query: Query, page: number, nsfw: boolean, signal: AbortSignal) => Promise<Card[]>
    installed: ReadonlyMap<string, number>
    image: (card: Pick<Card, 'img'>) => string | undefined
    description: (card: Card) => string
    open: (card: Card, tag: (name: string) => void, move: (direction: number) => void) => void
    openRef: (item: Reference) => void
    openChat: (index: number) => void
    importById: () => void
    manageBlocks: () => void
    blocked: ReadonlySet<string>
    dialogOpen: boolean
    notice?: string
    /** Developer debug mode flag passed from RisuPost host. */
    devDebug?: boolean
    /** Optional persistent KV mirror for RisuRegion library inside RisuPost. */
    loadLibrary?: () => Promise<string | null>
    saveLibrary?: (raw: string) => Promise<void>
}
