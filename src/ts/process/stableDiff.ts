import { beginActivity } from '../notifications/modelActivity'
import { isNaiV5, isNaiV5Medium, preciseSupported, preciseParameters, precisePng, type PreciseInput } from '../postTools/artReference'
import { maxCast, legacyCastLimit, portraitCaptions, supportsPortraits, type Portrait } from '../postTools/artCast'
import { boundedNumber } from '../postTools/artDirection'
import { replaceThoughtBlocks } from '../parser/thoughts'
import { get } from "svelte/store"
import { getDatabase, type character } from "../storage/database.svelte"
import { requestChatData } from "./request/request"
import { alertError, notifyError } from "../alert"
import { fetchNative, globalFetch, readImage } from "../globalApi.svelte"
import { recordRequestLog } from "../requestLog"
import { CharEmotion } from "../stores.svelte"
import type { OpenAIChat } from "./index.svelte"
import { processZip } from "./processzip"
import random from "lodash/random"

/** Format prompt emphasis for NovelAI.
 * On V4/V4.5/V5, preserve `weight::...::` numeric weight blocks and Danbooru
 * tag qualifiers like `artist:sho (sho lwlw)` or `1990s (style)` instead of
 * corrupting literal parentheses into `{...}`, while still converting
 * standalone WebUI-style `(tag)` emphasis into `{tag}`. */
export function formatNaiPrompt(prompt: string, isV4Plus: boolean): string {
    if (!prompt) return ''
    if (!isV4Plus) {
        return prompt
            .replaceAll('\\(', '♧')
            .replaceAll('\\)', '♤')
            .replaceAll('(', '{')
            .replaceAll(')', '}')
            .replaceAll('♧', '(')
            .replaceAll('♤', ')')
    }
    const convertSegment = (segment: string) => {
        let out = ''
        let i = 0
        while (i < segment.length) {
            if (segment[i] === '\\' && (segment[i + 1] === '(' || segment[i + 1] === ')')) {
                out += segment[i + 1]
                i += 2
                continue
            }
            if (segment[i] === '(') {
                const prev = out.trimEnd().slice(-1)
                const isStandalone = !prev || prev === ',' || prev === '{' || prev === '[' || prev === '\n'
                if (isStandalone) {
                    let depth = 1
                    let j = i + 1
                    while (j < segment.length && depth > 0) {
                        if (segment[j] === '\\' && j + 1 < segment.length) {
                            j += 2
                            continue
                        }
                        if (segment[j] === '(') depth++
                        else if (segment[j] === ')') depth--
                        j++
                    }
                    if (depth === 0) {
                        const inner = segment.slice(i + 1, j - 1)
                        out += '{' + convertSegment(inner) + '}'
                        i = j
                        continue
                    }
                }
            }
            out += segment[i]
            i++
        }
        return out
    }

    let result = ''
    let cursor = 0
    const weightBlockRe = /-?\d+(?:\.\d+)?::[\s\S]*?::/g
    for (const match of prompt.matchAll(weightBlockRe)) {
        const start = match.index ?? 0
        if (start > cursor) result += convertSegment(prompt.slice(cursor, start))
        // Keep everything inside NAI V4+ numeric weight blocks untouched,
        // only normalizing escaped parentheses.
        result += match[0].replaceAll('\\(', '(').replaceAll('\\)', ')')
        cursor = start + match[0].length
    }
    if (cursor < prompt.length) result += convertSegment(prompt.slice(cursor))
    return result
}

function describeFormData(formData: FormData): string {
    const parts: string[] = []
    for (const [name, value] of formData.entries()) {
        if (typeof value === 'string') {
            parts.push(`${name}=${value.slice(0, 200)}`)
        }
        else {
            parts.push(`${name}=[binary ${value.size} bytes]`)
        }
    }
    return `FormData(${parts.join(', ')})`
}

export async function stableDiff(currentChar:character,prompt:string){
    let db = getDatabase()

    if(db.sdProvider === ''){
        notifyError("Stable diffusion is not set in settings.")
        return false
    }


    const promptItem = `Chat:\n${prompt}`

    const promptbody:OpenAIChat[] = [
        {

            role:'system',
            content: currentChar.newGenData.instructions
        },
        {
            role: 'user',
            content: promptItem
        },
    ]

    const rq = await requestChatData({
        activity: { kind: 'illustration' },
        formated: promptbody,
        currentChar: currentChar,
        temperature: 0.2,
        maxTokens: 300,
        bias: {},
        useStreaming: false,
        noMultiGen: true
    }, 'submodel')


    if(rq.type === 'fail'){
        notifyError(rq.result)
        return false
    }
    if(rq.type === 'streaming' || rq.type === 'multiline'){
        notifyError('Unexpected response type')
        return false
    }

    const r = replaceThoughtBlocks(rq.result, () => '').trim()


    const genPrompt = currentChar.newGenData.prompt.replaceAll('{{slot}}', r)
    const neg = currentChar.newGenData.negative

    return await generateAIImage(genPrompt, currentChar, neg, '')
}

export async function generateAIImage(genPrompt:string, currentChar:character, neg:string, returnSdData:string, options?:ImageGenerationOptions):Promise<string|false>{
    const provider = getDatabase().sdProvider
    const card = provider && beginActivity({ kind: options?.activity ?? 'illustration' }, options?.signal)
    if (!card) return drawImage(genPrompt, currentChar, neg, returnSdData, options)
    card.model(provider === 'novelai' ? 'NovelAI' : provider)
    try {
        const result = await drawImage(genPrompt, currentChar, neg, returnSdData, { ...options, signal: card.signal })
        card.signal.throwIfAborted()
        card.end(result === false || (returnSdData === 'inlay' && !result) ? 'failed' : 'done')
        return result
    } catch (error) {
        card.end('failed')
        throw error
    }
}

async function drawImage(genPrompt:string, currentChar:character, neg:string, returnSdData:string, options?:ImageGenerationOptions):Promise<string|false>{
    const db = getDatabase()
    const signal = options?.signal
    signal?.throwIfAborted()
    const seed = Number.isInteger(options?.seed) && options.seed >= 0 && options.seed <= 0xffffffff ? options.seed : undefined
    const steps = boundedNumber(options?.steps, 1, 50, true)
    const guidance = boundedNumber(options?.guidance, 0, 30)
    const reference = options?.reference
    // A per-request reference replaces all configured inputs, including the
    // character portrait. Do not silently upload a second image.
    if (reference && (!reference.png || !['webui', 'novelai'].includes(db.sdProvider))) return false
    const strength = boundedNumber(reference?.strength, 0.05, 0.95) ?? 0.6
    if(db.sdProvider === 'webui'){
        const dimensions = applyImageOrientation(db.sdConfig.width, db.sdConfig.height, options?.orientation)
        const uri = new URL(db.webUiUrl)
        uri.pathname = reference ? '/sdapi/v1/img2img' : '/sdapi/v1/txt2img'
        try {
            const da = await globalFetch(uri.toString(), {
                abortSignal: signal,
                logCategory: 'image',
                logSource: 'image',
                body: {
                    "width": dimensions.width,
                    "height": dimensions.height,
                    "seed": seed ?? -1,
                    "steps": steps ?? db.sdSteps,
                    "cfg_scale": guidance ?? db.sdCFG,
                    "prompt": genPrompt,
                    "negative_prompt": neg,
                    "sampler_name": db.sdConfig.sampler_name,
                    "enable_hr": reference ? false : db.sdConfig.enable_hr,
                    "denoising_strength": reference ? strength : db.sdConfig.denoising_strength,
                    ...(reference ? { init_images: [reference.png], include_init_images: false } : {}),
                    "hr_scale": db.sdConfig.hr_scale,
                    "hr_upscaler": db.sdConfig.hr_upscaler
                },
                headers:{
                    'Content-Type': 'application/json'
                }
            })   

            if(returnSdData === 'inlay'){
                if(da.ok){
                    return `data:image/png;base64,${da.data.images[0]}`
                }
                else{
                    if (!signal?.aborted) notifyError(JSON.stringify(da.data))
                    return ''
                }
            }
            else if(da.ok){
                let charemotions = get(CharEmotion)
                const img = `data:image/png;base64,${da.data.images[0]}`
                const emos:[string, string,number][] = [[img, img, Date.now()]]
                charemotions[currentChar.chaId] = emos
                CharEmotion.set(charemotions)
            }
            else{
                if (!signal?.aborted) notifyError(JSON.stringify(da.data))
                return false   
            }

            return returnSdData


        } catch (error) {
            if (!signal?.aborted) notifyError(error)
            return false   
        }
    }
    if(db.sdProvider === 'novelai'){
        const dimensions = applyImageOrientation(db.NAIImgConfig.width, db.NAIImgConfig.height, options?.orientation)

        const naiV5Model = isNaiV5(db.NAIImgModel)
        const naiV5Medium = isNaiV5Medium(db.NAIImgModel)
        const naiV4Plus = supportsPortraits(db.sdProvider, db.NAIImgModel)
        const precise = preciseParameters(db.NAIImgModel, reference ? [] : options?.preciseReferences)
        const hasCardReferences = precise.director_reference_images.length > 0
        const sampler = naiV5Medium
            ? 'k_euler_ancestral'
            : naiV5Model && db.NAIImgConfig.sampler === 'ddim_v3'
              ? 'k_euler_ancestral'
              : db.NAIImgConfig.sampler
        const scale = guidance ?? db.NAIImgConfig.scale
        const naiPrompt = (prompt: string) => formatNaiPrompt(prompt, naiV4Plus)
        genPrompt = naiPrompt(genPrompt)
        const cast = portraitCaptions(
            naiV4Plus ? options?.portraits?.map(p => ({ ...p, prompt: naiPrompt(p.prompt) })) : undefined,
            naiV5Model ? maxCast : legacyCastLimit,
            options?.useCoords === false ? { forceAutoCoords: true } : undefined
        )
        const baseSeed = seed ?? random(0, 2**32-1)
        const extraNoiseSeed = random(0, 2**32-1)
        const v4NegBase = naiV5Medium ? '' : neg
        const v4NegChars = naiV5Medium
            ? cast.negative.map((entry) => ({ ...entry, char_caption: '' }))
            : cast.negative

        let reqlist:any = {}

        const commonReq: any = {
            body: {
                "input": genPrompt,
                "model": db.NAIImgModel,
                ...(naiV5Model && { use_new_shared_trial: true }),
                "parameters": {
                    "params_version": naiV5Model ? 4 : 3,
                    ...(naiV5Model && {
                        image_format: 'png',
                        characterPrompts: cast.positive.map(({char_caption, centers}, i) => ({
                            prompt: char_caption, uc: v4NegChars[i].char_caption, center: centers[0],
                        })),
                    }),
                    "add_original_image": false,
                    ...(naiV5Medium ? {} : { "cfg_rescale": db.NAIImgConfig.cfg_rescale }),
                    "controlnet_strength": 1,
                    "dynamic_thresholding": db.NAIImgModel.includes('nai-diffusion-3') || db.NAIImgModel.includes('nai-diffusion-furry-3') || db.NAIImgModel.includes('nai-diffusion-2') ? db.NAIImgConfig.decrisp : false,
                    "n_samples": 1,
                    "width": dimensions.width,
                    "height": dimensions.height,
                    sampler,
                    "steps": naiV5Medium ? 14 : (steps ?? db.NAIImgConfig.steps),
                    "scale": naiV5Model ? Math.min(10, Math.max(0.1, scale ?? 5)) : scale,
                    "negative_prompt": v4NegBase,
                    "sm": db.NAIImgModel.includes('nai-diffusion-3') || db.NAIImgModel.includes('nai-diffusion-furry-3') || db.NAIImgModel.includes('nai-diffusion-2') ? db.NAIImgConfig.sm : undefined,
                    "sm_dyn": db.NAIImgModel.includes('nai-diffusion-3') || db.NAIImgModel.includes('nai-diffusion-furry-3') ? db.NAIImgConfig.sm_dyn : undefined,
                    "noise_schedule": db.NAIImgConfig.noise_schedule,
                    "normalize_reference_strength_multiple": naiV5Medium ? true : naiV5Model ? undefined : true,
                    ...(naiV5Medium
                        ? {
                              ucPresetId: 'heavy',
                              qualityPresetId: 'standard',
                              tag_hint_qt: 1,
                              tag_hint_uc_preset: 2,
                              straight_alpha: true,
                              inpaintImg2ImgStrength: 1
                          }
                        : {
                              ucPreset: 3,
                              qualityToggle: false,
                              skip_cfg_above_sigma: null
                          }),
                    "uncond_scale": 1,
                    "legacy_v3_extend": false,
                    "legacy": false,
                    //add v4
                    "autoSmea": false,
                    "use_coords": cast.coords,
                    "legacy_uc": db.NAIImgConfig.legacy_uc,
                    "v4_prompt":{
                        caption:{
                            base_caption:genPrompt,
                            char_captions: cast.positive
                        },
                        use_coords: cast.coords,
                        use_order: true,
                    },
                    "v4_negative_prompt":{
                        caption:{
                            base_caption: v4NegBase,
                            char_captions: v4NegChars
                        },
                        legacy_uc: db.NAIImgConfig.legacy_uc,
                    },
                    "reference_image_multiple": naiV5Model ? undefined : [],
                    "reference_strength_multiple": naiV5Model ? undefined : [],
                    //add reference image
                    "image": undefined, 
                    "strength": undefined,
                    "noise": undefined,
                    //add additional parameters
                    "seed": baseSeed,
                    "extra_noise_seed": extraNoiseSeed,
                    "prefer_brownian": !naiV5Model || sampler === 'k_euler_ancestral',
                    "deliberate_euler_ancestral_bug": false,
                    ...precise,
                    ...(!naiV5Model && hasCardReferences
                        ? { inpaintImg2ImgStrength: 1, normalize_reference_strength_multiple: true }
                        : {}),
                }
            },
            headers:{
                "Authorization": "Bearer " + db.NAIApiKey
            },
            rawResponse: true
        }

        // Add Variety+ option (Asset Maid: skip_cfg_above_sigma is cleared when V4.5 character references are active)
        if(!naiV5Medium && db.NAIImgConfig.variety_plus && !(!naiV5Model && hasCardReferences)) {
            if(db.NAIImgModel.includes('nai-diffusion-4-full') || db.NAIImgModel.includes('nai-diffusion-4-curated')
            || db.NAIImgModel.includes('nai-diffusion-3') || db.NAIImgModel.includes('nai-diffusion-furry-3')) {
                commonReq.body.parameters.skip_cfg_above_sigma = Math.sqrt(dimensions.width * dimensions.height) * 0.01889;
            }
            if(db.NAIImgModel.includes('nai-diffusion-4-5-full') || db.NAIImgModel.includes('nai-diffusion-4-5-curated')) {
                commonReq.body.parameters.skip_cfg_above_sigma = Math.sqrt(dimensions.width * dimensions.height) * 0.05766;
            }
        }

        // Add vibe reference_image_multiple if exists.
        // V5 models do not support Vibe Transfer — never attach encodings
        // saved from V4/V4.5 use (the stored vibe_data itself is kept).
        if(!options?.listedReferencesOnly && !reference && !hasCardReferences && !naiV5Model && db.NAIImgConfig.reference_mode === 'vibe' && db.NAIImgConfig.vibe_data) {
            const vibeData = db.NAIImgConfig.vibe_data;
            // Determine which model to use based on vibe_model_selection or fallback to current model
            const modelKey = db.NAIImgConfig.vibe_model_selection || 
                            (db.NAIImgModel.includes('nai-diffusion-4-full') ? 'v4full' : 
                             db.NAIImgModel.includes('nai-diffusion-4-curated') ? 'v4curated' : 
                             db.NAIImgModel.includes('nai-diffusion-4-5-full') ? 'v4-5full' :
                             db.NAIImgModel.includes('nai-diffusion-4-5-curated') ? 'v4-5curated' : null);

            if(modelKey && vibeData.encodings && vibeData.encodings[modelKey]) {
                // Initialize arrays if they don't exist
                if(!commonReq.body.parameters.reference_image_multiple) {
                    commonReq.body.parameters.reference_image_multiple = [];
                }
                if(!commonReq.body.parameters.reference_strength_multiple) {
                    commonReq.body.parameters.reference_strength_multiple = [];
                }

                // Use selected encoding or first available
                let encodingKey = db.NAIImgConfig.vibe_model_selection ? 
                                 Object.keys(vibeData.encodings[modelKey]).find(key => 
                                    vibeData.encodings[modelKey][key].params.information_extracted === 
                                    (db.NAIImgConfig.InfoExtracted || 1)) : 
                                 Object.keys(vibeData.encodings[modelKey])[0];

                if(encodingKey) {
                    const encoding = vibeData.encodings[modelKey][encodingKey].encoding;
                    // Add encoding to the array
                    commonReq.body.parameters.reference_image_multiple.push(encoding);

                    // Add reference_strength_multiple if it exists
                    const strength = db.NAIImgConfig.reference_strength_multiple && 
                                    db.NAIImgConfig.reference_strength_multiple.length > 0 ? 
                                    db.NAIImgConfig.reference_strength_multiple[0] : 0.5;
                    commonReq.body.parameters.reference_strength_multiple.push(strength);
                }
            }
        }

        const studioManaged = options?.listedReferencesOnly || options?.activity === 'illustration' || options?.activity === 'comic'
        // Never leak the global bot cover image as a character reference into
        // Illustration Studio / comic runs (which manage per-card references
        // explicitly) or into multi-character scenes.
        if (!studioManaged && !reference && !hasCardReferences && cast.positive.length <= 1 && db.NAIImgConfig.reference_mode === 'character' && preciseSupported(db.NAIImgModel)) {
            const config = db.NAIImgConfig
            const bytes = config.character_image && config.character_base64image
                ? Buffer.from(config.character_base64image, 'base64')
                : !config.character_image && currentChar?.image ? await readImage(currentChar.image) : null
            if (bytes?.length) {
                const png = await precisePng(new Blob([new Uint8Array(bytes)]), db.NAIImgModel, signal)
                Object.assign(commonReq.body.parameters, preciseParameters(db.NAIImgModel, [{
                    png, type: config.style_aware ? 'character&style' : 'character',
                    strength: 1, fidelity: 1, sameOutfit: !!config.style_aware,
                }]))
            }
        }

        if (reference) {
            reqlist = commonReq
            reqlist.body.action = 'img2img'
            reqlist.body.parameters.image = reference.png
            reqlist.body.parameters.strength = strength
            reqlist.body.parameters.noise = 0
        } else if(!studioManaged && db.NAII2I && !hasCardReferences){

            let base64img = ''
            if(!db.NAIImgConfig.image || db.NAIImgConfig.image === ''){
                const charimg = currentChar.image;

                const img = await readImage(charimg)
                if (img) {
                    base64img = Buffer.from(img).toString('base64')
                }
            }   
            else{
                base64img = db.NAIImgConfig.base64image;
            }
            
            if(base64img) {
                reqlist = commonReq;
                reqlist.body.action = "img2img";
                reqlist.body.parameters.image = base64img;
                reqlist.body.parameters.strength = db.NAIImgConfig.strength || 0.7;
                reqlist.body.parameters.noise = db.NAIImgConfig.noise || 0;
            }
            
        }else{

            reqlist = commonReq;
            reqlist.body.action = 'generate';

           
        }
        try {
            const da = await globalFetch(db.NAIImgUrl, { ...reqlist, abortSignal: signal, logCategory: 'image', logSource: 'image',
                noProxyRetry: options?.listedReferencesOnly })

            if(returnSdData === 'inlay'){
                if(da.ok){
                    const img = await processZip(da.data);
                    return img
                }
                else{
                    const status = (da as { status?: number }).status
                    const retryable = !status || status === 408 || status === 429 || status >= 500
                    options?.onFailure?.({ status, retryable })
                    if (!signal?.aborted && !(retryable && options?.suppressRetryableError)) {
                        notifyError(Buffer.from(da.data).toString())
                    }
                    return ''
                }
            }

            else if(da.ok){
                let charemotions = get(CharEmotion)
                const img = await processZip(da.data);
                const emos:[string, string,number][] = [[img, img, Date.now()]]
                charemotions[currentChar.chaId] = emos
                CharEmotion.set(charemotions)
            }
            else{
                if (!signal?.aborted) notifyError(Buffer.from(da.data).toString())
                return false   
            }

            return returnSdData


        } catch (error) {
            if (!signal?.aborted) notifyError(error)
            return false   
        }
    }
    if(db.sdProvider === 'dalle'){
        const da = await globalFetch("https://api.openai.com/v1/images/generations", {
            abortSignal: signal,
            logCategory: 'image',
            logSource: 'image',
            body: {
                "prompt": genPrompt,
                "model": "dall-e-3",
                ...(options?.orientation ? { size: options.orientation === 'square' ? '1024x1024' : options.orientation === 'portrait' ? '1024x1792' : '1792x1024' } : {}),
                "response_format": "b64_json",
                "style": "natural",
                "quality": db.dallEQuality || 'standard'
            },
            headers: {
                "Authorization": "Bearer " + db.openAIKey
            }
        })


        if(returnSdData === 'inlay'){
            let res = da?.data?.data?.[0]?.b64_json
            if(!res){
                if (!signal?.aborted) notifyError(JSON.stringify(da.data))
                return ''
            }
            return `data:image/png;base64,${res}`
        }

        else if(da.ok){
            let charemotions = get(CharEmotion)
            let img = da?.data?.data?.[0]?.b64_json
            if(!img){
                if (!signal?.aborted) notifyError(JSON.stringify(da.data))
                return false
            }
            img = `data:image/png;base64,${img}`
            const emos:[string, string,number][] = [[img, img, Date.now()]]
            charemotions[currentChar.chaId] = emos
            CharEmotion.set(charemotions)
        }
        else{
            if (!signal?.aborted) notifyError(Buffer.from(da.data).toString())
            return false   
        }
        return returnSdData
    }
    if(db.sdProvider === 'stability'){
        const formData = new FormData()
        const model = db.stabilityModel
        if (options?.orientation) formData.append('aspect_ratio', options.orientation === 'square' ? '1:1' : options.orientation === 'portrait' ? '9:16' : '16:9')
        if (seed !== undefined) formData.append('seed', String(seed))
        formData.append('prompt', genPrompt)
        if(model !== 'core' && model !== 'ultra'){
            formData.append('negative_prompt', neg)
            formData.append('model', model)
        }
        if(model === 'core'){
            if(db.stabllityStyle){
                formData.append('style_preset', db.stabllityStyle)
            }
        }
        if(model === 'ultra'){
            formData.append('negative_prompt', neg)
        }

        const uri = model === 'core' ? 'core' : model === 'ultra' ? 'ultra' : 'sd3'
        const url = "https://api.stability.ai/v2beta/stable-image/generate/" + uri
        const started = Date.now()
        const da = await fetch(url, {
            signal,
            body: formData,
            headers:{
                "authorization": "Bearer " + db.stabilityKey,
                "accept": "image/*"
            },
            method: 'POST'
        })

        const res = await da.arrayBuffer()
        try {
            recordRequestLog({
                timestamp: started,
                category: 'image',
                source: 'image',
                model,
                provider: 'stability',
                url,
                method: 'POST',
                status: da.status,
                success: da.ok,
                streaming: false,
                durationMs: Date.now() - started,
                requestBody: describeFormData(formData),
                responseBody: '[image response, not recorded]',
                responseType: da.headers.get('content-type') ?? undefined,
            })
        } catch {}
        if(!da.ok){
            if (!signal?.aborted) notifyError(Buffer.from(res).toString())
            return false
        }

        if((da.headers.get("content-type") ?? "").startsWith('application/json')){
            if (!signal?.aborted) notifyError(Buffer.from(res).toString())
            return false
        }

        if(returnSdData === 'inlay'){
            return `data:image/png;base64,${Buffer.from(res).toString('base64')}`
        }

        let charemotions = get(CharEmotion)
        const img = `data:image/png;base64,${Buffer.from(res).toString('base64')}`
        const emos:[string, string,number][] = [[img, img, Date.now()]]
        charemotions[currentChar.chaId] = emos
        CharEmotion.set(charemotions)
        return returnSdData


    }

    if(db.sdProvider === 'comfy' || db.sdProvider === 'comfyui'){
        const legacy = db.sdProvider === 'comfy' // Legacy Comfy mode
        const {workflow, posNodeID, posInputName, negNodeID, negInputName} = db.comfyConfig
        const baseUrl = new URL(db.comfyUiUrl)

        const createUrl = (pathname: string, params: Record<string, string> = {}) => {
            const url = db.comfyUiUrl.endsWith('/api') ? new URL(`${db.comfyUiUrl}${pathname}`) : new URL(pathname, baseUrl)
            url.search = new URLSearchParams(params).toString()
            return url.toString()
        }

        const fetchWrapper = async (url: string, options = {}) => {
            // ComfyUI job submission (/prompt, /object_info). The /history
            // poll and the /view image download bypass this wrapper and stay
            // unlogged on purpose.
            const response = await globalFetch(url, { ...options, abortSignal: signal, logCategory: 'image', logSource: 'image' })
            if (!response.ok) {
                throw new Error(JSON.stringify(response.data))
            }
            return response.data
        }

        try {
            const prompt = JSON.parse(workflow)
            if(legacy){
                prompt[posNodeID].inputs[posInputName] = genPrompt
                prompt[negNodeID].inputs[negInputName] = neg
            }
            else{
                //search all nodes for the prompt and negative prompt
                const keys = Object.keys(prompt)
                for(let i = 0; i < keys.length; i++){
                    const node = prompt[keys[i]]
                    const inputKeys = Object.keys(node.inputs)
                    for(let j = 0; j < inputKeys.length; j++){
                        let input = node.inputs[inputKeys[j]]
                        if(typeof input === 'string'){
                            input = input.replaceAll('{{risu_prompt}}', genPrompt) 
                            input = input.replaceAll('{{risu_neg}}', neg)
                        }

                        if(inputKeys[j] === 'seed' && typeof input === 'number'){
                            input = seed ?? Math.floor(Math.random() * 1000000000)
                        }

                        node.inputs[inputKeys[j]] = input
                    }
                }
            }

            const { prompt_id: id } = await fetchWrapper(createUrl('/prompt'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: { 'prompt': prompt }
            })

            let item

            const startTime = Date.now()
            const timeout = db.comfyConfig.timeout * 1000
            const historyPath = `/history/${encodeURIComponent(id)}`
            while (!(item = (await (await fetchNative(createUrl(historyPath), {
                signal,
                headers: { 'Content-Type': 'application/json' },
                method: 'GET'
            })).json())[id])) {
                signal?.throwIfAborted()
                if (Date.now() - startTime >= timeout) {
                    if (!signal?.aborted) alertError("Error: Image generation took longer than expected.");
                    return false
                }
                await new Promise<void>((resolve, reject) => {
                    if (signal?.aborted) { reject(signal.reason ?? new DOMException('Aborted', 'AbortError')); return }
                    const onAbort = () => { clearTimeout(timer); reject(signal?.reason ?? new DOMException('Aborted', 'AbortError')) }
                    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, 1000)
                    signal?.addEventListener('abort', onAbort, { once: true })
                })
            } // Check history until the generation is complete.
            // A history entry also appears when the workflow failed, but then it carries
            // no outputs — surface the reported cause instead of dying on undefined.
            const failure = (item?.status?.messages ?? []).find((m: any) =>
                Array.isArray(m) && (m[0] === 'execution_error' || m[0] === 'execution_interrupted'))
            if(failure){
                const info = failure[1] ?? {}
                const detail = [info.node_type ?? info.node_id, info.exception_type, info.exception_message].filter(Boolean).join(': ')
                if (!signal?.aborted) alertError(`Error: ComfyUI ${failure[0]}${detail ? ` (${detail})` : ''}`)
                return false
            }
            const genImgInfo = Object.values(item?.outputs ?? {}).flatMap((output: any) => Array.isArray(output?.images) ? output.images : [])[0];
            if(!genImgInfo?.filename){
                if (!signal?.aborted) alertError("Error: ComfyUI returned no image. Check that the workflow has a SaveImage output node.")
                return false
            }

            const imgResponse = await fetchNative(createUrl('/view', {
                filename: genImgInfo.filename,
                subfolder: genImgInfo.subfolder,
                type: genImgInfo.type
            }), {
                signal,
                headers: { 'Content-Type': 'application/json' },
                method: 'GET'
            })
            const img64 = Buffer.from(await imgResponse.arrayBuffer()).toString('base64')

            if(returnSdData === 'inlay'){
                return `data:image/png;base64,${img64}`
            }
            else {
                let charemotions = get(CharEmotion)
                const img = `data:image/png;base64,${img64}`
                const emos:[string, string,number][] = [[img, img, Date.now()]]
                charemotions[currentChar.chaId] = emos
                CharEmotion.set(charemotions)
            }

            return returnSdData
        } catch (error) {
            if (!signal?.aborted) notifyError(error)
            return false
        }
    }
    if(db.sdProvider === 'fal'){
        const model = db.falModel
        const token = db.falToken
        const dimensions = applyImageOrientation(db.sdConfig.width, db.sdConfig.height, options?.orientation)

        let body:{[key:string]:any} = {
            prompt: genPrompt,
            ...(seed !== undefined ? { seed } : {}),
            sync_mode: true,
            image_size: {
                "width": dimensions.width,
                "height": dimensions.height,
            }
        }

        if(db.falModel === 'fal-ai/flux-lora'){
            let loraPath = db.falLora
            if(loraPath.startsWith('urn:') || loraPath.startsWith('civitai:')){
                const id = loraPath.split('@').pop()
                loraPath = `https://civitai.com/api/download/models/${id}?type=Model&format=SafeTensor`
            }
            body.loras = [{
                "path": loraPath,
                "scale": db.falLoraScale
            }]
        }

        const res = await globalFetch('https://fal.run/' + model, {
            abortSignal: signal,
            logCategory: 'image',
            logSource: 'image',
            headers: {
                "Authorization": "Key " + token,
                "Content-Type": "application/json"
            },
            method: 'POST',
            body: body
        })

        if(!res.ok){
            if (!signal?.aborted) notifyError(JSON.stringify(res.data))
            return false
        }

        let image = res.data?.images?.[0]?.url
        if(!image){
            if (!signal?.aborted) notifyError(JSON.stringify(res.data))
            return false
        }

        if(returnSdData === 'inlay'){
            return image
        }
        else{
            let charemotions = get(CharEmotion)
            const emos:[string, string,number][] = [[image, image, Date.now()]]
            charemotions[currentChar.chaId] = emos
            CharEmotion.set(charemotions)
        }
    }
    if(db.sdProvider === 'Imagen') {
        const model = db.ImagenModel
        const size = db.ImagenImageSize
        const aspect = options?.orientation === 'square' ? '1:1' : options?.orientation === 'landscape' ? '16:9' : options?.orientation === 'portrait' ? '9:16' : db.ImagenAspectRatio
        const person = db.ImagenPersonGeneration

        let body:any = {
            instances: [{
                prompt: genPrompt
            }],
            parameters: {
                sampleCount: 1,
                aspectRatio: aspect,
                personGeneration: person,
            }
        }

        if(model === 'imagen-4.0-generate-001' || model === 'imagen-4.0-ultra-generate-001') {
            body.parameters = {
                ...body.parameters,
                sampleImageSize: size
            }
        }

        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:predict?key=${db.google.accessToken}`

        const res = await globalFetch(url, {
            abortSignal: signal,
            logCategory: 'image',
            logSource: 'image',
            headers: {
                "Content-Type": "application/json"
            },
            method: 'POST',
            body: body,
        })

        if(!res.ok) {
            if (!signal?.aborted) notifyError(JSON.stringify(res.data))
            return false
        }

        const img64 = res.data?.predictions?.[0]?.bytesBase64Encoded

        if(!img64) {
            if (!signal?.aborted) notifyError(JSON.stringify(res.data))
            return false
        }
        
        const mimeType = res.data?.predictions?.[0]?.mimeType || 'image/png'
        return `data:${mimeType};base64,${img64}`
    }
    if(db.sdProvider === 'openai-compat'){
        const config = db.openaiCompatImage
        if(!config.url){
            if (!signal?.aborted) notifyError("OpenAI Compatible API URL is not set")
            return false
        }

        const body: {[key:string]: any} = {
            "prompt": genPrompt,
            "response_format": "b64_json",
            "size": config.size || "1024x1024",
            "quality": config.quality || "auto"
        }

        if(config.model){
            body.model = config.model
        }

        const headers: {[key:string]: string} = {
            "Content-Type": "application/json"
        }

        if(config.key){
            headers["Authorization"] = "Bearer " + config.key
        }

        const da = await globalFetch(config.url, {
            abortSignal: signal,
            logCategory: 'image',
            logSource: 'image',
            body: body,
            headers: headers
        })

        if(returnSdData === 'inlay'){
            let res = da?.data?.data?.[0]?.b64_json
            if(!res){
                if (!signal?.aborted) notifyError(JSON.stringify(da.data))
                return ''
            }
            return `data:image/png;base64,${res}`
        }

        if(da.ok){
            let charemotions = get(CharEmotion)
            let img = da?.data?.data?.[0]?.b64_json
            if(!img){
                if (!signal?.aborted) notifyError(JSON.stringify(da.data))
                return false
            }
            img = `data:image/png;base64,${img}`
            const emos:[string, string,number][] = [[img, img, Date.now()]]
            charemotions[currentChar.chaId] = emos
            CharEmotion.set(charemotions)
        }
        else{
            if (!signal?.aborted) notifyError(JSON.stringify(da.data))
            return false
        }
        return returnSdData
    }
    if(db.sdProvider === 'wavespeed'){
        const config = db.wavespeedImage
        if (!config.key) {
            if (!signal?.aborted) notifyError('Please enter wavespeed API key')
            return false
        }
        const body: {[key:string]: any} = {}

        // Prompt
        body.prompt = genPrompt

        // reference image
        let base64img = ''
        if (config.reference_mode === 'image') {
            // reference: uploaded image
            base64img = config.reference_base64image
        }
        else if (config.reference_mode === 'character') {
            // reference: auto use the character's default image
            const charimg = currentChar.image;
            const img = await readImage(charimg)
            if (img) {
                base64img = Buffer.from(img).toString('base64')
            }
        }
        if(base64img){
            body.images = [base64img]
        }

        // LoRAs
        if (config.loras && Array.isArray(config.loras)) {
            body.loras = [];
            for (const lora of config.loras) {
                if (lora && lora.path && lora.path.trim() !== "") {
                    body.loras.push({
                        path: lora.path,
                        scale: typeof lora.scale === 'number' ? lora.scale : 1.0
                    });
                }
            }
        }

        // Request
        try {
            // First: submit task
            const requestEndpoint = `https://api.wavespeed.ai/api/v3/${config.model}`
            const requestResponse = await globalFetch(requestEndpoint, {
                abortSignal: signal,
                logCategory: 'image',
                logSource: 'image',
                body: body,
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + config.key
                }
            })
            let requestId: string;
            if (requestResponse.ok) {
                /*
                * submit response:
                * {
                *   code: number = HTTP status code (e.g., 200 for success)
                *   message: string = Status message (e.g., “success”)
                *   data: {
                *     id: string = Unique identifier for the prediction, Task Id
                *   }
                * }
                * */
                requestId = requestResponse.data.data.id
            }
            else {
                if (!signal?.aborted) notifyError(`Submit task failed ${requestResponse.status}: ${requestResponse.data}`)
                return false
            }

            // Second: monitor task
            const taskEndpoint = `https://api.wavespeed.ai/api/v3/predictions/${requestId}/result`
            let resultEndpoint: string;
            const POLL_INTERVAL = 3000; // monitor every 3 seconds
            const MAX_WAIT_TIME = 10 * 60 * 1000; // 10 minutes absolute timeout
            const startTime = Date.now();
            while (true) {
                signal?.throwIfAborted()
                const elapsedTime = Date.now() - startTime;
                if (elapsedTime > MAX_WAIT_TIME) {
                    if (!signal?.aborted) notifyError(`Task timeout after ${MAX_WAIT_TIME / 1000}s`);
                    break;
                }
                const taskResponse = await globalFetch(taskEndpoint, {
                    abortSignal: signal,
                    method: 'GET',
                    headers: {
                        "Authorization": "Bearer " + config.key
                    }
                })
                if (taskResponse.ok) {
                    /*
                    * monitor response:
                    * {
                    *   code: number = HTTP status code (e.g., 200 for success)
                    *   message: string = Status message (e.g., “success”)
                    *   data: {
                    *     status: string = Status of the task: created, processing, completed, or failed
                    *     outputs: string[] = Array of URLs to the generated content (empty when status is not completed)
                    *   }
                    * }
                    * */
                    if (taskResponse.data.data.status === 'completed') {
                        resultEndpoint = taskResponse.data.data.outputs[0]
                        break
                    }
                    else if (taskResponse.data.data.status === 'failed') {
                        if (!signal?.aborted) notifyError(JSON.stringify(taskResponse.data))
                        break
                    }
                    // else keep loop
                    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL));
                }
                else {
                    if (!signal?.aborted) notifyError(JSON.stringify(taskResponse.data))
                    break
                }
            }
            if (!resultEndpoint) {
                if (!signal?.aborted) notifyError('Task finished but no result URL')
                return false
            }

            // Third: get result
            const resultResponse = await globalFetch(resultEndpoint, {
                abortSignal: signal,
                method: 'GET',
                // The signed output URL can be on a CDN. Never forward the API key to it.
                rawResponse: true
            })
            if (resultResponse.ok) {
                // mime-type: jpeg (default), png, webp
                const contentType = resultResponse.headers?.['content-type'] || 'image/jpeg'
                const mimeType = contentType.split(';')[0] // resolve "image/png; charset=utf-8"

                // binary image file, need to convert to base64
                const binary = resultResponse.data
                const res = Buffer.from(binary).toString('base64');
                const img = `data:${mimeType};base64,${res}`

                // inlay mode
                if(returnSdData === 'inlay'){
                    return img
                }
                // default mode
                else {
                    let charemotions = get(CharEmotion)
                    charemotions[currentChar.chaId] = [[img, img, Date.now()]]
                    CharEmotion.set(charemotions)
                    return returnSdData
                }
            }
            else {
                if (!signal?.aborted) notifyError(JSON.stringify(resultResponse.data))
                return false
            }
        } catch (error) {
            if (!signal?.aborted) notifyError(error)
            return false
        }
    }
    return ''
}

export type ImageOrientation = 'landscape' | 'portrait' | 'square'

export interface ImageGenerationOptions {
    activity?: 'comic' | 'illustration'
    portraits?: Portrait[]
    /** When false, use NovelAI V4/V5 "AI's Choice" (`use_coords: false`) instead of fixed centers. */
    useCoords?: boolean
    orientation?: ImageOrientation
    seed?: number
    steps?: number
    guidance?: number
    reference?: { png: string; strength: number }
    preciseReferences?: PreciseInput[]
    /** Only upload references enumerated in the per-image confirmation. */
    listedReferencesOnly?: boolean
    /** Suppress intermediate error toast on retryable transient statuses (429/5xx). */
    suppressRetryableError?: boolean
    /** Reports HTTP failure status & retryability to callers that implement retry loops. */
    onFailure?: (info: { status?: number; retryable: boolean }) => void
    signal?: AbortSignal
}

/**
 * Places the longer edge on the width for landscape and on the height for portrait.
 */
export function applyImageOrientation(width: number, height: number, orientation?: ImageOrientation) {
    if (!orientation) {
        return { height, width }
    }

    // Do not silently increase the requested pixel budget for square art.
    if (orientation === 'square') {
        const edge = Math.max(64, Math.floor(Math.sqrt(width * height) / 64) * 64)
        return { width: edge, height: edge }
    }
    const longerEdge = Math.max(height, width)
    const shorterEdge = Math.min(height, width)

    if (orientation === 'landscape') {
        return {
            height: shorterEdge,
            width: longerEdge,
        }
    }

    return {
        height: longerEdge,
        width: shorterEdge,
    }
}
