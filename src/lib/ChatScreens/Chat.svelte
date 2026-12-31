<script lang="ts" module>
    import { MediaQuery } from "svelte/reactivity"
    import { ReloadChatPointer as SharedReloadChatPointer, ReloadGUIPointer as SharedReloadGUIPointer } from "src/ts/stores.svelte"
    import { safeSubscriber as sharedSafeSubscriber } from "src/ts/safeSubscriber"
    import type { NativeReason } from "src/lib/UI/ContextMenu/contextMenuAction"

    // Shared reactive breakpoints across all mounted message instances (#79).
    const wide640 = new MediaQuery('(min-width: 640px)')
    // New UI's phone layout starts below 720px (NewApp.svelte).
    const notPhone720 = new MediaQuery('(min-width: 720px)')
    const MESSAGE_MENU_NATIVE: NativeReason[] = ['editable', 'selection', 'link', 'media']

    // Shared ResizeObserver for the bottom button row check across all mounted messages.
    const bottomRowCallbacks = new WeakMap<Element, (height: number) => void>()
    let bottomRowObserver: ResizeObserver | null = null
    function observeBottomRowHeight(el: Element, cb: (height: number) => void): () => void {
        if (typeof ResizeObserver === 'undefined') return () => {}
        if (!bottomRowObserver) {
            bottomRowObserver = new ResizeObserver((entries) => {
                for (const entry of entries) {
                    const h = entry.contentRect.height
                    if (h > 0) bottomRowCallbacks.get(entry.target)?.(h)
                }
            })
        }
        bottomRowCallbacks.set(el, cb)
        bottomRowObserver.observe(el)
        return () => {
            bottomRowCallbacks.delete(el)
            bottomRowObserver?.unobserve(el)
        }
    }

    // Shared store listeners so mounting N messages does not allocate 2N store
    // subscriptions and run 2N synchronous initial callbacks.
    const guiReloadHandlers = new Set<() => void>()
    const chatReloadHandlers = new Set<(pointers: Record<number, number>) => void>()
    let unsubGuiReload: (() => void) | null = null
    let unsubChatReload: (() => void) | null = null
    let lastGuiPointer: number | null = null
    let lastChatPointers: Record<number, number> = {}

    function subscribeGuiReload(handler: () => void): () => void {
        guiReloadHandlers.add(handler)
        if (!unsubGuiReload) {
            lastGuiPointer = null
            unsubGuiReload = SharedReloadGUIPointer.subscribe(sharedSafeSubscriber('chat-reload-gui', (v: number) => {
                const isInitial = lastGuiPointer === null
                const changed = !isInitial && v !== lastGuiPointer
                lastGuiPointer = v
                if (!changed) return
                for (const fn of [...guiReloadHandlers]) {
                    try { fn() } catch (e) { console.error('[chat-reload-gui]', e) }
                }
            }))
        }
        return () => {
            guiReloadHandlers.delete(handler)
            if (guiReloadHandlers.size === 0 && unsubGuiReload) {
                unsubGuiReload()
                unsubGuiReload = null
                lastGuiPointer = null
            }
        }
    }

    function subscribeChatReload(handler: (pointers: Record<number, number>) => void): { initial: Record<number, number>, unsubscribe: () => void } {
        chatReloadHandlers.add(handler)
        if (!unsubChatReload) {
            let isInitial = true
            unsubChatReload = SharedReloadChatPointer.subscribe(sharedSafeSubscriber('chat-reload-chat', (pointers: Record<number, number>) => {
                lastChatPointers = pointers ?? {}
                if (isInitial) {
                    isInitial = false
                    return
                }
                for (const fn of [...chatReloadHandlers]) {
                    try { fn(lastChatPointers) } catch (e) { console.error('[chat-reload-chat]', e) }
                }
            }))
        }
        return {
            initial: lastChatPointers,
            unsubscribe: () => {
                chatReloadHandlers.delete(handler)
                if (chatReloadHandlers.size === 0 && unsubChatReload) {
                    unsubChatReload()
                    unsubChatReload = null
                    lastChatPointers = {}
                }
            }
        }
    }
</script>

<script lang="ts">
    import ArtButton from '../PostTools/ArtButton.svelte'
    import { artJobs, illustrationAction } from 'src/ts/postTools/artActivity'
    import { branchChat } from "src/ts/chatClone";
    import { recordBranchLink } from "src/ts/chatManage/branchTree";
    import { pushChatUndo } from "src/ts/chatManage/undoStack.svelte";
    import { trackChatForSave } from "src/ts/storage/saveLoop.svelte";
    import { inlineIllustrations } from "src/ts/postTools/illustrations"
    import { ArrowLeft, ArrowLeftRightIcon, ArrowRight, BookmarkIcon, BotIcon, CopyIcon, DownloadIcon, ExternalLinkIcon, PaintbrushIcon, PowerOff, GitBranch, HamburgerIcon, LanguagesIcon, MenuIcon, PencilIcon, RefreshCcwIcon, SparklesIcon, SplitIcon, TrashIcon, UserIcon, Volume2Icon, Scissors, EyeOff } from "@lucide/svelte"
    import { aiLawApplies, changeChatTo, foldChatToMessage, getFileSrc, createChatCopyName } from "src/ts/globalApi.svelte"
    import { ColorSchemeTypeStore } from "src/ts/gui/colorscheme"
    import { innerHeight } from "svelte/reactivity/window"
    import { getModelInfo } from "src/ts/model/modellist"
    import { runLuaInteractionTrigger } from 'src/ts/process/scriptings'
    import { getTriggerOrigin, setTriggerOriginChat } from 'src/ts/process/triggerOrigin'
    import { risuChatParser } from "src/ts/process/scripts"
    import { runTrigger } from 'src/ts/process/triggers'
    import { sayTTS } from "src/ts/process/tts"
    import { DBState, ReloadChatPointer, CurrentTriggerIdStore, popupStore } from 'src/ts/stores.svelte'

    import { capitalize, getUserIcon, getUserName, sleep } from "src/ts/util"
    import { withShownScope } from "src/ts/process/generationPin"
    import { onMount, untrack } from "svelte"
    import { holdHeightWhileRerendering, watchForHold } from "src/ts/gui/bodyHeightHold"
    import { v4 as uuidv4, v4 } from 'uuid'
    import { language } from "../../lang"
    import { alertClear, alertConfirm, alertConfirmMulti, alertInput, alertRequestData, alertWait, notifyInfo, notifySuccess, type AlertAction } from "../../ts/alert"
    import { ParseMarkdown, inlayIdForUrl, type CbsConditions, type simpleCharacterArgument } from "../../ts/parser/parser.svelte"
    import { copyImageBlobToClipboard, downloadImageBlob, fetchImgElementBlob, inlayIdFromImg, removeImageFromMessageData } from "src/ts/postTools/chatImageMenu"
    import { getLLMCache, setLLMCache } from "../../ts/translator/translator"
    import { getShownCharacter, type MessageGenerationInfo, type StreamingDisplayOptimizationMode } from "../../ts/storage/database.svelte"
    import { cloneVars, getTurnSnapshots, replaceTurnSnapshots, snapshotsForMessages } from "src/ts/chatTools/rpgStateSnapshots"
    import { selectedCharID } from "../../ts/stores.svelte"
    import { HideIconStore, ReloadGUIPointer, selIdState } from "../../ts/stores.svelte"
    import AutoresizeArea from "../UI/GUI/TextAreaResizable.svelte"
    import ChatBody from './ChatBody.svelte'
    import PopupButton from "../UI/PopupButton.svelte";
    import ParagraphTools from '../Story/ParagraphTools.svelte'
    import NovelButton from '../Story/NovelButton.svelte'
    import { prefs as storyPreferences } from 'src/ts/story/preferences'
    import { stageCopy } from 'src/ts/story/stageNotation'
    import { withoutSceneMarkers } from 'src/ts/story/sceneMarkers'
    import { enterStory } from 'src/ts/story/navigation'
    import { blockOf, pickBlock } from 'src/ts/story/paragraphDom'
    import { BookOpenIcon, TextCursorInputIcon, ScanTextIcon } from '@lucide/svelte'
    import PartialEditController from './PartialEditController.svelte';
    import { uiMode } from "src/lib/NewUI/uiMode.svelte";
    import { bottomButtonsWanted, themeHasTopButtonRow } from "./messageButtons";
    import { contextMenu } from "src/lib/UI/ContextMenu/contextMenuAction";
    import { messageMenuEntries } from "src/ts/contextMenus/entries";
    import { tidyEntries, type MenuEntry } from "src/lib/UI/ContextMenu/menuModel";

    let translating = $state(false)
    let editMode = $state(false)
    let statusMessage:string = $state('')
    let retranslate = $state(false)
    let editTranslationMode = $state(false)
    let loadingTranslationEdit = $state(false)
    import { editingTurns, screenRest } from 'src/ts/sync/screenRest.svelte'
    $effect(() => {
        if (!editMode && !editTranslationMode && !loadingTranslationEdit) return
        editingTurns.update(n => n + 1)
        return () => editingTurns.update(n => n - 1)
    })
    let editTranslationText = $state('')
    let editTranslationKey: string | null = null
    let chatBodyRevision = $state(0)
    let bodyRoot:HTMLElement|null = $state(null)
    interface Props {
        message?: string;
        chatId?: string;
        name?: string;
        largePortrait?: boolean;
        isLastMemory: boolean;
        img?: string|Promise<string>;
        idx?: number;
        messageGenerationInfo?: MessageGenerationInfo|null;
        rerollIcon?: boolean|'dynamic'|'force';
        role?: string;
        totalLength?: number;
        onReroll?: () => void;
        onNextSwipe?: () => void;
        unReroll?: () => void;
        onDeleteSwipe?: () => void;
        character?: simpleCharacterArgument|string|null;
        firstMessage?: boolean;
        altGreeting?: boolean;
        currentPage?: number;
        totalPages?: number;
        isComment?: boolean;
        isStreaming?: boolean;
        disabled?: boolean | 'allBefore';
        isOptimizedStreamingMessage?: boolean;
        streamingOptimizationMode?: StreamingDisplayOptimizationMode;
        rawStreamingText?: string;
    }

    let {
        message = $bindable(''),
        chatId = '',
        name = '',
        largePortrait = false,
        isLastMemory,
        img = '',
        idx = -1,
        rerollIcon = false,
        messageGenerationInfo = null,
        role = null,
        totalLength = 0,
        onReroll = () => {},
        onNextSwipe = () => {},
        unReroll = () => {},
        onDeleteSwipe = () => {},
        character = null,
        firstMessage = false,
        altGreeting = false,
        currentPage = 1,
        totalPages = 1,
        isComment = false,
        isStreaming = false,
        disabled = false,
        isOptimizedStreamingMessage = false,
        streamingOptimizationMode = 'off',
        rawStreamingText = message,
    }: Props = $props();

    let guiDisplayRevision = $state(0)
    let translated = $state(false)
    let partialEditEnabled = $state(true)
    let paragraphTools = $state<ReturnType<typeof ParagraphTools>>()
    const selectedChar = $derived(DBState.db.characters?.[selIdState.selId])
    const selectedChat = $derived(selectedChar?.chats?.[selectedChar.chatPage])
    const currentMsg = $derived(idx >= 0 ? selectedChat?.message?.[idx] : undefined)
    const turnTime = $derived.by(() => {
        if (!currentMsg?.time) return undefined
        const date = new Date(currentMsg.time)
        return Number.isFinite(date.getTime()) ? date.toTimeString().slice(0, 5) : undefined
    })
    const inlineArt = $derived.by(() => {
        if (idx < 0 || DBState.db.hideAllImages || isStreaming || isOptimizedStreamingMessage) return
        const room = selectedChat
        if (!room?.postArt) return
        return inlineIllustrations(room, room.message[idx])
    })
    const canDraw = $derived(idx >= 0 && !DBState.db.hideAllImages && !isStreaming && !isOptimizedStreamingMessage &&
        !currentMsg?.disabled && !currentMsg?.isComment && !!currentMsg?.data?.trim() &&
        (currentMsg.role === 'user' || currentMsg.role === 'char'))
    async function stageIllustration(block?:HTMLElement) {
        if(!canDraw || !currentMsg?.chatId)return
        const owner=selectedChar,room=selectedChat,row=currentMsg,turn=idx,old=row.data
        const [{openPostPanel},{locateArtParagraph},{blocks},{isShown}]=await Promise.all([
            import('src/ts/postTools/panel'),import('src/ts/postTools/artBoard'),
            import('src/ts/story/paragraphDom'),import('src/ts/postTools/model')
        ])
        if(!canDraw||!isShown(owner,room)||room.message[turn]!==row||row.data!==old)return
        const rendered=block&&bodyRoot&&!translated&&!translating?blocks(bodyRoot):[]
        const paragraph=block&&rendered.length?locateArtParagraph(old,rendered.map(el=>el.textContent||''),rendered.indexOf(block)):undefined
        openPostPanel('illustration',turn,undefined,{compose:true,paragraph})
    }
    async function drawIllustration() {
        if (!canDraw) return
        const room = selectedChat
        const person = selectedChar
        const turn = idx
        const row = currentMsg
        const data = row.data
        const api = await import('src/ts/postTools/illustrationRun')
        if (room.message[turn] !== row || row.data !== data) return
        await api.requestIllustration(person, room, turn, row.chatId && room.postArt?.pending?.source?.id === row.chatId ? 'resume' : 'manual')
    }
    const resolvedChatId = $derived(chatId || currentMsg?.chatId || '')
    const isPlayground = $derived(selectedChar?.chaId === '§playground')
    let translationViewControlsDisabled = $derived(editMode || editTranslationMode || loadingTranslationEdit)
    let originalEditControlDisabled = $derived(editTranslationMode || loadingTranslationEdit)
    let translationEditControlDisabled = $derived(editMode || loadingTranslationEdit)

    export function updateStreamingDisplay(state: {
        isOptimizedStreamingMessage: boolean
        streamingOptimizationMode: StreamingDisplayOptimizationMode
        rawStreamingText: string
        isStreaming?: boolean
        message?: string
        messageGenerationInfo?: MessageGenerationInfo | null
    }){
        isOptimizedStreamingMessage = state.isOptimizedStreamingMessage
        streamingOptimizationMode = state.streamingOptimizationMode
        rawStreamingText = state.rawStreamingText
        if (state.isStreaming !== undefined) {
            isStreaming = state.isStreaming
        }
        if (state.message !== undefined && !editMode) {
            message = state.message
        }
        if ('messageGenerationInfo' in state) {
            messageGenerationInfo = state.messageGenerationInfo ?? null
        }
    }

    // The reroll/swipe controls follow whichever message is currently the last
    // real char message; updating them in place avoids remounting the message
    // (and collapsing its height) whenever a newer message takes over.
    // Playground role switch. The message may be gone by the time of the
    // click (deleted, chat switched): then nothing happens.
    function togglePlaygroundRole() {
        const char = DBState.db.characters[selIdState.selId]
        const message = char?.chats?.[char.chatPage]?.message?.[idx]
        if (!message) return
        message.role = message.role === 'char' ? 'user' : 'char'
    }

    export function updateRerollTarget(state: {
        rerollIcon: boolean|'dynamic'|'force'
        onNextSwipe: () => void
        onDeleteSwipe: () => void
        currentPage: number
        totalPages: number
    }){
        rerollIcon = state.rerollIcon
        onNextSwipe = state.onNextSwipe
        onDeleteSwipe = state.onDeleteSwipe
        currentPage = state.currentPage
        totalPages = state.totalPages
    }

    // Bottom copy of the button row (0.7.5, messageButtons.ts): New UI on a
    // computer, themes whose row is on top, messages taller than ~3/4 of the
    // window. The height comes from one ResizeObserver on this message's box
    // (the text span is inline and reports no size); it reports after layout
    // and never forces one, and is only attached where the row could show.
    // Adding the row only makes the box taller, so it cannot flip back.
    let sharedRoot: HTMLElement | null = $state(null)
    let bodyHeight = $state(0)
    const bottomRowPossible = $derived(uiMode.current === 'new' && themeHasTopButtonRow(DBState.db.theme) && !isComment)
    $effect(() => {
        const el = sharedRoot
        if (!bottomRowPossible || !el) return
        let frame = 0
        const stop = observeBottomRowHeight(el, (h) => {
            // Next frame: showing the row from inside the callback changes this
            // box again and raises "ResizeObserver loop" (an error event the app
            // turns into an error dialog).
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => { bodyHeight = h })
        })
        return () => { cancelAnimationFrame(frame); stop() }
    })

    async function rm(){
        const messages = DBState.db.characters[selIdState.selId].chats[DBState.db.characters[selIdState.selId].chatPage].message
        const cascadeCount = messages.length - idx

        const actions: AlertAction[] = [
            { label: language.removeMessageOnly, variant: 'destructive' },
        ]
        if(cascadeCount > 1){
            actions.push({
                label: language.removeMessageAndAfter.replace('{}', cascadeCount.toString()),
                variant: 'destructive',
            })
        }
        const sel = await alertConfirmMulti(language.removeChat, actions)
        if(sel < 0) return
        const chara = DBState.db.characters[selIdState.selId]
        const chat = chara.chats[chara.chatPage]
        let msg = chat.message
        const label = sel === 1
            ? language.messagesRemoved.replace('{}', cascadeCount.toString())
            : language.messageRemoved
        pushChatUndo(chara.chaId, chat.id, msg, label)
        if(sel === 1){
            msg = msg.slice(0, idx)
        }
        else{
            msg.splice(idx, 1)
        }
        chat.message = msg
        const history = snapshotsForMessages(chat.id, msg)
        replaceTurnSnapshots(chat.id, history)
        const snap = history.at(-1)
        if (snap && (sel === 1 || cascadeCount === 1)) chat.scriptstate = cloneVars(snap.vars)
    }

    async function copyMessage(){
        await sleep(1)
        const copyText = renderRawStreaming
            ? withShownScope(() => risuChatParser(rawStreamingText, {chara: name, chatID: idx, rmVar: true, visualize: true, cbsConditions: getCbsCondition()}))
            : msgDisplay
        if(window.navigator.clipboard.write){
            try {
                alertWait(language.loading)
                // Theme variables live in the risu-colorscheme stylesheet (and may be
                // overridden by custom CSS), not in <html style>, so read the computed value.
                const root = { style: getComputedStyle(document.documentElement) };

                const parser = new DOMParser()
                const doc = parser.parseFromString(
                    await ParseMarkdown(copyText, getShownCharacter(), 'normal', idx, getCbsCondition())
                , 'text/html')
                
                doc.querySelectorAll('mark').forEach((el) => {
                    const d = el.getAttribute('risu-mark')
                    if(d === 'quote1' || d === 'quote2'){
                        const newEle = document.createElement('div')
                        newEle.textContent = el.textContent
                        newEle.setAttribute('style', `background: transparent; color: ${
                            root.style.getPropertyValue('--FontColorQuote' + d.slice(-1))
                        };`)
                        el.replaceWith(newEle)
                        return
                    }
                })
                doc.querySelectorAll('p').forEach((el) => {
                    el.setAttribute('style', `color: ${root.style.getPropertyValue('--FontColorStandard')};`)
                })
                doc.querySelectorAll('em').forEach((el) => {
                    el.setAttribute('style', `font-style: italic; color: ${root.style.getPropertyValue('--FontColorItalic')};`)
                })
                doc.querySelectorAll('strong').forEach((el) => {
                    el.setAttribute('style', `font-weight: bold; color: ${root.style.getPropertyValue('--FontColorBold')};`)
                })
                doc.querySelectorAll('em strong').forEach((el) => {
                    el.setAttribute('style', `font-weight: bold; font-style: italic; color: ${root.style.getPropertyValue('--FontColorItalicBold')};`)
                })
                doc.querySelectorAll('strong em').forEach((el) => {
                    el.setAttribute('style', `font-weight: bold; font-style: italic; color: ${root.style.getPropertyValue('--FontColorItalicBold')};`)
                })
                
                const imgs = doc.querySelectorAll('img')
                for(const img of imgs){
                    img.setAttribute('alt', 'from PocketRisu')
                    const url = img.getAttribute('src')
                    
                    img.setAttribute('style', `
                        max-width: 100%;
                        margin: 10px 0;
                        border-radius: 8px;
                        box-shadow: rgba(0,0,0,0.1) 0px 2px 8px;
                        display: block;
                        margin-left: auto;
                        margin-right: auto;
                    `)
                    
                    if(url && (url.startsWith('http://asset.localhost') || url.startsWith('https://asset.localhost') || url.startsWith('https://sv.risuai') || url.startsWith('data:') || url.startsWith('http') || url.startsWith('/'))){
                        try {
                            let fetchUrl = url
                            if(url.startsWith('/')) {
                                fetchUrl = window.location.origin + url
                            }
                            
                            const data = await fetch(fetchUrl)
                            if (data.ok) {
                                const canvas = document.createElement('canvas')
                                const ctx = canvas.getContext('2d')
                                const imgElement = new Image()
                                imgElement.crossOrigin = 'anonymous'
                                imgElement.src = await data.blob().then((b) => new Promise((resolve, reject) => {
                                    const reader = new FileReader()
                                    reader.onload = () => resolve(reader.result as string)
                                    reader.onerror = reject
                                    reader.readAsDataURL(b)
                                }))
                                await new Promise((resolve) => {
                                    imgElement.onload = resolve
                                })
                                canvas.width = imgElement.width
                                canvas.height = imgElement.height
                                ctx.drawImage(imgElement, 0, 0)
                                const dataURL = canvas.toDataURL('image/jpeg', 0.6)
                                img.setAttribute('src', dataURL)
                            }
                        } catch (error) {
                            console.error('Image error:', error)
                        }
                    }
                }

                let iconDataUrl = ''
                let hasValidImage = false
                
                try {
                    const iconImage = (await getFileSrc(DBState.db.characters[selIdState.selId].image ?? '')) ?? ''
                    
                    if(iconImage && (iconImage.startsWith('http://asset.localhost') || iconImage.startsWith('https://asset.localhost') || iconImage.startsWith('https://sv.risuai') || iconImage.startsWith('data:') || iconImage.startsWith('http') || iconImage.startsWith('/'))){
                        if(iconImage.startsWith('data:')){
                            iconDataUrl = iconImage
                            hasValidImage = true
                        } else {
                            const data = await fetch(iconImage)
                            if (data.ok) {
                                const canvas = document.createElement('canvas')
                                const ctx = canvas.getContext('2d')
                                const img = new Image()
                                img.crossOrigin = 'anonymous'
                                img.src = await data.blob().then((b) => new Promise((resolve, reject) => {
                                    const reader = new FileReader()
                                    reader.onload = () => resolve(reader.result as string)
                                    reader.onerror = reject
                                    reader.readAsDataURL(b)
                                }))
                                await new Promise((resolve, reject) => {
                                    img.onload = () => {
                                        canvas.width = img.width
                                        canvas.height = img.height
                                        ctx.drawImage(img, 0, 0)
                                        iconDataUrl = canvas.toDataURL('image/jpeg', 0.9)
                                        hasValidImage = true
                                        resolve(true)
                                    }
                                    img.onerror = () => {
                                        hasValidImage = false
                                        resolve(false)
                                    }
                                })
                            }
                        }
                    }
                } catch (error) {
                    console.error('Icon error:', error)
                    hasValidImage = false
                }

                const isUserMessage = role === 'user'
                const displayName = isUserMessage ? withShownScope(getUserName) : name
                const modelInfo = messageGenerationInfo ? capitalize(getModelInfo(messageGenerationInfo.model).shortName) : (isUserMessage ? 'User' : 'AI')
                
                let finalIconDataUrl = iconDataUrl
                let finalHasValidImage = hasValidImage
                
                if (isUserMessage) {
                    finalHasValidImage = false
                    const userIcon = withShownScope(getUserIcon)
                    if (userIcon) {
                        try {
                            const userIconSrc = await getFileSrc(userIcon)
                            if (userIconSrc && (userIconSrc.startsWith('http://asset.localhost') || userIconSrc.startsWith('https://asset.localhost') || userIconSrc.startsWith('https://sv.risuai') || userIconSrc.startsWith('data:') || userIconSrc.startsWith('http') || userIconSrc.startsWith('/'))) {
                                if (userIconSrc.startsWith('data:')) {
                                    finalIconDataUrl = userIconSrc
                                    finalHasValidImage = true
                                } else {
                                    const data = await fetch(userIconSrc)
                                    if (data.ok) {
                                        const canvas = document.createElement('canvas')
                                        const ctx = canvas.getContext('2d')
                                        const img = new Image()
                                        img.crossOrigin = 'anonymous'
                                        img.src = await data.blob().then((b) => new Promise((resolve, reject) => {
                                            const reader = new FileReader()
                                            reader.onload = () => resolve(reader.result as string)
                                            reader.onerror = reject
                                            reader.readAsDataURL(b)
                                        }))
                                        await new Promise((resolve, reject) => {
                                            img.onload = () => {
                                                canvas.width = img.width
                                                canvas.height = img.height
                                                ctx.drawImage(img, 0, 0)
                                                finalIconDataUrl = canvas.toDataURL('image/jpeg', 0.9)
                                                finalHasValidImage = true
                                                resolve(true)
                                            }
                                            img.onerror = () => {
                                                finalHasValidImage = false
                                                resolve(false)
                                            }
                                        })
                                    }
                                }
                            }
                        } catch (error) {
                            console.error('User icon error:', error)
                            finalHasValidImage = false
                        }
                    }
                }
                
                const html = `<div style="font-family: 'Segoe UI', Roboto, Arial, sans-serif; color: ${root.style.getPropertyValue('--risu-theme-textcolor')}; line-height: 1.6; max-width: 600px; margin: 1rem auto; background: ${root.style.getPropertyValue('--risu-theme-bgcolor')}; border-radius: 12px; box-shadow: 0px 4px 12px rgba(0,0,0,0.15); overflow: hidden;">
<div style="padding: 20px;">
<div style="display: flex; flex-direction: column; align-items: center; margin-bottom: 1rem; text-align: center;">
    ${finalHasValidImage ? `<img style="width: 80px; height: 80px; border-radius: 50%; border: 3px solid ${root.style.getPropertyValue('--risu-theme-darkborderc')}; margin-bottom: 0.75rem; object-fit: cover;" src="${finalIconDataUrl}" alt="profile">` : ''}
    <h3 style="color: ${root.style.getPropertyValue('--risu-theme-textcolor')}; font-weight: 600; font-size: 1.5rem; margin: 0 0 0.5rem 0;">${displayName}</h3>
    ${!isUserMessage ? `<span style="display: inline-block; border-radius: 16px; font-size: 0.8rem; padding: 0.25rem 0.75rem; background: ${root.style.getPropertyValue('--risu-theme-darkbg')}; color: ${root.style.getPropertyValue('--risu-theme-textcolor')}; border: 1px solid ${root.style.getPropertyValue('--risu-theme-darkborderc')};">${modelInfo}</span>` : ''}
</div>
<div style="border-top: 1px solid ${root.style.getPropertyValue('--risu-theme-darkborderc')}; padding-top: 1rem;">
    ${doc.body.innerHTML}
</div>
<div style="text-align: center; margin-top: 1rem; padding-top: 0.75rem; border-top: 1px solid ${root.style.getPropertyValue('--risu-theme-darkborderc')};">
    <span style="font-size: 0.75rem; color: ${root.style.getPropertyValue('--risu-theme-textcolor2')}; opacity: 0.7;">From PocketRisu</span>
</div>
</div>
</div>`

                await window.navigator.clipboard.write([
                    new ClipboardItem({
                        'text/plain': new Blob([copyText], {type: 'text/plain'}),
                        'text/html': new Blob([html], {type: 'text/html'})
                    })
                ])
                notifyInfo(language.copied)
                return
            }
            catch (e) {
                alertClear()
                window.navigator.clipboard.writeText(copyText).then(() => {
                    setStatusMessage(language.copied)
                })
            }
        }
        window.navigator.clipboard.writeText(copyText).then(() => {
            setStatusMessage(language.copied)
        })
    }

    async function speakMessage(){
            await sleep(1)
            return sayTTS(getShownCharacter(), isOptimizedStreamingMessage ? rawStreamingText : message)
    }

    async function branchMessage(){
        await sleep(1)
        const currentChat = DBState.db.characters[selIdState.selId].chats[DBState.db.characters[selIdState.selId].chatPage]

        if(DBState.db.createFolderOnBranch && !currentChat.folderId){
            const folderId = v4()
            DBState.db.characters[selIdState.selId].chatFolders ??= []
            DBState.db.characters[selIdState.selId].chatFolders.unshift({
                id: folderId,
                name: `Branches of ${currentChat.name}`,
                folded: false,
            })
            currentChat.folderId = folderId
        }
        
        const currentMessage = currentChat.message[idx]
        if (!currentMessage) return
        const newChat = branchChat($state.snapshot(currentChat), idx)
        newChat.name = createChatCopyName(newChat.name, 'Branch')
        newChat.message.push({
            role: 'char',
            data: '{{specialcomment::branchedfrom::' + currentChat.id + '::' + currentChat.name + '::' + currentMessage.chatId + '::}}',
            isComment: true,
            disabled: true,
            chatId: v4(),
        })

        const targetChar = DBState.db.characters[selIdState.selId]
        recordBranchLink(targetChar, newChat.id, {
            parentId: currentChat.id,
            fromMsgId: currentMessage?.chatId,
            fromIndex: idx,
            createdAt: Date.now(),
        })
        targetChar.chats.unshift(newChat)
        changeChatTo(0)
    
    }

    async function toggleMessageDisabled(){
        await sleep(1)
        const currentMessage = DBState.db.characters[selIdState.selId].chats[DBState.db.characters[selIdState.selId].chatPage].message[idx]
        DBState.db.characters[selIdState.selId].chats[DBState.db.characters[selIdState.selId].chatPage].message[idx].disabled = !currentMessage.disabled
    
    }

    async function toggleCutAbove(){
        await sleep(1)
        const currentMessage = DBState.db.characters[selIdState.selId].chats[DBState.db.characters[selIdState.selId].chatPage].message[idx]
        DBState.db.characters[selIdState.selId].chats[DBState.db.characters[selIdState.selId].chatPage].message[idx].disabled = currentMessage.disabled === 'allBefore' ? false : 'allBefore'
    
    }

    // Right-click / menu key on the message: its own buttons as one menu
    // (the same functions; nothing the buttons cannot do). Selected text,
    // links, pictures and the edit box keep the browser menu. Long press
    // (touch): on the body's text it stays text selection (touchText); on
    // the name, avatar, buttons and blank space it opens this menu.
    function messageMenu(_el?:HTMLElement,event?:MouseEvent|KeyboardEvent) {
        const target=event?.target
        const picked=!translated && bodyRoot && target instanceof Element ? blockOf(bodyRoot,target):undefined
        const openAt=(mode:'menu'|'repair')=>{
            const line=picked?pickBlock(bodyRoot,picked,currentMsg.data)+1:0
            enterStory(selectedChat,mode,idx,line||undefined)
        }
        const char = DBState.db.characters[selIdState.selId]
        const isSwipeTarget = role !== 'user' && (!!rerollIcon || altGreeting)
        return messageMenuEntries({
            stored: idx > -1 && !!char,
            blank: blankMessage,
            comment: isComment,
            streaming: isOptimizedStreamingMessage,
            canTranslate: DBState.db.translator !== '' && !translationViewControlsDisabled,
            translated,
            editing: editMode,
            editDisabled: originalEditControlDisabled,
            canReroll: isSwipeTarget && !altGreeting,
            canSwipe: isSwipeTarget && (altGreeting || totalPages > 1),
            hasSwipes: totalPages > 1,
            canTts: !!char?.ttsMode && char.ttsMode !== 'none',
            bookmarks: !!DBState.db.enableBookmark,
            bookmarked: isBookmarked,
            disabled,
        }, {
            storyActions:storyEnabled ? {
                ko:DBState.db.language==='ko',direct:!!picked,open:()=>openAt('menu'),
                edit:canEditParagraph ? ()=>paragraphTools?.open(picked,(event as MouseEvent)?.clientX,(event as MouseEvent)?.clientY):undefined,
                review:currentMsg?.role==='char'?()=>openAt('repair'):undefined,
            } : undefined,
            copy: () => { void copyMessage() },
            edit: toggleOriginalEdit,
            translate: toggleTranslation,
            reroll: async () => { if (!DBState.db.confirmReroll || await alertConfirm(language.rerollConfirm)) onReroll() },
            prevSwipe: () => unReroll(),
            nextSwipe: () => { if (altGreeting) onReroll(); else onNextSwipe() },
            deleteSwipe: async () => { if (await alertConfirm(language.deleteRerollMessageConfirm)) onDeleteSwipe() },
            tts: () => { void speakMessage() },
            bookmark: () => { void toggleBookmark() },
            branch: () => { void branchMessage() },
            illustration: canDraw && !editMode && !editTranslationMode ? {
                ...illustrationAction(selectedChat, idx, currentMsg.chatId, DBState.db.sdProvider, DBState.db.language === 'ko'),
                run: drawIllustration,
                compose:currentMsg.chatId?()=>stageIllustration(picked):undefined,
                composeLabel:DBState.db.language==='ko'?(picked?'이 문단에 삽화 그리기':'문단 골라 삽화 그리기'):(picked?'Illustrate this paragraph':'Choose a paragraph to illustrate'),
            } : undefined,
            toggleDisabled: () => { void toggleMessageDisabled() },
            toggleCutAbove: () => { void toggleCutAbove() },
            remove: () => { void rm() },
        })
    }

    function chatImageMenu(imgEl: HTMLElement): MenuEntry[] {
        if (!(imgEl instanceof HTMLImageElement)) return []
        const imageNode = imgEl
        if (imageNode.closest('[data-risu-art]')) return []
        const rect = imageNode.getBoundingClientRect()
        if (rect.width > 0 && rect.width < 28 && rect.height > 0 && rect.height < 28) return []
        const ko = DBState.db.language === 'ko'
        const src = imageNode.currentSrc || imageNode.getAttribute('src') || ''
        if (!src) return []
        const inlayId = inlayIdFromImg(imageNode, inlayIdForUrl)
        const alt = imageNode.getAttribute('alt') || undefined
        const canEditMsg =
            idx >= 0 &&
            !!currentMsg &&
            !isStreaming &&
            !isOptimizedStreamingMessage &&
            !editMode &&
            !editTranslationMode
        const removalPreview = canEditMsg
            ? removeImageFromMessageData(currentMsg.data, { inlayId, src, alt })
            : null
        const baseName = (alt?.trim() || inlayId || 'chat-image').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 48) || 'chat-image'
        const pickedBlock = bodyRoot && !translated && !translating ? blockOf(bodyRoot, imageNode) : undefined

        async function saveImage() {
            try {
                const { blob, ext } = await fetchImgElementBlob(imageNode, inlayIdForUrl)
                await downloadImageBlob(blob, baseName, ext)
                notifySuccess(ko ? '이미지를 저장했어요.' : 'Image saved.')
            } catch {
                notifyInfo(ko ? '이미지를 불러오지 못했어요.' : 'Could not load image.')
            }
        }

        async function copyImage() {
            try {
                const { blob } = await fetchImgElementBlob(imageNode, inlayIdForUrl)
                await copyImageBlobToClipboard(blob)
                notifySuccess(ko ? '이미지를 복사했어요.' : 'Image copied.')
            } catch {
                notifyInfo(ko ? '클립보드 복사를 지원하지 않는 환경이에요.' : 'Clipboard image copy is not supported here.')
            }
        }

        async function deleteImage() {
            if (!canEditMsg || !selectedChar || !selectedChat) return
            const targetChar = selectedChar
            const targetChat = selectedChat
            const targetMsg = currentMsg
            const ok = await alertConfirm(
                ko ? '이 그림을 메시지에서 삭제할까요?' : 'Remove this image from the message?'
            )
            if (!ok) return
            const msg = targetChat.message[idx]
            if (!msg || msg !== targetMsg) return
            const res = removeImageFromMessageData(msg.data, { inlayId, src, alt })
            if (!res.removed) {
                notifyInfo(ko ? '원본 메시지에서 해당 그림을 찾지 못했어요.' : 'Could not locate this image in the message.')
                return
            }
            pushChatUndo(
                targetChar.chaId,
                targetChat.id,
                targetChat.message,
                ko ? '그림 삭제' : 'Image removed'
            )
            replaceTurnSnapshots(
                targetChat.id,
                getTurnSnapshots(targetChat.id).filter((s) => s.turnIndex < idx)
            )
            message = res.next
            msg.data = res.next
            if (msg.swipes && msg.swipeId !== undefined) {
                msg.swipes[msg.swipeId] = res.next
            }
            trackChatForSave(targetChar.chaId, targetChat.id)
            chatBodyRevision += 1
            notifySuccess(ko ? '그림을 삭제했어요.' : 'Image removed.')
        }

        const artLocked = !selectedChat || artJobs.has(selectedChat) || screenRest.resting
        const entries: (MenuEntry | null | false | undefined)[] = [
            {
                id: 'chat-img-open',
                label: ko ? '새 탭에서 크게 보기' : 'Open image in new tab',
                icon: ExternalLinkIcon,
                onSelect: () => {
                    window.open(src, '_blank', 'noopener,noreferrer')
                }
            },
            {
                id: 'chat-img-save',
                label: ko ? '원본 저장' : 'Save image',
                icon: DownloadIcon,
                onSelect: () => { void saveImage() }
            },
            {
                id: 'chat-img-copy',
                label: ko ? '이미지 복사' : 'Copy image',
                icon: CopyIcon,
                onSelect: () => { void copyImage() }
            },
            canDraw ? { type: 'separator' } : null,
            canDraw && currentMsg?.chatId
                ? {
                      id: 'chat-img-stage-art',
                      label: ko ? '이 문단에 삽화 그리기' : 'Illustrate this paragraph',
                      icon: PaintbrushIcon,
                      disabled: artLocked,
                      onSelect: () => { void stageIllustration(pickedBlock) }
                  }
                : null,
            canDraw
                ? {
                      id: 'chat-img-auto-art',
                      label: ko ? '자동 삽화 생성' : 'Auto-illustrate reply',
                      icon: SparklesIcon,
                      disabled: artLocked,
                      onSelect: () => { void drawIllustration() }
                  }
                : null,
            removalPreview?.removed ? { type: 'separator' } : null,
            removalPreview?.removed
                ? {
                      id: 'chat-img-delete',
                      label: ko ? '이 그림 삭제' : 'Delete image',
                      icon: TrashIcon,
                      danger: true,
                      onSelect: () => { void deleteImage() }
                  }
                : null
        ]
        return tidyEntries(entries)
    }

    async function edit(){
        const chara = DBState.db.characters[selIdState.selId]
        const chat = chara.chats[chara.chatPage]
        const msg = chat.message[idx]
        if (msg && msg.data !== message) {
            pushChatUndo(chara.chaId, chat.id, chat.message, DBState.db.language === 'ko' ? '메시지 수정' : 'Message edited')
            replaceTurnSnapshots(chat.id, getTurnSnapshots(chat.id).filter(s => s.turnIndex < idx))
        }
        msg.data = message
        if (msg.swipes && msg.swipeId !== undefined) {
            msg.swipes[msg.swipeId] = message
        }
    }

    function startOriginalEdit() {
        if (originalEditControlDisabled) return
        editMode = true
    }

    function toggleOriginalEdit() {
        if (originalEditControlDisabled) return

        if (editMode) {
            editMode = false
            edit()
        } else {
            startOriginalEdit()
        }
    }

    function toggleTranslation() {
        if (translationViewControlsDisabled) return
        translated = !translated
    }

    function requestRetranslation() {
        if (translationViewControlsDisabled) return
        retranslate = true
    }

    async function handlePartialEditSave(e: CustomEvent<{ newData: string; target: 'original' | 'translation'; translationKey?: string }>) {
        if (idx < 0) return

        if (e.detail.target === 'translation') {
            if (!e.detail.translationKey) return

            await updateTranslationCache(e.detail.translationKey, e.detail.newData)
            return
        }

        const chara = DBState.db.characters[selIdState.selId]
        const chat = chara.chats[chara.chatPage]
        const msg = chat.message[idx]
        if (msg && msg.data !== e.detail.newData) {
            pushChatUndo(chara.chaId, chat.id, chat.message, DBState.db.language === 'ko' ? '메시지 부분 수정' : 'Message edited')
            replaceTurnSnapshots(chat.id, getTurnSnapshots(chat.id).filter(s => s.turnIndex < idx))
        }
        message = e.detail.newData
        msg.data = e.detail.newData
        if (msg.swipes && msg.swipeId !== undefined) {
            msg.swipes[msg.swipeId] = e.detail.newData
        }
    }

    async function updateTranslationCache(key: string, data: string) {
        await setLLMCache(key, data)
        editTranslationText = data
        chatBodyRevision += 1
    }

    async function getTranslationPartialEditContext() {
        if (!translated || DBState.db.translatorType !== 'llm') {
            return null
        }

        const key = await getTranslationCacheKey()
        if (!key) {
            return null
        }
        const data = await getLLMCache(key)
        if (data === null) {
            return null
        }

        return { key, data }
    }

    function getCbsCondition(){
        try{
            const cbsConditions:CbsConditions = {
                firstmsg: firstMessage ?? false,
                chatRole: role ?? currentMsg?.role ?? null,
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

    async function getTranslationCacheKey(): Promise<string> {
        if(DBState.db.translateBeforeHTMLFormatting){
            return msgDisplay
        }
        if(!DBState.db.legacyTranslation){
            return await ParseMarkdown(msgDisplay, character, 'pretranslate', idx, getCbsCondition())
        }
        return await ParseMarkdown(msgDisplay, character, 'notrim', idx, getCbsCondition())
    }

    async function loadTranslationForEdit() {
        if (translationViewControlsDisabled) return

        loadingTranslationEdit = true
        try {
            const key = await getTranslationCacheKey()
            const cached = await getLLMCache(key)
            editTranslationKey = key
            editTranslationText = cached ?? ''
            editTranslationMode = true
        } catch (error) {
            editTranslationKey = null
            throw error
        } finally {
            loadingTranslationEdit = false
        }
    }

    async function saveTranslationEdit() {
        if (editTranslationKey === null) return

        await updateTranslationCache(editTranslationKey, editTranslationText)
        editTranslationKey = null
        editTranslationMode = false
    }

    const setStatusMessage = (message:string, timeout:number = 0)=>{
        statusMessage = message
        if(timeout === 0) return
        setTimeout(() => {
            statusMessage = ''
        }, timeout)
    }


    let blankMessage = $derived((message === '{{none}}' || message === '{{blank}}' || message === '') && idx === -1 && !altGreeting || isComment)
    const storyEnabled = $derived(idx>=0 && !!currentMsg?.chatId && !isComment && !editMode && !editTranslationMode &&
        !isStreaming && !isOptimizedStreamingMessage && !blankMessage && !currentMsg.disabled)
    const showVisualNovel = $derived(storyEnabled && !!selectedChar?.chaId && currentMsg?.role==='char' && !isPlayground)
    const canEditParagraph = $derived(storyEnabled && currentMsg?.role==='char' && !translated && !translating && !loadingTranslationEdit)
    const showBottomButtons = $derived(bottomRowPossible && bottomButtonsWanted({
        newUi: true, desktop: notPhone720.current, allowMobile: true, theme: DBState.db.theme,
        blank: blankMessage, comment: isComment,
        bodyHeight, viewportHeight: innerHeight.current ?? 0,
        textLength: (message ?? '').length,
    }))
    const longNovel = $derived((message??'').length>=450 || showBottomButtons)
    let displayMessage = $derived(isOptimizedStreamingMessage ? rawStreamingText : message)
    let renderRawStreaming = $derived(isOptimizedStreamingMessage && streamingOptimizationMode === 'strong')

    let msgDisplay = $derived.by(() => {
        void guiDisplayRevision
        if (renderRawStreaming && !translated && !retranslate) {
            return ''
        }
        // The message is drawn on screen: its chat variables and chat macros
        // are the open chat's, also while a reply generates in another chat.
        return withShownScope(() => risuChatParser(displayMessage, {chara: name, chatID: idx, rmVar: true, visualize: true, cbsConditions: getCbsCondition()}))
    })

    const stageMessage = $derived.by(() => {
        let text = msgDisplay
        if ($storyPreferences.chatPixels.enabled && !DBState.db.hideAllImages && !isPlayground && !isComment &&
            !disabled && (role === 'char' || role === 'user') && text?.includes('<')) {
            text = withoutSceneMarkers(text)
        }
        return showVisualNovel && !$storyPreferences.vnShowAssets ? stageCopy(text,'display',false) : text
    })

    let bodyKey = $derived(`${$ReloadGUIPointer + ($ReloadChatPointer[idx] ?? 0)}`)

    // Rebuilding the body ({#key bodyKey}) renders it again asynchronously
    // and leaves the message nearly empty meanwhile; on a ReloadGUIPointer
    // every loaded message does that at once and the reader is thrown
    // elsewhere in the chat. Hold the message's height until the new body
    // caught up (src/ts/gui/bodyHeightHold.ts). From the store subscription:
    // it runs synchronously on set(), while the old body is still laid out
    // (the component's own update comes later, in the effect flush).
    function holdBodyForReload() {
        if (bodyRoot?.isConnected) holdHeightWhileRerendering(bodyRoot)
    }
    $effect(() => {
        const el = bodyRoot
        if (el) return watchForHold(el)
    })

    onMount(()=>{
        const unsubGui = subscribeGuiReload(() => {
            holdBodyForReload()
            guiDisplayRevision += 1
        })
        let chatPointer = 0
        const chatSub = subscribeChatReload((pointers) => {
            const v = pointers[untrack(() => idx)] ?? 0
            if (v !== chatPointer) holdBodyForReload()
            chatPointer = v
        })
        chatPointer = chatSub.initial[untrack(() => idx)] ?? 0
        return () => {
            unsubGui()
            chatSub.unsubscribe()
        }
    })

    function RenderGUIHtml(html:string){
        try {
            const parser = new DOMParser()
            const doc = parser.parseFromString(withShownScope(() => risuChatParser(html ?? '', {cbsConditions: getCbsCondition()})), 'text/html')
            return doc.body   
        } catch (error) {
            const placeholder = document.createElement('div')
            return placeholder
        }
    }

    async function handleButtonTriggerWithin(event: UIEvent) {
        const currentChar = getShownCharacter()
        if(!currentChar){
            return
        }

        const target = event.target as HTMLElement
        const origin = target.closest('[risu-trigger], [risu-btn]')
        if (!origin) {
            return
        }

        const triggerName = origin.getAttribute('risu-trigger')
        const triggerId = origin.getAttribute('risu-id')
        const btnEvent = origin.getAttribute('risu-btn')
        const triggerOrigin = getTriggerOrigin(currentChar)

        const triggerResult =
            triggerName ?
                await runTrigger(currentChar, 'manual', {
                    chat: triggerOrigin.chat,
                    manualName: triggerName,
                    triggerId: triggerId || undefined,
                }) :
            btnEvent ?
                await runLuaInteractionTrigger('button', currentChar, btnEvent, undefined, triggerOrigin.chat) :
            null

        if(triggerResult && setTriggerOriginChat(triggerOrigin, triggerResult.chat)) {
            ReloadChatPointer.update((v) => {
                v[idx] = (v[idx] ?? 0) + 1
                return v
            })
        }
        
        if(triggerName && triggerId) {
            setTimeout(() => {
                CurrentTriggerIdStore.set(null)
            }, 100) // Small delay to allow display mode to complete
        }
    }

    async function handleFormTriggerWithin(event: SubmitEvent) {
        const target = event.target as HTMLFormElement
        const submitter = event.submitter as HTMLButtonElement | HTMLInputElement | null
        const method = submitter?.hasAttribute('formmethod') ? submitter.formMethod : target.method
        // Regardless of attribute presence, prevent undesirable site exits via form submission.
        // method="dialog" only closes its <dialog> and never leaves the page, so it goes through.
        if (method !== 'dialog') {
            event.preventDefault()
        }

        const currentChar = getShownCharacter()
        if (!currentChar) {
            return
        }

        const formEvent = target.getAttribute('risu-form')

        if (!formEvent) {
            return
        }

        const data: Record<string, FormDataEntryValue | FormDataEntryValue[]> = Object.create(null)
        for (const [key, value] of new FormData(target, event.submitter)) {
            if (Object.hasOwn(data, key)) {
                if (Array.isArray(data[key])) {
                    data[key].push(value)
                } else {
                    data[key] = [data[key], value]
                }
            } else {
                data[key] = value
            }
        }

        const triggerOrigin = getTriggerOrigin(currentChar)
        const triggerResult = await runLuaInteractionTrigger('form', currentChar, formEvent, { data }, triggerOrigin.chat)

        if(triggerResult && setTriggerOriginChat(triggerOrigin, triggerResult.chat)) {
            ReloadChatPointer.update((v) => {
                v[idx] = (v[idx] ?? 0) + 1
                return v
            })
        }
    }

    let isBookmarked = $derived(
        !selectedChat?.bookmarks?.length
            ? false
            : (resolvedChatId ? selectedChat.bookmarks.includes(resolvedChatId) : false)
    );

    async function toggleBookmark() {
        const chat = DBState.db.characters[selIdState.selId].chats[DBState.db.characters[selIdState.selId].chatPage];
        
        if(!chat.message[idx]) return;

        let messageId = chat.message[idx]?.chatId;
        const messageContent = chat.message[idx]?.data;

        if (!messageId) {
            messageId = uuidv4();
            chat.message[idx].chatId = messageId;
        }

        chat.bookmarks ??= [];
        chat.bookmarkNames ??= {};

        const bookmarkIndex = chat.bookmarks.indexOf(messageId);

        if (bookmarkIndex > -1) {
            chat.bookmarks.splice(bookmarkIndex, 1);
            delete chat.bookmarkNames[messageId];
        } else {
            chat.bookmarks.push(messageId);

            const msgSender = chat.message[idx]?.role === 'user' ? withShownScope(getUserName) : name;
            const newName= await alertInput(language.bookmarkAskNameOrDefault, [], chat.bookmarkNames[messageId] || '');

            if (newName && newName.trim() !== '') {
                chat.bookmarkNames[messageId] = newName;
            } else {
                let defaultName;

                const blacklist = ['!', '@', '#', '$', '%', '^', '&', '*', '(', ')', '_', '+', '-', '=', '[', ']', '{', '}', '|', ';', ':', '"', "'", ',', '.', '<', '>', '/', '?'];
                let lines = messageContent.split('\n');
                lines = lines.splice(Math.floor(lines.length * 0.5));
                for (const line of lines) {
                    if (line && !blacklist.some(char => line.startsWith(char))) {
                        defaultName = line.trim().slice(0, 50) + '...';
                        break;
                    }
                }
                if (!defaultName) {
                    defaultName = messageContent.slice(0, 50) + '...';
                }
                chat.bookmarkNames[messageId] = msgSender + '| ' + defaultName;
            }
        }

        chat.bookmarks = [...chat.bookmarks];
    }
</script>


{#snippet genInfo()}
    <div class="flex flex-col items-end">
        {#if messageGenerationInfo?.truncated}
            <div class="text-sm p-1 text-draculared border-darkborderc float-end mr-2 my-1 rounded-md flex justify-center items-center"
                    title={language.truncatedMessage}
            >
                <Scissors size={20} />
                <span class="ml-1">
                    {language.truncated}
                </span>
            </div>
        {/if}
        {#if messageGenerationInfo && (DBState.db.requestInfoInsideChat || aiLawApplies())}
            <button class="text-sm p-1 text-textcolor2 border-darkborderc float-end mr-2 my-1
                    hover:ring-darkbutton hover:ring-3 rounded-md hover:text-textcolor transition-all flex justify-center items-center" 
                    onclick={() => {
                        const currentGenerationInfo = idx >= 0 ? 
                            DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message[idx].generationInfo :
                            messageGenerationInfo

                        alertRequestData({
                            genInfo: currentGenerationInfo,
                            idx: idx,
                        })
                    }}
            >
                <BotIcon size={20} />
                <span class="ml-1 max-w-[288px] truncate">
                    {capitalize(getModelInfo(messageGenerationInfo.model).shortName.replace(/^pluginmodel:::/, ''))}
                </span>
                {#if typeof messageGenerationInfo.costUsd === 'number' && Number.isFinite(messageGenerationInfo.costUsd)}
                    <span class="ml-1.5 text-xs opacity-75 tabular-nums">
                        · {messageGenerationInfo.costUsd < 0.01 ? `$${messageGenerationInfo.costUsd.toFixed(4)}` : `$${messageGenerationInfo.costUsd.toFixed(2)}`}
                    </span>
                {/if}
                {#if (messageGenerationInfo.cachedTokens ?? 0) > 0 && (messageGenerationInfo.inputTokens ?? 0) > 0}
                    <span class="ml-1 text-xs text-emerald-400/90 tabular-nums">
                        · {Math.round(((messageGenerationInfo.cachedTokens ?? 0) / (messageGenerationInfo.inputTokens ?? 1)) * 100)}% {DBState.db.language === 'ko' ? '캐시' : 'cache'}
                    </span>
                {/if}
            </button>
        {/if}
        {#if DBState.db.translatorType === 'llm' && translated}
            <button class={"text-sm p-1 text-textcolor2 border-darkborderc float-end mr-2 my-1 rounded-md transition-all flex justify-center items-center " + (translationViewControlsDisabled ? 'opacity-50 cursor-not-allowed' : 'hover:ring-darkbutton hover:ring-3 hover:text-textcolor')}
                    disabled={translationViewControlsDisabled}
                    onclick={requestRetranslation}
            >
                <RefreshCcwIcon size={20} />
                <span class="ml-1">
                    {language.retranslate}
                </span>
            </button>
            <button class={"text-sm p-1 border-darkborderc float-end mr-2 my-1 rounded-md transition-all flex justify-center items-center " + (editTranslationMode ? 'text-primary hover:ring-darkbutton hover:ring-3 hover:text-textcolor' : translationEditControlDisabled ? 'text-textcolor2 opacity-50 cursor-not-allowed' : 'text-textcolor2 hover:ring-darkbutton hover:ring-3 hover:text-textcolor')}
                    disabled={translationEditControlDisabled}
                    onclick={() => {
                        if(editTranslationMode){
                            saveTranslationEdit()
                        }
                        else{
                            loadTranslationForEdit()
                        }
                    }}
            >
                <PencilIcon size={20} />
                <span class="ml-1">
                    {editTranslationMode ? language.editTranslationSave : language.editTranslation}
                </span>
            </button>
        {/if}
    </div>
{/snippet}

{#snippet textBox()}
    {#if editTranslationMode}
        <AutoresizeArea bind:value={editTranslationText} onConfirm={() => saveTranslationEdit()} handleLongPress={() => {
            saveTranslationEdit()
        }} />
    {/if}
    {#if editMode}
        <AutoresizeArea bind:value={message} onConfirm={() => toggleOriginalEdit()} handleLongPress={() => {
            const saved = idx >= 0
                ? DBState.db.characters[selIdState.selId]?.chats?.[DBState.db.characters[selIdState.selId].chatPage]?.message?.[idx]?.data
                : undefined
            if (typeof saved === 'string') {
                message = saved
            }
            editMode = false
        }} />
    {:else if isComment}
        <div class="w-full flex justify-center text-textcolor2 italic mb-12">

            {#if msgDisplay.startsWith('{{specialcomment')}
                {@const parts = msgDisplay.split('::')}
                {@const type = parts[1]}

                {#if type === 'branchedfrom'}
                    <button class="text-link hover:underline"
                        onclick={() => {
                            console.log(parts)
                            changeChatTo(parts[2] ?? '')
                            foldChatToMessage(parts[4])
                        }}
                    >
                        <GitBranch size={20} class="inline-block mr-1" />
                        {language.branchedText.replace("{}", parts[3] ?? '')}
                    </button>
                {/if}
            {:else}
                {msgDisplay}
            {/if}
        </div>
    {:else if blankMessage}
        <div class="w-full flex justify-center text-textcolor2 italic mb-12">
            {language.noMessage}
        </div>
    {:else}
        {#if showVisualNovel && DBState.db.theme !== ''}
            <NovelButton chat={selectedChat} cha={selectedChar.chaId} at={idx} ko={DBState.db.language==='ko'} long={longNovel} top/>
        {/if}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <span class="text chat-width chattext prose minw-0"
            class:hidden={editTranslationMode}
            class:prose-invert={$ColorSchemeTypeStore === 'dark'}
            bind:this={bodyRoot}
            use:contextMenu={{
                itemSelector: 'img',
                items: chatImageMenu,
                native: ['editable', 'selection'],
                touchText: '.chattext',
                label: DBState.db.language === 'ko' ? '그림 메뉴' : 'Image menu'
            }}
            onclick={(event) => {
            if((event.target as Element)?.closest('[data-rp-editor]'))return
            if(DBState.db.clickToEdit && idx > -1 && !isOptimizedStreamingMessage){
                startOriginalEdit()
            }
        }}
            style:font-size="{0.875 * (DBState.db.zoomsize / 100)}rem"
            style:line-height="{(DBState.db.lineHeight ?? 1.25) * (DBState.db.zoomsize / 100)}rem"
        >
            {#key bodyKey}
                <ChatBody
                    {character}
                    {firstMessage}
                    {idx}
                    msgDisplay={stageMessage}
                    {name}
                    {bodyRoot}
                    renderRevision={chatBodyRevision}
                    {isStreaming}
                    generationId={isStreaming ? messageGenerationInfo?.generationId : undefined}
                    modelShortName={
                        messageGenerationInfo ? getModelInfo(messageGenerationInfo?.model).shortName : ''
                    }
                    role={role ?? null}
                    bind:translated={translated}
                    bind:translating={translating}
                    bind:retranslate={retranslate}
                    {renderRawStreaming}
                    {rawStreamingText} />
            {/key}
        </span>
        {#if !editMode && !editTranslationMode}
            {#if inlineArt?.length}
                {#await import('../PostTools/InlineIllustrations.svelte')}
                    <span data-risu-art="pending"></span>
                {:then art}
                    <art.default items={inlineArt} chat={selectedChat} char={selectedChar} ko={DBState.db.language === 'ko'} turn={idx} text={currentMsg.data}
                        root={translated || translating ? undefined : bodyRoot} />
                {/await}
            {/if}
        {/if}
        {#if (!editMode && !editTranslationMode && canDraw && DBState.db.theme !== '') || showVisualNovel}
            <div class="rp-msg-story-bar">
                {#if !editMode && !editTranslationMode && canDraw && DBState.db.theme !== ''}
                    <ArtButton chat={selectedChat} at={idx} id={currentMsg.chatId} ko={DBState.db.language === 'ko'} draw={drawIllustration} />
                {/if}
                {#if showVisualNovel}
                    <NovelButton chat={selectedChat} cha={selectedChar.chaId} at={idx} ko={DBState.db.language==='ko'} long={longNovel}/>
                {/if}
            </div>
        {/if}
        {#if canEditParagraph && bodyRoot}
            <ParagraphTools bind:this={paragraphTools} root={bodyRoot} chat={selectedChat} cha={selectedChar.chaId} at={idx}
                ko={DBState.db.language==='ko'} follow={DBState.db.enableBlockPartialEdit}
                illustrate={canDraw?stageIllustration:undefined}
                onwrite={value=>{message=value;chatBodyRevision+=1}} />
        {/if}
        {#if idx >= 0 && !editMode && !editTranslationMode && !isOptimizedStreamingMessage && partialEditEnabled && (DBState.db.enableBlockPartialEdit || DBState.db.enableDragPartialEdit)}
            <PartialEditController
                messageData={message}
                chatIndex={idx}
                {bodyRoot}
                blockEditEnabled={!canEditParagraph && DBState.db.enableBlockPartialEdit}
                onDragEdit={value=>paragraphTools?.selected(value)??false}
                dragEditEnabled={DBState.db.enableDragPartialEdit}
                translatedView={translated}
                getTranslationEditContext={getTranslationPartialEditContext}
                on:save={handlePartialEditSave}
            />
        {/if}
    {/if}
{/snippet}

{#snippet iconButtons(options:{applyTextColors?:boolean} = {})}
    <div class="grow flex items-center justify-end" class:text-textcolor2={options?.applyTextColors !== false}>
        {#if isComment}
            <button
                class="flex items-center hover:text-red-400 transition-colors button-icon-remove"
                onclick={async () => {
                    await rm()
                }}
            >
                <TrashIcon size={20} />

            </button>
        {:else}
            <span class="text-xs">{statusMessage}</span>
            <div class="flex items-center ml-2 gap-2 flex-wrap justify-end">
                {#if canDraw && !editMode && !editTranslationMode && DBState.db.theme === ''}
                    <ArtButton chat={selectedChat} at={idx} id={currentMsg.chatId} ko={DBState.db.language === 'ko'} draw={drawIllustration} />
                {/if}
                {@render translationButton()}
                {#if wide640.current}
                    {@render majorIconButtonsBody(false)}
                    {#if selectedChar && idx > -1}
                        <PopupButton>
                            {@render minorIconButtonsBody(true)}
                        </PopupButton>
                    {/if}
                {:else}
                    {#if selectedChar && idx > -1}
                        <PopupButton>
                            {@render majorIconButtonsBody(true)}
                            {@render minorIconButtonsBody(true)}
                        </PopupButton>
                    {:else}
                        {@render majorIconButtonsBody(false)}
                    {/if}
                {/if}
                {#if firstMessage}
                    <button class={"flex items-center shrink-0 transition-colors " + (disabled === true ? 'text-red-500 hover:text-red-400' : 'hover:text-primary')} onclick={async () => {
                        await sleep(1)
                        const chat = DBState.db.characters[selIdState.selId].chats[DBState.db.characters[selIdState.selId].chatPage]
                        if(chat.firstMessageDisabled){
                            chat.firstMessageDisabled = false
                        } else if(await alertConfirm(language.disableFirstMessageConfirm)){
                            chat.firstMessageDisabled = true
                        }
                    }}>
                        <EyeOff size={20}/>
                    </button>
                {/if}
                <div class="flex items-center gap-1">
                    {@render rerolls()}
                </div>
            </div>
        {/if}
    </div>
{/snippet}


{#snippet majorIconButtonsBody(showNames:boolean)}
    {#if !blankMessage}
    <button class="flex items-center hover:text-primary transition-colors button-icon-copy" title={language.copy} aria-label={language.copy} onclick={copyMessage}>
        <CopyIcon size={20}/>
        {#if showNames}
            <span class="ml-1">{language.copy}</span>
        {/if}
    </button>    
{/if}
{#if idx > -1}
    {#if selectedChar?.ttsMode !== 'none' && (selectedChar?.ttsMode)}
        <button class="flex items-center hover:text-primary transition-colors button-icon-tts" title="TTS" aria-label="TTS" onclick={speakMessage}>
            <Volume2Icon size={20}/>
            {#if showNames}
                <span class="ml-1">TTS</span>
            {/if}
        </button>
    {/if}
    <button class="flex items-center hover:text-red-400 transition-colors button-icon-remove" title={language.remove} aria-label={language.remove} onclick={async () => {
        await sleep(1)
        rm()
    }}>
        <TrashIcon size={20}/>

        {#if showNames}
            <span class="ml-1">{language.remove}</span>
        {/if}
    </button>
{/if}
{/snippet}

{#snippet translationButton(showNames = false)}
    {#if DBState.db.translator !== '' && !blankMessage && !isOptimizedStreamingMessage}
        <button
            class={"flex items-center transition-colors button-icon-translate " + (translationViewControlsDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:text-primary') + (translated ? ' text-primary' : '')}
            class:translating={translating}
            disabled={translationViewControlsDisabled}
            title={language.translate}
            aria-label={language.translate}
            onclick={async () => {
                await sleep(1)
                toggleTranslation()
            }}
        >
            <LanguagesIcon />
            {#if showNames}
                <span class="ml-1">{language.translate}</span>
            {/if}
        </button>
    {/if}
    {#if idx > -1 && !isOptimizedStreamingMessage}
        <button
            class={"flex items-center transition-colors button-icon-edit " + (editMode ? 'text-primary hover:text-primary' : originalEditControlDisabled ? 'opacity-50 cursor-not-allowed' : 'hover:text-primary')}
            disabled={originalEditControlDisabled}
            title={language.edit}
            aria-label={language.edit}
            onclick={async () => {
                await sleep(1)
                toggleOriginalEdit()
            }}
        >
            <PencilIcon size={20}/>

            {#if showNames}
                <span class="ml-1">{language.edit}</span>
            {/if}
        </button>
    {/if}
{/snippet}

{#snippet rerolls()}
    {#if (rerollIcon || altGreeting) && role !== 'user'}
        {#if altGreeting}
            <!-- First message: ← counter → -->
            <button class="flex items-center shrink-0 hover:text-primary transition-colors button-icon-unreroll" title={DBState.db.language === 'ko' ? '이전 첫 메시지' : 'Previous greeting'} aria-label={DBState.db.language === 'ko' ? '이전 첫 메시지' : 'Previous greeting'} onclick={async () => {
                await sleep(1)
                unReroll()
            }}>
                <ArrowLeft size={22}/>
            </button>
            {#if !DBState.db.hideMessagePageCount}
                <span class="flex items-center text-xs text-textcolor2 shrink overflow-hidden whitespace-nowrap min-w-0">{currentPage}/{totalPages}</span>
            {/if}
            <button class="flex items-center shrink-0 hover:text-primary transition-colors button-icon-reroll" title={DBState.db.language === 'ko' ? '다음 첫 메시지' : 'Next greeting'} aria-label={DBState.db.language === 'ko' ? '다음 첫 메시지' : 'Next greeting'} onclick={async () => {
                await sleep(1)
                onReroll()
            }}>
                <ArrowRight size={22}/>
            </button>
        {:else}
            <!-- Normal messages: ← counter → ↻ -->
            <button
                class={"flex items-center shrink-0 transition-colors button-icon-unreroll " + ((editMode || totalPages <= 1) ? 'opacity-40 cursor-not-allowed' : 'hover:text-primary')}
                class:dyna-icon={rerollIcon === 'dynamic' || rerollIcon === 'force'}
                class:force-show={rerollIcon === 'force'}
                disabled={editMode || totalPages <= 1}
                title={DBState.db.language === 'ko' ? '이전 스와이프' : 'Previous swipe'}
                aria-label={DBState.db.language === 'ko' ? '이전 스와이프' : 'Previous swipe'}
                onclick={async () => {
                    if (editMode || totalPages <= 1) return
                    await sleep(1)
                    unReroll()
                }}
            >
                <ArrowLeft size={22}/>
            </button>
            {#if !DBState.db.hideMessagePageCount}
                <span class="flex items-center text-xs text-textcolor2 shrink overflow-hidden whitespace-nowrap min-w-0" class:dyna-icon={rerollIcon === 'dynamic' || rerollIcon === 'force'} class:force-show={rerollIcon === 'force'}>{currentPage}/{totalPages}</span>
            {/if}
            <button
                class={"flex items-center shrink-0 transition-colors button-icon-next-swipe " + (editMode ? 'opacity-50 cursor-not-allowed' : 'hover:text-primary')}
                class:dyna-icon={rerollIcon === 'dynamic' || rerollIcon === 'force'}
                class:force-show={rerollIcon === 'force'}
                disabled={editMode}
                title={totalPages <= 1 ? language.reroll : (DBState.db.language === 'ko' ? '다음 스와이프' : 'Next swipe')}
                aria-label={totalPages <= 1 ? language.reroll : (DBState.db.language === 'ko' ? '다음 스와이프' : 'Next swipe')}
                onclick={async () => {
                    if (editMode) return
                    await sleep(1)
                    if (totalPages <= 1) {
                        if (!DBState.db.confirmReroll || await alertConfirm(language.noSwipesRerollConfirm)) onReroll()
                    } else {
                        onNextSwipe()
                    }
                }}
            >
                <ArrowRight size={22}/>
            </button>
            <button
                class={"flex items-center shrink-0 transition-colors button-icon-reroll " + (editMode ? 'opacity-50 cursor-not-allowed' : 'hover:text-primary')}
                class:dyna-icon={rerollIcon === 'dynamic' || rerollIcon === 'force'}
                class:force-show={rerollIcon === 'force'}
                disabled={editMode}
                title={language.reroll}
                aria-label={language.reroll}
                onclick={async () => {
                    if (editMode) return
                    await sleep(1)
                    if (!DBState.db.confirmReroll || await alertConfirm(language.rerollConfirm)) onReroll()
                }}
            >
                <RefreshCcwIcon size={20}/>
            </button>
        {/if}
    {/if}
{/snippet}

{#snippet minorIconButtonsBody(showNames:boolean)}
    {#if storyEnabled}
        {#if canEditParagraph}
            <button class="flex items-center gap-2 hover:text-primary" onclick={()=>paragraphTools?.open()}>
                <TextCursorInputIcon size={18}/>{DBState.db.language==='ko'?'문단 골라 수정':'Choose a paragraph'}
            </button>
        {/if}
        <button class="flex items-center gap-2 hover:text-primary" onclick={()=>enterStory(selectedChat,'menu',idx)}>
            <BookOpenIcon size={18}/>{DBState.db.language==='ko'?'이야기 도구':'Story tools'}
        </button>
        {#if currentMsg?.role==='char'}
            <button class="flex items-center gap-2 hover:text-primary" onclick={()=>enterStory(selectedChat,'repair',idx)}>
                <ScanTextIcon size={18}/>{DBState.db.language==='ko'?'이번만 검사':'Review once'}
            </button>
        {/if}
    {/if}
    {#if idx > -1}
    {#if DBState.db.enableBookmark}
        <button class="flex items-center hover:text-primary transition-colors button-icon-bookmark {isBookmarked ? 'text-yellow-400' : ''}" title={language.bookmark} aria-label={language.bookmark} onclick={async () => {
            await sleep(1)
            toggleBookmark()
        }}>
            <BookmarkIcon size={20}/>
            {#if showNames}
                <span class="ml-1">{language.bookmark}</span>
            {/if}
        </button>
    {/if}

    {#if totalPages > 1}
        <button class={"flex items-center transition-colors " + (editMode ? 'opacity-50 cursor-not-allowed' : 'hover:text-red-500')} disabled={editMode} title={language.deleteRerollMessage} aria-label={language.deleteRerollMessage} onclick={async () => {
            if (editMode) return
            await sleep(1)
            if(await alertConfirm(language.deleteRerollMessageConfirm)){
                onDeleteSwipe()
            }
        }}>
            <TrashIcon size={20}/>
            {#if showNames}
                <span class="ml-1">{language.deleteRerollMessage}</span>
            {/if}
        </button>
    {/if}

    <button class="flex items-center hover:text-primary transition-colors" title={language.branch} aria-label={language.branch} onclick={branchMessage}>
        <SplitIcon size={20}/>
        {#if showNames}
            <span class="ml-1">{language.branch}</span>
        {/if}
    </button>

    <button class="flex items-center hover:text-primary transition-colors" title={language.disableMessage} aria-label={language.disableMessage} onclick={toggleMessageDisabled}>
        <PowerOff size={20}/>
        {#if showNames}
            <span class="ml-1">{language.disableMessage}</span>
        {/if}
    </button>

    <button class="flex items-center hover:text-primary transition-colors" title={language.disableAbove} aria-label={language.disableAbove} onclick={toggleCutAbove}>
        <Scissors size={20}/>
        {#if showNames}
            <span class="ml-1">{language.disableAbove}</span>
        {/if}
    </button>
    {/if}
{/snippet}

{#snippet senderIcon(options:{rounded?:boolean,styleFix?:string} = {})}
    {#if !blankMessage && !$HideIconStore}
        {#if isPlayground}
        <div class="shadow-lg border-textcolor2 border flex justify-center items-center text-textcolor2" style={options?.styleFix ?? `height:${DBState.db.iconsize * 3.5 / 100}rem;width:${DBState.db.iconsize * 3.5 / 100}rem;min-width:${DBState.db.iconsize * 3.5 / 100}rem`}
            class:rounded-md={options?.rounded} class:rounded-full={options?.rounded}>
                {#if name === 'assistant'}
                    <BotIcon />
                {:else}
                    <UserIcon />
                {/if}
            </div>
        {:else if typeof img === 'string'}
            {#if largePortrait && (!options?.rounded)}
                <div class="shadow-lg bg-textcolor2" style={img + (options?.styleFix ?? `height:${DBState.db.iconsize * 3.5 / 100 / 0.75}rem;width:${DBState.db.iconsize * 3.5 / 100}rem;min-width:${DBState.db.iconsize * 3.5 / 100}rem`)}
                class:rounded-md={!options?.rounded} class:rounded-full={options?.rounded}></div>
            {:else}
                <div class="shadow-lg bg-textcolor2" style={img + (options?.styleFix ?? `height:${DBState.db.iconsize * 3.5 / 100}rem;width:${DBState.db.iconsize * 3.5 / 100}rem;min-width:${DBState.db.iconsize * 3.5 / 100}rem`)}
                class:rounded-md={!options?.rounded} class:rounded-full={options?.rounded}></div>
            {/if}
        {:else}
            {#await img}
                <div class="shadow-lg bg-textcolor2" style={options?.styleFix ??`height:${DBState.db.iconsize * 3.5 / 100}rem;width:${DBState.db.iconsize * 3.5 / 100}rem;min-width:${DBState.db.iconsize * 3.5 / 100}rem`}
                class:rounded-md={!options?.rounded} class:rounded-full={options?.rounded}></div>
            {:then m}
                {#if largePortrait && (!options?.rounded)}
                    <div class="shadow-lg bg-textcolor2" style={m + (options?.styleFix ?? `height:${DBState.db.iconsize * 3.5 / 100 / 0.75}rem;width:${DBState.db.iconsize * 3.5 / 100}rem;min-width:${DBState.db.iconsize * 3.5 / 100}rem`)}
                    class:rounded-md={!options?.rounded} class:rounded-full={options?.rounded}></div>
                {:else}
                    <div class="shadow-lg bg-textcolor2" style={m + (options?.styleFix ?? `height:${DBState.db.iconsize * 3.5 / 100}rem;width:${DBState.db.iconsize * 3.5 / 100}rem;min-width:${DBState.db.iconsize * 3.5 / 100}rem`)}
                    class:rounded-md={!options?.rounded} class:rounded-full={options?.rounded}></div>
                {/if}
            {/await}
        {/if}
    {/if}
{/snippet}

{#snippet renderGuiHtmlPart(dom:HTMLElement)}
    {#if dom.tagName === 'IMG'}
        <img class={dom.getAttribute('class') ?? ''} alt="" style={dom.getAttribute('style') ?? ''} />
    {:else if dom.tagName === 'A'}
        <a target="_blank" rel="noreferrer" href={
            (dom.getAttribute('href') && dom.getAttribute('href').startsWith('https')) ? dom.getAttribute('href') : ''
        } class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </a>
    {:else if dom.tagName === 'SPAN'}
        <span class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </span>
    {:else if dom.tagName === 'DIV'}
        <div class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </div>
    {:else if dom.tagName === 'P'}
        <p class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </p>
    {:else if dom.tagName === 'H1'}
        <h1 class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </h1>
    {:else if dom.tagName === 'H2'}
        <h2 class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </h2>
    {:else if dom.tagName === 'H3'}
        <h3 class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </h3>
    {:else if dom.tagName === 'H4'}
        <h4 class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </h4>
    {:else if dom.tagName === 'H5'}
        <h5 class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </h5>
    {:else if dom.tagName === 'H6'}
        <h6 class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </h6>
    {:else if dom.tagName === 'UL'}
        <ul class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </ul>
    {:else if dom.tagName === 'OL'}
        <ol class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </ol>
    {:else if dom.tagName === 'LI'}
        <li class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </li>
    {:else if dom.tagName === 'TABLE'}
        <table class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </table>
    {:else if dom.tagName === 'TR'}
        <tr class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </tr>
    {:else if dom.tagName === 'TD'}
        <td class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </td>
    {:else if dom.tagName === 'TH'}
        <th class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </th>
    {:else if dom.tagName === 'HR'}
        <hr class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''} />
    {:else if dom.tagName === 'BR'}
        <br class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''} />
    {:else if dom.tagName === 'CODE'}
        <code class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </code>
    {:else if dom.tagName === 'PRE'}
        <pre class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </pre>
    {:else if dom.tagName === 'BLOCKQUOTE'}
        <blockquote class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </blockquote>
    {:else if dom.tagName === 'EM'}
        <em class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </em>
    {:else if dom.tagName === 'STRONG'}
        <strong class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </strong>
    {:else if dom.tagName === 'U'}
        <u class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </u>
    {:else if dom.tagName === 'DEL'}
        <del class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </del>
    {:else if dom.tagName === 'BUTTON'}
        <button class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </button>
    {:else if dom.tagName === 'RISUTEXTBOX'}
        {@render textBox()}
    {:else if dom.tagName === 'RISUICON'}
        {@render senderIcon()}
    {:else if dom.tagName === 'RISUBUTTONS'}
        {@render iconButtons()}
    {:else if dom.tagName === 'RISUGENINFO'}
        {@render genInfo()}
    {:else if dom.tagName === 'STYLE'}
        <svelte:element this={'style'}>
            {dom.innerHTML}
        </svelte:element>
    {:else}
        <div class={dom.getAttribute('class') ?? ''} style={dom.getAttribute('style') ?? ''}>
            {@render renderChilds(dom)}
        </div>
    {/if}

    
{/snippet}

{#snippet renderChilds(dom:HTMLElement)}
    {#each dom.childNodes as node}
        {#if node.nodeType === Node.TEXT_NODE}
            {node.textContent}
        {:else if node.nodeType === Node.ELEMENT_NODE}
            {@render renderGuiHtmlPart((node as HTMLElement))}
        {/if}
    {/each}
{/snippet}


{#if disabled === true}
<div class="w-full border-t-2 border-dashed border-primary"></div>
{/if}
{#if DBState.db.theme === ''}
<!-- NodeOnly Standard: 전용 외부 구조 -->
<div class="flex max-w-full justify-center risu-chat"
     data-chat-index={idx}
     data-chat-id={resolvedChatId}
     data-role={role === 'user' ? 'user' : role === 'char' ? 'char' : undefined}
     style={isLastMemory ? `border-top:${DBState.db.memoryLimitThickness}px solid rgba(98, 114, 164, 0.7);` : ''}
     use:contextMenu={{ items: messageMenu, label: language.contextMenu.messageMenu, native: MESSAGE_MENU_NATIVE, touchText: '.chattext' }}
     onclickcapture={handleButtonTriggerWithin}
     onsubmitcapture={handleFormTriggerWithin}>
    <div class="rp-turn-frame text-textcolor grow max-w-full sm:px-4 py-4"
        data-rp-channel={idx === -1 && DBState.db.newUiNavigation === 'channels'
            ? language.newUi.channelWelcome(selectedChat?.name || language.newUi.untitledChat) : undefined}>
        {#if !blankMessage}
            {@const nodeOnlyWidthClass =
                DBState.db.nodeOnlyStandardChatWidth === 'full' ? 'max-w-full' :
                DBState.db.nodeOnlyStandardChatWidth === 'wide' ? 'max-w-6xl' :
                'max-w-3xl'}
            <div class="rp-turn flex flex-col w-full min-w-0 {nodeOnlyWidthClass} mx-auto py-6 px-4 sm:px-8 bg-bgcolor sm:rounded-lg">
                <!-- Header: icon + name -->
                <div class="rp-turn-head flex items-center gap-3 mb-4">
                    {@render senderIcon({rounded: DBState.db.roundIcons})}
                    {#if isPlayground && currentMsg}
                        <span class="text-lg sm:text-xl text-textcolor flex items-center">
                            <span>{currentMsg.role === 'char' ? 'Assistant' : 'User'}</span>
                            <button class="ml-2 text-textcolor2 hover:text-textcolor" onclick={() => {
                                togglePlaygroundRole()
                                ReloadChatPointer.update((v) => {
                                    v[idx] = (v[idx] ?? 0) + 1
                                    return v
                                })
                            }}><ArrowLeftRightIcon size="18" /></button>
                        </span>
                    {:else if !$HideIconStore}
                        <span class="text-lg sm:text-xl text-textcolor" title={name} data-rp-time={turnTime}>{name}</span>
                    {/if}
                    {#if showVisualNovel}
                        <NovelButton chat={selectedChat} cha={selectedChar.chaId} at={idx} ko={DBState.db.language==='ko'} long={longNovel} top/>
                    {/if}
                </div>
                <!-- Body: message text -->
                <div class="rp-turn-body mb-3 leading-relaxed">
                    {@render textBox()}
                </div>
                <!-- Footer: geninfo + buttons -->
                <div class="rp-turn-foot flex flex-wrap items-center justify-between pt-2 border-t border-darkborderc border-opacity-30 text-textcolor2 gap-2">
                    <div class="rp-turn-info min-w-0">
                        {@render genInfo()}
                    </div>
                    <div class="rp-turn-tools w-full sm:w-auto ml-auto">
                        {@render iconButtons()}
                    </div>
                </div>
            </div>
        {:else if isComment}
            <!-- Comment messages (e.g. branch-point markers) are blankMessage,
                 but must still render their text and delete button. -->
            <div class="flex flex-col w-full min-w-0 max-w-3xl mx-auto px-4 sm:px-8">
                <div class="flexium items-center">
                    {@render iconButtons()}
                </div>
                {@render textBox()}
            </div>
        {/if}
    </div>
</div>
{:else}
<!-- 기존 테마: 공유 외부 구조 -->
<div class="flex max-w-full justify-center risu-chat"
     bind:this={sharedRoot}
     data-chat-index={idx}
     data-chat-id={resolvedChatId}
     data-role={role === 'user' ? 'user' : role === 'char' ? 'char' : undefined}
     style={isLastMemory ? `border-top:${DBState.db.memoryLimitThickness}px solid rgba(98, 114, 164, 0.7);` : ''}
     use:contextMenu={{ items: messageMenu, label: language.contextMenu.messageMenu, native: MESSAGE_MENU_NATIVE, touchText: '.chattext' }}
     onclickcapture={handleButtonTriggerWithin}
     onsubmitcapture={handleFormTriggerWithin}>
    <div class="text-textcolor mt-1 ml-4 mr-4 mb-1 p-2 bg-transparent grow border-t-gray-900 border-opacity/30 border-transparent flexium items-start max-w-full" >
        {#if DBState.db.theme === 'mobilechat' && !blankMessage}
            <div class={role === 'user' ? "flex items-start w-full justify-end" : "flex items-start"}>
                {#if role !== 'user'}
                    {@render senderIcon({rounded: true})}
                {/if}
                <div
                    class="bg-gray-100 rounded-lg p-3 max-w-[70%] mx-2"
                    class:rounded-tl-none={role !== 'user'}
                    class:rounded-tr-none={role === 'user'}
                >
                    <p class="text-gray-800">{@render textBox()}</p>
                    {#if DBState.db.characters?.[selIdState.selId]?.chats?.[DBState.db.characters?.[selIdState.selId]?.chatPage]?.message?.[idx]?.time}
                        <span class="text-xs text-textcolor2 mt-1 block">
                            {new Intl.DateTimeFormat(undefined, {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                                month: '2-digit',
                                day: '2-digit',
                                hour12: false
                            }).format(DBState.db.characters[selIdState.selId]?.chats?.[DBState.db.characters[selIdState.selId]?.chatPage]?.message?.[idx]?.time ?? 0)}
                        </span>
                    {/if}
                </div>
                {#if role === 'user'}
                    {@render senderIcon({rounded: true})}
                {/if}
            </div>
        {:else if DBState.db.theme === 'cardboard' && !blankMessage}
            <div class="w-full flex flex-col px-0 sm:px-4 py-4 relative">
                <div class="bg-linear-to-b from-gray-100 to-gray-200 rounded-lg shadow-lg border-gray-400 border p-4 flex flex-col">
                    <div class="flex gap-4 mt-2 flex-col sm:flex-row">
                        <div class="flex flex-col items-center">
                            <div class="sm:h-96 sm:w-72 sm:min-w-72 w-48 h-64">
                                {@render senderIcon({rounded: false, styleFix:'height:100%;width:100%;'})}
                            </div>
                            <h2 class="text-base font-bold text-gray-500 text-center mt-2 max-w-full text-ellipsis">{name}</h2>

                        </div>
                        {#if editMode}
                            <textarea class="grow h-138 sm:h-96 overflow-y-auto bg-transparent text-black p-2 mb-2 resize-none message-edit-area" bind:value={message}></textarea>
                        {:else}
                            <div class="grow h-138 sm:h-96 overflow-y-auto p-2 mb-2 sm:mb-0">
                                {@render textBox()}
                            </div>
                        {/if}
                    </div>
                </div>
                <div class="absolute bottom-0 right-0 bg-linear-to-b from-gray-200 to-gray-300 p-2 rounded-md border border-gray-400 text-gray-400">
                    {@render iconButtons({applyTextColors: false})}
                </div>
            </div>
        {:else if DBState.db.theme === 'customHTML' && !blankMessage}
            {@render renderGuiHtmlPart(RenderGUIHtml(DBState.db.guiHTML))}
        {:else if DBState.db.theme === 'standardRisu' && !blankMessage}
            {@render senderIcon({rounded: DBState.db.roundIcons})}
            <span class="flex flex-col ml-4 w-full max-w-full min-w-0 text-black">
                <div class="flexium items-center chat-width">
                    {#if isPlayground && !blankMessage && currentMsg}
                        <span class="chat-width text-xl border-darkborderc flex items-center text-textcolor">
                            <span>{currentMsg.role === 'char' ? 'Assistant' : 'User'}</span>
                            <button class="ml-2 text-textcolor2 hover:text-textcolor" onclick={() => {
                                togglePlaygroundRole()
                                ReloadChatPointer.update((v) => {
                                    v[idx] = (v[idx] ?? 0) + 1
                                    return v
                                })
                            }}><ArrowLeftRightIcon size="18" /></button>
                        </span>
                    {:else if !blankMessage && !$HideIconStore}
                        <div class="chat-width text-xl unmargin text-textcolor flex items-center">
                            <span>{name}</span>
                        </div>
                    {/if}
                    {@render iconButtons()}
                </div>
                {@render genInfo()}
                {@render textBox()}
                {#if showBottomButtons}
                    <!-- Same row again under a long message (data-message-buttons="bottom"); the top one stays first in the DOM. -->
                    <div class="flexium items-center chat-width risu-chat-buttons-bottom mt-2" data-message-buttons="bottom">
                        <span class="grow"></span>
                        {@render iconButtons()}
                    </div>
                    {@render genInfo()}
                {/if}
            </span>
        {:else}
            {@render senderIcon({rounded: DBState.db.roundIcons})}
            <span class="flex flex-col ml-4 w-full max-w-full min-w-0 text-black">
                <div class="flexium items-center chat-width">
                    {#if isPlayground && !blankMessage && currentMsg}
                        <span class="chat-width text-xl border-darkborderc flex items-center text-textcolor">
                            <span>{currentMsg.role === 'char' ? 'Assistant' : 'User'}</span>
                            <button class="ml-2 text-textcolor2 hover:text-textcolor" onclick={() => {
                                togglePlaygroundRole()
                                ReloadChatPointer.update((v) => {
                                    v[idx] = (v[idx] ?? 0) + 1
                                    return v
                                })
                            }}><ArrowLeftRightIcon size="18" /></button>
                        </span>
                    {:else if !blankMessage && !$HideIconStore}
                        <div class="chat-width text-xl unmargin text-textcolor flex items-center">
                            <span>{name}</span>
                        </div>
                    {/if}
                    {@render iconButtons()}
                </div>
                {@render genInfo()}
                {@render textBox()}
                {#if showBottomButtons}
                    <!-- Same row again under a long message (data-message-buttons="bottom"); the top one stays first in the DOM. -->
                    <div class="flexium items-center chat-width risu-chat-buttons-bottom mt-2" data-message-buttons="bottom">
                        <span class="grow"></span>
                        {@render iconButtons()}
                    </div>
                    {@render genInfo()}
                {/if}
            </span>
        {/if}
    </div>
</div>
{/if}

{#if disabled}
<div class={{
    "w-full border-t-2 border-dashed": true,
    "border-primary": disabled === true,
    "border-amber-500": disabled === 'allBefore',
}}></div>
{/if}
