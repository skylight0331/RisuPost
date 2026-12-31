import { v4 } from 'uuid'
import { remapHiddenTurns } from './postTools/hiddenTurns'
import { cloneVars, replaceTurnSnapshots, snapshotsForMessages } from './chatTools/rpgStateSnapshots'
import type { Chat } from './storage/database.svelte'

/** Branch an already detached copy. Match the old ids before assigning new
 * ones and only transfer history for messages retained in the branch. */
export function branchChat(copy: Chat, through: number): Chat {
    const sourceIds = copy.message.map(m => m.chatId)
    const truncated = through < copy.message.length - 1
    if (truncated) copy.message = copy.message.slice(0, through + 1)
    const history = snapshotsForMessages(copy.id, copy.message)
    if (truncated && history.length) copy.scriptstate = cloneVars(history.at(-1)!.vars)
    copy.id = v4()
    reissueMessageIds(copy, sourceIds)
    replaceTurnSnapshots(copy.id, history.map(s => ({ ...s, msgId: copy.message[s.turnIndex]?.chatId })))
    return copy
}

/**
 * Gives a copied or branched chat its own message ids.
 *
 * `$state.snapshot` copies keep every `message.chatId`, so two chats end up
 * sharing ids — anything keyed by message id (HypaV3 summaries, bookmarks,
 * server-side edit detection) then cannot tell them apart. This re-keys every
 * message and rewrites the in-chat references to follow.
 *
 * `sourceMessageIds` are the ids of the source chat *before* any truncation.
 * A HypaV3 summary that refers to a source message no longer present in the
 * clone (a branch cut it off) is dropped: it describes a future this branch
 * does not have. A summary whose message was already missing in the source
 * is kept untouched — that orphan predates the clone and `preserveOrphanedMemory`
 * may be relying on it.
 *
 * Mutates and returns `chat`. Does not touch `chat.id`.
 */
export function reissueMessageIds(chat: Chat, sourceMessageIds: Iterable<string | undefined>): Chat {
    const idMap = new Map<string, string>()
    for (const message of chat.message) {
        const next = v4()
        if (message.chatId) idMap.set(message.chatId, next)
        message.chatId = next
    }
    const source = new Set<string>()
    for (const id of sourceMessageIds) if (id) source.add(id)
    return remapChatReferences(chat, idMap, source)
}

/** An importer can assign new ids in the same yielding pass that decodes
 * each message. For a complete copy the map also contains all source ids.
 * A truncated branch supplies the full original id set separately. */
export function remapChatReferences(chat: Chat, idMap: ReadonlyMap<string, string>,
    source: Pick<ReadonlySet<string>, 'has'> = idMap): Chat {
    if (chat.hypaV3Data?.summaries) {
        const before = chat.hypaV3Data.summaries.length
        chat.hypaV3Data.summaries = chat.hypaV3Data.summaries.flatMap(summary => {
            const memos: string[] = []
            for (const memo of summary.chatMemos ?? []) {
                // null marks the character's first message, which is not in `message`
                if (memo == null) { memos.push(memo); continue }
                const mapped = idMap.get(memo)
                if (mapped) memos.push(mapped)
                else if (source.has(memo)) return []
                else memos.push(memo)
            }
            return [{ ...summary, chatMemos: memos }]
        })
        if (chat.hypaV3Data.summaries.length !== before) {
            // metrics index into `summaries`; stale after a drop
            delete chat.hypaV3Data.metrics
            delete chat.hypaV3Data.lastSelectedSummaries
        }
    }

    // Copies get new message IDs and no inherited reading or automation state.
    delete chat.readingMark
    delete chat.storyWiki
    delete chat.storyUsage
    if (chat.postArt) delete chat.postArt.episodeRefs
    if (Array.isArray(chat.postArt?.items)) {
        chat.postArt = {
            ...chat.postArt,
            items: chat.postArt.items.flatMap(item => {
                if (!item?.source?.id) return [item]
                const mapped = idMap.get(item.source.id)
                if (!mapped) return source.has(item.source.id) ? [] : [item]
                return [{ ...item, source: { ...item.source, id: mapped } }]
            })
        }
    }
    // Reviewed scene notes are editable content, with no provider or job.
    // Do not carry plans past the branch cut into a shorter conversation.
    if (Array.isArray(chat.postArt?.studies)) {
        chat.postArt.studies = chat.postArt.studies.flatMap(study => {
            const mapped = idMap.get(study?.source?.id)
            return mapped ? [{ ...study, source: { ...study.source, id: mapped } }] : []
        })
    }
    // A copied chat never inherits a half-finished paid image job.
    if (chat.postArt?.pending) delete chat.postArt.pending
    if (chat.postArt?.drafts) delete chat.postArt.drafts
    if (Array.isArray(chat.postArt?.board?.scenes)) {
        chat.postArt.board.scenes = chat.postArt.board.scenes.flatMap(item => {
            if (!item?.source?.id) return [item]
            const mapped = idMap.get(item.source.id)
            if (!mapped) return source.has(item.source.id) ? [] : [item]
            return [{ ...item, source: { ...item.source, id: mapped } }]
        })
    }
    remapHiddenTurns(chat, idMap)

    if (chat.bookmarks) {
        chat.bookmarks = chat.bookmarks.flatMap(id => idMap.has(id) ? [idMap.get(id)] : [])
    }
    if (chat.bookmarkNames) {
        const names: Record<string, string> = {}
        for (const [id, name] of Object.entries(chat.bookmarkNames)) {
            const mapped = idMap.get(id)
            if (mapped) names[mapped] = name
        }
        chat.bookmarkNames = names
    }
    return chat
}
