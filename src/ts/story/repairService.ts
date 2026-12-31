import { screenRest, SCREEN_REST_EVENT } from '../sync/screenRest.svelte'
import type { SendContext } from '../process/send/context'
import { get } from 'svelte/store'
import { DBState } from '../stores.svelte'
import { getShownChat, getShownCharacter } from '../storage/database.svelte'
import type { Chat, Message, character } from '../storage/databaseTypes'
import { isShown } from '../postTools/model'
import { pluginV2 } from '../plugins/pluginRegistry'
import { getModuleTriggers } from '../process/modules'
import { assist, jobError, submodel } from './assist'
import { editingReply, inProgress } from './editService'
import { shelfFor, roomKey } from './library.svelte'
import { readEnd, storyLines, visibleTurns } from './passages'
import { sourceIndex } from './evidence'
import { blankReview, reviewPlan, ruleSignature, validateReview, finishReview, keepReview, type Result } from './repair'
import { notebooks } from './notebook.svelte'
import { permission } from './automation'
import { announce, reviews, type ReviewSession } from './reviewStatus'

export const reviewFor = notebooks('repair', blankReview)
export function safeBefore(ctx: SendContext) {
    const { char, chat } = ctx.target()
    const session = ctx.arg.review
    const db = DBState.db
    if (
        !session?.hold ||
        session.attempted ||
        ctx.arg.continue ||
        ctx.arg.laneHold ||
        String(char.type) === 'group' ||
        !isShown(char, chat) ||
        db.igpPrompt?.trim() ||
        db.autoContinueMinTokens > 0 ||
        db.autoContinueChat ||
        db.outputImageModal ||
        char.inlayViewScreen ||
        pluginV2.chatOutput.size ||
        session.room !== roomKey(char.chaId, chat.id)
    )
        return false
    if (
        [...(char.triggerscript ?? []), ...getModuleTriggers()].some(
            (t) => t.type === 'output' || ['triggerlua', 'triggercode'].includes(t.effect?.[0]?.type)
        )
    )
        return false
    return (
        !document.hidden &&
        permission(session.room, 'repair')?.since === session.permit.since &&
        submodel(chat).key === session.permit.model
    )
}
export function stopReview(room: string) {
    get(reviews).get(room)?.stop?.()
}
function receipt(result: Result, ko: boolean) {
    const a = result.applied.length,
        p = result.proposed.length
    if (a) return ko ? a + '곳 자동 교정 · 비교와 복원' : a + ' corrections · Review or restore'
    if (p) return ko ? p + '곳 교정 제안 · 확인하기' : p + ' suggestions · Review'
    return ko ? '검사한 범위에서 바꿀 곳을 찾지 못했어요.' : 'No changes suggested in the checked text.'
}

async function inspect(
    char: character,
    chat: Chat,
    session: ReviewSession,
    msg: Message,
    at: number,
    pre: boolean,
    valid: () => boolean,
    parent?: AbortSignal
) {
    const { room, permit } = session
    const old = msg.data,
        id = msg.chatId
    const ko = DBState.db.language === 'ko'
    const t = (a: string, b: string) => (ko ? a : b)
    const controller = new AbortController()
    const abort = () => controller.abort()
    const edit = (event: Event) => {
        if ((event as CustomEvent).detail === id) abort()
    }
    const hidden = () => {
        if (document.hidden) abort()
    }
    if (
        screenRest.resting ||
        screenRest.browsing ||
        !valid() ||
        !isShown(char, chat) ||
        !id ||
        !old.trim() ||
        parent?.aborted ||
        get(reviews).get(room)?.busy
    )
        return old
    session.attempted = true
    const timer = setTimeout(abort, pre ? 8000 : 60000)
    parent?.addEventListener('abort', abort, { once: true })
    window.addEventListener(SCREEN_REST_EVENT, abort)
    window.addEventListener('risupost:edit-start', edit)
    document.addEventListener('visibilitychange', hidden)
    announce(room, { id, busy: true, before: pre, text: t('답변 교정 중', 'Checking reply'), stop: abort })
    const stopped = new Promise<never>((_, reject) =>
        controller.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), {
            once: true
        })
    )
    async function run() {
        const shelf = shelfFor(char.chaId, chat),
            store = reviewFor(room)
        await store.loading
        if (store.failed) throw new Error('save')
        const prior = store.data
        if (ruleSignature(prior.rules) !== permit.rules) throw new Error('changed')
        const lines = () => storyLines(chat, { char: '', user: '' }, shelf?.ready ? readEnd(chat, shelf.mark) : -1)
        const plan = reviewPlan(old, prior.rules, lines(), at, ko, undefined, true)
        const safe = () => {
            if (
                screenRest.resting ||
                screenRest.browsing ||
                !valid() ||
                controller.signal.aborted ||
                !isShown(char, chat) ||
                editingReply(id) ||
                document.hidden ||
                store.data.version !== prior.version ||
                permission(room, 'repair')?.since !== permit.since ||
                submodel(chat).key !== permit.model
            )
                return false
            const index = sourceIndex(lines(), at - 1)
            return plan.dependencies.every((k) => index.rows.has(k))
        }
        if (!plan.segments.length && prior.rules.candidateOnly) {
            if (safe())
                announce(room, {
                    id,
                    text: t('맞는 후보가 없어 기기에서만 확인했어요 · 요청 0회', 'No matching passages · 0 requests')
                })
            return old
        }
        if (!plan.segments.length) throw new Error('format')
        const answer = await assist({
            activity: 'repair',
            char,
            chat,
            request: plan.request,
            model: permit.model,
            signal: controller.signal,
            automatic: { permit, task: id },
            safe
        })
        const { result, next } = finishReview(msg, plan, validateReview(answer, plan), pre, true)
        if (!safe()) throw new Error('changed')
        await store.save(keepReview(prior, result), safe)
        if (
            screenRest.resting ||
            screenRest.browsing ||
            !valid() ||
            controller.signal.aborted ||
            !isShown(char, chat) ||
            document.hidden ||
            permission(room, 'repair')?.since !== permit.since ||
            submodel(chat).key !== permit.model
        )
            throw new Error('changed')
        announce(room, { id, text: receipt(result, ko) })
        return next
    }
    try {
        return await Promise.race([run(), stopped])
    } catch (e) {
        announce(room, { id, text: jobError(e, ko) })
        return old
    } finally {
        clearTimeout(timer)
        parent?.removeEventListener('abort', abort)
        window.removeEventListener(SCREEN_REST_EVENT, abort)
        window.removeEventListener('risupost:edit-start', edit)
        document.removeEventListener('visibilitychange', hidden)
    }
}
/** Only for a single, finished reply, before it is published. Failure to
 * persist the inverse, consent changes and timeouts all leave it intact. */
export async function beforeReply(ctx: SendContext, text: string) {
    const { char, chat } = ctx.target()
    const count = chat.message.length,
        last = chat.message.at(-1)
    const data = last?.data
    const valid = () =>
        !ctx.abortSignal.aborted &&
        ctx.ownTarget()?.chat === chat &&
        chat.message.length === count &&
        chat.message.at(-1) === last &&
        last?.data === data
    if (!safeBefore(ctx) || ctx.generationInfo?.truncated) return text
    return inspect(
        char,
        chat,
        ctx.arg.review,
        { role: 'char', data: text, chatId: ctx.generationId },
        count,
        true,
        valid,
        ctx.abortSignal
    )
}
export async function checkPosted(session: ReviewSession) {
    if (!session?.replyId || session.attempted || document.hidden) return
    const char = getShownCharacter(),
        chat = getShownChat()
    if (!char || !chat || session.room !== roomKey(char.chaId, chat.id) || chat.isStreaming || inProgress(chat.id))
        return
    const at = chat.message.findIndex((m) => m?.chatId === session.replyId)
    const message = chat.message[at]
    if (!message || message.role !== 'char' || message.generationInfo?.truncated || !visibleTurns(chat).includes(at))
        return
    const data = message.data,
        swipe = message.swipeId,
        length = chat.message.length
    const valid = () =>
        !inProgress(chat.id) &&
        chat.message[at] === message &&
        message.data === data &&
        message.swipeId === swipe &&
        chat.message.length === length &&
        visibleTurns(chat).includes(at)
    await inspect(char, chat, session, message, at, false, valid)
}
