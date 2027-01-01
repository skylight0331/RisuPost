<script lang="ts">
    import isEqual from "lodash/isEqual"
    import { performanceFeatures } from '../../ts/performanceOptions'
    import { DBState } from 'src/ts/stores.svelte'
    import { sleep } from "src/ts/util"
    import { alertError } from "../../ts/alert"
    import { onDestroy, tick } from 'svelte'
    import { addMetadataToElement, inlineImageAssets, ParseMarkdown, postTranslationParse, releaseMarkdownDraft, resolveInlayPlaceholders, trimMarkdown, type CbsConditions, type simpleCharacterArgument } from "../../ts/parser/parser.svelte"
    import { getLLMCache, translateHTML } from "../../ts/translator/translator"
    import { getModules } from "src/ts/process/modules";
    import { withShownScope } from "src/ts/process/generationPin";
    import { getShownCharacter } from "src/ts/storage/database.svelte";
    import { getFileSrc, resolvePrioritizedAssetManifestNames } from "src/ts/globalApi.svelte";

    interface Props {
        character?: simpleCharacterArgument|string|null
        firstMessage?: boolean
        idx?: number
        msgDisplay?: string
        name?: string
        role: string|null
        translated: boolean
        translating: boolean
        retranslate: boolean
        renderRevision?: number
        reloadKey?: string
        bodyRoot?: HTMLElement|null
        isStreaming?: boolean
        generationId?: string
        modelShortName: string
        renderRawStreaming?: boolean
        rawStreamingText?: string
    }

    let {
        character = null,
        idx = 0,
        firstMessage = false,
        msgDisplay,
        role,
        translated = $bindable(false),
        translating = $bindable(false),
        retranslate = $bindable(false),
        renderRevision = 0,
        reloadKey = '',
        bodyRoot,
        isStreaming = false,
        generationId,
        modelShortName = '',
        renderRawStreaming = false,
        rawStreamingText = '',
    }: Props =  $props()

    let lastParsed = ''
    let lastParsedDraft: object | undefined
    let displayed = $state.raw<{ md: string, draft?: object } | null>(null)
    let displayedMd: string | null = null
    let displayedDraft: object | undefined
    const setDisplayed = (next: { md: string, draft?: object } | null) => {
        if (next === null) {
            if (displayedMd === null && displayedDraft === undefined) return
            displayedMd = null
            displayedDraft = undefined
            displayed = null
            return
        }
        if (displayedMd === next.md && displayedDraft === next.draft) return
        displayedMd = next.md
        displayedDraft = next.draft
        displayed = next
    }
    let parseSequence = 0
    let activeDraft: object | undefined
    let pendingParse: AbortController | undefined
    let cameFromRawStreaming = $state(false)
    let lastCharArg:string|simpleCharacterArgument = null
    let lastChatId = -10
    let lastWasStreaming = false
    type TranslationRequest = {
        data: string
        charArg: string | simpleCharacterArgument
        chatID: number
        retranslate: boolean
        // A re-render caused by an edited translation cache keeps the current
        // content instead of flashing the loading spinner.
        preserveContent?: boolean
    }

    let translationFlight: Promise<string> | null = null
    let translationPendingData: string | null = null
    let translationPendingCharArg:string|simpleCharacterArgument = null
    let translationPendingChatID: number | null = null
    let translationPendingRetranslate = false
    let translationActiveRequest: TranslationRequest | null = null

    const translationLoadingHTML = `<div style="display:flex;justify-content:center;align-items:center;height:48px;"><div style="animation: spin 1s linear infinite; border-radius: 50%; height: 32px; width: 32px; border: 2px solid var(--risu-theme-primary); border-top: 2px solid transparent;"></div></div><style>@keyframes spin { to { transform: rotate(360deg); } }</style>`

    const hasRenderableResult = (result: string | null | undefined) => {
        return typeof result === 'string' && result.trim().length > 0
    }

    const isSameCharArg = (a: string | simpleCharacterArgument | null, b: string | simpleCharacterArgument | null) => {
        if (a === b) return true
        if (!a || !b || typeof a === 'string' || typeof b === 'string') return false
        if (a.chaId !== b.chaId) return false
        return isEqual(a, b)
    }

    const isSameTranslationTarget = (a: TranslationRequest | null, b: TranslationRequest | null) => {
        return !!a && !!b && a.data === b.data && a.chatID === b.chatID && isSameCharArg(a.charArg, b.charArg)
    }

    const shouldQueueTranslation = (request: TranslationRequest, existing: TranslationRequest | null) => {
        if(!existing){
            return true
        }
        if(!isSameTranslationTarget(request, existing)){
            return true
        }
        return request.retranslate && !existing.retranslate
    }

    const getPendingTranslationRequest = (): TranslationRequest | null => {
        if(translationPendingData === null || translationPendingChatID === null){
            return null
        }
        return {
            data: translationPendingData,
            charArg: translationPendingCharArg,
            chatID: translationPendingChatID,
            retranslate: translationPendingRetranslate,
        }
    }

    const queueLatestTranslation = (request: TranslationRequest) => {
        const queued = getPendingTranslationRequest()
        const existing = queued ?? translationActiveRequest
        if(!shouldQueueTranslation(request, existing)){
            return
        }
        translationPendingData = request.data
        translationPendingCharArg = request.charArg
        translationPendingChatID = request.chatID
        translationPendingRetranslate = request.retranslate
    }

    const takePendingTranslation = () => {
        const queued = getPendingTranslationRequest()
        translationPendingData = null
        translationPendingCharArg = null
        translationPendingChatID = null
        translationPendingRetranslate = false
        return queued
    }

    const translateOnce = async (request: TranslationRequest, mode: 'notrim', fallbackParsed: string) => {
        let transResult = ''

        if(DBState.db.translatorType === 'llm' && DBState.db.translateBeforeHTMLFormatting){
            await sleep(100)
            const translatedData = await translateHTML(request.data, false, request.charArg, request.chatID, request.retranslate)
            const marked = await ParseMarkdown(translatedData, request.charArg, mode, request.chatID, getCbsCondition())
            transResult = marked
        }
        else if(!DBState.db.legacyTranslation){
            const marked = await ParseMarkdown(request.data, request.charArg, 'pretranslate', request.chatID, getCbsCondition())
            const translated = await postTranslationParse(await translateHTML(marked, false, request.charArg, request.chatID, request.retranslate))
            transResult = translated
        }
        else{
            const marked = await ParseMarkdown(request.data, request.charArg, mode, request.chatID, getCbsCondition())
            const translated = await translateHTML(marked, false, request.charArg, request.chatID, request.retranslate)
            transResult = translated
        }

        setTimeout(() => {
            retranslate = false
        }, 10);

        // Only the latest markParsing call can publish a result. A previous
        // generation's automatic translation may finish during a reroll.
        return hasRenderableResult(transResult) ? transResult : fallbackParsed
    }

    const startTranslationFlight = (request: TranslationRequest, mode: 'notrim') => {
        const fallbackParsed = lastParsed
        let finalResult = fallbackParsed

        translationFlight = (async () => {
            // While a generation streams or finishes into background auto-translate,
            // swapping already-rendered text for the 48px spinner collapses the
            // message height and causes the scroll position to jump. Show the
            // spinner only for an empty slot or an explicit user retranslate.
            const hasExistingDisplay = hasRenderableResult(lastParsed) || (cameFromRawStreaming && hasRenderableResult(rawStreamingText))
            if (DBState.db.showTranslationLoading && !request.preserveContent && (!hasExistingDisplay || request.retranslate)) {
                lastParsed = translationLoadingHTML
            }
            // Finish reading the current request before writing bound state.
            await Promise.resolve()
            translating = true

            try {
                let currentRequest = request
                while(true){
                    translationActiveRequest = currentRequest
                    const translatedResult = await translateOnce(currentRequest, mode, finalResult)
                    if(hasRenderableResult(translatedResult)){
                        finalResult = translatedResult
                    }

                    const queued = takePendingTranslation()
                    if(!queued){
                        return finalResult
                    }
                    if(isSameTranslationTarget(currentRequest, queued) && !queued.retranslate){
                        return finalResult
                    }
                    currentRequest = queued
                }
            }
            finally {
                // A failed flight must never leave the spinner on screen.
                if(lastParsed === translationLoadingHTML){
                    lastParsed = fallbackParsed
                }
                translating = false
                translationActiveRequest = null
                translationFlight = null
                translationPendingData = null
                translationPendingCharArg = null
                translationPendingChatID = null
                translationPendingRetranslate = false
            }
        })()

        return translationFlight
    }
    let lastRenderedRevision: number | null = null
    let lastReloadKey: string | null = null

    function getCbsCondition(){
        try{
            const cbsConditions:CbsConditions = {
                firstmsg: firstMessage ?? false,
                chatRole: role,
            }
            return cbsConditions
        }
        catch(e){
            return {
                firstmsg: firstMessage ?? false,
                chatRole: null,
            }
        }
    }

    let shouldRenderRawStreaming = $derived(renderRawStreaming && !translated && !retranslate)
    // Chats remounts a row when the room or message changes. A reroll in
    // that same row gets a new draft even when streaming stays true.
    const streamDraft = $derived(performanceFeatures.streamDrafts && isStreaming && !shouldRenderRawStreaming ? { generationId } : undefined)

    function stopParsing() {
        parseSequence++
        pendingParse?.abort()
        pendingParse = undefined
        if (activeDraft) releaseMarkdownDraft(activeDraft)
        activeDraft = undefined
    }
    onDestroy(stopParsing)

    const markParsing = async (data: string, charArg: string | simpleCharacterArgument, chatID: number, requestedRevision: number, requestedReloadKey = '', tries = 0, sequence = ++parseSequence) => {
        // track 'translated', 'retranslate', and 'isStreaming' state
        translated;
        retranslate;
        const streamingNow = isStreaming;
        // This signal is for speculative worker work only. Display scripts
        // and translations keep their normal lifetime and ordering.
        pendingParse?.abort()
        pendingParse = undefined
        let draft: object | undefined = streamDraft
        const finishedStream = lastWasStreaming && !streamingNow
        const finalDraft = activeDraft && activeDraft !== draft
            ? releaseMarkdownDraft(activeDraft, finishedStream)
            : undefined
        activeDraft = draft
        lastWasStreaming = streamingNow
        const preservePendingContent =
            (lastRenderedRevision !== null && requestedRevision !== lastRenderedRevision) ||
            (lastReloadKey !== null && requestedReloadKey !== lastReloadKey)
        let lastParsedQueue = ''
        let mode = 'notrim' as const
        try {
            if((!isSameCharArg(lastCharArg, charArg)) || (chatID !== lastChatId) || finishedStream){
                lastParsedQueue = ''
                lastCharArg = charArg
                lastChatId = chatID
                let translateText = false
                try {
                    // The Auto Translation checkbox is hidden while Translator Language is
                    // Disabled (''), so a stale autoTranslate must not keep translating.
                    if(DBState.db.autoTranslate && DBState.db.translator && !streamingNow){
                        if(DBState.db.autoTranslateCachedOnly && DBState.db.translatorType === 'llm'){
                            const cache = DBState.db.translateBeforeHTMLFormatting
                            ? await getLLMCache(data)
                            : !DBState.db.legacyTranslation
                            ? await getLLMCache(await ParseMarkdown(data, charArg, 'pretranslate', chatID, getCbsCondition()))
                            : await getLLMCache(await ParseMarkdown(data, charArg, mode, chatID, getCbsCondition()))
                  
                            translateText = cache !== null
                        }
                        else{
                            translateText = true
                        }
                    }

                    if (sequence !== parseSequence) return lastParsed
                    const lastTranslated = translated

                    // Only schedule state update when translation mode actually flips;
                    // avoids a per-message timer on every chat open when unchanged.
                    if (lastTranslated !== translateText) {
                        setTimeout(() => {
                            if (streamingNow === isStreaming) translated = translateText
                        }, 10)
                        lastParsedQueue = lastParsed
                        draft = lastParsedDraft
                        return lastParsed;
                    }
                } catch (error) {
                    if (sequence !== parseSequence) return lastParsed
                    console.error(error)
                }
            }
            if(!streamingNow && (retranslate || translated)){
                const translationRequest = {
                    data,
                    charArg,
                    chatID,
                    retranslate,
                    preserveContent: preservePendingContent,
                }
                
                if(translationFlight){
                    queueLatestTranslation(translationRequest)
                    const transResult = await translationFlight
                    if(hasRenderableResult(transResult)){
                        lastParsedQueue = transResult
                    }
                    return transResult
                }

                const transResult = await startTranslationFlight(translationRequest, mode)
                if(hasRenderableResult(transResult)){
                    lastParsedQueue = transResult
                }
                return transResult
            }
            else{
                const controller = pendingParse = new AbortController()
                const marked = await ParseMarkdown(data, charArg, mode, chatID, getCbsCondition(), draft ?? finalDraft, controller.signal)
                lastParsedQueue = marked
                if (sequence === parseSequence) lastCharArg = charArg
                return marked
            }   
        } catch (error) {
            if (sequence !== parseSequence) return lastParsed
            //retry
            if(tries > 2){
                const err = error as Error
                const wrapped = new Error(`Error while parsing chat message: ${err?.message ?? error}`)
                if(error instanceof Error){
                    wrapped.stack = error.stack
                }
                alertError(wrapped)
                lastParsedQueue = hasRenderableResult(data) ? data : lastParsed
                return lastParsedQueue
            }
            const retryResult = await markParsing(data, charArg, chatID, requestedRevision, requestedReloadKey, tries + 1, sequence)
            if(hasRenderableResult(retryResult)){
                lastParsedQueue = retryResult
            }
            return retryResult
        }
        finally{
            // Only the current parse can supply the next pending placeholder.
            if (sequence === parseSequence) {
                pendingParse = undefined
                if(hasRenderableResult(lastParsedQueue) && lastParsedQueue !== translationLoadingHTML){
                    lastParsed = lastParsedQueue
                    lastParsedDraft = draft
                }
                lastRenderedRevision = requestedRevision
                lastReloadKey = requestedReloadKey
            }
        }
    }

    const checkImg = async (isCurrent: () => boolean) => {
        if(!DBState.db.newImageHandlingBeta || !bodyRoot){
            return
        }
        const imgs = bodyRoot.querySelectorAll('img:not([src^="data:"]):not([src^="http:"]):not([src^="https:"]):not([src^="blob:"]):not([src^="file:"]):not([src^="tauri:"]):not([src^="/"]):not([noimage])') as NodeListOf<HTMLImageElement>
        
        if (imgs.length > 0) {
            const currentCharacter = getShownCharacter()
            // No character on screen (deselected, removed): nothing to resolve.
            if (!currentCharacter) return
            const styl = currentCharacter.prebuiltAssetStyle
            const modules = withShownScope(() => getModules())
            const assets = inlineImageAssets(currentCharacter, modules)
            const moduleManifests = modules
                .map((module) => module?.assetManifest)
                .filter((manifest) => !!manifest)
            const requestedNames = [...imgs]
                .map((img) => img.getAttribute('src')?.toLocaleLowerCase() || '')
                .filter((name) => name.length >= 3 && name.length <= 200 && !name.includes(':'))
            let manifestResolved: Record<string, { path: string; fuzzy: boolean }> = {}
            if ((moduleManifests.length > 0 || currentCharacter.additionalAssetManifest) && requestedNames.length > 0) {
                try {
                    manifestResolved = await resolvePrioritizedAssetManifestNames(
                        currentCharacter.additionalAssetManifest,
                        moduleManifests,
                        requestedNames,
                    )
                } catch (error) {
                    console.warn('[Assets] Failed to resolve lazy asset manifests', error)
                }
                if (!isCurrent()) return
            }

            imgs.forEach(async (img) => {
                const name = img.getAttribute('src')?.toLocaleLowerCase() || ''

                if(
                    name.length > 200 ||
                    name.includes(':')
                ){
                    img.setAttribute('noimage', 'true')
                    return
                }
                
                const manifestHit = Object.hasOwn(manifestResolved, name) ? manifestResolved[name] : undefined
                // Exact manifest match, then the inline exact list; a fuzzy
                // manifest match is only a last resort below.
                const foundAsset = (manifestHit && !manifestHit.fuzzy ? manifestHit.path : undefined) ?? assets.exactImage(name)
                if(foundAsset){
                    img.classList.add('root-loaded-image')
                    img.classList.add('root-loaded-image-' + styl)
                    const src = await getFileSrc(foundAsset)
                    if (!isCurrent() || name !== img.getAttribute('src')?.toLocaleLowerCase()) return
                    img.src = src
                    return
                }

                if(name.length < 3){
                    img.setAttribute('noimage', 'true')
                    return
                }
                let currentFound = assets.closestImage(name)
                if(!currentFound && manifestHit?.fuzzy) currentFound = manifestHit.path
                if(currentFound){
                    const got = await getFileSrc(currentFound)
                    const name2 = img.getAttribute('src')?.toLocaleLowerCase() || ''
                    if (!isCurrent() || name !== name2) return
                    img.setAttribute('src', got)

                    if(img.classList.length === 0){
                        img.classList.add('root-loaded-image')
                        img.classList.add('root-loaded-image-' + styl)
                    }
                    img.removeAttribute('noimage')
                }
                else{
                    img.setAttribute('noimage', 'true')
                }
            })
        }
    }

    // A single row-owned slot keeps identical HTML mounted during a new
    // parse. Resolved {#await} sources in Svelte 5.56.8 otherwise retain
    // the old HTML after a row is destroyed on room change.
    $effect(() => {
        if(shouldRenderRawStreaming){
            stopParsing()
            lastWasStreaming = true
            cameFromRawStreaming = true
            lastParsed = ''
            lastParsedDraft = undefined
            setDisplayed(null)
            return
        }
        let active = true
        const current = markParsing(msgDisplay, character, idx, renderRevision, reloadKey)
        setDisplayed({ md: lastParsed, draft: lastParsedDraft })
        current.then(async (md) => {
            if (!active) return
            setDisplayed({ md, draft: lastParsedDraft })
            // Only this render may retire the raw stream. An earlier async
            // parse can finish after the next stream has already started.
            if (hasRenderableResult(md) && md !== translationLoadingHTML) cameFromRawStreaming = false
            const hasHtml = typeof md === 'string' && md.length > 0
            const needsImgCheck = hasHtml && !!DBState.db.newImageHandlingBeta && /<img\b/i.test(md)
            const needsInlayResolve = hasHtml && /data-inlay-/i.test(md)
            if (!needsImgCheck && !needsInlayResolve) return
            await tick() // Wait until the current HTML is in the DOM
            if (!active) return
            if (needsImgCheck) await checkImg(() => active)
            if (active && needsInlayResolve && bodyRoot) resolveInlayPlaceholders(bodyRoot)
        })
        return () => {
            active = false
        }
    })
</script>

{#if shouldRenderRawStreaming}
    <span class="whitespace-pre-wrap">{rawStreamingText}</span>
{:else if displayed && hasRenderableResult(displayed.md)}
    {@html addMetadataToElement(trimMarkdown(displayed.md, displayed.draft), modelShortName)}
{:else if cameFromRawStreaming && hasRenderableResult(rawStreamingText)}
    <span class="whitespace-pre-wrap">{rawStreamingText}</span>
{/if}
