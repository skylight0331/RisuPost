import { screenRest } from '../sync/screenRest.svelte'
import { get } from 'svelte/store'
import { untrack } from 'svelte'
import type { Chat } from '../storage/databaseTypes'
import {
    anchor,
    markProgress,
    markThrough,
    visibleTurns,
    sameSource,
    readEnd,
    readSlices,
    type ReadSlice,
    type Passage,
    type ReadMark
} from './passages'
import { prefs, type ReaderLook } from './preferences'
import { readDevice, writeDevice } from './device'

export type LocalShelf = {
    mark?: ReadMark
    vnPositions?: import('./passages').Anchor[]
    custom?: ReaderLook
    stage?: number
    statusTags?: string[]
    statusPins?: string[]
    presentation?: import('./stageSettings').StagePatch
    directorGrant?: import('./director').DirectorGrant
    directorChoice?: 'auto' | 'manual' | 'off'
    takes?: import('./director').Recordings
    direction?: Record<string, import('./novel').StageOverride>
    visitedAt?: number
    briefDays?: number
    briefSize?: number
    briefOpen?: boolean
    dismissed?: number
    share?: boolean
    introduced?: boolean
    automatic?: boolean
}
export function roomKey(chaId: string, id: string) {
    return JSON.stringify([chaId, id])
}

type ProgressShelf = Pick<LocalShelf, 'mark' | 'vnPositions' | 'visitedAt' | 'introduced'>
const PROGRESS_KEYS = new Set<keyof LocalShelf>(['mark', 'vnPositions', 'visitedAt', 'introduced'])

// Each open room has one writer. Never send a local marker to a new room,
// including when an IndexedDB read finishes after switching conversations.
export class Shelf {
    // Keep high-frequency reading progress reactive in its own bucket so
    // advancing a beat never invalidates stage settings, cast, or AI direction.
    data = $state.raw<LocalShelf>({})
    progress = $state.raw<ProgressShelf>({})
    ready = $state(false)
    failed = $state(false)
    private keystamp = 0
    private dirty = false
    private timer: ReturnType<typeof setTimeout>
    readonly key: string
    readonly id: string
    private chat: Chat
    constructor(chaId: string, room: Chat) {
        this.chat = room
        this.id = room.id
        this.key = 'shelf/' + roomKey(chaId, this.id)
        void this.load()
    }
    async load() {
        try {
            const local = await readDevice<LocalShelf>(this.key)
            if (local && typeof local === 'object') {
                const { mark, vnPositions, visitedAt, introduced, ...rest } = local
                this.data = rest
                this.progress = { mark, vnPositions, visitedAt, introduced }
            }
            this.failed = false
        } catch {
            this.failed = true
        }
        this.ready = true
    }
    matches(cha: string, room: Chat) {
        return this.key === 'shelf/' + roomKey(cha, room.id)
    }
    attach(room: Chat) {
        if (this.chat !== room) this.chat = room
    }
    get snapshot(): LocalShelf {
        return { ...this.data, ...this.progress }
    }
    get vnPositions() {
        return this.progress.vnPositions
    }
    get mark(): ReadMark {
        const local = this.progress.mark ?? {}
        if (!(this.data.share ?? get(prefs).shareProgress)) return local
        const shared = this.chat.readingMark
        return shared &&
            (shared.updated ?? 0) > (local.updated ?? 0) &&
            (!shared.through || readEnd(this.chat, shared) >= 0)
            ? shared
            : local
    }
    change(patch: Partial<LocalShelf>, defer = false) {
        if (!this.ready) return
        let nextData: LocalShelf | undefined
        let nextProgress: ProgressShelf | undefined
        for (const key of Object.keys(patch) as (keyof LocalShelf)[]) {
            if (PROGRESS_KEYS.has(key)) {
                nextProgress ??= { ...this.progress }
                ;(nextProgress as Record<string, unknown>)[key] = patch[key]
            } else {
                nextData ??= { ...this.data }
                ;(nextData as Record<string, unknown>)[key] = patch[key]
            }
        }
        if (nextData) this.data = nextData
        if (nextProgress) this.progress = nextProgress
        this.dirty = true
        const share = (nextData ?? this.data).share ?? get(prefs).shareProgress
        if (
            !screenRest.resting &&
            !screenRest.browsing &&
            patch.mark &&
            share &&
            this.chat.id === this.id
        )
            this.chat.readingMark = JSON.parse(JSON.stringify(patch.mark))
        clearTimeout(this.timer)
        if (defer) this.timer = setTimeout(() => this.flush(), 350)
        else this.flush()
    }
    flush() {
        clearTimeout(this.timer)
        if (!this.ready || !this.dirty) return
        this.dirty = false
        const stamp = ++this.keystamp
        void writeDevice(this.key, this.snapshot).then(
            () => {
                if (stamp === this.keystamp) this.failed = false
            },
            () => {
                if (stamp === this.keystamp) {
                    this.failed = true
                    this.dirty = true
                }
            }
        )
    }
    // Local, per-alternative positions. Seeking within a VN is not proof
    // that the intervening paragraphs were read for the recap or wiki.
    placeNovel(p: Passage, offset: number, finished = false) {
        if (
            !this.ready ||
            p.role !== 'char' ||
            !(this.data.automatic ?? get(prefs).remember) ||
            !sameSource(p, this.chat.message[p.at])
        )
            return
        const old = this.progress.vnPositions ?? []
        const previous = old.find((row) => row.id === p.id && row.swipe === p.swipe)
        const next = finished || (p.paragraph === 1 && offset === 0) ? undefined : anchor(p, offset)
        if (
            (!next && !previous) ||
            (next &&
                previous?.line === next.line &&
                previous.version === next.version &&
                previous.paragraph === next.paragraph &&
                previous.offset === next.offset)
        )
            return
        const rest = old.filter((row) => row !== previous)
        if (next) rest.unshift(next)
        this.change({ vnPositions: rest.slice(0, 150) }, true)
    }
    note(p: Passage, offset: number, done: boolean) {
        if (!this.ready || !(this.data.automatic ?? get(prefs).remember)) return
        const previous = this.mark,
            now = Date.now()
        const mark = markProgress(this.chat, previous, p, offset, done, now)
        if (mark === previous) return
        this.change({ mark, visitedAt: now, introduced: true }, true)
        if (mark.through !== previous.through) this.notifyRead([p])
    }
    read(slices: ReadSlice[]) {
        if (!this.ready || !(this.data.automatic ?? get(prefs).remember)) return
        const prior = this.mark,
            now = Date.now()
        const finished: Passage[] = []
        const mark = readSlices(this.chat, prior, slices, now, finished)
        if (mark === prior) return
        this.change({ mark, visitedAt: now, introduced: true }, true)
        if (finished.length) this.notifyRead(finished)
    }
    confirmPart(p: Passage) {
        if (!sameSource(p, this.chat.message[p.at])) return
        const previous = visibleTurns(this.chat, p.at).at(-2)
        const cursor = anchor(p, p.text.length)
        this.change({
            mark: {
                ...this.mark,
                through: previous === undefined ? undefined : markThrough(this.chat, previous),
                cursor,
                partial: { ...cursor, offset: 0, paragraph: cursor.paragraph + 1 },
                updated: Date.now()
            },
            visitedAt: Date.now(),
            introduced: true
        })
    }
    confirm(at: number, relocate = false) {
        const through = markThrough(this.chat, at)
        if (at >= 0 && !through) return
        this.change({
            mark: {
                ...this.mark,
                through,
                partial: undefined,
                ...(relocate ? { cursor: undefined } : {}),
                updated: Date.now()
            },
            visitedAt: Date.now(),
            introduced: true
        })
    }
    toggleBookmark(p: Passage, offset = 0, title = '') {
        const old = this.mark.bookmarks ?? []
        const other = old.filter(
            (b) => b.spot.id !== p.id || b.spot.paragraph !== p.paragraph || b.spot.swipe !== p.swipe
        )
        if (other.length === old.length) other.push({ spot: anchor(p, offset), name: title.trim().slice(0, 72) })
        this.change({ mark: { ...this.mark, bookmarks: other, updated: Date.now() } })
    }
    private notifyRead(finished: Passage[]) {
        if (screenRest.resting || screenRest.browsing) return
        const stamps = finished.map((p) => JSON.stringify([p.id, p.swipe, p.version]))
        window.dispatchEvent(new CustomEvent('risupost:read', { detail: { chatId: this.id, stamps } }))
    }
}

let current: Shelf
export function shelfFor(chaId: string, chat: Chat) {
    if (!chaId || !chat?.id || chat._placeholder) return null
    if (current?.matches(chaId, chat)) {
        current.attach(chat)
        return current
    }
    return untrack(() => {
        current?.flush()
        current = new Shelf(chaId, chat)
        return current
    })
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => current?.flush())
