import { screenRest, SCREEN_REST_EVENT } from '../sync/screenRest.svelte'
import { get } from 'svelte/store'
import type { character, Chat } from '../storage/databaseTypes'
import { isShown } from '../postTools/model'
import { hash64 } from '../storage/chatFingerprint'
import { notebooks } from './notebook.svelte'
import {
    defaultWikiOptions,
    blankWiki,
    decodeWiki,
    includeFacts,
    wikiBatch,
    wikiQuery,
    type Wiki,
    type WikiOptions
} from './wiki'
import { permission, type Permission } from './automation'
import { prefs } from './preferences'
import { editingReply, inProgress } from './editService'
import { roomKey, type Shelf } from './library.svelte'
import { excerptKey, excerpts, sourceIndex, lineKey, type Extract } from './evidence'
import { readEnd, storyLines, type Passage } from './passages'
import { assist } from './assist'

export const wikiFor = notebooks('wiki', blankWiki)
export const wikiSignature = (settings: WikiOptions) => hash64(JSON.stringify(settings))
export function readSources(chat: Chat, shelf: Shelf) {
    return storyLines(chat, { user: '', char: '' }, readEnd(chat, shelf.mark))
}
export function stillRead(chat: Chat, shelf: Shelf, parts: Extract[]) {
    const { rows } = sourceIndex(readSources(chat, shelf), Infinity)
    return parts.every(({ line }) => {
        const p = rows.get(lineKey(line))
        return p && p.version === line.version && p.at === line.at && !editingReply(line.id)
    })
}
export function unfinished(lines: Passage[], wiki: Wiki) {
    const complete = new Set(wiki.complete)
    return excerpts(lines).filter((e) => !complete.has(excerptKey(e)))
}
const jobs = new Map<string, AbortController>()
const tails = new Map<string, Promise<void>>()
export function cancelWiki(id: string) {
    jobs.get(id)?.abort()
}

/** A fast reader can finish several turns while the previous write or
 * inference is still running. Serialize per chat, never replay on launch. */
export async function automaticWiki(char: character, chat: Chat, shelf: Shelf, stamps: string[], permit: Permission) {
    const room = roomKey(char.chaId, chat.id)
    const valid = () =>
        !screenRest.resting &&
        !screenRest.browsing &&
        shelf.ready &&
        (shelf.data.automatic ?? get(prefs).remember) &&
        !document.hidden &&
        isShown(char, chat) &&
        permission(room, 'wiki')?.since === permit.since
    if (!valid()) return
    const tail = (tails.get(room) ?? Promise.resolve())
        .catch(() => {})
        .then(async () => {
            if (!valid() || inProgress(chat.id)) return
            const store = wikiFor(room)
            await store.loading
            if (!valid() || store.failed) return
            const wiki = store.data,
                options = wiki.settings ?? defaultWikiOptions
            if (wikiSignature(options) !== permit.rules) return
            const lines = readSources(chat, shelf)
            const lastUser = lines.findLast((p) => p.role === 'user')?.at ?? -1
            const group = wikiBatch(wiki, unfinished(lines, wiki), stamps, lastUser, permit.since)
            if (!group) return
            const { keys, eligible, next, tooLong } = group
            if (!keys.length || tooLong) {
                await store.save(next, valid)
                return
            }
            const controller = new AbortController()
            const abort = () => controller.abort()
            const hidden = () => {
                if (document.hidden) abort()
            }
            jobs.set(room, controller)
            window.addEventListener(SCREEN_REST_EVENT, abort)
            document.addEventListener('visibilitychange', hidden)
            let claimed: Wiki
            try {
                // Claim before dispatch. Failure and quota exhaustion go to manual
                // review, never a silent backfill on launch or the next calendar day.
                claimed = await store.save({ ...next, log: 'working' }, valid)
                const safe = () =>
                    valid() && !inProgress(chat.id) && stillRead(chat, shelf, eligible) && !controller.signal.aborted
                const result = decodeWiki(
                    await assist({
                        activity: 'wiki',
                        char,
                        chat,
                        model: permit.model,
                        request: wikiQuery(eligible, options),
                        signal: controller.signal,
                        safe,
                        automatic: { permit, task: JSON.stringify(keys) }
                    }),
                    eligible
                )
                await store.save({ ...includeFacts(claimed, result), log: result.rejected ? 'partial' : 'done' }, safe)
            } catch (error) {
                if (claimed && store.data.version === claimed.version)
                    await store
                        .save({ ...claimed, log: error?.message === 'limit' ? 'limit' : 'stopped' })
                        .catch(() => {})
            } finally {
                window.removeEventListener(SCREEN_REST_EVENT, abort)
                document.removeEventListener('visibilitychange', hidden)
                jobs.delete(room)
            }
        })
    tails.set(room, tail)
    try {
        await tail
    } finally {
        if (tails.get(room) === tail) tails.delete(room)
    }
}
