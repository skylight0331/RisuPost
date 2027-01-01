import { v4 } from 'uuid'
import { DBState } from '../stores.svelte'
import { isShown } from '../postTools/model'
import { screenRest } from '../sync/screenRest.svelte'
import { saveArtChanges } from '../postTools/illustrationRun'
import { cardReferences, isNaiV5, precisePng, type PreciseInput } from '../postTools/artReference'
import { scopedCards } from '../postTools/artOptions'
import { artJobs, beginDrawing } from '../postTools/artActivity'
import {
    artId,
    gallery,
    normalizeLook,
    decodeIllustration,
    decodeIllustrationBytes,
    saveIllustration
} from '../postTools/illustrations'
import { applyImageOrientation, generateAIImage } from '../process/stableDiff'
import { getInlayAssetBlob, setInlayAsset } from '../process/files/inlays'
import { trackChatForSave } from '../storage/saveLoop.svelte'
import { type Episode, type Studio, type Cut, newStudio, episodePins, copy } from './edition'
import type { Sheet } from './comicLayout'
import { picturePlan } from './printPlan'
import { notebooks } from './notebook.svelte'
import type { Desk } from './desk'
import { roomKey } from './library.svelte'
export const studioFor = notebooks('editions', newStudio)
export async function saveWorks(desk: Desk, data: Studio) {
    const { char, chat } = desk
    const store = studioFor(roomKey(char.chaId, chat.id))
    const old = store.data.works
    await store.save(copy(data), () => !screenRest.resting && !screenRest.browsing && isShown(char, chat))
    const used = episodePins(chat.postArt?.episodeRefs, old, data.works)
    if (
        screenRest.resting ||
        screenRest.browsing ||
        !isShown(char, chat) ||
        JSON.stringify(chat.postArt?.episodeRefs ?? {}) === JSON.stringify(used)
    )
        return
    chat.postArt = { ...chat.postArt, items: gallery(chat), episodeRefs: used }
    trackChatForSave(char.chaId, chat.id)
}
export function imagePreview(desk: Desk, work: Episode, cuts: Cut[], page?: Sheet) {
    const db = DBState.db,
        model = db.NAIImgModel
    const plan = picturePlan(work, cuts, page, model)
    const ids = new Set(plan.look.characters.map((c) => c.id))
    const refs = work.references
        ? cardReferences(db, desk.char, desk.chat, scopedCards(db, desk.char, desk.chat), ids, model, plan.look.characters)
        : []
    const config = db.NAIImgConfig
    let endpoint = ''
    try {
        endpoint = new URL(db.NAIImgUrl).origin
    } catch {
        /* missing provider */
    }
    const dimensions = applyImageOrientation(config?.width, config?.height, plan.look.orientation)
    const ready =
        db.sdProvider === 'novelai' &&
        isNaiV5(model) &&
        !!db.NAIApiKey?.trim() &&
        !!endpoint &&
        dimensions.width > 0 &&
        dimensions.height > 0
    return { ...plan, model, ready, refs, endpoint, ...dimensions }
}
export async function addArtwork(desk: Desk, bytes: Uint8Array, name: string, signal: AbortSignal) {
    const { chat, char } = desk
    if (screenRest.resting || screenRest.browsing || !isShown(char, chat) || DBState.db.hideAllImages)
        throw Error('changed')
    const image = await decodeIllustrationBytes(bytes, signal)
    signal.throwIfAborted()
    if (screenRest.resting || screenRest.browsing || !isShown(char, chat) || DBState.db.hideAllImages)
        throw Error('changed')
    const id = v4(),
        ref = '{{inlay::' + id + '}}'
    await setInlayAsset(
        id,
        { ...image, type: 'image', name: name.slice(0, 75) },
        { charId: char.chaId, chatId: chat.id }
    )
    signal.throwIfAborted()
    if (screenRest.resting || screenRest.browsing || !isShown(char, chat) || DBState.db.hideAllImages)
        throw Error('changed')
    saveIllustration(chat, {
        ...normalizeLook(),
        ref,
        provider: 'local',
        attached: false,
        scene: name,
        at: Date.now(),
        width: image.width,
        height: image.height
    })
    await saveArtChanges(char, chat)
    return ref
}
/** One explicit click, one image. Both the setup and provider are checked
 * before loading inlays, before sending, and before attaching the result. */
export async function drawPicture(
    desk: Desk,
    preview: ReturnType<typeof imagePreview>,
    target: Cut,
    valid: () => boolean,
    signal: AbortSignal,
    refCache?: Map<string, string>
) {
    const { char, chat } = desk
    if (!preview.ready || preview.hasLetter || !valid() || chat.postArt?.pending || artJobs.has(chat))
        throw Error('changed')
    const { NAIImgUrl, NAIApiKey } = DBState.db
    const job = beginDrawing(chat, target.sources[0].id, 1)
    if (!job) throw Error('busy')
    const stop = () => artJobs.get(chat)?.ctrl.abort()
    signal.addEventListener('abort', stop, { once: true })
    function check() {
        signal.throwIfAborted()
        job.signal.throwIfAborted()
        if (
            screenRest.resting ||
            screenRest.browsing ||
            DBState.db.hideAllImages ||
            !isShown(char, chat) ||
            DBState.db.NAIApiKey !== NAIApiKey ||
            DBState.db.NAIImgUrl !== NAIImgUrl ||
            chat.isStreaming ||
            !valid()
        )
            throw Error('changed')
    }
    try {
        check()
        const references: PreciseInput[] = []
        for (const ref of preview.refs) {
            const cacheKey = `${artId(ref.ref)}::${preview.model}`
            let png = refCache?.get(cacheKey)
            if (!png) {
                const asset = await getInlayAssetBlob(artId(ref.ref))
                check()
                if (asset?.type !== 'image') throw Error('asset')
                png = await precisePng(asset.data, preview.model, job.signal)
                refCache?.set(cacheKey, png)
            }
            references.push({
                png,
                type: ref.type,
                strength: ref.strength,
                fidelity: ref.fidelity,
                sameOutfit: ref.sameOutfit
            })
        }
        check()
        job.progress('draw', 1)
        const { request, look } = preview
        const seed = target.seed ?? crypto.getRandomValues(new Uint32Array(1))[0]
        const result = await generateAIImage(request.prompt, char, request.negative, 'inlay', {
            activity: 'comic',
            orientation: look.orientation,
            signal: job.signal,
            portraits: request.portraits,
            preciseReferences: references,
            seed,
            steps: look.steps,
            guidance: look.guidance,
            listedReferencesOnly: true
        })
        check()
        if (!result) throw Error('image')
        const image = await decodeIllustration(result, job.signal)
        check()
        job.progress('save', 1)
        const id = v4(),
            ref = '{{inlay::' + id + '}}'
        await setInlayAsset(
            id,
            { ...image, type: 'image', name: 'RisuPost · ' + preview.scene.slice(0, 55) },
            { charId: char.chaId, chatId: chat.id }
        )
        check()
        saveIllustration(chat, {
            ...look,
            provider: 'novelai',
            model: preview.model,
            ref,
            scene: preview.scene,
            seed,
            attached: false,
            width: image.width,
            height: image.height,
            usedReference: !!references.length,
            at: Date.now()
        })
        await saveArtChanges(char, chat)
        return ref
    } finally {
        signal.removeEventListener('abort', stop)
        job.finish()
    }
}
