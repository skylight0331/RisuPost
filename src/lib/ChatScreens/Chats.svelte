<script lang="ts">
    import type { character, Message, MessageGenerationInfo, StreamingDisplayOptimizationMode } from 'src/ts/storage/database.svelte';
    import { mount, onDestroy, unmount, untrack } from 'svelte';
    // Each message is its own root; ChatRoot keeps a render error inside it (0.8.3).
    import ChatRoot from './ChatRoot.svelte';
    import { getCharImage } from 'src/ts/characters';
    import { createSimpleCharacter, DBState, selectedCharID, ReloadChatPointer } from 'src/ts/stores.svelte';
    import { chatFoldedStateMessageIndex } from 'src/ts/globalApi.svelte';
    import { get } from 'svelte/store';
    import { scrollWithinContainer } from './scrollWithin';
    import { createScrollAnchorKeeper, distanceFromBottom, isScrollgodPluginActive, MESSAGE_KEY_ATTR, type ScrollAnchorKeeper } from 'src/ts/gui/scrollAnchor';
    import { holdElementHeight } from 'src/ts/gui/bodyHeightHold';
    import { createOffscreenSkipper, revealMessage, type OffscreenSkipper } from 'src/ts/gui/offscreenMessages';

    // Keeps the message being read in place when the list re-renders under it
    // (src/ts/gui/scrollAnchor.ts). Off when the setting is off, or while the
    // third-party scrollgod plugin (same job) is enabled.
    let anchorKeeper: ScrollAnchorKeeper | null = null;
    const ensureAnchorKeeper = () => {
        if (anchorKeeper || !chatBody?.parentElement) return;
        anchorKeeper = createScrollAnchorKeeper({
            scroller: chatBody.parentElement,
            body: chatBody,
            isEnabled: () => DBState.db.keepScrollPosition !== false && !isScrollgodPluginActive(DBState.db.plugins),
        });
    };

    // Lets the browser skip rendering messages far off screen
    // (src/ts/gui/offscreenMessages.ts).
    let offscreenSkipper: OffscreenSkipper | null = null;
    const ensureOffscreenSkipper = () => {
        if (offscreenSkipper || !chatBody?.parentElement) return;
        offscreenSkipper = createOffscreenSkipper({ scroller: chatBody.parentElement });
    };

    // Opening a chat mounts every loaded message at once, and each one parses
    // (markdown, display scripts, sanitizing) before any of them shows: with
    // messages of tens of KB the newest one appeared only after all of them
    // were done. A fresh render mounts the newest messages first, up to a text
    // budget, and the older ones in bounded batches after each paint.
    const REVEAL_FIRST_CHARS = 30_000;
    const REVEAL_STEP_CHARS = 300_000;
    // Also cap by row count. Even tiny lines each mount their own Svelte
    // root, so measuring text alone can admit thousands in a single frame.
    const REVEAL_BATCH_ROWS = 48;
    /** Oldest message index mounted while a fresh render is staged; -1 when not staging. */
    let revealUntil = -1;
    /** Where the batch being mounted starts: indices below it are the newly revealed (older) range. */
    let revealBatchFrom = -1;
    /** loadPages when staging began: any change (more pages, "load all") finishes the staging at once. */
    let revealLoadPages = 0;
    let revealTick = $state(0);
    let revealBatchPending = false;
    const setStaging = (on: boolean) => { if (staging !== on) staging = on; };
    let revealHandle: { raf: number, timer: ReturnType<typeof setTimeout> | null } | null = null;
    const cancelReveal = () => {
        if (revealHandle) {
            cancelAnimationFrame(revealHandle.raf);
            if (revealHandle.timer) clearTimeout(revealHandle.timer);
        }
        revealHandle = null;
        revealUntil = -1;
        setStaging(false);
    };
    /** Oldest index to mount so that the messages from `from` down hold about `budget` characters. */
    const revealBoundary = (from: number, floor: number, budget: number) => {
        floor = Math.max(floor, from - REVEAL_BATCH_ROWS + 1)
        let chars = 0;
        let i = from;
        for (; i > floor; i--) {
            const d = messages[i]?.data;
            chars += typeof d === 'string' ? d.length : 0;
            if (chars >= budget) break;
        }
        return i;
    };
    const scheduleReveal = (floor: number) => {
        const handle = { raf: 0, timer: null as ReturnType<typeof setTimeout> | null };
        revealHandle = handle;
        // After the batch just mounted is painted.
        handle.raf = requestAnimationFrame(() => {
            handle.timer = setTimeout(() => {
                if (revealHandle !== handle) return;
                revealHandle = null;
                const next = revealBoundary(revealUntil - 1, floor, REVEAL_STEP_CHARS);
                revealBatchFrom = revealUntil;
                revealUntil = next <= floor ? -1 : next;
                if (revealUntil !== -1) scheduleReveal(floor);
                else setStaging(false);
                revealBatchPending = true;
                revealTick++;
            }, 0);
        });
    };

    const getCurrentChatRoomId = () => {
        const charId = get(selectedCharID);
        if (charId < 0) return null;
        const char = DBState.db.characters[charId];
        if (!char) return null;
        return char.chats?.[char.chatPage]?.id ?? null;
    };

    let {
        messages,
        currentCharacter,
        onReroll,
        onNextSwipe = () => {},
        unReroll,
        onDeleteSwipe = () => {},
        currentUsername,
        userIcon,
        loadPages,
        range,
        userIconPortrait,
        hasNewUnreadMessage = $bindable(false),
        staged = true,
        staging = $bindable(false)
    }:{
        messages: Message[]
        currentCharacter: character
        onReroll: () => void
        onNextSwipe?: () => void
        unReroll: () => void
        onDeleteSwipe?: () => void
        currentUsername: string
        userIcon: string
        loadPages: number
        range?: import('src/ts/chatWindow').MessageRange
        userIconPortrait?: boolean
        hasNewUnreadMessage?: boolean
        /** Capture supplies its own bounded batches. Mount those in a single pass. */
        staged?: boolean
        /** A fresh render is still mounting older messages in batches. */
        staging?: boolean
    } = $props();

    let chatBody: HTMLDivElement;
    let autoScrollTimer: ReturnType<typeof setTimeout> | undefined;
    type ChatInstance = {
        updateStreamingDisplay?: (state: {
            isOptimizedStreamingMessage: boolean
            streamingOptimizationMode: StreamingDisplayOptimizationMode
            rawStreamingText: string
            isStreaming?: boolean
            message?: string
            messageGenerationInfo?: MessageGenerationInfo | null
        }) => void
        updateRerollTarget?: (state: {
            rerollIcon: boolean|'dynamic'|'force'
            onNextSwipe: () => void
            onDeleteSwipe: () => void
            currentPage: number
            totalPages: number
        }) => void
    }
    // Stable per-index rows. Compare fields directly without hashing message
    // text or allocating a key string for every row on every streamed chunk.
    type Row = {
        element: HTMLDivElement
        inst: ChatInstance
        key: string
        text: string
        id: string | undefined
        role: Message['role']
        comment: Message['isComment']
        disabled: Message['disabled']
        large: boolean
        reload: number
        swipe: number
        swipeCount: number
        seen: number
        mode: StreamingDisplayOptimizationMode
        active: boolean
        streaming: boolean
        reroll: boolean
        genInfo: Message['generationInfo']
    }
    const rows = new Map<number, Row>()
    let pass = 0
    const byKey = new Map<string, HTMLDivElement>()
    let serial = 0
    const charImage = $derived(getCharImage(currentCharacter.image, 'css'))
    const userImage = $derived(getCharImage(userIcon, 'css'))
    const simpleChar = $derived(createSimpleCharacter(currentCharacter))

    function releaseRow(row: Row) {
        unmount(row.inst)
        if (byKey.get(row.key) === row.element) byKey.delete(row.key)
        anchorKeeper?.unobserve(row.element)
        offscreenSkipper?.unobserve(row.element)
        row.element.remove()
    }

    const rerollTargetState = (message: Message, isRerollTarget: boolean) => isRerollTarget ? {
        rerollIcon: 'force' as const,
        onNextSwipe,
        onDeleteSwipe,
        currentPage: (message.swipeId ?? 0) + 1,
        totalPages: message.swipes?.length ?? 1,
    } : {
        rerollIcon: false as const,
        onNextSwipe: () => {},
        onDeleteSwipe: () => {},
        currentPage: 1,
        totalPages: 1,
    };

    const updateChatBody = () => {
        if(!chatBody){
            return
        }

        let previous: HTMLDivElement | null = null
        pass++
        let visibleCount = 0
        let loadStart = messages.length - 1
        let loadEnd = messages.length - loadPages
        const currentChat = currentCharacter.chats?.[currentCharacter.chatPage]
        const configuredPerformanceMode = DBState.db.streamingDisplayOptimizationMode ?? 'off';
        const performanceMode = currentChat?.isStreaming
            ? currentChat.activeStreamingDisplayOptimizationMode ?? configuredPerformanceMode
            : configuredPerformanceMode
        const activeStreamingIndex = performanceMode !== 'off' && currentChat?.isStreaming
            ? messages.length - 1
            : -1

        // Find the last real (non-comment, non-disabled) char message index
        // Only show reroll if it's the actual last non-disabled message
        let lastRealCharIdx = -1;
        let lastNonDisabledIdx = -1;
        for (let i = messages.length - 1; i >= 0; i--) {
            if (messages[i] && !messages[i].isComment && !messages[i].disabled) {
                lastNonDisabledIdx = i;
                break;
            }
        }
        if (lastNonDisabledIdx >= 0 && messages[lastNonDisabledIdx]?.role === 'char') {
            lastRealCharIdx = lastNonDisabledIdx;
        }

        if (range) {
            loadStart = range.end - 1
            loadEnd = range.start
        } else if(chatFoldedStateMessageIndex.index !== -1){
            loadStart = chatFoldedStateMessageIndex.index
            loadEnd = Math.max(0, chatFoldedStateMessageIndex.index - loadPages)
        }
        // The fold index (or a chat that just got shorter, mid-switch) can
        // point past the end: never read beyond the messages that are there.
        loadStart = Math.min(loadStart, messages.length - 1)

        const reloadPointerMap = get(ReloadChatPointer);
        // A whole chat mounting at once (opened, switched to): messages beyond
        // the first text budget, counted from the newest, land outside the
        // visible part. A chat within the budget starts with nothing skipped.
        const freshRender = rows.size === 0 || getCurrentChatRoomId() !== previousChatRoomId
            || (range && previousRange && (range.end <= previousRange.start || range.start >= previousRange.end));
        previousRange = range;
        let charsFromNewest = 0;
        // Older messages of a staged render land above what is on screen:
        // only the range this batch reveals, not a message re-mounted in the
        // same pass (streaming, an edit, a swipe on the newest message).
        const stagedBatch = revealBatchPending;
        revealBatchPending = false;
        const batchFrom = revealBatchFrom;
        const floor = Math.max(0, loadEnd);
        if (revealUntil !== -1 && loadPages !== revealLoadPages) {
            // more pages were asked for (scrolled to the top, "load all"): mount the rest now
            cancelReveal();
        }
        if (!staged) {
            cancelReveal();
        } else if (freshRender) {
            cancelReveal();
            const first = untrack(() => revealBoundary(loadStart, floor, REVEAL_FIRST_CHARS));
            if (first > floor) {
                revealUntil = first;
                revealLoadPages = loadPages;
                setStaging(true);
                scheduleReveal(floor);
            }
        }
        if (revealUntil !== -1) {
            loadEnd = Math.max(loadEnd, revealUntil);
        }

        for(let i=loadStart ; i >= loadEnd; i--){
            if(i < 0) break; // Prevent out of bounds
            const message = messages[i];
            // A hole in the array (an entry gone while switching): skip it.
            if (!message) continue;
            const charsBefore = charsFromNewest;
            // Only the separate streaming effect subscribes to the growing
            // text. All other fields (swipes, edits, flags) remain tracked.
            const activeStreamingMessage = i === activeStreamingIndex && message.role === 'char';
            const isStreaming = currentChat?.isStreaming === true && i === messages.length - 1 && message.role === 'char';
            const text = activeStreamingMessage ? untrack(() => message.data) : message.data
            charsFromNewest += typeof text === 'string' ? text.length : 0;
            const messageLargePortrait = message.role === 'user' ? (userIconPortrait ?? false) : ((currentCharacter as character).largePortrait ?? false);
            const reloadPointer = reloadPointerMap[i] ?? 0;
            const isRerollTarget = i === lastRealCharIdx;
            visibleCount++
            const swipe = message.swipeId ?? 0
            const swipeCount = message.swipes?.length ?? 0
            const row = rows.get(i)
            // Keep the row mounted in place when streaming ends (`active` flips
            // true → false), post-stream scripts/edits update `text`, generation
            // info arrives, or reroll updates `swipe` / `swipeCount`. Destroying
            // and remounting the DOM collapses the message height while markdown
            // re-parses asynchronously, slamming flex-col-reverse scrollTop to 0.
            if (!row || freshRender || row.id !== message.chatId || row.role !== message.role ||
                row.comment !== message.isComment || row.large !== messageLargePortrait ||
                row.disabled !== message.disabled || row.reload !== reloadPointer) {
                const messageKey = message.chatId ? `id:${message.chatId}` : `idx:${i}`
                const replaces = freshRender ? null : byKey.get(messageKey) ?? null
                const prevHeight = replaces && replaces.isConnected ? replaces.getBoundingClientRect().height : 0
                const b = document.createElement('div');
                b.setAttribute('x-hashed', String(++serial));
                b.classList.add('chat-message-container');
                b.setAttribute(MESSAGE_KEY_ATTR, messageKey);
                b.dataset.risuRow = String(i);
                const inst = mount(ChatRoot, {
                    target: b,
                    props: {
                        message: text,
                        isLastMemory: false,
                        idx: i,
                        totalLength: messages.length,
                        img: message.role === 'user' ? userImage : charImage,
                        onReroll: onReroll,
                        unReroll: unReroll,
                        ...rerollTargetState(message, isRerollTarget),
                        character: simpleChar,
                        largePortrait: messageLargePortrait,
                        messageGenerationInfo: message.generationInfo,
                        role: message.role,
                        isStreaming,
                        name: message.role === 'user' ? currentUsername : currentCharacter.name,
                        isComment: message.isComment ?? false,
                        disabled: message.disabled ?? false,
                        isOptimizedStreamingMessage: activeStreamingMessage,
                        streamingOptimizationMode: performanceMode,
                        rawStreamingText: text,
                    },

                })
                chatBody.insertBefore(b, previous ? previous.nextSibling : chatBody.firstChild)
                if (prevHeight > 0) holdElementHeight(b, prevHeight)
                previous = b
                byKey.set(messageKey, b)
                rows.set(i, { element: b, inst, key: messageKey, text,
                    id: message.chatId, role: message.role, comment: message.isComment, disabled: message.disabled,
                    large: messageLargePortrait, reload: reloadPointer, swipe, swipeCount, seen: pass,
                    mode: performanceMode, active: activeStreamingMessage, streaming: isStreaming, reroll: isRerollTarget,
                    genInfo: message.generationInfo })
                anchorKeeper?.observe(b);
                const mountedFar = (stagedBatch && i < batchFrom) || (freshRender && charsBefore >= REVEAL_FIRST_CHARS);
                offscreenSkipper?.observe(b, mountedFar, replaces);
                if (row) releaseRow(row)
            }
            else{
                previous = row.element
                row.seen = pass
                if (row.text !== text || row.mode !== performanceMode ||
                    row.active !== activeStreamingMessage || row.streaming !== isStreaming || row.genInfo !== message.generationInfo) {
                    row.text = text
                    row.mode = performanceMode
                    row.active = activeStreamingMessage
                    row.streaming = isStreaming
                    row.genInfo = message.generationInfo
                    row.inst.updateStreamingDisplay?.({
                        isOptimizedStreamingMessage: activeStreamingMessage,
                        streamingOptimizationMode: performanceMode,
                        rawStreamingText: text,
                        isStreaming,
                        message: text,
                        messageGenerationInfo: message.generationInfo,
                    })
                }
                if (row.reroll || isRerollTarget || row.swipe !== swipe || row.swipeCount !== swipeCount) {
                    row.reroll = isRerollTarget
                    row.swipe = swipe
                    row.swipeCount = swipeCount
                    row.inst.updateRerollTarget?.(rerollTargetState(message, isRerollTarget))
                }
            }
        }
        if (visibleCount < rows.size) {
            for (const [index, row] of rows) {
                if (row.seen === pass) continue
                releaseRow(row)
                rows.delete(index)
            }
        }
        offscreenSkipper?.setNewest(chatBody.firstElementChild)
    };

    let cancelAutoScrollCleanup: (() => void) | null = null;
    const ensureAutoScrollCancelListeners = () => {
        if (cancelAutoScrollCleanup || !chatBody?.parentElement) return;
        const sc = chatBody.parentElement;
        const cancelOnUserScroll = () => {
            if (autoScrollTimer !== undefined) {
                clearTimeout(autoScrollTimer);
                autoScrollTimer = undefined;
            }
        };
        const onPointerDown = (e: PointerEvent) => {
            if (e.target === sc) cancelOnUserScroll();
        };
        sc.addEventListener('wheel', cancelOnUserScroll, { passive: true });
        sc.addEventListener('touchstart', cancelOnUserScroll, { passive: true });
        sc.addEventListener('pointerdown', onPointerDown, { passive: true });
        cancelAutoScrollCleanup = () => {
            sc.removeEventListener('wheel', cancelOnUserScroll);
            sc.removeEventListener('touchstart', cancelOnUserScroll);
            sc.removeEventListener('pointerdown', onPointerDown);
        };
    };

    onDestroy(() => {
        clearTimeout(autoScrollTimer)
        cancelAutoScrollCleanup?.()
        cancelAutoScrollCleanup = null
        cancelReveal()
        anchorKeeper?.destroy()
        offscreenSkipper?.destroy()
        for (const row of rows.values()) unmount(row.inst)
        rows.clear()
        byKey.clear()
    })

    function checkIfAtBottom() {
        if (!chatBody || !chatBody.parentElement) return true;
        const sc = chatBody.parentElement;
        if (!chatBody.firstElementChild) return true;
        return distanceFromBottom(sc.scrollTop, sc.scrollHeight, sc.clientHeight) <= 100;
    }

    function scrollLatestIntoChatScreen() {
        if(!chatBody) return;
        const element = chatBody.firstElementChild as HTMLElement | null;
        const chatScreen = chatBody.parentElement;
        if(!element || !chatScreen) return;
        // Real heights for it and its neighbours before measuring.
        const release = revealMessage(element);
        scrollWithinContainer(element, chatScreen, { block: 'start', behavior: 'instant' });
        requestAnimationFrame(() => requestAnimationFrame(release));
    }

    export const scrollToLatestMessage = () => {
        if(!chatBody) return;
        hasNewUnreadMessage = false;
        scrollLatestIntoChatScreen();
    }

    // Turning the setting (or the scrollgod plugin) on/off takes effect at once.
    $effect(() => {
        void DBState.db.keepScrollPosition;
        void isScrollgodPluginActive(DBState.db.plugins);
        untrack(() => anchorKeeper?.refresh());
    });

    let previousLength = 0;
    let previousRange: import('src/ts/chatWindow').MessageRange | undefined;
    let previousChatRoomId: string | null = null;

    $effect(() => {
        void $ReloadChatPointer; // Make $effect track ReloadChatPointer changes
        void revealTick; // the next batch of a staged fresh render
        ensureAnchorKeeper();
        ensureOffscreenSkipper();
        ensureAutoScrollCancelListeners();
        untrack(() => anchorKeeper?.beforeMutation());
        const wasAtBottom = checkIfAtBottom();
        updateChatBody()

        const currentChatRoomId = getCurrentChatRoomId();
        const isSameChat = currentChatRoomId === previousChatRoomId;
        untrack(() => anchorKeeper?.afterMutation({ sameChat: isSameChat }));

        // Only auto-scroll if it's the same chat and new messages were added
        if (!isSameChat || messages.length !== previousLength) {
            clearTimeout(autoScrollTimer)
            autoScrollTimer = undefined
        }
        if (range && range.end < messages.length) {
            clearTimeout(autoScrollTimer)
            autoScrollTimer = undefined
        } else if(isSameChat && messages.length > previousLength){
            const lastMsg = messages[messages.length - 1];
            if(lastMsg && lastMsg.role === 'char' && !lastMsg.isComment && DBState.db.autoScrollToNewMessage){
                if(wasAtBottom || DBState.db.alwaysScrollToNewMessage){
                    autoScrollTimer = setTimeout(() => {
                        autoScrollTimer = undefined;
                        if (getCurrentChatRoomId() !== currentChatRoomId) return;
                        if (!DBState.db.alwaysScrollToNewMessage && !checkIfAtBottom()) return;
                        scrollLatestIntoChatScreen();
                    }, 700);
                } else {
                    hasNewUnreadMessage = true;
                }
            }
        }
        previousLength = messages.length;
        previousChatRoomId = currentChatRoomId;
    })

    $effect(() => {
        const room = currentCharacter.chats?.[currentCharacter.chatPage]
        if (!room?.isStreaming) return
        const i = messages.length - 1
        const msg = messages[i]
        if (msg?.role !== 'char') return
        const text = msg.data
        const row = rows.get(i)
        if (!row?.active || row.id !== msg.chatId || row.text === text) return
        row.text = text
        row.inst.updateStreamingDisplay?.({
            isOptimizedStreamingMessage: true,
            streamingOptimizationMode: row.mode,
            rawStreamingText: text,
        })
    })

</script>

<div class="flex flex-col-reverse" bind:this={chatBody}></div>
