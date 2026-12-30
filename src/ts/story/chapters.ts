import type { Chat } from '../storage/databaseTypes'
import { visibleTurns, type Anchor } from './passages'
import type { StoryRoute } from './navigation'

export interface StoryChapter {
    /** 1-based episode number (stable regardless of hideUserTurns) */
    number: number
    /** All visible message indices (`at`) belonging to this chapter */
    turns: number[]
    /** `user` message indices in this chapter */
    userTurns: number[]
    /** `char` message indices in this chapter */
    charTurns: number[]
    /** First and last `at` index in `chat.message` */
    firstAt: number
    lastAt: number
    /** Primary speaker label for TOC display */
    leadSpeaker: string
}

/**
 * Split visible chat turns into episode chapters by conversation role:
 * Each `[user turn(s) + following char reply(s)]` forms 1 chapter.
 * Any leading `char` turn(s) before the first `user` turn form Chapter 1.
 *
 * Keep the index independent of rendered prose and unread previews.
 */
export function splitChapters(
    chat: Chat,
    names: { user: string; char: string; members?: ReadonlyMap<string, string> },
    end = Infinity
): StoryChapter[] {
    const turns = visibleTurns(chat, end, true)
    if (!turns.length) return []

    const rawGroups: { turns: number[]; userTurns: number[]; charTurns: number[] }[] = []

    for (const at of turns) {
        const msg = chat.message[at]
        const role = msg?.role
        const current = rawGroups.at(-1)
        const shouldStartNew = !current || (role === 'user' && current.charTurns.length > 0)

        if (shouldStartNew) {
            rawGroups.push({
                turns: [at],
                userTurns: role === 'user' ? [at] : [],
                charTurns: role === 'char' ? [at] : [],
            })
        } else {
            current.turns.push(at)
            if (role === 'user') current.userTurns.push(at)
            else if (role === 'char') current.charTurns.push(at)
        }
    }

    return rawGroups.map((group, idx) => {
        const primaryAt = group.charTurns[0] ?? group.turns[0]
        const primaryMsg = chat.message[primaryAt]
        for (const at of group.turns) void chat.message[at].swipeId
        const leadSpeaker =
            primaryMsg?.name ||
            names.members?.get(primaryMsg?.saying) ||
            (primaryMsg?.role ? names[primaryMsg.role] : names.char) ||
            names.char

        return {
            number: idx + 1,
            turns: group.turns,
            userTurns: group.userTurns,
            charTurns: group.charTurns,
            firstAt: group.turns[0],
            lastAt: group.turns[group.turns.length - 1],
            leadSpeaker,
        }
    })
}

export function visibleChapters(chapters: StoryChapter[], hideUserTurns: boolean): StoryChapter[] {
    if (!hideUserTurns) return chapters
    return chapters.filter((ch) => ch.charTurns.length > 0)
}

export function chapterTurns(chapter: StoryChapter, hideUserTurns: boolean): number[] {
    return hideUserTurns ? chapter.charTurns : chapter.turns
}

/**
 * Determine which chapter index (within `chapters`) should open first without
 * rendering any other chapter's CBS/scripts.
 */
export function initialChapterIndex(
    chat: Chat,
    chapters: StoryChapter[],
    page: StoryRoute,
    cursor: Anchor | undefined,
    end: number
): number {
    if (!chapters.length) return -1

    const findByAt = (targetAt: number) => {
        const exact = chapters.findIndex((ch) => ch.turns.includes(targetAt))
        if (exact >= 0) return exact
        const range = chapters.findIndex((ch) => ch.firstAt <= targetAt && targetAt <= ch.lastAt)
        if (range >= 0) return range
        const after = chapters.findIndex((ch) => ch.lastAt >= targetAt)
        return after >= 0 ? after : chapters.length - 1
    }

    if (page.at != null) {
        return findByAt(page.at)
    }

    const spot = page.spot ?? cursor
    if (spot?.id) {
        const msgAt = chat.message.findIndex((m) => m?.chatId === spot.id)
        if (msgAt >= 0) {
            return findByAt(msgAt)
        }
    }

    if (end >= 0) {
        const nextUnread = chapters.findIndex((ch) => ch.lastAt > end)
        return nextUnread >= 0 ? nextUnread : chapters.length - 1
    }

    return 0
}

export function prefetchChapter(load: () => void) {
    if (typeof window.requestIdleCallback === 'function') {
        const id = window.requestIdleCallback(load, { timeout: 600 })
        return () => window.cancelIdleCallback(id)
    }
    const timer = setTimeout(load, 120)
    return () => clearTimeout(timer)
}
