import { v4 } from 'uuid'
import { notifyError, notifyInfo, notifySuccess } from '../alert'
import { DBState } from '../stores.svelte'
import { getShownCharacter, getShownChat } from '../storage/database.svelte'
import type { character, Chat } from '../storage/databaseTypes'
import { flushSaves, trackChatForSave } from '../storage/saveLoop.svelte'
import { openSettings, SettingsRoute } from '../routing'
import { getInlayAssetBlob, setInlayAsset } from '../process/files/inlays'
import { generateAIImage } from '../process/stableDiff'
import { screenRest } from '../sync/screenRest.svelte'
import { isShown, parseModelJson } from './model'
import { askIllustrator } from './artLanguage'
import { openPostPanel } from './panel'
import { planArtScenes } from './artDirector'
import { getStudy, saveStudy } from './artBoard'
import { artJobs, beginDrawing, nextReference, unsavedArt, type UnsavedArt } from './artActivity'
import { artOptions, effectiveCards, isAuto, scopedCards, settingLook } from './artOptions'
import { inputForArt, pendingRun, planImages, type PrintRun } from './artPlan'
import { referencePng, variationSeed } from './artStudio'
import { frameLook } from './storyboard'
import { allowsPanels, comicLayout, panelLabel, panelRange, readingOrder } from './panelOptions'
import { allowsScene, recentScenes, sourceOf } from './sceneSources'
import { readDraft, removeDraft, saveDraft } from './artDraft'
import { maxCast, legacyCastLimit } from './artCast'
import { styleImage, type StyleRequest } from './artTags'
import { cardReferences, referenceStamp, referenceRecord, isNaiV5, precisePng, type PreciseInput } from './artReference'
import {
    artId,
    normalizeLook,
    imageSeed,
    type IllustrationLook,
    type StageTarget,
    artRequest,
    artSupport,
    decodeIllustration,
    gallery,
    providers,
    saveIllustration,
    type Illustration
} from './illustrations'
import { comicPage, panelGrid, renderComic, type ComicFrame } from './comic'

const t = (ko: string, en: string) => (DBState.db.language === 'ko' ? ko : en)
const engineModel = () => (DBState.db.sdProvider === 'novelai' ? DBState.db.NAIImgModel : undefined)

export async function saveArtChanges(char: character, chat: Chat) {
    trackChatForSave(char.chaId, chat.id)
    if (!(await flushSaves()))
        throw new Error(t('변경했지만 아직 저장을 확인하지 못했습니다.', 'Saved locally. Sync is not confirmed.'))
}

export async function discardRun(char: character, chat: Chat) {
    if (artJobs.has(chat) || !chat?.postArt?.pending || !isShown(char, chat)) return
    if (chat.postArt.pending.usedReference) nextReference.delete(chat)
    delete chat.postArt.pending
    try {
        await saveArtChanges(char, chat)
    } catch (error) {
        notifyError(error)
    }
}

/** One explicit request from the in-chat proof editor. Never persisted.
 * A stored draft cannot provide an endpoint or promote itself to a request. */
export type ArtProof = {
    source: ReturnType<typeof sourceOf>
    provider: string
    model?: string
    look: IllustrationLook
    scene: string
    seed: string
    paragraph?: number
    attach: boolean
    beat?: number
    previous?: string
    style?: StyleRequest
    reference?: ReturnType<typeof nextReference.get>
    included: Set<string>
    referenceStamp: string
    signal: AbortSignal
}
export type StagePrint = { target: StageTarget; prompt: string; context: string; version: string; id: string }

const pendingSaveMessage = () =>
    t(
        '그림이 완성됐지만 저장이 확인되지 않았어요. 보관함에서 저장만 다시 시도하세요.',
        'Image ready, but saving was not confirmed. Retry saving in the gallery.'
    )
/** Keep one asset ID across failed writes. A retry never invokes a provider.
 * If the story changed, retain the picture without attaching to other text. */
async function storeSingle(char: character, chat: Chat, ticket: UnsavedArt, signal: AbortSignal) {
    const checkOwner = () => {
        signal.throwIfAborted()
        if (!isShown(char, chat) || ticket.owner !== char.chaId || ticket.room !== chat.id || screenRest.resting)
            throw Error()
    }
    checkOwner()
    const { image, item } = ticket
    const id = artId(item.ref)
    if (!id) throw Error()
    if (!ticket.written) {
        await setInlayAsset(
            id,
            { ...image, type: 'image', name: 'RisuPost · ' + item.scene.slice(0, 64) },
            { charId: char.chaId, chatId: chat.id }
        )
        ticket.written = true
    }
    checkOwner()
    let saved = gallery(chat).find((other) => other.ref === item.ref)
    if (!saved) {
        saved = item
        if (!saveIllustration(chat, saved)) {
            saved = { ...item, attached: false }
            if (!saveIllustration(chat, saved)) throw Error()
        }
    }
    if (ticket.beat) {
        const studies = chat.postArt?.studies
        const study =
            Array.isArray(studies) &&
            studies.find((s) => s?.source?.id === item.source.id && s.source.hash === item.source.hash)
        const beat = study && Array.isArray(study.beats) && study.beats.find((b) => b?.paragraph === ticket.beat)
        if (beat && beat.scene.trim() === item.scene.trim()) {
            beat.result = id
            if (item.seed != null) beat.seed = String(item.seed)
        }
    } else removeDraft(chat, item.source.id)
    await saveArtChanges(char, chat)
    if (unsavedArt.get(chat) === ticket) unsavedArt.delete(chat)
    return saved
}
export async function retrySavingArt(char: character, chat: Chat) {
    const ticket = unsavedArt.get(chat)
    if (!ticket || !isShown(char, chat) || screenRest.resting || chat.isStreaming) return
    const job = beginDrawing(chat, ticket.item.source.id, 1)
    if (!job) return
    try {
        job.progress('save', 1)
        return await storeSingle(char, chat, ticket, job.signal)
    } finally {
        job.finish()
    }
}

/** Keep only immutable snapshots across awaits and never change a message's text.
 * Check identity and visibility again before starting each billable operation. */
export async function requestIllustration(
    char: character,
    chat: Chat,
    at: number,
    mode: 'manual' | 'auto' | 'resume' = 'manual',
    print?: StagePrint,
    proof?: ArtProof
) {
    if (!chat || !char || !isShown(char, chat) || screenRest.resting || artJobs.has(chat) || chat.isStreaming) return
    const auto = mode === 'auto'
    if (unsavedArt.has(chat)) {
        if (proof || print) throw Error(pendingSaveMessage())
        if (!auto) openPostPanel('illustration', at)
        return
    }
    const message = chat.message[at]
    if (!message?.data?.trim() || message.disabled || message.isComment || DBState.db.hideAllImages) return
    if (auto && (!isAuto(DBState.db, char, chat) || message.role !== 'char' || at !== chat.message.length - 1)) return
    const provider = DBState.db.sdProvider
    const manualStep = provider === 'novelai'
    if (chat.postArt?.pending && mode !== 'resume' && !(auto && manualStep)) {
        if (!auto)
            notifyInfo(
                t(
                    '먼저 보관함에서 진행 중인 작업을 이어 그리거나 정리해 주세요.',
                    'Resume or discard the unfinished work in the gallery first.'
                )
            )
        return
    }
    const model = engineModel()
    if (!Object.hasOwn(providers, provider)) {
        if (!auto) openSettings(SettingsRoute.Illustration)
        return
    }
    if (!message.chatId) {
        message.chatId = v4()
        trackChatForSave(char.chaId, chat.id)
    }
    if (!allowsScene(chat, at)) {
        if (!auto)
            notifyInfo(
                t(
                    '숨기거나 제외한 메시지는 삽화를 만들 수 없습니다.',
                    'Hidden or excluded messages cannot be illustrated.'
                )
            )
        return
    }
    const source = sourceOf(message)
    if (
        print &&
        (mode !== 'manual' ||
            !print.prompt?.trim() ||
            source.hash !== print.version ||
            source.id !== print.id ||
            print.target.swipe !== (Number.isSafeInteger(message.swipeId) ? message.swipeId : -1))
    )
        return
    let plan: PrintRun = mode === 'resume' ? pendingRun(chat, at) : undefined
    if (mode === 'resume' && (!plan || plan.provider !== provider || plan.model !== model)) {
        notifyError(
            t(
                '원문이나 제공자가 달라졌습니다. 설정을 복원하거나 보관함에서 작업을 정리하세요.',
                'The message or provider changed. Restore it or discard the work in the gallery.'
            )
        )
        return
    }
    const options = plan?.options ?? artOptions(chat.postArt?.options)
    if (
        proof &&
        (print ||
            mode !== 'manual' ||
            proof.provider !== provider ||
            proof.model !== model ||
            source.id !== proof.source.id ||
            source.hash !== proof.source.hash ||
            !proof.scene.trim() ||
            proof.signal.aborted)
    )
        return
    if (print || proof) {
        options.output = 'image'
        options.variants = 1
        options.assist = false
    }
    const comic = options.output === 'comic'
    const review = !proof && !print && !comic && mode !== 'resume' && options.creation !== 'instant'
    if (review && !auto) {
        openPostPanel('illustration', at, undefined, { compose: true })
        return
    }
    const maxImages = comic ? panelRange(options.panels).max : options.variants
    const support = artSupport(provider)
    const reference = proof
        ? proof.reference
        : !auto && support.reference && (!plan || plan.usedReference)
          ? nextReference.get(chat)
          : undefined
    if (plan?.usedReference && !reference && plan.frames.some((f) => !f.ref)) {
        notifyInfo(
            t(
                '이어 그리기 전에 보관함에서 참조 그림을 다시 선택해 주세요.',
                'Select a reference in the gallery before resuming.'
            )
        )
        return
    }
    const job = beginDrawing(chat, source.id, plan?.frames.length ?? maxImages)
    if (!job) return
    const { signal, progress } = job
    let completed: Illustration | undefined
    const cancelProof = () => artJobs.get(chat)?.ctrl.abort()
    proof?.signal.addEventListener('abort', cancelProof, { once: true })
    function check() {
        signal.throwIfAborted()
        if (
            !isShown(char, chat) ||
            screenRest.resting ||
            chat.isStreaming ||
            DBState.db.hideAllImages ||
            provider !== DBState.db.sdProvider ||
            model !== engineModel() ||
            !allowsScene(chat, at) ||
            chat.message[at].chatId !== source.id ||
            sourceOf(chat.message[at]).hash !== source.hash ||
            (auto && !isAuto(DBState.db, char, chat))
        ) {
            throw Error(
                t(
                    '대화나 설정이 바뀌어 생성을 중지했습니다.',
                    'Generation stopped because the chat or settings changed.'
                )
            )
        }
    }
    function checkpoint() {
        // Keep successful frames, including their exact seeds, across reloads.
        if (comic || plan.frames.length > 1)
            chat.postArt = {
                ...chat.postArt,
                items: gallery(chat),
                pending: { ...plan, frames: plan.frames.map((f) => ({ ...f })) }
            }
    }
    async function store(image: Awaited<ReturnType<typeof decodeIllustration>>, scene: string) {
        const id = v4()
        await setInlayAsset(
            id,
            { ...image, type: 'image', name: 'RisuPost · ' + scene.slice(0, 64) },
            { charId: char.chaId, chatId: chat.id }
        )
        check()
        return '{{inlay::' + id + '}}'
    }
    try {
        check()
        if (review && auto) {
            const look = settingLook(chat.postArt?.look)
            const guide = planArtScenes(chat, at, options, look, scopedCards(DBState.db, char, chat), model, {
                count: options.creation === 'series' ? options.moments : 1,
                // Don't share a roster just because automatic preparation is on.
                includePeople: false
            })
            if (!guide || getStudy(chat, at)) return
            progress('analyze')
            const raw = await askIllustrator(
                char,
                chat,
                [
                    { role: 'system', content: guide.system },
                    { role: 'user', content: JSON.stringify(guide.input) }
                ],
                signal,
                360 * guide.max + 240
            )
            check()
            const beats = guide.parse(raw)
            if (!getStudy(chat, at) && saveStudy(chat, at, source, beats)) await saveArtChanges(char, chat)
            return
        }
        if (proof) {
            const seed = imageSeed(proof.seed)
            if (seed !== undefined && !Number.isFinite(seed)) throw Error(t('시드를 확인해 주세요.', 'Check the seed.'))
            plan = {
                source,
                provider,
                model,
                look: normalizeLook(proof.look),
                options,
                usedReference: !!reference,
                frames: [
                    {
                        scene: proof.scene.trim(),
                        seed: support.seed
                            ? variationSeed(proof.seed, 0, () => crypto.getRandomValues(new Uint32Array(1))[0])
                            : undefined
                    }
                ]
            }
        }
        if (!plan) {
            const look = settingLook(chat.postArt?.look)
            if (comic) look.composition = 'single'
            const cast = scopedCards(DBState.db, char, chat)
            const text =
                print?.context ??
                recentScenes(chat, at, options.context, 6500)
                    .map((m) => m.text)
                    .join('\n')
            look.characters = effectiveCards(
                cast,
                options.match ? (print ? text : text + '\n' + char.name) : undefined,
                isNaiV5(model) ? maxCast : legacyCastLimit
            )
            const draft = !print && manualStep && !auto && readDraft(chat, at)
            let assisted: unknown
            if (draft) {
                assisted = draft.comic ? draft.parts : draft.parts[0].scene
            } else if (auto || options.assist) {
                const input = inputForArt(chat, at, options, look.format === 'tags')
                if (!input) throw Error(t('메시지에 읽을 수 있는 본문이 없습니다.', 'No visible message text.'))
                progress('analyze')
                const result = await askIllustrator(
                    char,
                    chat,
                    [
                        { role: 'system', content: input.system },
                        { role: 'user', content: JSON.stringify(input.data) }
                    ],
                    signal,
                    comic ? 300 * maxImages + 220 : 650
                )
                check()
                assisted = comic ? parseModelJson(result) : result
                if (assisted == null) throw Error()
                if (comic && Array.isArray(assisted) && !allowsPanels(options.panels, assisted.length)) {
                    const limit = panelLabel(options.panels)
                    notifyError(
                        t(
                            '보조 모델이 ' +
                                assisted.length +
                                '컷을 제안해 설정한 ' +
                                limit +
                                '컷과 맞지 않습니다. 그림은 요청하지 않았습니다.',
                            'The model suggested ' +
                                assisted.length +
                                ' panels. Expected ' +
                                limit +
                                '. No images were requested.'
                        )
                    )
                    return
                }
            }
            const frames: PrintRun['frames'] = print
                ? [{ scene: print.prompt.trim().slice(0, 2300) }]
                : planImages(chat, char, at, options, look, assisted)
            if (!frames.length)
                throw Error(
                    t(
                        '삽화 묘사를 읽지 못했습니다. 보조 모델 응답과 원문을 확인하세요.',
                        'Could not read the prompt. Check the auxiliary model and source message.'
                    )
                )
            // Each NovelAI image must be initiated by a person. Background
            // work ends after preparing the prompt, including for comics.
            if (auto && manualStep) {
                saveDraft(chat, source, comic, frames, assisted)
                await saveArtChanges(char, chat)
                return
            }
            for (const [i, frame] of frames.entries()) {
                if (support.seed)
                    frame.seed = variationSeed(options.seed, i, () => crypto.getRandomValues(new Uint32Array(1))[0])
            }
            plan = { source, provider, model, options, look, frames, usedReference: !!reference }
        }
        const { look, frames } = plan
        const count = frames.length
        progress('prepare', 0, count)
        const layout = comicLayout(options.layout, count, look.orientation)
        const reading = readingOrder(options.reading, comic ? (recentScenes(chat, at, 1).at(-1)?.text ?? '') : '')
        if (comic) {
            // Save the result of automatic planning with the job. A retry
            // never re-plans, generates extra panels or changes reading order.
            plan.options = { ...options, panels: { min: count, max: count }, layout, reading }
        }
        const input =
            reference && frames.some((f) => !f.ref)
                ? {
                      png: await referencePng(reference.item.ref, getInlayAssetBlob, signal),
                      strength: reference.strength
                  }
                : undefined
        check()
        if ((comic || count > 1) && (mode !== 'resume' || plan.awaiting)) {
            plan.awaiting = false
            checkpoint()
            await saveArtChanges(char, chat)
        }
        const orientation = support.shape ? look.orientation : undefined
        const boxes = comic && support.shape && !orientation ? panelGrid({ layout, reading, frames }).boxes : undefined
        const base = { model, provider, orientation, source, usedReference: plan.usedReference }
        for (const [i, frame] of frames.entries()) {
            if (frame.ref) continue
            check()
            progress('draw', i + 1)
            const direction = frameLook(look, frame)
            const payload = artRequest(frame.scene, direction, provider, model)
            if (!payload.prompt.trim())
                throw Error(
                    t('적용한 규칙 때문에 묘사가 비었습니다.', 'The substitution rules produced an empty prompt.')
                )
            const preciseReferences: PreciseInput[] = []
            let referenceLog: Illustration['referenceLog']
            if (manualStep && !input) {
                const actors = new Set(direction.characters.filter((c) => c.enabled).map((c) => c.id))
                const selected = () => {
                    const refs = cardReferences(
                        DBState.db,
                        char,
                        chat,
                        scopedCards(DBState.db, char, chat),
                        actors,
                        model,
                        direction.characters
                    ).filter((ref) => !proof || proof.included.has(JSON.stringify([ref.owner, ref.ref])))
                    const style = styleImage(DBState.db.illustrationTagPresets, direction.extra, proof?.style)
                    if (style) refs.push(style)
                    return refs
                }
                const refs = selected()
                if (refs.length) referenceLog = refs.map(referenceRecord)
                const beforeReferences = referenceStamp(refs)
                if (proof && proof.referenceStamp !== beforeReferences)
                    throw Error(
                        t(
                            '참조 이미지가 바뀌었습니다. 다시 확인해 주세요.',
                            'References changed. Review the images again.'
                        )
                    )
                for (const ref of refs) {
                    const asset = await getInlayAssetBlob(artId(ref.ref))
                    check()
                    if (asset?.type !== 'image')
                        throw Error(t('캐릭터 참조 이미지를 찾을 수 없습니다.', 'Character reference unavailable.'))
                    const png = await precisePng(asset.data, model, signal)
                    check()
                    preciseReferences.push({
                        png,
                        type: ref.type,
                        strength: ref.strength,
                        fidelity: ref.fidelity,
                        sameOutfit: ref.sameOutfit
                    })
                }
                if (refs.length) {
                    // A user can turn off a reference while its PNG is being prepared.
                    const current = selected()
                    if (referenceStamp(current) !== beforeReferences) {
                        throw Error(
                            t('참조 이미지가 바뀌었습니다. 다시 눌러 주세요.', 'References changed. Please try again.')
                        )
                    }
                }
            }
            if (input && (manualStep || i === 0) && nextReference.get(chat) !== reference)
                throw Error(t('참조 그림 선택이 바뀌었습니다.', 'The reference selection changed.'))
            if (input && (!manualStep || i + 1 === count)) nextReference.delete(chat)
            const result = await generateAIImage(payload.prompt, char, payload.negative, 'inlay', {
                activity: comic ? 'comic' : 'illustration',
                // A VN still has its own reference preview. A global img2img
                // switch cannot add an unlisted card portrait to this request.
                listedReferencesOnly: !!print || !!proof,
                orientation: boxes ? (boxes[i].width > boxes[i].height ? 'landscape' : 'portrait') : orientation,
                seed: frame.seed,
                signal,
                reference: input,
                portraits: payload.portraits,
                preciseReferences,
                steps: support.sampling ? look.steps : undefined,
                guidance: support.sampling ? look.guidance : undefined
            })
            check()
            if (!result)
                throw Error(
                    t(
                        '생성에 실패했습니다. 이미지 제공자 설정을 확인하세요.',
                        'Generation failed. Check the image provider.'
                    )
                )
            const image = await decodeIllustration(result, signal)
            check()
            progress('save', i + 1)
            if (!comic && !print && count === 1) {
                const item: Illustration = {
                    ...direction,
                    ...base,
                    scene: frame.scene,
                    seed: frame.seed,
                    at: Date.now(),
                    attached: proof ? proof.attach : true,
                    ...(referenceLog ? { referenceLog } : {}),
                    ...(proof ? { paragraph: proof.paragraph, parentImage: artId(proof.previous) } : {}),
                    ref: '{{inlay::' + v4() + '}}',
                    width: image.width,
                    height: image.height
                }
                const ticket: UnsavedArt = { owner: char.chaId, room: chat.id, item, image, beat: proof?.beat }
                try {
                    return await storeSingle(char, chat, ticket, signal)
                } catch {
                    unsavedArt.set(chat, ticket)
                    throw Error(pendingSaveMessage())
                }
            }
            frame.ref = await store(image, frame.scene)
            if (!comic) {
                const item: Illustration = {
                    ...direction,
                    ...base,
                    scene: frame.scene,
                    seed: frame.seed,
                    at: Date.now(),
                    attached: proof ? proof.attach : !print && !i,
                    ...(print ? { stageTarget: print.target } : {}),
                    ...(referenceLog ? { referenceLog } : {}),
                    ...(proof ? { paragraph: proof.paragraph, parentImage: artId(proof.previous) } : {}),
                    ref: frame.ref,
                    width: image.width,
                    height: image.height
                }
                completed = item
                if (!saveIllustration(chat, item)) {
                    completed = { ...item, attached: false }
                    saveIllustration(chat, completed)
                }
            }
            if (!print && !proof) removeDraft(chat, source.id)
            plan.awaiting = manualStep && i + 1 < count
            if (comic || i + 1 < count) checkpoint()
            else if (count > 1) delete chat.postArt.pending
            await saveArtChanges(char, chat)
            if (plan.awaiting) return
        }
        if (comic) {
            check()
            progress('compose', count)
            const page = comicPage({ layout, reading, frames: frames as ComicFrame[] })
            const image = await renderComic(page, getInlayAssetBlob, signal)
            check()
            progress('save', count)
            const scene = frames.map((f) => f.scene).join('\n\n')
            const ref = await store(image, scene)
            const item: Illustration = {
                ...look,
                ...base,
                comic: page,
                scene,
                ref,
                at: Date.now(),
                attached: true,
                width: image.width,
                height: image.height
            }
            if (!saveIllustration(chat, item)) saveIllustration(chat, { ...item, attached: false })
            delete chat.postArt.pending
            await saveArtChanges(char, chat)
        }
        if (isShown(char, chat) && !comic && count > 1)
            notifySuccess(t('보관함에 저장한 삽화', 'Saved to gallery') + ' · ' + count)
        return completed
    } catch (error) {
        if (signal.aborted || !isShown(char, chat) || screenRest.resting) return
        if (print || proof) throw error
        const stage = artJobs.get(chat)?.stage
        notifyError(
            stage === 'analyze'
                ? t(
                      '보조 모델이 묘사를 완성하지 못했습니다. 모델 설정과 응답 형식을 확인하세요.',
                      'Could not compose the prompt. Check the auxiliary model and response format.'
                  )
                : stage === 'compose'
                  ? t(
                        '만화 조판에 실패했습니다. 저장된 컷으로 다시 시도할 수 있습니다.',
                        'Composition failed. Retry using the saved panels.'
                    )
                  : (error instanceof Error && error.message) ||
                    t('삽화를 만들 수 없습니다.', 'Could not create the illustration.')
        )
    } finally {
        proof?.signal.removeEventListener('abort', cancelProof)
        job.finish()
    }
}

export function afterReply(room: Chat, id: string, text: string) {
    const char = getShownCharacter()
    const last = room?.message?.at(-1)
    if (getShownChat() !== room || !char || last?.role !== 'char' || last.chatId !== id || last.data !== text) return
    return requestIllustration(char, room, room.message.length - 1, 'auto')
}
