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
import { eligiblePeople, planArtScenes } from './artDirector'
import { getStudy, localBeats, saveStudy, type ArtBeat } from './artBoard'
import { artJobs, beginDrawing, nextReference, unsavedArt, type UnsavedArt } from './artActivity'
import { artOptions, effectiveCards, isAuto, sceneCountRange, scopedCards, settingLook } from './artOptions'
import { framesFromBeats, inputForArt, lookForFrame, pendingRun, planImages, type PrintRun } from './artPlan'
import { embeddedScenes, referencePng, variationSeed } from './artStudio'
import { allowsPanels, comicLayout, panelLabel, panelRange, readingOrder } from './panelOptions'
import { allowsScene, recentScenes, sceneParagraphs, sourceOf } from './sceneSources'
import { readDraft, removeDraft, saveDraft } from './artDraft'
import { maxCast, legacyCastLimit } from './artCast'
import { styleImage, type StyleRequest } from './artTags'
import { cardReferences, referenceStamp, referenceRecord, isNaiV5, isNaiV5Medium, precisePng, type PreciseInput } from './artReference'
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
export type ArtBatch = {
    source: ReturnType<typeof sourceOf>
    provider: string
    model?: string
    look: IllustrationLook
    beats: ArtBeat[]
    style?: StyleRequest
    reference?: ReturnType<typeof nextReference.get>
    excluded?: Set<string>
    signal: AbortSignal
}
export type StagePrint = { target: StageTarget; prompt: string; context: string; version: string; id: string }

function waitPace(ms: number, signal: AbortSignal) {
    if (ms <= 0) return Promise.resolve()
    return new Promise<void>((resolve, reject) => {
        if (signal.aborted) {
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
            return
        }
        const onAbort = () => {
            clearTimeout(timer)
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
        }
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort)
            resolve()
        }, ms)
        signal.addEventListener('abort', onAbort, { once: true })
    })
}

function recordBeatResult(chat: Chat, item: Illustration, beatParagraph?: number) {
    if (!beatParagraph) return
    const id = artId(item.ref)
    if (!id) return
    const studies = chat.postArt?.studies
    const study =
        Array.isArray(studies) &&
        studies.find((s) => s?.source?.id === item.source?.id && s.source.hash === item.source?.hash)
    const beat = study && Array.isArray(study.beats) && study.beats.find((b) => b?.paragraph === beatParagraph)
    if (beat && beat.scene.trim() === item.scene.trim()) {
        beat.result = id
        if (item.seed != null) beat.seed = String(item.seed)
    }
}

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
        recordBeatResult(chat, saved, ticket.beat)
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
    proof?: ArtProof,
    batch?: ArtBatch
) {
    if (!chat || !char || !isShown(char, chat) || screenRest.resting || artJobs.has(chat) || chat.isStreaming) return
    const auto = mode === 'auto'
    if (unsavedArt.has(chat)) {
        if (proof || print || batch) throw Error(pendingSaveMessage())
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
    if (
        batch &&
        (print ||
            proof ||
            mode !== 'manual' ||
            batch.provider !== provider ||
            batch.model !== model ||
            source.id !== batch.source.id ||
            source.hash !== batch.source.hash ||
            !batch.beats.length ||
            batch.signal.aborted)
    )
        return
    if (print || proof) {
        options.output = 'image'
        options.variants = 1
        options.assist = false
    } else if (batch) {
        options.output = 'image'
    }
    const comic = options.output === 'comic'
    const review = !proof && !print && !batch && !comic && mode !== 'resume' && options.creation !== 'instant'
    const autoBeats = !proof && !print && !batch && !comic && !review && mode !== 'resume'
    if (review && !auto) {
        openPostPanel('illustration', at, undefined, { compose: true })
        return
    }
    const maxImages = comic
        ? panelRange(options.panels).max
        : batch
          ? batch.beats.length
          : autoBeats
            ? sceneCountRange(options.sceneCount).max
            : options.variants
    const support = artSupport(provider)
    const reference = proof
        ? proof.reference
        : batch
          ? batch.reference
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
    const externalSignal = proof?.signal ?? batch?.signal
    const cancelExternal = () => artJobs.get(chat)?.ctrl.abort()
    externalSignal?.addEventListener('abort', cancelExternal, { once: true })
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
        if (comic || plan.frames.length > 1 || plan.awaiting)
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
                ...(options.creation === 'series' ? { range: sceneCountRange(options.sceneCount) } : {}),
                // Don't share a roster just because automatic preparation is on.
                includePeople: false,
                provider
            })
            if (!guide || getStudy(chat, at)) return
            progress('analyze')
            const raw = await askIllustrator(
                char,
                chat,
                [
                    { role: 'system', content: guide.system },
                    { role: 'user', content: JSON.stringify(guide.wireInput) }
                ],
                signal,
                Math.min(4096, 420 * guide.max + 320)
            )
            check()
            const beats = guide.parse(raw)
            if (!getStudy(chat, at) && saveStudy(chat, at, source, beats)) await saveArtChanges(char, chat)
            return
        }
        if (batch) {
            const frames = framesFromBeats(
                batch.beats,
                options,
                support.seed,
                () => crypto.getRandomValues(new Uint32Array(1))[0]
            )
            plan = {
                source,
                provider,
                model,
                look: normalizeLook(batch.look),
                options,
                usedReference: !!reference,
                mode: 'beats',
                frames
            }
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
        if (!plan && autoBeats) {
            const look = settingLook(chat.postArt?.look)
            const allCast = eligiblePeople(scopedCards(DBState.db, char, chat))
            const paragraphs = sceneParagraphs(chat, at)
            if (!paragraphs.length) throw Error(t('메시지에 읽을 수 있는 본문이 없습니다.', 'No visible message text.'))
            const range = sceneCountRange(options.sceneCount, paragraphs.length)
            let beats: ArtBeat[]
            if (auto || options.assist) {
                const guide = planArtScenes(chat, at, options, look, allCast, model, {
                    count: 0,
                    range,
                    includePeople: true,
                    provider
                })
                if (!guide) throw Error(t('메시지에 읽을 수 있는 본문이 없습니다.', 'No visible message text.'))
                progress('analyze', 0, guide.max)
                const raw = await askIllustrator(
                    char,
                    chat,
                    [
                        { role: 'system', content: guide.system },
                        { role: 'user', content: JSON.stringify(guide.wireInput) }
                    ],
                    signal,
                    Math.min(4096, 420 * guide.max + 320)
                )
                check()
                beats = guide.parse(raw)
                saveStudy(chat, at, source, beats)
            } else {
                const embedded = embeddedScenes(chat, at, () => 'source').filter((s) => s.at === at)
                if (embedded.length) {
                    const desired = Math.min(range.max, embedded.length)
                    beats = localBeats(paragraphs, look, allCast, desired, options.match).map((beat, idx) => ({
                        ...beat,
                        scene: embedded[idx]?.scene || beat.scene
                    }))
                } else {
                    const desired = Math.max(range.min, Math.min(range.max, Math.ceil(paragraphs.length / 4)))
                    beats = localBeats(paragraphs, look, allCast, desired, options.match)
                }
            }
            if (!beats.length)
                throw Error(
                    t(
                        '삽화 묘사를 읽지 못했습니다. 보조 모델 응답과 원문을 확인하세요.',
                        'Could not read the prompt. Check the auxiliary model and source message.'
                    )
                )
            const variants = beats.length === 1 && range.max === 1 && options.variants > 1 ? options.variants : 1
            const frames = framesFromBeats(
                beats,
                options,
                support.seed,
                () => crypto.getRandomValues(new Uint32Array(1))[0],
                variants
            )
            plan = {
                source,
                provider,
                model,
                options,
                look,
                frames,
                usedReference: !!reference,
                mode: 'beats'
            }
            if (auto && manualStep) {
                plan.awaiting = true
                checkpoint()
                await saveArtChanges(char, chat)
                return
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
        const beatMode = plan.mode === 'beats'
        let drawnNow = 0
        let warnedLowScale = false
        // Cache encoded reference PNGs across frames within one run so recurring
        // characters and style covers are only decoded & PNG-encoded once.
        const encodedRefCache = new Map<string, Promise<string>>()
        const loadPrecisePng = (refKey: string) => {
            let pendingPng = encodedRefCache.get(refKey)
            if (!pendingPng) {
                pendingPng = (async () => {
                    const asset = await getInlayAssetBlob(artId(refKey))
                    if (asset?.type !== 'image')
                        throw Error(t('캐릭터 참조 이미지를 찾을 수 없습니다.', 'Character reference unavailable.'))
                    return precisePng(asset.data, model, signal)
                })()
                pendingPng.catch(() => {
                    if (encodedRefCache.get(refKey) === pendingPng) encodedRefCache.delete(refKey)
                })
                encodedRefCache.set(refKey, pendingPng)
            }
            return pendingPng
        }
        for (const [i, frame] of frames.entries()) {
            if (frame.ref) continue
            if (drawnNow > 0 && manualStep) await waitPace(350, signal)
            check()
            progress('draw', i + 1, count)
            const allCards = scopedCards(DBState.db, char, chat)
            const direction = lookForFrame(look, frame, eligiblePeople(allCards))
            const frameOrientation = boxes
                ? boxes[i].width > boxes[i].height
                    ? 'landscape'
                    : 'portrait'
                : support.shape
                  ? (direction.orientation ?? orientation)
                  : undefined
            const base = { model, provider, orientation: frameOrientation, source, usedReference: plan.usedReference }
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
                        allCards,
                        actors,
                        model,
                        direction.characters
                    ).filter((ref) => {
                        const key = JSON.stringify([ref.owner, ref.ref])
                        if (proof && !proof.included.has(key)) return false
                        if (batch?.excluded?.has(key)) return false
                        return true
                    })
                    const style = styleImage(DBState.db.illustrationTagPresets, direction.extra, proof?.style ?? batch?.style)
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
                const encodedPngs = await Promise.all(refs.map((ref) => loadPrecisePng(ref.ref)))
                check()
                for (let idx = 0; idx < refs.length; idx++) {
                    const ref = refs[idx]
                    preciseReferences.push({
                        png: encodedPngs[idx],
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
            let result: string | false = ''
            let requestGuidance = support.sampling ? look.guidance : undefined
            if (provider === 'novelai') {
                const effectiveScale = requestGuidance ?? DBState.db.NAIImgConfig.scale
                if (typeof effectiveScale === 'number' && Number.isFinite(effectiveScale) && effectiveScale < 1.5) {
                    requestGuidance = 5
                    if (!warnedLowScale) {
                        warnedLowScale = true
                        notifyInfo(
                            t(
                                'NovelAI CFG 강도(Scale)가 ' +
                                    effectiveScale +
                                    '로 너무 낮아 그림이 깨질 수 있어 5.0으로 안전 보정해 생성합니다. 삽화 설정 → 이미지 제공자에서 CFG 강도(권장 4.5~6.5)를 확인해 주세요.',
                                'NovelAI CFG Scale (' +
                                    effectiveScale +
                                    ') is too low and causes broken output. Temporarily using 5.0 — please update CFG Scale (4.5–6.5) in Illustration → Provider settings.'
                            )
                        )
                    }
                }
            }
            const useCoords = options.coords === 'fixed'
            const maxAttempts = 3
            for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                check()
                let lastFailure: { status?: number; retryable: boolean } | undefined
                try {
                    result = await generateAIImage(payload.prompt, char, payload.negative, 'inlay', {
                        activity: comic ? 'comic' : 'illustration',
                        // Illustration Studio manages per-card references and gallery img2img explicitly.
                        // Never silently inject the global bot cover portrait or NAII2I image.
                        listedReferencesOnly: true,
                        useCoords,
                        orientation: frameOrientation,
                        seed: frame.seed,
                        signal,
                        reference: input,
                        portraits: payload.portraits,
                        preciseReferences,
                        steps: support.sampling ? look.steps : undefined,
                        guidance: requestGuidance,
                        suppressRetryableError: attempt < maxAttempts,
                        onFailure: (info) => {
                            lastFailure = info
                        }
                    })
                } catch (err) {
                    if (signal.aborted || attempt >= maxAttempts) throw err
                    result = ''
                }
                check()
                if (result) break
                if (lastFailure && !lastFailure.retryable) break
                if (attempt < maxAttempts) await waitPace(900 * attempt, signal)
            }
            if (!result)
                throw Error(
                    t(
                        '생성에 실패했습니다. 이미지 제공자 설정을 확인하세요.',
                        'Generation failed. Check the image provider.'
                    )
                )
            const image = await decodeIllustration(result, signal)
            check()
            drawnNow++
            progress('save', i + 1, count)
            const frameAttached = proof
                ? proof.attach
                : print
                  ? false
                  : beatMode
                    ? frame.place !== 'gallery'
                    : !i
            const frameParagraph = proof
                ? proof.paragraph
                : beatMode && frame.place !== 'footer'
                  ? frame.paragraph
                  : undefined
            if (!comic && !print && count === 1) {
                const item: Illustration = {
                    ...direction,
                    ...base,
                    scene: frame.scene,
                    seed: frame.seed,
                    at: Date.now(),
                    attached: frameAttached,
                    ...(referenceLog ? { referenceLog } : {}),
                    ...(frameParagraph ? { paragraph: frameParagraph } : {}),
                    ...(proof?.previous ? { parentImage: artId(proof.previous) } : {}),
                    ref: '{{inlay::' + v4() + '}}',
                    width: image.width,
                    height: image.height
                }
                const ticket: UnsavedArt = {
                    owner: char.chaId,
                    room: chat.id,
                    item,
                    image,
                    beat: proof?.beat ?? frame.beat
                }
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
                    attached: frameAttached,
                    ...(print ? { stageTarget: print.target } : {}),
                    ...(referenceLog ? { referenceLog } : {}),
                    ...(frameParagraph ? { paragraph: frameParagraph } : {}),
                    ...(proof?.previous ? { parentImage: artId(proof.previous) } : {}),
                    ref: frame.ref,
                    width: image.width,
                    height: image.height
                }
                completed = item
                if (!saveIllustration(chat, item)) {
                    completed = { ...item, attached: false }
                    saveIllustration(chat, completed)
                }
                recordBeatResult(chat, completed, frame.beat)
            }
            if (!print && !proof && !batch) removeDraft(chat, source.id)
            plan.awaiting = false
            if (comic || i + 1 < count) checkpoint()
            else if (count > 1) delete chat.postArt.pending
            await saveArtChanges(char, chat)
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
                model,
                provider,
                orientation,
                source,
                usedReference: plan.usedReference,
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
        if (isShown(char, chat) && !comic && count > 1 && !batch)
            notifySuccess(
                (beatMode
                    ? t('삽화를 생성해 문단에 배치했어요', 'Illustrations generated and placed')
                    : t('보관함에 저장한 삽화', 'Saved to gallery')) +
                    ' · ' +
                    count +
                    t('장', '')
            )
        return completed
    } catch (error) {
        if (signal.aborted || !isShown(char, chat) || screenRest.resting) return
        if (print || proof || batch) throw error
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
        externalSignal?.removeEventListener('abort', cancelExternal)
        job.finish()
    }
}

export function afterReply(room: Chat, id: string, text: string) {
    const char = getShownCharacter()
    const last = room?.message?.at(-1)
    if (getShownChat() !== room || !char || last?.role !== 'char' || last.chatId !== id || last.data !== text) return
    return requestIllustration(char, room, room.message.length - 1, 'auto')
}

/** One-click instant re-generation of an existing illustration with a fresh seed,
 * preserving its exact paragraph placement, framing, cast, outfits, and prior version. */
export async function rerollIllustration(char: character, chat: Chat, at: number, item: Illustration) {
    if (!char || !chat || !item?.scene?.trim() || item.provider === 'local' || item.comic) return
    const message = chat.message[at]
    if (!message?.chatId || item.source?.id !== message.chatId) return
    const provider = DBState.db.sdProvider
    if (!Object.hasOwn(providers, provider)) {
        openSettings(SettingsRoute.Illustration)
        return
    }
    const model = engineModel()
    const source = sourceOf(message)
    if (source.hash !== item.source.hash) {
        notifyInfo(t('원문이 바뀌어 이 삽화를 바로 다시 그릴 수 없습니다.', 'The message changed, so this illustration cannot be redrawn directly.'))
        return
    }
    const look = normalizeLook(item)
    const allCards = scopedCards(DBState.db, char, chat)
    const actors = new Set((look.characters ?? []).filter((c) => c.enabled).map((c) => c.id))
    const refs =
        provider === 'novelai'
            ? cardReferences(DBState.db, char, chat, allCards, actors, model, look.characters)
            : []
    const ctrl = new AbortController()
    try {
        const done = await requestIllustration(char, chat, at, 'manual', undefined, {
            source,
            provider,
            model,
            look,
            scene: item.scene.trim(),
            seed: '',
            paragraph: item.paragraph,
            attach: item.attached,
            beat: item.paragraph,
            previous: item.ref,
            included: new Set(refs.map((r) => JSON.stringify([r.owner, r.ref]))),
            referenceStamp: referenceStamp(refs),
            signal: ctrl.signal
        })
        if (done) notifySuccess(t('삽화를 다시 그렸어요.', 'Illustration redrawn.'))
        return done
    } catch (error) {
        if (!ctrl.signal.aborted) notifyError(error)
    }
}
