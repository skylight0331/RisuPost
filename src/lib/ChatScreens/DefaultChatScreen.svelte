<script lang="ts">
    import AssistantButton from '../PostTools/AssistantButton.svelte'
    import { uiMode } from '../NewUI/uiMode.svelte'
    import { MobileGUI } from 'src/ts/stores.svelte'
    import { openPostPanel, registerPostComposer } from "src/ts/postTools/panel"
    import { deviceSyncState, connectedDeviceCount } from 'src/ts/sync/deviceSyncStatus.svelte'
    import { Dialog } from 'bits-ui'
    import { exportingChat } from 'src/ts/stores.svelte'
    import IncomingDraft from './IncomingDraft.svelte'
    import { appendDraftText, checkDraftText, draftPeers, type DraftNotice, type DraftText } from 'src/ts/sync/handoffDraft'
    import { editingTurns, restThisScreen, pendingAttachments, screenRest } from 'src/ts/sync/screenRest.svelte'
    import { adaptiveWindowSize, focusWindow, latestWindow, messageRange, pageWindow, type ChatWindow, type MessageRange } from 'src/ts/chatWindow'
    import { pushChatUndo } from 'src/ts/chatManage/undoStack.svelte'
    import { BotIcon, PaletteIcon, MonitorSmartphoneIcon, FileLock2Icon, BugIcon } from "@lucide/svelte"
    import { openPromptInspector } from 'src/ts/debug/promptInspector.svelte'
    import { getActiveHypaV3Preset } from "src/ts/process/memory/memoryPresets";

    import Suggestion from './Suggestion.svelte';
    // The greeting is drawn in the App root: a render error in it must not freeze the app (RenderGuard/renderGuard.ts).
    import RenderBoundary from '../UI/RenderGuard/RenderBoundary.svelte';
    import { CameraIcon, ChevronUpIcon, ChevronDownIcon, ChevronsUpIcon, ChevronsDownIcon, DatabaseIcon, GlobeIcon, ImagePlusIcon, LanguagesIcon, Laugh, MenuIcon, MicOffIcon, PackageIcon, Plus, RefreshCcwIcon, ReplyIcon, Send, StepForwardIcon, XIcon, BrainIcon, ArrowDown, ZapIcon, Maximize2, Minimize2, SearchIcon, BookOpenIcon, SlidersHorizontalIcon } from "@lucide/svelte";
    import QuickRepliesBar from './QuickRepliesBar.svelte';
    import ChatSearchBar from './ChatSearchBar.svelte';
    import ReadingModeBar from './ReadingModeBar.svelte';
    import RpgStateHud from './RpgStateHud.svelte';
    import { parseSlashCommand, rollDiceExpression, type SlashCommandDef } from 'src/ts/chatTools/slashCommands';
    import { reissueMessageIds } from 'src/ts/chatClone';
    import { recordBranchLink } from 'src/ts/chatManage/branchTree';
    import { openSettings, SettingsRoute } from 'src/ts/routing';
    import { getModelList } from 'src/ts/model/modellist';
    import { settingsOpen } from 'src/ts/stores.svelte';
    import ShDropdownMenu from 'src/lib/UI/GUI/ShDropdownMenu.svelte';
    import ShDropdownMenuTrigger from 'src/lib/UI/GUI/ShDropdownMenuTrigger.svelte';
    import ShDropdownMenuContent from 'src/lib/UI/GUI/ShDropdownMenuContent.svelte';
    import ShDropdownMenuItem from 'src/lib/UI/GUI/ShDropdownMenuItem.svelte';
    import { selectedCharID, createSimpleCharacter, hypaV3ModalOpen, ScrollToMessageStore, additionalChatMenu, additionalFloatingActionButtons, chatDeselected, chatPanelStore, alertStore, holdChatEditorOverlay } from "../../ts/stores.svelte";
    import { enterMeaning, scheduleMeaning } from 'src/ts/process/memory/semantic/client'
    import { tick, untrack } from 'svelte';
    import Chat from "./Chat.svelte";
    import { getAdditionalChatLoadPages, getInitialChatLoadPages } from 'src/ts/chatLoadPages';
    import { type Chat as ChatData, type Message, loadTogglesFromChat } from "../../ts/storage/database.svelte";
    import { DBState } from 'src/ts/stores.svelte';
    import { getCharImage } from "../../ts/characters";
    import { sendChat, snapshotPromptToggles } from "../../ts/process/index.svelte";
    import { beginPreparing, chatGenKey, endGeneration, endPreparing, generationSlotAvailable, generationStages, generationStates, isStoppedError, otherLiveGeneration, preparingGenerations, preparingIdOf, registerAbort, stopGeneration, stopPreparing } from "../../ts/process/generationState";
    import { isStillWaiting, laneWaitOf, LaneReleasedError, runPinned, tagLaneGeneration } from "../../ts/process/generationPin";
    import { get } from "svelte/store";
    import { alertGenerationError } from "../../ts/notifications/generationTracker.svelte";
    import { locateSendTarget, type SendTargetRef } from "../../ts/process/sendTarget";
    import { claimPendingSend, clearPendingSend, markResumable, resumableSends, takeResumable } from "../../ts/process/request/pendingSends";
    import { chatLoadFailures, ensureCurrentChatReady } from "../../ts/storage/chatStorage";
    import { sleep } from "../../ts/util";
    import { language } from "../../lang";
    import { isExpTranslator, translate } from "../../ts/translator/translator";
    import { alertConfirm, alertConfirmMulti, alertError, notifySuccess, notifyError, notifyInfo, notifyWarning } from "../../ts/alert";
    import { playNotificationSound } from '../../ts/notificationSound'
import { isMobile } from 'src/ts/platform'
import { composerViewport } from 'src/ts/gui/composerViewport'
import { mobileShell } from 'src/ts/native/mobileWork'
import { replyAlerts } from 'src/ts/native/replyNotifications'
    import CreatorQuote from "./CreatorQuote.svelte";
    import { stopTTS } from "src/ts/process/tts";
    import MainMenu from '../UI/MainMenu.svelte';
    import AssetInput from './AssetInput.svelte';
    import { scrollWithinContainer } from './scrollWithin';
    import { aiLawApplies, changeChatTo, chatFoldedState, chatFoldedStateMessageIndex, createChatCopyName, downloadFile, requestImmediateSave } from 'src/ts/globalApi.svelte';
    import { runSendInputStep } from 'src/ts/process/sendInput';
    import { v4 } from 'uuid';
    import { postChatFile } from 'src/ts/process/files/multisend';
    import { devDebugMode, isDevDebugMode } from 'src/ts/devDebugMode.svelte';
    import { getInlayAsset } from 'src/ts/process/files/inlays';
    import { CONTINUE_RESPONSE_EVENT, quickMenu } from 'src/ts/hotkey';
    import { afterSend, appendDraftFiles, loadChatDraft, scheduleSaveChatDraft, flushChatDraft, removeChatDraft, registerDraftCheckpoint } from 'src/ts/storage/chatDraft';

    import Chats from './Chats.svelte';
    import { holdPage } from './pageAnchor'
    import { pickTopEdgeIndex, suspendScrollAnchor } from 'src/ts/gui/scrollAnchor';
    import { insideSkipped, revealMessage } from 'src/ts/gui/offscreenMessages';
    import Button from '../UI/GUI/Button.svelte';
    import PluginDefinedIcon from '../Others/PluginDefinedIcon.svelte';

    // Whether an Enter keydown should send (vs insert a newline), based on the
    // per-platform send-key mode. Mobile uses sendKeyMobile, desktop sendKeyPC.
    function shouldSendOnEnter(e: KeyboardEvent): boolean {
        const mode = isMobile ? DBState.db.sendKeyMobile : DBState.db.sendKeyPC;
        // Match the configured combo EXACTLY — every other modifier must be absent,
        // so e.g. Alt+Enter or Ctrl+Shift+Enter inserts a newline instead of sending.
        switch (mode) {
            case 'enter': return !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
            case 'ctrl-enter': return (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey;
            case 'shift-enter': return e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
            default: return false; // 'button'
        }
    }

    interface Props {
        openModuleList?: boolean;
        openChatList?: boolean;
        customStyle?: string;
    }

    let messageInput:string = $state('')
    let messageInputTranslate:string = $state('')
    let openMenu = $state(false)
    // Keep the input out of WebKit's reverse scroller. Missing preferences
    // default to pinned even while an older database finishes loading.
    const pinned = $derived(DBState.db.fixedChatTextarea !== false)
    let composerHeight = $state(0)
    let frameHeight = $state(0)
    let viewport: HTMLElement | undefined = $state()
    let requested = $state.raw<ChatWindow>(latestWindow(getInitialChatLoadPages(DBState.db)))
    let captureRange = $state.raw<MessageRange | null>(null)
    let captureProgress = $state(0)
    let captureController = $state.raw<AbortController>()
    let releasePage: (() => void) | undefined
    let turning = false
    let jumpId = 0
    let doingChatInputTranslate = false
    let lastBlockedSendToastAt = 0
    const BLOCKED_SEND_STOP_OFFER_MS = 180_000
    let toggleStickers:boolean = $state(false)

    let showNewMessageButton = $state(false)
    let showScrollNav = $state(false)
    let scrollNavTimer: ReturnType<typeof setTimeout> | null = null
    let jumpOpen = $state(false)
    let jumpTurnInput = $state('')
    let chatSearchOpen = $state(false)
    let chatSearchInitialQuery = $state('')
    let readingModeOpen = $state(false)
    let rpgHudOpen = $state(false)
    let chatsInstance: any = $state()

    $effect(() => {
        if (!devDebugMode.enabled) {
            chatSearchOpen = false
            readingModeOpen = false
            rpgHudOpen = false
            return
        }
        const onFindEvent = () => { chatSearchOpen = !chatSearchOpen }
        const onReadingEvent = () => { readingModeOpen = !readingModeOpen }
        const onRpgHudEvent = () => { rpgHudOpen = !rpgHudOpen }
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') {
                if ($selectedCharID < 0 || $settingsOpen || composerFullscreen) return
                e.preventDefault()
                chatSearchOpen = true
            }
        }
        window.addEventListener('risupost:open-chat-find', onFindEvent)
        window.addEventListener('risupost:toggle-reading-mode', onReadingEvent)
        window.addEventListener('risupost:toggle-rpg-hud', onRpgHudEvent)
        window.addEventListener('keydown', onKeyDown)
        return () => {
            window.removeEventListener('risupost:open-chat-find', onFindEvent)
            window.removeEventListener('risupost:toggle-reading-mode', onReadingEvent)
            window.removeEventListener('risupost:toggle-rpg-hud', onRpgHudEvent)
            window.removeEventListener('keydown', onKeyDown)
        }
    })

    function handleInsertQuickReply(text: string, autoSend = false) {
        if (!text) return
        if (autoSend) {
            messageInput = messageInput ? `${messageInput}\n${text}` : text
            void tick().then(() => { updateInputSizeAll(); void send() })
            return
        }
        messageInput = messageInput ? `${messageInput}${messageInput.endsWith(' ') || messageInput.endsWith('\n') ? '' : ' '}${text}` : text
        void tick().then(() => { updateInputSizeAll(); inputEle?.focus() })
    }

    function handleSelectSlashCommand(cmd: SlashCommandDef) {
        messageInput = `${cmd.name} `
        void tick().then(() => { updateInputSizeAll(); inputEle?.focus() })
    }

    async function tryHandleSlashCommand(): Promise<'handled' | 'continue'> {
        if (!devDebugMode.enabled) return 'continue'
        const parsed = parseSlashCommand(messageInput)
        if (!parsed) return 'continue'
        const isKo = DBState.db.language === 'ko'
        const chara = DBState.db.characters[$selectedCharID]
        const chat = chara?.chats?.[chara.chatPage]
        switch (parsed.cmd) {
            case '/ooc': {
                if (!parsed.args) {
                    notifyInfo(isKo ? '사용법: /ooc <지시문>' : 'Usage: /ooc <instruction>')
                    return 'handled'
                }
                messageInput = `[OOC: ${parsed.args}]`
                return 'continue'
            }
            case '/note': {
                if (!chat) return 'handled'
                if (!parsed.args) {
                    notifyInfo(chat.note ? `${language.authorNote}: ${chat.note.slice(0, 120)}` : (isKo ? '현재 작가의 노트가 비어 있습니다.' : "Author's note is empty."))
                } else {
                    chat.note = parsed.args
                    notifySuccess(isKo ? '이 채팅의 작가의 노트를 업데이트했습니다.' : "Updated this chat's author's note.")
                }
                messageInput = ''
                updateInputSizeAll()
                return 'handled'
            }
            case '/roll': {
                const res = rollDiceExpression(parsed.args || '1d20')
                if (!res) {
                    notifyWarning(isKo ? '주사위 형식이 올바르지 않습니다. 예: /roll 2d6+3' : 'Invalid dice format. Example: /roll 2d6+3')
                    return 'handled'
                }
                messageInput = `${res.formatted} `
                notifySuccess(res.formatted)
                void tick().then(() => { updateInputSizeAll(); inputEle?.focus() })
                return 'handled'
            }
            case '/persona': {
                const q = parsed.args.toLocaleLowerCase()
                if (!q) {
                    notifyInfo(isKo ? '사용법: /persona <페르소나 이름>' : 'Usage: /persona <name>')
                    return 'handled'
                }
                const list = DBState.db.personas ?? []
                const idx = list.findIndex(p => (p.name ?? '').toLocaleLowerCase().includes(q))
                if (idx === -1) {
                    notifyWarning(isKo ? `일치하는 페르소나가 없습니다: ${parsed.args}` : `No matching persona: ${parsed.args}`)
                    return 'handled'
                }
                const target = list[idx]
                if (chat && target.id) {
                    chat.bindedPersona = target.id
                } else {
                    DBState.db.selectedPersona = idx
                }
                notifySuccess(isKo ? `페르소나 전환: ${target.name}` : `Switched persona: ${target.name}`)
                messageInput = ''
                updateInputSizeAll()
                return 'handled'
            }
            case '/model': {
                const q = parsed.args.toLocaleLowerCase()
                if (!q) {
                    openSettings(SettingsRoute.ChatBot)
                    messageInput = ''
                    updateInputSizeAll()
                    return 'handled'
                }
                const list = getModelList({ recommendedOnly: false, groupedByProvider: false })
                const found = list.find(m => m.id.toLocaleLowerCase() === q || m.name.toLocaleLowerCase().includes(q) || (m.shortName ?? '').toLocaleLowerCase().includes(q))
                if (found) {
                    DBState.db.aiModel = found.id
                    notifySuccess(isKo ? `모델 변경: ${found.shortName || found.name}` : `Switched model: ${found.shortName || found.name}`)
                } else {
                    notifyWarning(isKo ? `모델을 찾지 못해 모델 설정을 엽니다: ${parsed.args}` : `Model not found, opening model settings: ${parsed.args}`)
                    openSettings(SettingsRoute.ChatBot)
                }
                messageInput = ''
                updateInputSizeAll()
                return 'handled'
            }
            case '/branch': {
                if (!chara || !chat) return 'handled'
                const parentId = chat.id
                const fromIndex = Math.max(0, chat.message.length - 1)
                const fromMsgId = chat.message[fromIndex]?.chatId
                const copy = reissueMessageIds($state.snapshot(chat), chat.message.map(m => m.chatId))
                copy.name = createChatCopyName(chat.name || 'Chat', 'Branch')
                copy.id = v4()
                chara.chats.unshift(copy)
                recordBranchLink(chara, copy.id, { parentId, fromIndex, fromMsgId })
                changeChatTo(0)
                void requestImmediateSave()
                notifySuccess(isKo ? `현재 턴에서 새 분기를 만들었습니다: ${copy.name}` : `Created branch: ${copy.name}`)
                messageInput = ''
                updateInputSizeAll()
                return 'handled'
            }
            case '/find': {
                chatSearchInitialQuery = parsed.args
                chatSearchOpen = true
                messageInput = ''
                updateInputSizeAll()
                return 'handled'
            }
            default:
                return 'continue'
        }
    }
    // Chats is still mounting the older messages of a freshly opened chat.
    let chatsStaging = $state(false)
    let isScrollingToMessage = $state(false)
    let { openModuleList = $bindable(false), openChatList = $bindable(false), customStyle = '' }: Props = $props();
    let currentCharacter = $derived(DBState.db.characters[$selectedCharID])
    let currentChatSlot = $derived(currentCharacter?.chats[currentCharacter.chatPage])
    let currentChatReady = $derived(!!currentChatSlot && !currentChatSlot._placeholder)
    let currentChat = $derived(currentChatReady ? currentChatSlot.message : [])
    let currentChatFmIndex = $derived(currentChatReady ? (currentChatSlot.fmIndex ?? -1) : -1)
    const folded = $derived(chatFoldedStateMessageIndex.index)
    const historyTotal = $derived(folded < 0 ? currentChat.length : Math.min(currentChat.length, folded + 1))
    const range = $derived(captureRange ?? messageRange(historyTotal, requested))
    const inHistory = $derived(!captureRange && range.end < historyTotal)

    $effect.pre(() => {
        void currentCharacter?.chaId
        void currentChatSlot?.id
        void folded
        requested = latestWindow(adaptiveWindowSize(getInitialChatLoadPages(DBState.db), { mobile: isMobile, total: historyTotal }))
        jumpId++
        jumpOpen = false
        isScrollingToMessage = false
        showNewMessageButton = false
        return () => { jumpId++; releasePage?.(); captureController?.abort() }
    })

    function submitTurnJump() {
        const parsed = parseInt(jumpTurnInput.trim(), 10)
        if (!Number.isFinite(parsed) || historyTotal <= 0) return
        const idx = Math.max(0, Math.min(historyTotal - 1, parsed - 1))
        jumpOpen = false
        jumpTurnInput = ''
        void scrollToMessage(idx)
    }

    // ─── Per-chat composer draft ────────────────────────────────────────────
    // The message input is kept per chat, stored outside the chat body, so it
    // survives unmounting the chat view (e.g. accidentally opening Settings while
    // composing a long message). Keyed by character + chat id.
    let draftChaId = $derived(currentCharacter?.chaId ?? '')
    let draftChatId = $derived(currentChatSlot?.id ?? '')
    let draftLoading = $state(false)
    $effect(() => registerPostComposer((id, text) => {
        if (!id || draftChatId !== id || draftLoading || currentChatGenerating || currentChatPreparing) return false
        messageInput += (messageInput ? '\n' : '') + text
        updateInputSizeAll()
        return true
    }))

    // A picker or paste can finish after switching chats. Keep only inlay IDs
    // here, never the file buffers. The map lives as long as this composer.
    const attachmentDrafts = $state<Record<string, string[]>>({})
    const attachmentKey = $derived(JSON.stringify([draftChaId, draftChatId]))
    const fileInput = $derived(attachmentDrafts[attachmentKey] ?? [])

    async function attach(read: () => ReturnType<typeof postChatFile>) {
        const key = attachmentKey
        const owner = { chaId: draftChaId, chatId: draftChatId }
        pendingAttachments.update(n => n + 1)
        try {
            const results = await read()
            const late: string[] = []
            for (const res of results ?? []) {
                if (res?.type === 'asset') {
                    if (key !== attachmentKey) { late.push(res.data); continue }
                    attachmentDrafts[key] ??= []
                    attachmentDrafts[key].push(res.data)
                } else if (res?.type === 'text') {
                    if (key !== attachmentKey) {
                        notifyWarning(language.postFile + ' · ' + language.error + ' · ' + res.name)
                        continue
                    }
                    messageInput += `{{file::${res.name}::${res.data}}}`
                }
            }
            if (late.length && !await appendDraftFiles(owner.chaId, owner.chatId, late)) {
                notifyWarning(language.postFile + ' · ' + language.error)
            }
            if (key === attachmentKey) updateInputSizeAll()
        } catch (error) {
            notifyError(error, { source: 'chat-attachment' })
        } finally { pendingAttachments.update(n => n - 1) }
    }

    let chatFileDragDepth = $state(0)
    const chatFileDropOutlineClass = 'outline-2 outline-dashed -outline-offset-2 outline-textcolor'

    const chatDropFileExtensions = new Set([
        'jpg',
        'jpeg',
        'png',
        'webp',
        'gif',
        'avif',
        'wav',
        'mp3',
        'ogg',
        'flac',
        'mp4',
        'webm',
        'mkv',
    ])

    function isChatDropFile(file: File) {
        const extension = file.name.split('.').at(-1)?.toLowerCase()
        return extension ? chatDropFileExtensions.has(extension) : false
    }

    function hasChatDropFileDrag(e: DragEvent) {
        return Array.from(e.dataTransfer?.items ?? []).some((item) => {
            return item.kind === 'file' && (
                item.type.startsWith('image/') ||
                item.type.startsWith('audio/') ||
                item.type.startsWith('video/')
            )
        })
    }

    function handleChatFileDragEnter(e: DragEvent) {
        if(!hasChatDropFileDrag(e)){
            return
        }
        e.preventDefault()
        chatFileDragDepth += 1
    }

    function handleChatFileDragOver(e: DragEvent) {
        if(!hasChatDropFileDrag(e)){
            return
        }
        e.preventDefault()
        e.stopPropagation()
        if (e.dataTransfer) {
            e.dataTransfer.dropEffect = 'copy'
        }
    }

    function handleChatFileDragLeave(e: DragEvent) {
        if(!hasChatDropFileDrag(e)){
            return
        }
        chatFileDragDepth = Math.max(0, chatFileDragDepth - 1)
    }

    async function handleChatFileDrop(e: DragEvent) {
        chatFileDragDepth = 0
        const files = Array.from(e.dataTransfer?.files ?? []).filter(isChatDropFile)
        if(files.length === 0){
            return
        }
        e.preventDefault()
        e.stopPropagation()
        for(const file of files){
            await attach(async () => postChatFile({
                name: file.name,
                data: new Uint8Array(await file.arrayBuffer())
            }))
        }
    }

    $effect(() => registerDraftCheckpoint(persistDraftNow))

    function persistDraftNow() {
        if (draftLoading || screenRest.resting) return Promise.resolve(false)
        return flushChatDraft(draftChaId, draftChatId, { m: messageInput, t: messageInputTranslate, files: fileInput })
    }

    const incomingDraft = $derived(deviceSyncState.status?.incomingDraft)
    const hasDraftPeer = $derived(!!draftPeers(deviceSyncState.status).length)
    async function offerDraft() {
        const peers = draftPeers(deviceSyncState.status)
        if (draftBlocked || !peers.length) return
        const source = { chaId: draftChaId, chatId: draftChatId, m: messageInput, t: messageInputTranslate }
        const d = language.deviceSync
        if (!checkDraftText(source)) { notifyWarning(d.draftSize); return }
        const choice = await alertConfirmMulti(d.draftChoose, peers.map(p => p.name + ' · ' + p.id.slice(0, 6)), d.draftExplain)
        const to = peers[choice]?.id
        if (!to) return
        await tick()
        await restThisScreen(false, () => {
            if (draftBlocked || source.chaId !== draftChaId || source.chatId !== draftChatId ||
                source.m !== messageInput || source.t !== messageInputTranslate ||
                !draftPeers(deviceSyncState.status).some(p => p.id === to)) return
            return { ...source, to }
        })
    }
    async function insertDraft(notice: DraftNotice, draft: DraftText) {
        const here = () => incomingDraft?.id === notice.id && draftChaId === notice.chaId && draftChatId === notice.chatId
        if (!here() || draftBlocked) return false
        const before = { m: messageInput, t: messageInputTranslate }
        const next = appendDraftText(before, draft)
        messageInput = next.m
        messageInputTranslate = next.t
        updateInputSizeAll()
        if (await persistDraftNow()) return true
        if (here() && messageInput === next.m && messageInputTranslate === next.t) {
            messageInput = before.m
            messageInputTranslate = before.t
            updateInputSizeAll()
        }
        return false
    }

    // Load on chat enter (keyed by id, so no wait for hydration); flush the
    // latest text for the chat being left on switch / unmount.
    $effect(() => {
        const chaId = draftChaId
        const chatId = draftChatId
        const key = attachmentKey
        if (!chaId || !chatId) return
        untrack(() => { messageInput = ''; messageInputTranslate = ''; draftLoading = true })
        let active = true
        ;(async () => {
            const draft = await loadChatDraft(chaId, chatId)
            if (!active) return
            untrack(() => {
                // Don't clobber text the user began typing during the load.
                if (draft && messageInput === '' && messageInputTranslate === '') {
                    messageInput = draft.m
                    messageInputTranslate = draft.t
                }
                if (draft?.files?.length) {
                    attachmentDrafts[key] = [...new Set([...draft.files, ...(attachmentDrafts[key] ?? [])])]
                }
                draftLoading = false
            })
            // Resize the textarea to fit the cleared/loaded text (height is
            // updated imperatively, not reactively to messageInput).
            await tick()
            if (active) updateInputSizeAll()
        })()
        return () => {
            active = false
            untrack(() => {
                const files = attachmentDrafts[key]
                // Switching back before load resolves must not clear the saved draft.
                if (!screenRest.resting && (!draftLoading || messageInput || messageInputTranslate || files?.length)) {
                    void flushChatDraft(chaId, chatId, { m: messageInput, t: messageInputTranslate, files })
                }
                delete attachmentDrafts[key]
            })
        }
    })

    // Debounced save while typing (each write is a network round-trip, so it is
    // coalesced). Suppressed during the initial load to avoid racing it.
    $effect(() => {
        const chaId = draftChaId
        const chatId = draftChatId
        const m = messageInput
        const t = messageInputTranslate
        if (!chaId || !chatId || draftLoading || screenRest.resting) return
        scheduleSaveChatDraft(chaId, chatId, { m, t, files: fileInput })
    })

    // Best-effort persist on tab hide / unload (refresh, app switch): the
    // unmount cleanup above does not fire on a hard page teardown.
    $effect(() => {
        const onHide = () => { if (document.visibilityState === 'hidden') persistDraftNow() }
        const onPageHide = () => persistDraftNow()
        document.addEventListener('visibilitychange', onHide)
        window.addEventListener('pagehide', onPageHide)
        return () => {
            document.removeEventListener('visibilitychange', onHide)
            window.removeEventListener('pagehide', onPageHide)
        }
    })

    /** Await hydration of active chat. Returns full Chat or null on failure. */
    async function ensureActiveChatReady(selectedChar = $selectedCharID): Promise<ChatData | null> {
        const char = DBState.db.characters[selectedChar]
        if (!char) return null
        const chat = char.chats[char.chatPage]
        if (!chat) return null
        if (!chat._placeholder) return chat
        return await ensureCurrentChatReady(char.chats, char.chatPage, char.chaId)
    }

    // The load that failed never applied this chat's saved toggles (the
    // select/change paths do that only on success), so apply them here.
    async function retryChatLoad() {
        const char = DBState.db.characters[$selectedCharID]
        const chatId = char?.chats[char.chatPage]?.id
        const hydrated = await ensureActiveChatReady().catch(() => null)
        const now = DBState.db.characters[$selectedCharID]
        if (hydrated && now?.chaId === char?.chaId && now?.chats[now.chatPage]?.id === chatId) {
            loadTogglesFromChat(hydrated)
        }
    }

    async function scrollToBottom(end = false) {
        if (inHistory && $editingTurns) return notifyWarning(language.finishChatEdit)
        releasePage?.()
        const id = ++jumpId
        isScrollingToMessage = false
        if (inHistory) {
            requested = latestWindow(getInitialChatLoadPages(DBState.db))
            await tick()
        }
        if (id !== jumpId || !viewport) return
        if (end) {
            viewport.scrollTop = 0
            showNewMessageButton = false
        } else chatsInstance?.scrollToLatestMessage()
    }

    async function readPage(direction: 'older' | 'newer') {
        const scroller = viewport
        if (!scroller || turning || chatsStaging || isScrollingToMessage || captureRange || $editingTurns) return
        const next = pageWindow(historyTotal, requested, getAdditionalChatLoadPages(DBState.db), direction)
        if (next === requested) return
        // Removing the far end of a column-reverse list shifts its origin.
        // Keep a real overlapping row at the same screen Y, also on touch
        // devices where normal scroll anchoring yields during a gesture.
        const rows = scroller.querySelectorAll<HTMLElement>('[data-risu-row]')
        const edge = scroller.getBoundingClientRect().top + 4
        const index = pickTopEdgeIndex(rows.length, i => rows[i].getBoundingClientRect().bottom, edge)
        const after = messageRange(historyTotal, next)
        const kept = Math.max(after.start, Math.min(after.end - 1, Number(rows[index]?.dataset.risuRow ?? range.start)))
        const row = scroller.querySelector<HTMLElement>('[data-risu-row="' + kept + '"]')
        const y = row && row.getBoundingClientRect().top - scroller.getBoundingClientRect().top
        const oldEnd = range.end
        releasePage?.()
        const unlock = suspendScrollAnchor()
        const id = jumpId
        turning = true
        try {
            requested = next
            await tick()
            if (id === jumpId && row?.isConnected && y !== undefined) {
                if (direction === 'newer') {
                    const newRows = Array.from(scroller.querySelectorAll<HTMLElement>('[data-risu-row]')).filter(el => Number(el.dataset.risuRow) >= oldEnd)
                    releasePage = holdPage(scroller, row, y, newRows)
                } else {
                    scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - y
                }
            }
        } finally {
            unlock()
            requestAnimationFrame(() => { turning = false })
        }
    }

    function bumpScrollNav() {
        showScrollNav = true
        if (scrollNavTimer) clearTimeout(scrollNavTimer)
        scrollNavTimer = setTimeout(() => { showScrollNav = false }, 1500)
    }

    function getLoadedMessages(container: HTMLElement) {
        return Array.from(container.querySelectorAll('[data-chat-index]'))
            .map(el => ({ el: el as HTMLElement, idx: parseInt(el.getAttribute('data-chat-index')!) }))
            .sort((a, b) => a.idx - b.idx)
    }

    // Top of currently loaded messages (no force-load of older pages).
    function scrollToLoadedTop() {
        const container = document.querySelector('.default-chat-screen') as HTMLElement | null
        if (!container) return
        const messages = getLoadedMessages(container)
        if (messages.length === 0) return
        scrollWithinContainer(messages[0].el, container, { block: 'start', behavior: 'smooth' })
    }

    // Literal bottom of the scroll (end of the latest message).
    function scrollToLoadedBottom() {
        if (inHistory) { void scrollToBottom(true); return }
        const container = document.querySelector('.default-chat-screen') as HTMLElement | null
        if (!container) return
        const messages = getLoadedMessages(container)
        if (messages.length === 0) return
        scrollWithinContainer(messages[messages.length - 1].el, container, { block: 'end', behavior: 'smooth' })
    }

    function navigateMessage(direction: 'prev' | 'next') {
        const container = document.querySelector('.default-chat-screen') as HTMLElement | null
        if (!container) return
        const messages = Array.from(container.querySelectorAll('[data-chat-index]'))
            .map(el => ({ el: el as HTMLElement, idx: parseInt(el.getAttribute('data-chat-index')!) }))
            .sort((a, b) => a.idx - b.idx)
        if (messages.length === 0) return

        const containerRect = container.getBoundingClientRect()
        const threshold = 30

        // Find the message currently at the top of the viewport
        let current = messages[0]
        for (const msg of messages) {
            const rect = msg.el.getBoundingClientRect()
            if (rect.bottom > containerRect.top + threshold) {
                current = msg
                break
            }
        }

        const currentRect = current.el.getBoundingClientRect()

        if (direction === 'prev') {
            const topVisible = currentRect.top >= containerRect.top - threshold
            if (!topVisible) {
                // Current message top is hidden → scroll to its start
                scrollWithinContainer(current.el, container, { block: 'start', behavior: 'smooth' })
            } else {
                // Already at top → go to previous message start
                const prev = messages.find(m => m.idx === current.idx - 1)
                if (prev) {
                    scrollWithinContainer(prev.el, container, { block: 'start', behavior: 'smooth' })
                } else if (range.start > 0) void scrollToMessage(range.start - 1)
            }
        } else {
            const bottomVisible = currentRect.bottom <= containerRect.bottom + threshold
            if (!bottomVisible) {
                // Current message bottom is hidden → scroll to its end
                scrollWithinContainer(current.el, container, { block: 'end', behavior: 'smooth' })
            } else {
                // Already see the end → go to next message start
                const next = messages.find(m => m.idx === current.idx + 1)
                if (next) {
                    scrollWithinContainer(next.el, container, { block: 'start', behavior: 'smooth' })
                } else if (inHistory) void scrollToMessage(range.end)
            }
        }
    }
    $effect(() => {
        if(ScrollToMessageStore.value !== -1 && currentChatReady && viewport){
            const index = ScrollToMessageStore.value
            ScrollToMessageStore.value = -1
            untrack(() => { void scrollToMessage(index) })
        }
    })

    async function scrollToMessage(index: number) {
        if (devDebugMode.enabled && index === -1 && viewport && !captureRange) {
            const scroller = viewport
            if (range.start > 0) {
                requested = focusWindow(historyTotal, 0)
                await tick()
            }
            const greetingEl = scroller.querySelector<HTMLElement>('[data-chat-index="-1"]')
            if (greetingEl) {
                scrollWithinContainer(greetingEl, scroller, { block: 'start', behavior: 'smooth' })
                greetingEl.classList.add('ring-2', 'ring-primary')
                setTimeout(() => greetingEl.classList.remove('ring-2', 'ring-primary'), 2000)
            }
            return
        }
        if (!Number.isSafeInteger(index) || index < 0 || index >= currentChat.length || !viewport || captureRange) return
        if ($editingTurns && (index < range.start || index >= range.end)) return notifyWarning(language.finishChatEdit)
        const target = currentChat[index]?.chatId
        if (index >= historyTotal) {
            chatFoldedState.data = null
            await tick()
            if (target !== currentChat[index]?.chatId) return
        }
        releasePage?.()
        const id = ++jumpId
        const scroller = viewport
        const active = () => id === jumpId && scroller?.isConnected && currentChat[index]?.chatId === target
        const releaseAnchor = suspendScrollAnchor()
        const waiting = new AbortController()
        let releaseReveal = () => {}
        isScrollingToMessage = true
        try {
            // A search near the beginning of a 10,000-turn chat must not
            // mount 9,999 unrelated Svelte roots to find its target.
            if (index < range.start || index >= range.end || chatsStaging) {
                requested = focusWindow(historyTotal, index)
                await tick()
            }
            let element: HTMLElement | null = null
            for (let attempt = 0; attempt < 40 && active(); attempt++) {
                element = scroller.querySelector<HTMLElement>('[data-chat-index="' + index + '"]')
                if (element) break
                await sleep(25)
            }
            if (!active() || !element) return
            const row = element
            releaseReveal = revealMessage(row)
            const align = () => {
                if (active() && row.isConnected) scrollWithinContainer(row, scroller, { block: 'start', behavior: 'instant' })
            }
            align()
            await tick()
            // Only nearby images can move the target before paint. Keep the
            // existing image load/error handlers and never block on lazy art.
            const nearby = Array.from(scroller.querySelectorAll<HTMLImageElement>('[data-risu-row] img')).filter(img => {
                const i = Number(img.closest<HTMLElement>('[data-risu-row]')?.dataset.risuRow)
                return !img.complete && img.loading !== 'lazy' && Math.abs(i - index) <= 3 && !insideSkipped(img)
            })
            if (nearby.length) {
                const loaded = nearby.map(img => new Promise<void>(resolve => {
                    const done = () => resolve()
                    const opts = { signal: waiting.signal, once: true }
                    img.addEventListener('load', done, opts)
                    img.addEventListener('error', done, opts)
                    if (img.complete) resolve()
                }))
                await Promise.race([Promise.all(loaded), sleep(350)])
            }
            await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
            if (!active() || !row.isConnected) return
            align()
            row.classList.add('ring-2', 'ring-primary')
            setTimeout(() => row.classList.remove('ring-2', 'ring-primary'), 2000)
        } finally {
            waiting.abort()
            if (id === jumpId) isScrollingToMessage = false
            releaseAnchor()
            releaseReveal()
        }
    }

    // "Continue" needs a last message from the character. Read with guards:
    // this runs while drawing, and a throw there can freeze the screen
    // (src/lib/UI/RenderGuard/renderGuard.ts).
    function continueDisabled(): boolean {
        const char = DBState.db.characters[$selectedCharID]
        const msgs = char?.chats?.[char.chatPage]?.message
        return !msgs || msgs.length < 2 || msgs[msgs.length - 1]?.role !== 'char'
    }

    async function send(){
        if (devDebugMode.enabled && messageInput.trim().startsWith('/')) {
            const outcome = await tryHandleSlashCommand()
            if (outcome === 'handled') return
        }
        return sendMain(false)
    }
    async function sendContinue(){
        return sendMain(true)
    }

    // Multi-finger tap shortcut "continue response": same guard as the menu item.
    $effect(() => {
        const onContinue = () => {
            const msgs = DBState.db.characters[$selectedCharID]?.chats[DBState.db.characters[$selectedCharID].chatPage]?.message
            if (!msgs || msgs.length < 2 || msgs[msgs.length - 1].role !== 'char') return
            void sendContinue()
        }
        window.addEventListener(CONTINUE_RESPONSE_EVENT, onContinue)
        return () => window.removeEventListener(CONTINUE_RESPONSE_EVENT, onContinue)
    })

    // 0.8.5: replies for different chats can generate at once. A Send is
    // refused when this chat is already generating (or preparing a send),
    // when presetChain is on and another chat is generating (presetChain
    // switches the global preset per send, which would change the other
    // send's preset mid-way), or when MAX_CONCURRENT_GENERATIONS replies
    // already generate or are being prepared. A refused Send must say so: a
    // silent return reads as a dead Send button.
    async function sendRefused(genKey: string): Promise<boolean> {
        const states = $generationStates
        const preparing = $preparingGenerations
        const sameChat = states.has(genKey) || preparing.has(genKey)
        const presetBlocked = !sameChat && !!DBState.db.presetChain && !!otherLiveGeneration(genKey, states)
        const full = !sameChat && !presetBlocked && !generationSlotAvailable(genKey, states, preparing)
        if(!sameChat && !presetBlocked && !full) return false
        // Throttled (Enter auto-repeat re-enters here every keydown) and
        // skipped while a modal is up: notifyInfo clears transitional
        // alerts, which would dismiss an unrelated alertWait.
        const now = Date.now()
        if($alertStore.type !== 'none' || now - lastBlockedSendToastAt <= 1000){
            return true
        }
        lastBlockedSendToastAt = now
        if(sameChat){
            notifyInfo(language.errors.chatStillGenerating)
            return true
        }
        // What blocks is in another chat, whose Stop button is not on
        // screen. Once it has run for a while it may be stuck (#85): offer
        // to stop it (the oldest) from here instead of forcing a reload.
        const oldest = [...states.entries()]
            .filter(([key, entry]) => key !== genKey && entry.kind === 'live')
            .sort((a, b) => a[1].startedAt - b[1].startedAt)[0]
        if(oldest && now - oldest[1].startedAt > BLOCKED_SEND_STOP_OFFER_MS){
            const question = presetBlocked ? language.errors.otherChatGenerationStopConfirm : language.errors.tooManyGenerationsStopConfirm
            if(await alertConfirm(question)){
                stopGeneration(oldest[0], { onForceReleased: onGenerationForceReleased })
            }
            return true
        }
        notifyInfo(presetBlocked ? language.errors.otherChatGenerating : language.errors.tooManyGenerations)
        return true
    }

    // Character and chat name of a chat key, for the notices below.
    function chatLabelOf(chatKey: string): string {
        for (const char of DBState.db.characters ?? []) {
            const chat = char?.chats?.find((c) => c?.id === chatKey)
            if (chat) return chat.name ? `${char.name} · ${chat.name}` : `${char.name}`
        }
        return ''
    }

    // While this chat's send (or its input step) waits to start because
    // another chat's work holds the send lock, say so once it has waited a
    // few seconds and offer to stop that work: a send stuck while holding the
    // lock would otherwise keep this chat waiting silently. Only a wait to
    // start counts (laneWaitOf), not a running send waiting for its turn
    // between pieces of its reply; each wait is announced once, and the stop
    // happens only if that same wait, behind that same chat, still waits
    // when the user answers. Returns a cancel function.
    const TURN_WAIT_NOTICE_MS = 5000
    function watchTurnWait(genKey: string): () => void {
        let cancelled = false
        const announced = new WeakSet<object>()
        const timer = setInterval(async () => {
            if (cancelled) return
            const wait = laneWaitOf(genKey)
            if (!wait || !wait.holderGenKey || announced.has(wait.wait)) return
            if (Date.now() - wait.since < TURN_WAIT_NOTICE_MS || $alertStore.type !== 'none') return
            announced.add(wait.wait)
            const holderKey = wait.holderGenKey
            const msg = language.errors.waitingForOtherChat.replace('{name}', chatLabelOf(holderKey) || '?')
            const holderGenerating = get(generationStates).has(holderKey)
            const holderPreparing = get(preparingGenerations).has(holderKey)
            if (!holderGenerating && !holderPreparing) {
                notifyInfo(msg)
                return
            }
            if (!await alertConfirm(msg + '\n\n' + language.errors.waitingForOtherChatStop)) return
            const still = laneWaitOf(genKey)
            if (cancelled || still?.wait !== wait.wait || !isStillWaiting(wait.wait) || still.holderGenKey !== holderKey) return
            if (get(generationStates).has(holderKey)) {
                stopGeneration(holderKey, { onForceReleased: onGenerationForceReleased })
            }
            else {
                stopPreparing(holderKey, { onForceReleased: onGenerationForceReleased })
            }
        }, 1000)
        return () => { cancelled = true; clearInterval(timer) }
    }

    async function sendMain(continueResponse:boolean) {
        // The chat Send was pressed in, taken now: everything below writes
        // there and the send replies there, even when the user opens another
        // chat meanwhile (0.8.5: that chat can send too). Nothing below reads
        // the selection again.
        const selectedChar = $selectedCharID
        const shownChar = DBState.db.characters[selectedChar]
        if(!shownChar) return
        const target: SendTargetRef = { chaId: shownChar.chaId, chatId: shownChar.chats?.[shownChar.chatPage]?.id }
        const targetIndex = { charIndex: selectedChar, chatIndex: shownChar.chatPage }
        const genKey = chatGenKey(target.chatId)
        if(await sendRefused(genKey)) return
        // Holds a slot from now on and shows this chat as working; Stop
        // cancels it while it waits for its turn (abortChat).
        const prep = beginPreparing(genKey)
        if(!prep) return
        if (inHistory && target.chatId === currentChatSlot?.id) void scrollToBottom(true)
        // Toggle values, text and attachments as they are now: opening
        // another chat loads that chat's toggles and composer draft.
        const toggles = snapshotPromptToggles()
        const draftOwner = { chaId: draftChaId, chatId: draftChatId }
        let input = messageInput
        const sentKey = attachmentKey
        const sentFiles = fileInput.slice()
        const sentDraft = { m: messageInput, t: messageInputTranslate, files: sentFiles }
        for(const file of sentFiles){
            input += `{{inlayed::${file}}}`
        }
        // Clears the composer only while it still shows this chat.
        const clearComposer = () => {
            if (draftChaId !== draftOwner.chaId || draftChatId !== draftOwner.chatId || draftLoading) {
                removeChatDraft(draftOwner.chaId, draftOwner.chatId, sentDraft)
                return
            }
            const remaining = afterSend({ m: messageInput, t: messageInputTranslate, files: fileInput }, sentDraft)
            messageInput = remaining.m
            messageInputTranslate = remaining.t
            if (remaining.files?.length) attachmentDrafts[sentKey] = remaining.files
            else delete attachmentDrafts[sentKey]
            if (remaining.m || remaining.t || remaining.files?.length) {
                void flushChatDraft(draftOwner.chaId, draftOwner.chatId, remaining)
            } else removeChatDraft(draftOwner.chaId, draftOwner.chatId)
        }

        const stopWatching = watchTurnWait(genKey)
        try{
            const activeChat = await ensureActiveChatReady(selectedChar)
            if(!activeChat) return

            // Input trigger, editinput script and commands read "the current
            // chat": they run in this chat's turn at the send lock, like the
            // send itself (generationPin.runPinned).
            let next: 'send' | 'done'
            // Stop that this work does not heed (a stuck input trigger)
            // force-releases it by this id (stopPreparing).
            const prepId = preparingIdOf(genKey, prep)
            if(prepId) tagLaneGeneration(target, targetIndex, prepId)
            try {
                // The input step (command, input trigger, editinput, the
                // user's message): src/ts/process/sendInput.ts.
                next = await runPinned(target, targetIndex, toggles, (hold) => runSendInputStep(hold, input, target, targetIndex, clearComposer), null, prep.signal)
            } catch (error) {
                // Stopped while it waited for its turn, or force-released while
                // its input step hung: nothing was written, the text stays in
                // the composer.
                if(error instanceof LaneReleasedError) return
                throw error
            }
            if(next !== 'send') return
            // Stopped while the input trigger ran: the message is in, no reply.
            if(prep.signal.aborted) return

            await sleep(10)
            updateInputSizeAll()
            endPreparing(genKey, prep)
            stopWatching()
            await sendChatMain(continueResponse, target, targetIndex, toggles)
        }
        finally{
            stopWatching()
            endPreparing(genKey, prep)
        }
    }

    // Fullscreen compose mode: the same messageInput, just shown in a full-screen
    // editor. Enter inserts a newline (no send); sending is via the Send button.
    let composerFullscreen = $state(false)
    let fullscreenEle:HTMLTextAreaElement = $state()
    // Lift the chat layer above the docked sidebar while the editor is open (see ChatScreen).
    $effect(() => {
        if (composerFullscreen) return holdChatEditorOverlay()
    })
    $effect(() => {
        if (composerFullscreen && fullscreenEle) {
            const el = fullscreenEle
            requestAnimationFrame(() => {
                el.focus()
                el.selectionStart = el.selectionEnd = el.value.length
            })
        }
    })
    async function exitFullscreen(){
        composerFullscreen = false
        persistDraftNow()   // checkpoint the draft on return from the expanded composer
        await tick()   // let the inline composer re-measure with the latest text
        updateInputSizeAll()
        updateInputTransateMessage(false)
    }
    function sendFullscreen(){
        composerFullscreen = false
        send()
    }

    // With an empty input (and no attachments) and the last message being the
    // user's, pressing send doesn't add a new message — it regenerates a reply
    // to that last message. Surface that as a reroll affordance.
    const willResend = $derived.by(() => {
        if (messageInput !== '' || fileInput.length > 0) return false
        const cha = DBState.db.characters[$selectedCharID]
        if (!cha) return false
        const msgs = cha.chats?.[cha.chatPage]?.message
        if (!msgs || msgs.length === 0) return false
        return msgs[msgs.length - 1].role === 'user'
    })

    function getLastCharMsg() {
        return lastCharMsgOf(DBState.db.characters[$selectedCharID]?.chats[DBState.db.characters[$selectedCharID].chatPage]?.message)
    }

    function lastCharMsgOf(msgs: Message[] | undefined) {
        if (!msgs || msgs.length === 0) return null
        for (let i = msgs.length - 1; i >= 0; i--) {
            if (msgs[i]?.role === 'char' && !msgs[i].isComment && !msgs[i].disabled) return msgs[i]
        }
        return null
    }

    async function reroll() {
        // Per chat (0.8.5): another chat generating does not block this one.
        if(currentChatGenerating) return
        if(await sendRefused(currentChatGenKey())) return
        const lastMsg = getLastCharMsg()
        if (!lastMsg) return

        // Save existing swipes before clone replaces the array
        const savedSwipes = lastMsg.swipes ? [...lastMsg.swipes] : [lastMsg.data]

        // Generate new response
        // Preserve trailing comment/disabled messages (e.g. branch comments)
        // The click waits a tick (Chat.svelte): the chat may be gone or shorter by now.
        const selectedChar = DBState.db.characters[$selectedCharID]
        const sourceMessages = selectedChar?.chats?.[selectedChar.chatPage]?.message
        if (!Array.isArray(sourceMessages)) return
        let cha = safeStructuredClone(sourceMessages)
        const originalMessages = safeStructuredClone(cha)
        if(cha.length === 0) return
        openMenu = false

        const trailingComments = []
        while(cha.length > 0 && (cha[cha.length - 1]?.isComment || cha[cha.length - 1]?.disabled)) {
            trailingComments.unshift(cha.pop())
        }

        if(cha.length === 0) return
        const saying = cha[cha.length - 1]?.saying
        let sayingQu = 2
        while(cha[cha.length - 1]?.role !== 'user'){
            // No user message left to reply to: nothing to reroll (this used
            // to end in a TypeError on .role before anything was changed).
            if(cha.length === 0) return
            if(cha[cha.length - 1].saying === saying){
                sayingQu -= 1
                if(sayingQu === 0) break
            }
            let msg = cha.pop()
            if(!msg) return
        }
        DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message = cha
        // The chat being rerolled, by id: the user may open another chat or
        // character while the reply generates (0.7.2), so the finishing steps
        // below must not read the selection again.
        const rerollChar = DBState.db.characters[$selectedCharID]
        const rerollRef = { chaId: rerollChar?.chaId, chatId: rerollChar?.chats?.[rerollChar.chatPage]?.id }
        const rerollIndex = { charIndex: $selectedCharID, chatIndex: rerollChar?.chatPage ?? -1 }
        const generated = await sendChatMain(false, rerollRef, rerollIndex, snapshotPromptToggles())

        const found = locateSendTarget(DBState.db.characters ?? [], rerollRef, rerollIndex)
        const rerolledChat = found ? DBState.db.characters[found.charIndex]?.chats?.[found.chatIndex] : null
        if (!rerolledChat) return
        const currentMsgs = rerolledChat.message

        // If generation failed, restore original messages
        if (!generated) {
            rerolledChat.message = originalMessages
            return
        }

        // Restore trailing comments after the new message
        if (trailingComments.length > 0) {
            currentMsgs.push(...trailingComments)
            rerolledChat.message = currentMsgs
        }

        // Save new response to swipes
        const newLastMsg = lastCharMsgOf(rerolledChat.message)
        if (newLastMsg && !newLastMsg.swipes) {
            newLastMsg.swipes = [...savedSwipes, newLastMsg.data]
            newLastMsg.swipeId = newLastMsg.swipes.length - 1
        }
    }

    async function unReroll() {
        if(currentChatGenerating) return
        const lastMsg = getLastCharMsg()
        if (!lastMsg || !lastMsg.swipes || lastMsg.swipeId === undefined) return

        lastMsg.swipeId = lastMsg.swipeId <= 0 ? lastMsg.swipes.length - 1 : lastMsg.swipeId - 1
        lastMsg.data = lastMsg.swipes[lastMsg.swipeId]
        if (!isDevDebugMode()) DBState.db.characters[$selectedCharID].reloadKeys += 1
    }

    function nextSwipe() {
        const lastMsg = getLastCharMsg()
        if (!lastMsg || !lastMsg.swipes || lastMsg.swipeId === undefined) return

        lastMsg.swipeId = lastMsg.swipeId >= lastMsg.swipes.length - 1 ? 0 : lastMsg.swipeId + 1
        lastMsg.data = lastMsg.swipes[lastMsg.swipeId]
        if (!isDevDebugMode()) DBState.db.characters[$selectedCharID].reloadKeys += 1
    }

    function deleteSwipe() {
        const lastMsg = getLastCharMsg()
        if (!lastMsg || !lastMsg.swipes || lastMsg.swipes.length <= 1) return

        const chara = DBState.db.characters[$selectedCharID]
        const chat = chara?.chats?.[chara.chatPage]
        if (chara && chat) {
            pushChatUndo(chara.chaId, chat.id, chat.message, DBState.db.language === 'ko' ? '스와이프 삭제' : 'Swipe deleted')
        }

        const idx = lastMsg.swipeId ?? 0
        lastMsg.swipes.splice(idx, 1)

        if (idx >= lastMsg.swipes.length) {
            lastMsg.swipeId = lastMsg.swipes.length - 1
        }
        lastMsg.data = lastMsg.swipes[lastMsg.swipeId]

        if (lastMsg.swipes.length === 1) {
            delete lastMsg.swipes
            delete lastMsg.swipeId
        }
        if (!isDevDebugMode()) DBState.db.characters[$selectedCharID].reloadKeys += 1
    }

    // The abort controller lives in the per-chat generation-state registry so
    // the Stop button aborts the generation of the chat it is shown for (not
    // whatever this screen instance last started). See generationState.ts.
    function currentChatGenKey(){
        const char = DBState.db.characters[$selectedCharID]
        return chatGenKey(char?.chats?.[char.chatPage]?.id)
    }

    // Stop affordance is per-chat: shown when the CURRENTLY SELECTED chat has
    // a generation entry (live or background), so the button always targets
    // the chat it is rendered for — generate in A, switch to B, and B shows
    // Send while A (revisited) still shows a working Stop. Recomputes on chat
    // switch because currentChatGenKey reads the selected char/chatPage.
    let currentChatGenerating = $derived($generationStates.has(currentChatGenKey()))
    // Send pressed here and still being prepared (it may wait for another
    // chat's send to let go of the send lock): shown as working, Stop cancels it.
    let currentChatPreparing = $derived($preparingGenerations.has(currentChatGenKey()))
    $effect(() => {
        if (!currentChatReady || !currentChatSlot.id) return
        const chat = currentChatSlot
        return untrack(() => enterMeaning(chat))
    })
    $effect(() => {
        if (!currentChatReady || !currentChatSlot.id || currentChatGenerating || currentChatPreparing || screenRest.resting || screenRest.switching) return
        const chat = currentChatSlot
        // A completed reply and a notebook edit can both change the index.
        // Don't subscribe the chat screen to each individual message.
        void chat.postMemory
        return untrack(() => scheduleMeaning(chat))
    })
    const draftBlocked = $derived(draftLoading || currentChatGenerating || currentChatPreparing ||
        $editingTurns > 0 || $pendingAttachments > 0 || screenRest.resting || screenRest.switching)

    // target / targetIndex / toggles: the chat Send was pressed in and its
    // toggles then (sendMain, reroll). Without them: the chat on screen now.
    async function sendChatMain(continued:boolean = false, target?: SendTargetRef, targetIndex?: { charIndex: number, chatIndex: number }, toggles?: Record<string, string>) {

        const genKey = target ? chatGenKey(target.chatId) : currentChatGenKey()
        if (genKey === currentChatGenKey()) messageInput = ''
        // Mirror sendChat's per-chat guard BEFORE any side effects: a blocked
        // send must not run the unconditional conclude below, which would tear
        // down the RUNNING generation's guard entry and tombstone (e.g. Enter
        // pressed while an auto-resume is streaming).
        if ($generationStates.has(genKey)) {
            return false
        }
        const abortController = new AbortController()
        registerAbort(genKey, abortController)
        let generated = false
        // It may wait for its turn behind another chat's send (generationPin).
        const stopWatching = watchTurnWait(genKey)
        try {
            generated = await sendChat(-1, {
                signal:abortController.signal,
                continue:continued,
                target,
                targetIndex,
                toggles,
                fromUser: true,
            })
        } catch (error) {
            // Stop's own abort, come back as an error: the user stopped it,
            // nothing failed (no dialog over the screen).
            if (isStoppedError(error, abortController.signal)) {
                console.warn('[sendChat] stopped:', error)
            } else {
                console.error(error)
                // Raised outside the send's turn: name the reply it ended.
                alertGenerationError(genKey, error, alertError)
            }
        }
        stopWatching()
        // Refused before it started (no entry: a cap or presetChain check in
        // sendChat): nothing concluded, no sound.
        if(!get(generationStates).has(genKey)){
            endGeneration(genKey, { controller: abortController })
            return generated
        }
        // Owner-scoped: after a forced release (stopGeneration) this send may
        // conclude long after a newer send took the chat; leave that one alone.
        if(!endGeneration(genKey, { controller: abortController })){
            return generated
        }
        // Send concluded on THIS client (success, failure or abort alike) —
        // drop the resumable-send tombstone so no later boot re-runs it.
        clearPendingSend(genKey)
        // The OS plays the background chime, respecting user sound settings.
        if(DBState.db.playMessage && !(document.hidden && mobileShell() && replyAlerts(DBState.db))){
            playNotificationSound(DBState.db.messageSound, DBState.db.messageSoundVolume)
        }
        return generated
    }

    // Auto-resume of an interrupted send (pendingSends.ts): discovery flags a
    // chat whose send died mid-pipeline with no recoverable response; opening
    // that chat re-runs the send once, as if the user pressed send again on
    // the same conversation tail. Unlike sendChatMain this must NOT touch
    // messageInput (a typed draft survives) and adds no new user message —
    // the original one is already the chat's last message.
    //
    // Everything is revalidated at execution time (a macrotask after the
    // effect): the selection must still point at the flagged chat, nothing may
    // be generating, the chat must still end on the user's turn, and the
    // server-side CLAIM must succeed — the atomic claim is what makes the
    // re-run at-most-once across devices, tabs and reloads.
    async function resumeInterruptedSend(chatId: string) {
        // Other chats' replies may generate meanwhile (0.8.5), within the
        // concurrency cap.
        if (currentChatGenKey() !== chatId || $generationStates.has(chatId) || !resumeAllowed(chatId)) {
            // Not runnable right now (selection moved / something generating)
            // but not concluded either — restore the flag so returning to the
            // chat can retry without waiting for another discovery pass (and
            // without a duplicate notice).
            markResumable(chatId)
            return
        }
        const char = DBState.db.characters[$selectedCharID]
        const chat = char?.chats?.[char.chatPage]
        const last = chat?.message?.[chat.message.length - 1]
        if (!last || last.role !== 'user') return        // tail changed — concluded
        if (!await claimPendingSend(chatId)) return      // another client won (or server unreachable)
        if (currentChatGenKey() !== chatId || $generationStates.has(chatId) || !resumeAllowed(chatId)) return
        // Named now: the send must stay with this chat if the user moves on.
        const target: SendTargetRef = { chaId: char?.chaId, chatId: chat?.id }
        const targetIndex = { charIndex: $selectedCharID, chatIndex: char?.chatPage ?? -1 }
        const abortController = new AbortController()
        registerAbort(chatId, abortController)
        try {
            await sendChat(-1, { signal: abortController.signal, target, targetIndex, toggles: snapshotPromptToggles(), fromUser: true })
        } catch (error) {
            console.error(error)
        }
        if(endGeneration(chatId, { controller: abortController })){
            clearPendingSend(chatId)
        }
    }

    // A resume is a send: within the concurrency cap, and not beside another
    // chat's send while presetChain is on (see sendRefused). Silent: it is
    // retried when the blocking reply ends.
    function resumeAllowed(chatId: string): boolean {
        const states = $generationStates
        if (DBState.db.presetChain && otherLiveGeneration(chatId, states)) return false
        return generationSlotAvailable(chatId, states)
    }

    // One-shot via takeResumable; the timeout escapes the effect before the
    // send mutates tracked state.
    $effect(() => {
        const char = DBState.db.characters[$selectedCharID]
        const chatId = char?.chats?.[char.chatPage]?.id
        if (!chatId || !$resumableSends.has(chatId)) return
        if ($generationStates.has(chatGenKey(chatId))) return
        // Waits while it would not fit beside the replies generating in other
        // chats; re-runs when one ends ($generationStates changes).
        if (!resumeAllowed(chatGenKey(chatId))) return
        if (!takeResumable(chatId)) return
        setTimeout(() => { void resumeInterruptedSend(chatId) }, 0)
    })

    function abortChat(){
        const key = currentChatGenKey()
        // Still preparing (waiting for its turn, or its input trigger runs):
        // force-released after a grace period if it does not stop.
        stopPreparing(key, { onForceReleased: onGenerationForceReleased })
        stopGeneration(key, { onForceReleased: onGenerationForceReleased })
    }

    // Stop was pressed but the generation never wound down (#85): its entry
    // was dropped so sending works again. The stuck send is over for the
    // user, so its resumable tombstone goes too.
    function onGenerationForceReleased(chatKey: string){
        clearPendingSend(chatKey)
        notifyWarning(language.errors.generationForceReleased)
    }

    let { userIconPortrait, currentUsername, userIcon } = $derived.by(() => {
        const bindedPersona = DBState?.db?.characters?.[$selectedCharID]?.chats?.[DBState?.db?.characters?.[$selectedCharID]?.chatPage]?.bindedPersona

        if(bindedPersona){
            const persona = DBState.db.personas.find((p) => p.id === bindedPersona)
            if(persona){
                return {
                    currentUsername: persona.name,
                    userIconPortrait: persona.largePortrait,
                    userIcon: persona.icon
                }
            }
        }

        const selectedPersonaIndex = DBState.db.selectedPersona
        return {
            currentUsername: DBState.db.username,
            userIconPortrait: DBState.db.personas[selectedPersonaIndex].largePortrait,
            userIcon: DBState.db.personas[selectedPersonaIndex].icon
        }
    })

    let inputHeight = $state("44px")
    let multiline = $state(false)
    let inputOverflow = $state(false)
    let inputEle:HTMLTextAreaElement = $state()
    let inputTranslateHeight = $state("44px")
    let inputTranslateEle:HTMLTextAreaElement = $state()

    // Standard theme: composer width follows the configured chat width (matches message cards).
    // Other themes: no width limit (original full-width behavior).
    let isStandardTheme = $derived(DBState.db.theme === '')
    let composerWidthClass = $derived(
        !isStandardTheme ? '' :
        DBState.db.nodeOnlyStandardChatWidth === 'full' ? 'max-w-full' :
        DBState.db.nodeOnlyStandardChatWidth === 'wide' ? 'max-w-6xl' :
        'max-w-3xl'
    )
    // Effective persona name for the input placeholder (chat-bound persona overrides the selected one).
    let greetingSimpleChar = $derived(DBState.db.characters[$selectedCharID] ? createSimpleCharacter(DBState.db.characters[$selectedCharID]) : null)
    let activePersonaName = $derived.by(() => {
        const chat = DBState.db.characters[$selectedCharID]?.chats?.[DBState.db.characters[$selectedCharID]?.chatPage]
        const bound = chat?.bindedPersona ? DBState.db.personas.find(p => p.id === chat.bindedPersona) : null
        return (bound ?? DBState.db.personas[DBState.db.selectedPersona])?.name || 'User'
    })

    function updateInputSizeAll() {
        updateInputSize()
        updateInputTranslateSize()
    }

    function updateInputTranslateSize() {
        if(inputTranslateEle) {
            const prevTransition = inputTranslateEle.style.getPropertyValue('transition')
            const prevPriority = inputTranslateEle.style.getPropertyPriority('transition')
            inputTranslateEle.style.setProperty('transition', 'none', 'important')
            try {
                inputTranslateEle.style.height = "0";
                inputTranslateHeight = (inputTranslateEle.scrollHeight) + "px";
                inputTranslateEle.style.height = inputTranslateHeight
                void inputTranslateEle.offsetHeight
            } finally {
                if(prevTransition) inputTranslateEle.style.setProperty('transition', prevTransition, prevPriority)
                else inputTranslateEle.style.removeProperty('transition')
            }
        }
    }
    // Measure the textarea's content height at a given css width (empty = current
    // flex width), restoring the override afterwards. Caller disables transition.
    function measureHeightAt(cssWidth:string):number {
        const prev = inputEle.style.width
        inputEle.style.height = "0"
        if(cssWidth) inputEle.style.width = cssWidth
        const h = inputEle.scrollHeight
        inputEle.style.width = prev
        return h
    }

    // Width the textarea would have on a single inline row (pill content minus the
    // icon buttons and gaps). Computed from layout-independent sizes — the pill is
    // always full width and the icons are fixed-size — so it does NOT depend on the
    // current `multiline` state. That's what stops the 1↔2 line flip-flop.
    function inlineColWidth():number {
        const pill = inputEle.parentElement
        if(!pill) return 0
        const cs = getComputedStyle(pill)
        const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)
        const gap = parseFloat(cs.columnGap || cs.gap || '0') || 0
        let used = 0, others = 0
        for(const c of Array.from(pill.children) as HTMLElement[]){
            if(c === inputEle) continue
            used += c.offsetWidth
            others++
        }
        return pill.clientWidth - padX - used - gap * others
    }

    function updateInputSize() {
        if(inputEle){
            // Guard against user/theme CSS setting transitions on `*` or `textarea`
            // across the entire measure + final height write + layout commit so a
            // non-zero transition-duration can never inflate `scrollHeight`.
            const prevTransition = inputEle.style.getPropertyValue('transition')
            const prevPriority = inputEle.style.getPropertyPriority('transition')
            inputEle.style.setProperty('transition', 'none', 'important')
            try {
                const col = inlineColWidth()
                const ref = col > 0 ? col + "px" : ""
                // Gemini-style hysteresis: once the text grows past one line it stays
                // multiline until the input is fully cleared. Reflow is therefore a
                // one-way latch (cleared only on empty), so the layout toggle can never
                // feed back into the width measurement and flip-flop 1↔2 lines.
                // Locals instead of re-reading the state just written: a state the
                // effect read and then changed makes it run (and measure) again.
                let isMultiline = multiline
                let inlineHeight: number | undefined
                if(messageInput === ''){
                    isMultiline = false
                } else if(!isMultiline){
                    inlineHeight = measureHeightAt(ref)
                    if(inlineHeight > 50) isMultiline = true
                }
                multiline = isMultiline
                // Height for the width that will actually be shown; a composer that
                // stays inline already measured it above.
                const sh = isMultiline ? measureHeightAt("100%") : (inlineHeight ?? measureHeightAt(ref))
                // Cap the composer at ~60% of the viewport; beyond that it scrolls.
                const maxH = Math.max(44, Math.round((frameHeight || window.innerHeight) * 0.55))
                const height = Math.min(sh, maxH) + "px"
                const heightChanged = height !== inputHeight
                inputHeight = height
                inputEle.style.height = height
                if (!isDevDebugMode() || heightChanged) {
                    void inputEle.offsetHeight
                }
                inputOverflow = sh > maxH
            } finally {
                if(prevTransition) inputEle.style.setProperty('transition', prevTransition, prevPriority)
                else inputEle.style.removeProperty('transition')
            }
        }
    }

    // Typing reaches the composer through bind:value, so this effect is the
    // one place a keystroke measures it (an extra call in oninput measured the
    // same text twice, translate box included). It runs after the DOM update:
    // text set from code (a translation, an inserted sticker or file) is only
    // in the textarea by then, and a pre-effect measured the old text.
    $effect(() => {
        updateInputSize()
    });
    // The translate box is measured after its DOM value updates, which covers
    // both typing in it and a translation written into it.
    $effect(() => {
        messageInputTranslate
        if(inputTranslateEle) untrack(() => updateInputTranslateSize())
    });

    async function updateInputTransateMessage(reverse: boolean) {
        // The menu toggle is hidden while Translator Language is Disabled (''),
        // so a stale useAutoTranslateInput must not keep translating.
        if(!DBState.db.useAutoTranslateInput || DBState.db.translator === ''){
            return
        }
        if(isExpTranslator()){
            if(!reverse){
                messageInputTranslate = ''
                return
            }
            if(messageInputTranslate === '') {
                messageInput = ''
                return
            }
            const lastMessageInputTranslate = messageInputTranslate
            await sleep(1500)
            if(lastMessageInputTranslate === messageInputTranslate){
                translate(reverse ? messageInputTranslate : messageInput, reverse).then((translatedMessage) => {
                    if(translatedMessage){
                        if(reverse)
                            messageInput = translatedMessage
                        else
                            messageInputTranslate = translatedMessage
                    }
                })
            }
            return

        }
        if(reverse && messageInputTranslate === '') {
            messageInput = ''
            return
        }
        if(!reverse && messageInput === '') {
            messageInputTranslate = ''
            return
        }
        translate(reverse ? messageInputTranslate : messageInput, reverse).then((translatedMessage) => {
            if(translatedMessage){
                if(reverse)
                    messageInput = translatedMessage
                else
                    messageInputTranslate = translatedMessage
            }
        })
    }

    async function screenShot() {
        const scroller = viewport
        if (captureController || !scroller || !currentChatReady) return
        if ($editingTurns) return notifyWarning(language.finishChatEdit)
        if (currentChatGenerating || currentChatPreparing) return notifyInfo(language.errors.chatStillGenerating)
        releasePage?.()
        const controller = captureController = new AbortController()
        const signal = controller.signal
        const total = historyTotal
        const chat = currentChatSlot
        const position = scroller.scrollTop
        const release = holdChatEditorOverlay()
        const unlock = suspendScrollAnchor()
        const check = () => {
            if (signal.aborted || !scroller.isConnected || currentChatSlot !== chat || historyTotal !== total) {
                controller.abort()
                throw new DOMException('Capture stopped', 'AbortError')
            }
        }
        captureProgress = 0
        exportingChat.set(true)
        try {
            const { captureChat, captureEnd } = await import('./captureChat')
            async function* visibleBatches() {
                for (let start = 0; start < Math.max(total, 1);) {
                    check()
                    const end = captureEnd(currentChat, start, total)
                    captureRange = { start, end }
                    await tick()
                    const releaseRows = Array.from(scroller.querySelectorAll('[data-risu-row]'), el => revealMessage(el, { around: 0, belowPx: 0 }))
                    try {
                        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
                        for (let i = start === 0 ? -1 : start; i < end; i++) {
                            check()
                            const row = scroller.querySelector<HTMLElement>('.risu-chat[data-chat-index="' + i + '"]')
                            if (!row) throw Error('Missing message during capture')
                            for (let tries = 0; tries < 50 && row.querySelector('[data-risu-art="pending"]'); tries++) {
                                check()
                                await sleep(40)
                            }
                            check()
                            yield row
                            captureProgress = i + 2
                        }
                    } finally { releaseRows.forEach(fn => fn()) }
                    start = end || 1 // empty chat still exports its greeting
                }
            }
            const result = await captureChat(visibleBatches(), signal)
            check()
            await downloadFile('chat-' + v4() + '.' + result.ext, result.file)
            notifySuccess(language.screenshotSaved)
        } catch (error) {
            if (!signal.aborted) {
                console.error(error)
                notifyError(language.savingChatImagesFailed)
            }
        } finally {
            captureRange = null
            exportingChat.set(false)
            await tick()
            if (scroller.isConnected && currentChatSlot === chat) scroller.scrollTop = position
            unlock()
            release()
            captureController = undefined
        }
    }
</script>



<div class="w-full h-full relative rp-thread" style={customStyle} bind:clientHeight={frameHeight}
    style:--composer-height={pinned && composerHeight ? composerHeight + 'px' : '56px'}>
    {#if devDebugMode.enabled}
        <ChatSearchBar
            bind:open={chatSearchOpen}
            initialQuery={chatSearchInitialQuery}
            onClose={() => { chatSearchOpen = false; chatSearchInitialQuery = '' }}
            onJump={(idx) => { void scrollToMessage(idx) }}
        />
        <ReadingModeBar bind:open={readingModeOpen} />
        <RpgStateHud bind:open={rpgHudOpen} hidePinned={chatSearchOpen || readingModeOpen} />
    {/if}
    
    {#if DBState.db.nodeOnlyScrollButtonType !== 'off' && currentChat.length > 0}
        <div
            class="absolute right-3 rp-over-composer z-40 flex flex-col rounded-lg bg-bgcolor/70 backdrop-blur-sm border border-darkborderc border-opacity-30 shadow-lg overflow-hidden transition-opacity duration-300"
            class:opacity-0={!showScrollNav}
            class:pointer-events-none={!showScrollNav}
        >
            {#if DBState.db.nodeOnlyScrollButtonType === 'four'}
                <button
                    class="w-9 h-9 text-textcolor2 hover:text-textcolor hover:bg-darkbg/50 flex items-center justify-center transition-colors"
                    onclick={() => { bumpScrollNav(); scrollToLoadedTop() }}
                >
                    <ChevronsUpIcon size={18} />
                </button>
                <div class="border-t border-darkborderc border-opacity-30"></div>
            {/if}
            <button
                class="w-9 h-9 text-textcolor2 hover:text-textcolor hover:bg-darkbg/50 flex items-center justify-center transition-colors"
                onclick={() => { bumpScrollNav(); navigateMessage('prev') }}
            >
                <ChevronUpIcon size={18} />
            </button>
            <div class="border-t border-darkborderc border-opacity-30"></div>
            <button
                class="w-9 h-9 text-textcolor2 hover:text-textcolor hover:bg-darkbg/50 flex items-center justify-center transition-colors"
                onclick={() => { bumpScrollNav(); navigateMessage('next') }}
            >
                <ChevronDownIcon size={18} />
            </button>
            {#if DBState.db.nodeOnlyScrollButtonType === 'four'}
                <div class="border-t border-darkborderc border-opacity-30"></div>
                <button
                    class="w-9 h-9 text-textcolor2 hover:text-textcolor hover:bg-darkbg/50 flex items-center justify-center transition-colors"
                    onclick={() => { bumpScrollNav(); scrollToLoadedBottom() }}
                >
                    <ChevronsDownIcon size={18} />
                </button>
            {/if}
            {#if historyTotal > 30}
                <div class="border-t border-darkborderc border-opacity-30"></div>
                <button
                    class="w-9 h-9 text-xs font-mono text-textcolor2 hover:text-textcolor hover:bg-darkbg/50 flex items-center justify-center transition-colors"
                    title={DBState.db.language === 'ko' ? '턴 번호로 이동' : 'Jump to turn'}
                    onclick={() => { bumpScrollNav(); jumpOpen = !jumpOpen }}
                >
                    #
                </button>
            {/if}
            {#if devDebugMode.enabled}
                <div class="border-t border-darkborderc border-opacity-30"></div>
                <button
                    class="w-9 h-9 text-textcolor2 hover:text-textcolor hover:bg-darkbg/50 flex items-center justify-center transition-colors"
                    title={DBState.db.language === 'ko' ? '채팅 내 검색 (Ctrl+F)' : 'Find in chat (Ctrl+F)'}
                    onclick={() => { bumpScrollNav(); chatSearchOpen = !chatSearchOpen }}
                >
                    <SearchIcon size={16} />
                </button>
                <div class="border-t border-darkborderc border-opacity-30"></div>
                <button
                    class="w-9 h-9 text-textcolor2 hover:text-textcolor hover:bg-darkbg/50 flex items-center justify-center transition-colors"
                    title={DBState.db.language === 'ko' ? '소설 읽기 · 몰입 모드' : 'Reading mode'}
                    onclick={() => { bumpScrollNav(); readingModeOpen = !readingModeOpen }}
                >
                    <BookOpenIcon size={16} />
                </button>
                <div class="border-t border-darkborderc border-opacity-30"></div>
                <button
                    class="w-9 h-9 text-textcolor2 hover:text-textcolor hover:bg-darkbg/50 flex items-center justify-center transition-colors"
                    title={DBState.db.language === 'ko' ? 'RPG 상태 HUD · 변수 스냅샷' : 'RPG State HUD'}
                    onclick={() => { bumpScrollNav(); rpgHudOpen = !rpgHudOpen }}
                >
                    <SlidersHorizontalIcon size={16} />
                </button>
            {/if}
        </div>
    {/if}

    {#if jumpOpen && historyTotal > 0}
        {#if devDebugMode.enabled}
            <button
                type="button"
                aria-label={language.close}
                class="fixed inset-0 z-40 bg-transparent cursor-default"
                onclick={() => jumpOpen = false}
            ></button>
        {/if}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
            class="absolute right-14 rp-over-composer z-50 flex flex-col gap-2 p-3 rounded-xl bg-bgcolor/95 backdrop-blur border border-darkborderc shadow-xl w-56 text-sm"
            onkeydown={(e) => { if (devDebugMode.enabled && e.key === 'Escape') { jumpOpen = false; e.stopPropagation() } }}
        >
            <div class="flex items-center justify-between text-xs text-textcolor2">
                <span>{DBState.db.language === 'ko' ? `턴 이동 (1–${historyTotal})` : `Jump to turn (1–${historyTotal})`}</span>
                <button class="hover:text-textcolor" onclick={() => jumpOpen = false}><XIcon size={14} /></button>
            </div>
            <div class="flex gap-1.5">
                <input
                    type="number"
                    min="1"
                    max={historyTotal}
                    bind:value={jumpTurnInput}
                    placeholder={`1–${historyTotal}`}
                    class="w-full px-2 py-1 rounded-md border border-darkborderc bg-darkbg text-textcolor text-xs"
                    onkeydown={(e) => {
                        if (e.key === 'Enter') submitTurnJump()
                        else if (devDebugMode.enabled && e.key === 'Escape') { jumpOpen = false; e.stopPropagation() }
                    }}
                />
                <button class="px-2.5 py-1 rounded-md bg-primary text-white text-xs shrink-0" onclick={submitTurnJump}>
                    {DBState.db.language === 'ko' ? '이동' : 'Go'}
                </button>
            </div>
            <div class="flex gap-1.5 text-xs">
                <button class="flex-1 py-1 rounded-md border border-darkborderc hover:bg-darkbg" onclick={() => { jumpOpen = false; void scrollToMessage(0) }}>
                    {DBState.db.language === 'ko' ? '처음 (#1)' : 'First (#1)'}
                </button>
                <button class="flex-1 py-1 rounded-md border border-darkborderc hover:bg-darkbg" onclick={() => { jumpOpen = false; void scrollToBottom(true) }}>
                    {DBState.db.language === 'ko' ? '최신' : 'Latest'}
                </button>
            </div>
        </div>
    {/if}

    {#if inHistory}
        <button class="absolute rp-over-composer left-1/2 -translate-x-1/2 flex items-center gap-2 bg-bgcolor/95 text-textcolor border border-darkborderc rounded-full py-2 px-4 z-40 shadow-lg whitespace-nowrap text-sm"
            data-testid="history-latest" onclick={() => scrollToBottom(true)}>
            <span class="text-xs tabular-nums text-textcolor2">{range.start + 1}–{range.end} / {historyTotal}</span>
            <ArrowDown size={15} />{language.backToLatest}
        </button>
    {/if}
    {#if showNewMessageButton && !inHistory}
        {#if (DBState.db.newMessageButtonStyle === 'bottom-center' || !DBState.db.newMessageButtonStyle)}
            <button class="absolute rp-over-composer left-1/2 -translate-x-1/2 bg-primary text-white px-4 py-2 rounded-full shadow-lg z-50 flex items-center gap-2 hover:bg-primary/90 transition-colors" onclick={() => scrollToBottom()}>
                <ArrowDown size={16} />
                <span>{language.newMessage}</span>
            </button>
        {/if}

        {#if DBState.db.newMessageButtonStyle === 'bottom-right'}
            <button class="absolute rp-over-composer right-4 bg-primary text-white px-4 py-2 rounded-full shadow-lg z-50 flex items-center gap-2 hover:bg-primary/90 transition-colors" onclick={() => scrollToBottom()}>
                <ArrowDown size={16} />
                <span>{language.newMessage}</span>
            </button>
        {/if}

        {#if DBState.db.newMessageButtonStyle === 'bottom-left'}
            <button class="absolute rp-over-composer left-4 bg-primary text-white px-4 py-2 rounded-full shadow-lg z-50 flex items-center gap-2 hover:bg-primary/90 transition-colors" onclick={() => scrollToBottom()}>
                <ArrowDown size={16} />
                <span>{language.newMessage}</span>
            </button>
        {/if}

        {#if DBState.db.newMessageButtonStyle === 'floating-circle'}
            <button class="absolute bottom-36 right-4 bg-primary text-white w-12 h-12 rounded-full shadow-lg z-50 flex items-center justify-center hover:bg-primary/90 transition-colors" onclick={() => scrollToBottom()} title="4. 원형 (우하단)">
                <ArrowDown size={20} />
            </button>
        {/if}

        {#if DBState.db.newMessageButtonStyle === 'right-center'}
            <button class="absolute top-1/2 right-2 -translate-y-1/2 bg-primary text-white px-2 py-3 rounded-l-lg shadow-lg z-50 flex flex-col items-center gap-1 hover:bg-primary/90 transition-colors" onclick={() => scrollToBottom()}>
                <ArrowDown size={14} />
                <span class="text-xs writing-mode-vertical">{language.newMessage}</span>
            </button>
        {/if}

        {#if DBState.db.newMessageButtonStyle === 'top-bar'}
            <button class="absolute top-2 left-1/2 -translate-x-1/2 bg-primary text-white px-6 py-1.5 rounded-full shadow-lg z-50 flex items-center gap-2 hover:bg-primary/90 transition-colors text-sm" onclick={() => scrollToBottom()}>
                <ArrowDown size={14} />
                <span>{language.newMessage}</span>
            </button>
        {/if}
    {/if}
    {#if captureController}
        <Dialog.Root open={true} onOpenChange={open => { if (!open) captureController?.abort() }}>
            <Dialog.Portal>
                <Dialog.Overlay class="fixed inset-0 bg-black/60 z-[200]" />
                <Dialog.Content class="fixed z-[201] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(88vw,22rem)] bg-bgcolor text-textcolor rounded-2xl p-5 border border-darkborderc shadow-lg" interactOutsideBehavior="ignore">
                    <Dialog.Title class="font-semibold">{language.exportChatImages}</Dialog.Title>
                    <Dialog.Description class="text-textcolor2 text-sm tabular-nums mt-1">{captureProgress} / {historyTotal + 1}</Dialog.Description>
                    <progress class="w-full my-4 h-2" value={captureProgress} max={historyTotal + 1}></progress>
                    <Button className="w-full" onclick={() => captureController?.abort()}>{language.cancel}</Button>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    {/if}
    {#if isScrollingToMessage}
        <div class="absolute top-0 inset-x-0 h-0.5 bg-primary z-50 pointer-events-none animate-pulse" role="status" aria-label={language.loadingChatData}></div>
    {/if}
    {#if $selectedCharID < 0}
        <MainMenu />
    {:else if $chatDeselected}
        <div class="h-full w-full flex items-center justify-center text-textcolor2">
            <span>{language.selectChatToView}</span>
        </div>
    {:else}
        {#snippet composerCluster()}
            <div data-composer data-pinned={pinned} bind:offsetHeight={composerHeight}
                class="w-full shrink-0 {pinned ? 'rp-pinned bg-bgcolor py-2' : 'my-2'}">
              <div class="mx-auto w-full {composerWidthClass} px-2">
                {#if incomingDraft && incomingDraft.chaId === draftChaId && incomingDraft.chatId === draftChatId && !screenRest.resting}
                    {#key incomingDraft.id}
                        <IncomingDraft notice={incomingDraft} disabled={draftBlocked} insert={insertDraft} />
                    {/key}
                {/if}
                {#if devDebugMode.enabled && DBState.db.characters[$selectedCharID]?.chaId !== '§playground'}
                    <QuickRepliesBar
                        {messageInput}
                        onInsert={handleInsertQuickReply}
                        onSelectSlash={handleSelectSlashCommand}
                    />
                {/if}
                <!-- "plugin-compat-items-stretch" is a compat hook (not a Tailwind class):
                     plugins that locate the composer via div[class*="items-stretch"] (e.g. gemini-cache-keeper)
                     relied on the pre-redesign container class. Keep it so they can still find/anchor their UI,
                     and it scopes the timer re-flow rules in <style> below. -->
                <div
                    class="flex flex-wrap items-center gap-1 rounded-3xl border border-darkborderc bg-bgcolor px-2 py-1.5 transition-colors focus-within:border-textcolor plugin-compat-items-stretch {chatFileDragDepth > 0 ? chatFileDropOutlineClass : ''}"
                    ondragenter={handleChatFileDragEnter}
                    ondragover={handleChatFileDragOver}
                    ondragleave={handleChatFileDragLeave}
                    ondrop={handleChatFileDrop}
                >
                {#if DBState.db.characters[$selectedCharID]?.chaId !== '§playground'}
                    <ShDropdownMenu bind:open={openMenu}>
                        <ShDropdownMenuTrigger>
                            {#snippet child({ props })}
                                <button {...props}
                                        aria-label="menu"
                                        class="shrink-0 flex justify-center items-center w-9 h-9 rounded-full text-textcolor hover:bg-primary/20 transition-colors">
                                    <MenuIcon size={20} />
                                </button>
                            {/snippet}
                        </ShDropdownMenuTrigger>
                        <ShDropdownMenuContent side="top" align="start" class="min-w-48 max-h-[70vh] overflow-y-auto">
                            {#if devDebugMode.enabled}
                                <div class="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-textcolor2 select-none">
                                    {DBState.db.language === 'ko' ? 'AI 도구' : 'AI Tools'}
                                </div>
                            {/if}
                            <ShDropdownMenuItem onSelect={() => openPostPanel('assistant')}>
                                <BotIcon /><span>{DBState.db.language === 'ko' ? 'AI 도우미' : 'AI assistant'}</span>
                            </ShDropdownMenuItem>
                            <ShDropdownMenuItem onSelect={() => openPostPanel('memory')}>
                                <BrainIcon /><span>PostMemory</span>
                            </ShDropdownMenuItem>
                            <ShDropdownMenuItem onSelect={() => openPostPanel('illustration')}>
                                <PaletteIcon /><span>{DBState.db.language === 'ko' ? '삽화 만들기' : 'Illustrate scene'}</span>
                            </ShDropdownMenuItem>
                            <ShDropdownMenuItem onSelect={() => openPromptInspector()}>
                                <BugIcon /><span>{DBState.db.language === 'ko' ? '프롬프트 디버거' : 'Prompt Inspector'}</span>
                            </ShDropdownMenuItem>
                            {#if DBState.db.showMenuHypaMemoryModal && getActiveHypaV3Preset(DBState.db, DBState.db.characters[$selectedCharID], DBState.db.characters[$selectedCharID]?.chats?.[DBState.db.characters[$selectedCharID]?.chatPage])}
                                <ShDropdownMenuItem onSelect={() => { $hypaV3ModalOpen = true }}>
                                    <BrainIcon /><span>{language.hypaMemoryV3Modal}</span>
                                </ShDropdownMenuItem>
                            {/if}
                            {#if devDebugMode.enabled}
                                <div class="my-1 border-t border-darkborderc/60"></div>
                                <div class="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-textcolor2 select-none">
                                    {DBState.db.language === 'ko' ? '채팅 관리' : 'Chat Controls'}
                                </div>
                            {/if}
                            <ShDropdownMenuItem
                                disabled={continueDisabled()}
                                onSelect={() => sendContinue()}>
                                <StepForwardIcon /><span>{language.continueResponse}</span>
                            </ShDropdownMenuItem>
                            {#if DBState.db.sideMenuRerollButton}
                                <ShDropdownMenuItem onSelect={() => { reroll() }}>
                                    <RefreshCcwIcon /><span>{language.reroll}</span>
                                </ShDropdownMenuItem>
                            {/if}
                            <ShDropdownMenuItem onSelect={() => {
                                DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].modules ??= []
                                openModuleList = true
                            }}>
                                <PackageIcon /><span>{language.modules}</span>
                            </ShDropdownMenuItem>
                            {#if DBState.db.showMenuChatList}
                                <ShDropdownMenuItem onSelect={() => { openChatList = true }}>
                                    <DatabaseIcon /><span>{language.chatList}</span>
                                </ShDropdownMenuItem>
                            {/if}
                            <ShDropdownMenuItem onSelect={() => openPostPanel('offline')}>
                                <FileLock2Icon /><span>{DBState.db.language === 'ko' ? '파일로 이어가기' : 'Transfer by file'}</span>
                            </ShDropdownMenuItem>
                            {#if connectedDeviceCount(deviceSyncState.status) || deviceSyncState.status?.otherScreens}
                                <ShDropdownMenuItem onSelect={() => { void restThisScreen() }}>
                                    <MonitorSmartphoneIcon /><span>{language.deviceSync.handoffSend}</span>
                                </ShDropdownMenuItem>
                                {#if hasDraftPeer && (messageInput || messageInputTranslate)}
                                    <ShDropdownMenuItem disabled={draftBlocked} onSelect={() => { void offerDraft() }}>
                                        <Send /><span>{language.deviceSync.draftSend}</span>
                                    </ShDropdownMenuItem>
                                {/if}
                            {/if}
                            {#if devDebugMode.enabled}
                                <div class="my-1 border-t border-darkborderc/60"></div>
                                <div class="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-textcolor2 select-none">
                                    {DBState.db.language === 'ko' ? '표시 · 첨부' : 'Display & Attach'}
                                </div>
                            {/if}
                            {#if DBState.db.characters[$selectedCharID]?.ttsMode === 'webspeech' || DBState.db.characters[$selectedCharID]?.ttsMode === 'elevenlab'}
                                <ShDropdownMenuItem onSelect={() => stopTTS()}>
                                    <MicOffIcon /><span>{language.ttsStop}</span>
                                </ShDropdownMenuItem>
                            {/if}
                            {#if DBState.db.translator !== ''}
                                <ShDropdownMenuItem class={DBState.db.useAutoTranslateInput ? 'text-green-500' : ''} onSelect={() => { DBState.db.useAutoTranslateInput = !DBState.db.useAutoTranslateInput }}>
                                    <GlobeIcon /><span>{language.autoTranslateInput}</span>
                                </ShDropdownMenuItem>
                            {/if}
                            <ShDropdownMenuItem class={DBState.db.useAutoSuggestions ? 'text-green-500' : ''} onSelect={() => { DBState.db.useAutoSuggestions = !DBState.db.useAutoSuggestions }}>
                                <ReplyIcon /><span>{language.autoSuggest}</span>
                            </ShDropdownMenuItem>
                            <ShDropdownMenuItem onSelect={() => { screenShot() }}>
                                <CameraIcon /><span>{language.screenshot}</span>
                            </ShDropdownMenuItem>
                            <ShDropdownMenuItem onSelect={async () => {
                                await attach(() => postChatFile(messageInput))
                            }}>
                                <ImagePlusIcon /><span>{language.postFile}</span>
                            </ShDropdownMenuItem>
                            <ShDropdownMenuItem onSelect={() => { quickMenu() }}>
                                <ZapIcon /><span>{language.hotkeyDesc.quickMenu}</span>
                            </ShDropdownMenuItem>
                            {#if devDebugMode.enabled}
                                <ShDropdownMenuItem onSelect={() => { chatSearchOpen = true }}>
                                    <SearchIcon /><span>{DBState.db.language === 'ko' ? '채팅 내 검색 (Ctrl+F)' : 'Find in chat (Ctrl+F)'}</span>
                                </ShDropdownMenuItem>
                                <ShDropdownMenuItem onSelect={() => { readingModeOpen = !readingModeOpen }}>
                                    <BookOpenIcon /><span>{DBState.db.language === 'ko' ? '소설 읽기 · 몰입 모드' : 'Novel reader & immersion'}</span>
                                </ShDropdownMenuItem>
                                <ShDropdownMenuItem onSelect={() => { rpgHudOpen = !rpgHudOpen }}>
                                    <SlidersHorizontalIcon /><span>{DBState.db.language === 'ko' ? 'RPG 상태 HUD · 변수 스냅샷' : 'RPG State HUD & Snapshots'}</span>
                                </ShDropdownMenuItem>
                            {/if}
                            {#each additionalChatMenu as menu}
                                <ShDropdownMenuItem onSelect={() => { menu.callback() }}>
                                    <PluginDefinedIcon ico={menu} /><span>{menu.name}</span>
                                </ShDropdownMenuItem>
                            {/each}
                        </ShDropdownMenuContent>
                    </ShDropdownMenu>
                    {#if devDebugMode.enabled}
                        <button
                            type="button"
                            title={language.postFile}
                            aria-label={language.postFile}
                            onclick={async () => { await attach(() => postChatFile(messageInput)) }}
                            class="shrink-0 flex justify-center items-center w-9 h-9 rounded-full text-textcolor2 hover:text-textcolor hover:bg-primary/20 transition-colors cursor-pointer"
                        >
                            <ImagePlusIcon size={18} />
                        </button>
                    {/if}
                {:else}
                    <button type="button" onclick={(e) => {
                        DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message.push({
                            role: 'char',
                            data: ''
                        })
                        DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage] = DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage]
                    }}
                         class="shrink-0 flex justify-center items-center w-9 h-9 rounded-full text-textcolor hover:bg-primary/20 transition-colors cursor-pointer"
                    >
                        <Plus size={20} />
                    </button>
                {/if}

                {#if DBState.db.useChatSticker}
                    <button type="button" onclick={()=>{toggleStickers = !toggleStickers}}
                         class={"shrink-0 flex justify-center items-center w-9 h-9 rounded-full hover:bg-primary/20 transition-colors cursor-pointer "+(toggleStickers ? 'text-green-500':'text-textcolor')}>
                        <Laugh size={20}/>
                    </button>
                {/if}

                {#if uiMode.current === 'classic' && !$MobileGUI}
                    <AssistantButton compact />
                {/if}
                <textarea use:composerViewport class="text-input-area outline-hidden text-textcolor px-2 py-1.5 min-w-0 bg-transparent input-text text-base resize-none overflow-x-hidden max-w-full"
                          class:flex-1={!multiline}
                          class:basis-full={multiline}
                          class:order-first={multiline}
                          class:overflow-y-auto={inputOverflow}
                          class:overflow-y-hidden={!inputOverflow}
                          placeholder={willResend ? language.resendLastMessage : language.enterMessageToPersona(activePersonaName)}
                          bind:value={messageInput}
                          bind:this={inputEle}
                          onkeydown={(e) => {
                        if(e.key.toLocaleLowerCase() === "enter" && !e.isComposing){
                            if(shouldSendOnEnter(e)){
                                send()
                                e.preventDefault()
                            }
                        }
                        if(e.key.toLocaleLowerCase() === "m" && (e.ctrlKey)){
                            reroll()
                            e.preventDefault()
                        }
                    }}
                          onpaste={(e) => {
                        const items = e.clipboardData?.items
                        if(!items){
                            return
                        }
                        let canceled = false

                        for(const item of items){
                            if(item.kind === 'file' && item.type.startsWith('image')){
                                if(!canceled){
                                    e.preventDefault()
                                    canceled = true
                                }
                                const file = item.getAsFile()
                                if(file){
                                    void attach(async () => postChatFile({
                                        name: file.name, data: new Uint8Array(await file.arrayBuffer())
                                    }))
                                }
                            }
                        }
                    }}
                          oninput={()=>{updateInputTransateMessage(false)}}
                          onblur={persistDraftNow}
                          style:height={inputHeight}
                ></textarea>

                <button
                        onclick={() => composerFullscreen = true}
                        aria-label={language.chatInputExpandTitle}
                        class="composer-expand-btn order-1 shrink-0 flex justify-center items-center w-9 h-9 rounded-full text-textcolor hover:bg-primary/20 transition-colors"
                        class:ml-auto={multiline}
                >
                    <Maximize2 size={18} />
                </button>

                {#if currentChatGenerating || currentChatPreparing || doingChatInputTranslate}
                    <!-- Spins while THIS chat's reply generates (0.8.5: other chats can
                         generate at the same time and show their own); stops it. -->
                    <button
                            aria-labelledby="cancel"
                            class="order-2 shrink-0 flex justify-center items-center w-9 h-9 rounded-full text-textcolor hover:bg-primary/20 transition-colors"
                            onclick={() => abortChat()}
                    >
                        <div class="loadmove chat-process-stage-{$generationStages.get(currentChatGenKey()) ?? 0}"></div>
                    </button>
                {:else}
                    <button
                            onclick={send}
                            aria-label={willResend ? language.reroll : language.send}
                            class="order-2 shrink-0 flex justify-center items-center w-9 h-9 rounded-full bg-primary text-white hover:bg-primary/80 transition-colors button-icon-send"
                    >
                        {#if willResend}
                            <RefreshCcwIcon size={18} />
                        {:else}
                            <Send size={18} />
                        {/if}
                    </button>
                {/if}
                </div>
              </div>
            </div>
        {/snippet}
        {#snippet composerExtras()}
            {#if DBState.db.useAutoTranslateInput && DBState.db.translator !== '' && DBState.db.characters[$selectedCharID]?.chaId !== '§playground'}
                <div class="flex items-center mt-2 mb-2">
                    <label for='messageInputTranslate' class="text-textcolor ml-4">
                        <LanguagesIcon />
                    </label>
                    <textarea id = 'messageInputTranslate' class="text-textcolor rounded-md p-2 min-w-0 bg-transparent input-text text-xl grow ml-4 mr-2 border-darkbutton resize-none focus:bg-selected overflow-y-hidden overflow-x-hidden max-w-full"
                              bind:value={messageInputTranslate}
                              bind:this={inputTranslateEle}
                              onkeydown={(e) => {
                            if(e.key.toLocaleLowerCase() === "enter" && !e.isComposing){
                                if(shouldSendOnEnter(e)){
                                    send()
                                    e.preventDefault()
                                }
                            }
                            if(e.key.toLocaleLowerCase() === "m" && (e.ctrlKey)){
                                reroll()
                                e.preventDefault()
                            }
                        }}
                              oninput={()=>{updateInputTransateMessage(true)}}
                              placeholder={language.enterMessageForTranslateToEnglish}
                              style:height={inputTranslateHeight}
                    ></textarea>
                </div>
            {/if}

            {#if fileInput.length > 0}
                <div
                    class="flex items-center ml-4 flex-wrap p-2 m-2 border-darkborderc border rounded-md {chatFileDragDepth > 0 ? chatFileDropOutlineClass : ''}"
                    ondragenter={handleChatFileDragEnter}
                    ondragover={handleChatFileDragOver}
                    ondragleave={handleChatFileDragLeave}
                    ondrop={handleChatFileDrop}
                >
                    {#each fileInput as file, i}
                        <div class="relative" data-testid="draft-attachment">
                            {#await getInlayAsset(file) then inlayAsset}
                                {#if inlayAsset?.type === 'image'}
                                    <img src={inlayAsset.data} alt="Inlay" class="max-w-48 max-h-48 border border-darkborderc">
                                {:else if inlayAsset?.type === 'video'}
                                    <video controls class="max-w-48 max-h-48 border border-darkborderc">
                                        <source src={inlayAsset.data} type="video/mp4" />
                                        <track kind="captions" />
                                        Your browser does not support the video tag.
                                    </video>
                                {:else if inlayAsset?.type === 'audio'}
                                    <audio controls class="max-w-48 max-h-24 border border-darkborderc">
                                        <source src={inlayAsset.data} type="audio/mpeg" />
                                        Your browser does not support the audio tag.
                                    </audio>
                                {:else}
                                    <div class="max-w-36 p-2">{language.error} · {file.slice(0, 8)}</div>
                                {/if}
                            {:catch}
                                <div class="max-w-36 p-2">{language.error} · {file.slice(0, 8)}</div>
                            {/await}
                                <button class="absolute -right-1 -top-1 p-1 bg-darkbg text-textcolor rounded-md transition-colors hover:text-draculared focus:text-draculared" onclick={() => {
                                    fileInput.splice(i, 1)
                                    updateInputSizeAll()
                                }}>
                                    <XIcon size={18} />
                                </button>
                        </div>
                    {/each}
                </div>

            {/if}

            {#if toggleStickers}
                <div class="ml-4 flex flex-wrap">
                    <AssetInput currentCharacter={currentCharacter} onSelect={(additionalAsset)=>{
                        let fileType = 'img'
                        if(additionalAsset.length > 2 && additionalAsset[2]) {
                            const fileExtension = additionalAsset[2]
                            if(fileExtension === 'mp4' || fileExtension === 'webm')
                                fileType = 'video'
                            else if(fileExtension === 'mp3' || fileExtension === 'wav')
                                fileType = 'audio'
                        }
                        messageInput += `<span class='notranslate' translate='no'>{{${fileType}::${additionalAsset[0]}}}</span> *${additionalAsset[0]} added*`
                        updateInputSizeAll()
                    }}/>
                </div>
            {/if}

            {#if DBState.db.useAutoSuggestions}
                <Suggestion messageInput={(msg)=>messageInput=(
                    (DBState.db.subModel === "textgen_webui" || DBState.db.subModel === "mancer" || DBState.db.subModel.startsWith('local_')) && DBState.db.autoSuggestClean
                    ? msg.replace(/ +\(.+?\) *$| - [^"'*]*?$/, '')
                    : msg
                )} {send}/>
            {/if}
        {/snippet}

        <div class="flex flex-col h-full min-h-0 w-full">
        <div bind:this={viewport} class="min-h-0 flex-1 w-full flex flex-col-reverse overflow-y-auto overscroll-y-contain relative default-chat-screen"
            class:nodeonly-standard={DBState.db.theme === ''}
            class:no-chat-width-wide={DBState.db.theme === '' && DBState.db.nodeOnlyStandardChatWidth === 'wide'}
            class:no-chat-width-full={DBState.db.theme === '' && DBState.db.nodeOnlyStandardChatWidth === 'full'}
            onscroll={(e) => {
            if (DBState.db.nodeOnlyScrollButtonType !== 'off') {
                bumpScrollNav()
            }
            const chatTarget = e.currentTarget
            const scrolled = chatTarget.scrollHeight - chatTarget.clientHeight + chatTarget.scrollTop
            if (scrolled < 100 && range.start > 0) void readPage('older')
            else if (inHistory && chatTarget.scrollTop > -100) void readPage('newer')
            if (!showNewMessageButton) return
            const lastEl = chatTarget.querySelector('[data-risu-row]')
            const isAtBottom = lastEl ? lastEl.getBoundingClientRect().top <= chatTarget.getBoundingClientRect().bottom + 100 : true;
            if(isAtBottom){
                showNewMessageButton = false;
            }
        }}>
            {#if !pinned}{@render composerCluster()}{/if}
            {@render composerExtras()}

            {#if chatPanelStore.length > 0}
                <div class="mx-4 my-2 flex flex-col gap-2">
                    {#each chatPanelStore as panel (panel.id)}
                        <section class={`rounded-md border border-darkborderc bg-darkbg/80 p-3 text-textcolor ${panel.className ?? ''}`} data-plugin-chat-panel={panel.id}>
                            {@html panel.html}
                        </section>
                    {/each}
                </div>
            {/if}

            {#if !currentChatReady}
                {@const loadFailure = $chatLoadFailures.get(`${currentCharacter?.chaId}/${currentChatSlot?.id}`)}
                {#if loadFailure}
                    <div role="alert" class="w-full flex flex-col items-center gap-2 text-textcolor2 mb-12 px-4 text-center">
                        <span>{loadFailure === 'missing' ? language.errors.chatBodyMissing : language.errors.chatLoadFailed}</span>
                        <Button size="sm" onclick={() => { void retryChatLoad() }}>
                            {language.errors.chatLoadRetry}
                        </Button>
                    </div>
                {:else}
                    <div class="w-full flex justify-center text-textcolor2 italic mb-12">
                        {language.loadingChatData}
                    </div>
                {/if}
            {:else}

            {#if chatFoldedStateMessageIndex.index !== -1}
                <button class="w-full flex justify-center max-w-full p-4">
                    <Button className="max-w-xl w-full" onclick={() => {
                        const at = folded
                        chatFoldedState.data = null
                        void tick().then(() => scrollToMessage(at))
                    }}>
                        {language.loadMore}
                    </Button>
                </button>
            {/if}
            
            {#if inHistory}
                <button class="text-sm py-3 text-textcolor2 hover:text-textcolor" data-testid="history-newer" disabled={!!$editingTurns} onclick={() => readPage('newer')}>{language.showNewerMessages}</button>
            {/if}
            <Chats
                bind:this={chatsInstance}
                messages={currentChat}
                loadPages={range.end - range.start}
                {range}
                onReroll={reroll}
                onNextSwipe={nextSwipe}
                onDeleteSwipe={deleteSwipe}
                unReroll={unReroll}
                currentCharacter={currentCharacter}
                currentUsername={currentUsername}
                userIcon={userIcon}
                userIconPortrait={userIconPortrait}
                bind:hasNewUnreadMessage={showNewMessageButton}
                staged={!captureController}
                bind:staging={chatsStaging}
            />

            {#if range.start > 0 && !captureRange}
                <button class="text-sm py-3 text-textcolor2 hover:text-textcolor" data-testid="history-older" disabled={!!$editingTurns || chatsStaging} onclick={() => readPage('older')}>{language.showEarlierMessages}</button>
            {/if}
            {#if range.start === 0 && !chatsStaging}
                <RenderBoundary where="chat-greeting">
                <Chat
                    character={devDebugMode.enabled ? greetingSimpleChar : createSimpleCharacter(DBState.db.characters[$selectedCharID])}
                    name={DBState.db.characters[$selectedCharID].name}
                    message={currentChatFmIndex === -1 ? DBState.db.characters[$selectedCharID].firstMessage :
                        DBState.db.characters[$selectedCharID].alternateGreetings[currentChatFmIndex]}
                    role='char'
                    img={getCharImage(DBState.db.characters[$selectedCharID].image, 'css')}
                    idx={-1}
                    altGreeting={DBState.db.characters[$selectedCharID].alternateGreetings.length > 0}
                    disabled={DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].firstMessageDisabled === true}
                    largePortrait={DBState.db.characters[$selectedCharID].largePortrait}
                    firstMessage={true}
                    onReroll={() => {
                        const cha = DBState.db.characters[$selectedCharID]
                        const chat = cha?.chats?.[cha.chatPage]
                        if (!chat || chat._placeholder) return
                        const cur = Number.isFinite(chat.fmIndex as number) ? (chat.fmIndex as number) : -1
                        chat.fmIndex = (cur >= cha.alternateGreetings.length - 1) ? -1 : cur + 1
                        DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage] = chat
                    }}
                    unReroll={() => {
                        const cha = DBState.db.characters[$selectedCharID]
                        const chat = cha?.chats?.[cha.chatPage]
                        if (!chat || chat._placeholder) return
                        const cur = Number.isFinite(chat.fmIndex as number) ? (chat.fmIndex as number) : -1
                        chat.fmIndex = (cur === -1) ? cha.alternateGreetings.length - 1 : cur - 1
                        DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage] = chat
                    }}
                    isLastMemory={false}
                    currentPage={(Number.isFinite(DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].fmIndex as number) ? (DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].fmIndex as number) : -1) + 2}
                    totalPages={DBState.db.characters[$selectedCharID].alternateGreetings.length + 1}

                />
                {#if (aiLawApplies() && DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message.length === 0)}
                    <div class="ml-auto mr-auto mt-4 text-textcolor2 italic max-w-2/3 wrap-break-word text-center">
                        {language.aiGenerationWarning}
                    </div>
                {/if}
                {#if !DBState.db.characters[$selectedCharID].removedQuotes && DBState.db.characters[$selectedCharID].creatorNotes.length >= 2}
                    <CreatorQuote quote={DBState.db.characters[$selectedCharID].creatorNotes} onRemove={() => {
                        const cha = DBState.db.characters[$selectedCharID]
                        cha.removedQuotes = true
                        DBState.db.characters[$selectedCharID] = cha
                    }} />
                {/if}
                </RenderBoundary>
            {/if}

            {/if}

        </div>
        {#if pinned}{@render composerCluster()}{/if}
            {#if !devDebugMode.enabled && historyTotal > 30}
                <div class="border-t border-darkborderc border-opacity-30"></div>
                <button
                    class="w-9 h-9 text-xs font-mono text-textcolor2 hover:text-textcolor hover:bg-darkbg/50 flex items-center justify-center transition-colors"
                    title={DBState.db.language === 'ko' ? '턴 번호로 이동' : 'Jump to turn'}
                    onclick={() => { bumpScrollNav(); jumpOpen = !jumpOpen }}
                >
                    #
                </button>
            {/if}
        </div>
    {/if}

    {#if !devDebugMode.enabled && jumpOpen && historyTotal > 0}
        <div class="absolute right-14 rp-over-composer z-50 flex flex-col gap-2 p-3 rounded-xl bg-bgcolor/95 backdrop-blur border border-darkborderc shadow-xl w-56 text-sm">
            <div class="flex items-center justify-between text-xs text-textcolor2">
                <span>{DBState.db.language === 'ko' ? `턴 이동 (1–${historyTotal})` : `Jump to turn (1–${historyTotal})`}</span>
                <button class="hover:text-textcolor" onclick={() => jumpOpen = false}><XIcon size={14} /></button>
            </div>
            <div class="flex gap-1.5">
                <input
                    type="number"
                    min="1"
                    max={historyTotal}
                    bind:value={jumpTurnInput}
                    placeholder={`1–${historyTotal}`}
                    class="w-full px-2 py-1 rounded-md border border-darkborderc bg-darkbg text-textcolor text-xs"
                    onkeydown={(e) => { if (e.key === 'Enter') submitTurnJump() }}
                />
                <button class="px-2.5 py-1 rounded-md bg-primary text-white text-xs shrink-0" onclick={submitTurnJump}>
                    {DBState.db.language === 'ko' ? '이동' : 'Go'}
                </button>
            </div>
            <div class="flex gap-1.5 text-xs">
                <button class="flex-1 py-1 rounded-md border border-darkborderc hover:bg-darkbg" onclick={() => { jumpOpen = false; void scrollToMessage(0) }}>
                    {DBState.db.language === 'ko' ? '처음 (#1)' : 'First (#1)'}
                </button>
                <button class="flex-1 py-1 rounded-md border border-darkborderc hover:bg-darkbg" onclick={() => { jumpOpen = false; void scrollToBottom(true) }}>
                    {DBState.db.language === 'ko' ? '최신' : 'Latest'}
                </button>
            </div>
        </div>
    {/if}
</div>

{#if additionalFloatingActionButtons.length > 0}
    <div class="fixed top-4 right-4 flex flex-col gap-3 z-50">
        {#each additionalFloatingActionButtons as button}
            <button class="bg-primary text-white px-4 py-2 rounded-full shadow-lg flex items-center gap-2 hover:bg-primary/90 transition-colors" onclick={() => {
                button.callback()
            }}>
                <PluginDefinedIcon ico={button} />
            </button>
        {/each}
    </div>
{/if}

{#if composerFullscreen}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        role="dialog"
        aria-modal="true"
        aria-label={language.chatInputExpandTitle}
        class="fixed inset-0 z-50 bg-bgcolor flex flex-col p-4"
        onkeydown={(e) => {
            if (!devDebugMode.enabled) return
            if (e.key === 'Escape') {
                e.preventDefault()
                void exitFullscreen()
            } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault()
                sendFullscreen()
            }
        }}
    >
        <div class="mx-auto w-full max-w-3xl flex flex-col flex-1 min-h-0">
            <div class="flex items-center justify-between mb-2">
                <div class="flex items-center gap-2">
                    <span class="text-textcolor text-sm">{language.chatInputExpandTitle}</span>
                    {#if devDebugMode.enabled}
                        <span class="text-xs text-textcolor2 tabular-nums px-2 py-0.5 rounded-full border border-darkborderc">
                            {messageInput.length.toLocaleString()} {DBState.db.language === 'ko' ? '자' : 'chars'} · ~{Math.max(0, Math.ceil(messageInput.length / 3.2)).toLocaleString()} tok
                        </span>
                    {/if}
                </div>
                <button onclick={exitFullscreen} aria-label="minimize" title={devDebugMode.enabled ? 'Esc' : undefined}
                        class="shrink-0 flex justify-center items-center w-9 h-9 rounded-full text-textcolor hover:bg-primary/20 transition-colors">
                    <Minimize2 size={18} />
                </button>
            </div>
            <textarea
                    bind:value={messageInput}
                    bind:this={fullscreenEle}
                    onblur={persistDraftNow}
                    placeholder={language.enterMessageToPersona(activePersonaName)}
                    class="flex-1 min-h-0 w-full resize-none rounded-md border border-darkborderc bg-transparent p-3 text-textcolor text-base outline-hidden overflow-y-auto focus:border-textcolor transition-colors"
            ></textarea>
            <div class="flex items-center justify-between mt-3 gap-2">
                {#if devDebugMode.enabled}
                    <div class="flex items-center gap-2">
                        <button
                            type="button"
                            onclick={async () => { await attach(() => postChatFile(messageInput)) }}
                            class="flex items-center gap-1.5 px-3 h-9 rounded-full border border-darkborderc text-textcolor2 hover:text-textcolor hover:bg-darkbg text-xs transition-colors"
                        >
                            <ImagePlusIcon size={15} />
                            <span>{language.postFile}</span>
                        </button>
                        <span class="hidden sm:inline text-xs text-textcolor2">Ctrl+Enter {language.send} · Esc {language.close}</span>
                    </div>
                {:else}
                    <span></span>
                {/if}
                <button onclick={sendFullscreen} aria-label="send"
                        class="flex items-center gap-1 px-4 h-10 rounded-full bg-primary text-white hover:bg-primary/80 transition-colors">
                    <Send size={18} />
                    <span>{language.send}</span>
                </button>
            </div>
        </div>
    </div>
{/if}
<style>
    .rp-thread .rp-pinned {
        position: relative;
        z-index: 29;
        max-height: 78%;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding-bottom: max(.5rem, env(safe-area-inset-bottom, 0px));
    }
    .rp-thread .rp-over-composer { bottom: calc(var(--composer-height) + .5rem); }
    /* Match both chat layouts, including New UI's denser 14px composer.
       iOS zooms smaller fields on focus, pushing Send off the right edge. */
    @media (pointer: coarse), (any-pointer: coarse) {
        .rp-thread [data-composer] textarea.text-input-area { font-size: max(16px, 1em); }
    }

    .chat-process-stage-1{
        border-top: 0.4rem solid var(--risu-theme-primary);
        border-left: 0.4rem solid var(--risu-theme-primary);
    }

    .chat-process-stage-2{
        border-top: 0.4rem solid #fbbf24;
        border-left: 0.4rem solid #fbbf24;
    }

    .chat-process-stage-3{
        border-top: 0.4rem solid #34d399;
        border-left: 0.4rem solid #34d399;
    }

    .chat-process-stage-4{
        border-top: 0.4rem solid #8b5cf6;
        border-left: 0.4rem solid #8b5cf6;
    }


    @keyframes spin {

        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
    }

    /* gemini-cache-keeper compat: the plugin injects #gck-cache-timer into the composer
       (found via the .plugin-compat-items-stretch hook) and absolutely positions it over
       the send button — which now overlaps the expand button and floats at the composer's
       vertical center. Re-flow it as an in-line flex item: order:0 (default, appended last)
       places it just left of the expand button (order-1) and send button (order-2). */
    :global(.plugin-compat-items-stretch #gck-cache-timer) {
        position: relative !important;  /* stay a positioned ancestor so the popup still anchors to it */
        inset: auto !important;         /* clear the plugin's top/right offsets */
        transform: none !important;     /* clear translateY(-50%) */
        margin-left: auto;              /* right-align the trailing cluster when the composer wraps (multiline) */
    }
    /* when the timer is present it owns the auto margin, so drop the expand button's own
       ml-auto to avoid a double gap splitting the timer away from the buttons */
    :global(.plugin-compat-items-stretch:has(#gck-cache-timer) .composer-expand-btn) {
        margin-left: 0;
    }
</style>
