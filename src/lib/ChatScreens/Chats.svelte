<script lang="ts">
    import type { character, Message, StreamingDisplayOptimizationMode } from 'src/ts/storage/database.svelte';
    import { mount, onDestroy, unmount, untrack } from 'svelte';
    // Each message is its own root; ChatRoot keeps a render error inside it (0.8.3).
    import ChatRoot from './ChatRoot.svelte';
    import { getCharImage } from 'src/ts/characters';
    import { createSimpleCharacter, DBState, selectedCharID, ReloadChatPointer } from 'src/ts/stores.svelte';
    import { chatFoldedStateMessageIndex } from 'src/ts/globalApi.svelte';
    import { get } from 'svelte/store';
    import { scrollWithinContainer } from './scrollWithin';
    import { createScrollAnchorKeeper, isScrollgodPluginActive, MESSAGE_KEY_ATTR, type ScrollAnchorKeeper } from 'src/ts/gui/scrollAnchor';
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
    // budget, and the older ones in at most three further batches after each
    // paint (every batch also re-lays-out the messages on screen, so many
    // small batches cost more in total than they win).
    const REVEAL_FIRST_CHARS = 30_000;
    const REVEAL_STEP_CHARS = 300_000;
    const REVEAL_MAX_BATCHES = 3;
    let revealStep = REVEAL_STEP_CHARS;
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
                const next = revealBoundary(revealUntil - 1, floor, revealStep);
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
        userIconPortrait,
        hasNewUnreadMessage = $bindable(false),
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
        userIconPortrait?: boolean
        hasNewUnreadMessage?: boolean
        /** A fresh render is still mounting older messages in batches. */
        staging?: boolean
    } = $props();

    let chatBody: HTMLDivElement;
    let hashes: Set<number> = new Set();
    type ChatInstance = {
        updateStreamingDisplay?: (state: {
            isOptimizedStreamingMessage: boolean
            streamingOptimizationMode: StreamingDisplayOptimizationMode
            rawStreamingText: string
        }) => void
        updateRerollTarget?: (state: {
            rerollIcon: boolean|'dynamic'|'force'
            onNextSwipe: () => void
            onDeleteSwipe: () => void
            currentPage: number
            totalPages: number
        }) => void
    }
    let mountInstances: Map<number, ChatInstance> = new Map();

    //Non-cryptographic hash function to generate a unique hash for each message
    function rollHash(hash:number, str:string):number {
        for (let i = 0, len = str.length; i < len; i++) {
            let chr = str.charCodeAt(i);
            hash = (hash << 5) - hash + chr;
            hash |= 0; // Convert to 32bit integer
        }
        return hash;
    }
    // The message text leads every message's hash. Every update (each
    // streamed chunk too) hashes all loaded messages, and a message can be
    // tens of KB, so the rolling state after the text is kept per index and
    // reused while the text is the same string. Same value as the former one-pass hash over
    // the whole key: the rolling hash just continues over the suffix.
    const dataHashMemo = new Map<number, { data: string, state: number }>();
    function messageHash(i: number, data: string, suffix: string): number {
        let memo = dataHashMemo.get(i);
        if (!memo || memo.data !== data) {
            memo = { data, state: rollHash(0, data) };
            dataHashMemo.set(i, memo);
        }
        let hash = rollHash(memo.state, suffix);
        if(hash == 0){
            hash = 1; // Ensure hash is not zero
        }
        return hash;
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

        let nextHash = 0;
        let currentHashes: Set<number> = new Set();
        const charImage = getCharImage(currentCharacter.image, 'css')
        const userImage = getCharImage(userIcon, 'css')
        const simpleChar = createSimpleCharacter(currentCharacter);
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

        if(chatFoldedStateMessageIndex.index !== -1){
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
        const freshRender = hashes.size === 0 || getCurrentChatRoomId() !== previousChatRoomId;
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
        if (freshRender) {
            cancelReveal();
            const first = revealBoundary(loadStart, floor, REVEAL_FIRST_CHARS);
            if (first > floor) {
                revealUntil = first;
                revealLoadPages = loadPages;
                setStaging(true);
                let rest = 0;
                for (let k = first - 1; k >= floor; k--) {
                    const d = messages[k]?.data;
                    rest += typeof d === 'string' ? d.length : 0;
                }
                revealStep = Math.max(REVEAL_STEP_CHARS, Math.ceil(rest / REVEAL_MAX_BATCHES));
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
            charsFromNewest += typeof message.data === 'string' ? message.data.length : 0;
            const messageLargePortrait = message.role === 'user' ? (userIconPortrait ?? false) : ((currentCharacter as character).largePortrait ?? false);
            const reloadPointer = reloadPointerMap[i] ?? 0;
            const isRerollTarget = i === lastRealCharIdx;
            const activeStreamingMessage = i === activeStreamingIndex && message.role === 'char';
            const hashMessageData = activeStreamingMessage ? '' : message.data;
            const hashSuffix = (message.chatId ?? '') + i.toString() + messageLargePortrait.toString() + message.disabled?.toString() + reloadPointer.toString() + (message.swipeId ?? 0).toString() + (message.swipes?.length ?? 0).toString();
            const currentHash = messageHash(i, typeof hashMessageData === 'string' ? hashMessageData : String(hashMessageData), hashSuffix);
            currentHashes.add(currentHash);
            if(!hashes.has(currentHash)){
                const messageKey = message.chatId ? `id:${message.chatId}` : `idx:${i}`;
                // The same message's container being replaced (a message before
                // it was removed, so its index and hash changed).
                const replaces = freshRender ? null : chatBody.querySelector(`[${MESSAGE_KEY_ATTR}="${CSS.escape(messageKey)}"]`);
                const b = document.createElement('div');
                b.setAttribute('x-hashed', currentHash.toString());
                b.classList.add('chat-message-container');
                b.setAttribute(MESSAGE_KEY_ATTR, messageKey);
                const inst = mount(ChatRoot, {
                    target: b,
                    props: {
                        message: message.data,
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
                        name: message.role === 'user' ? currentUsername : currentCharacter.name,
                        isComment: message.isComment ?? false,
                        disabled: message.disabled ?? false,
                        isOptimizedStreamingMessage: activeStreamingMessage,
                        streamingOptimizationMode: performanceMode,
                        rawStreamingText: message.data,
                    },

                })
                mountInstances.set(currentHash, inst);
                const nextElement = nextHash === 0 ? null : chatBody.querySelector(`[x-hashed="${nextHash}"]`);
                if(nextElement){
                    chatBody.insertBefore(b, nextElement?.nextSibling);
                }
                else{
                    chatBody.prepend(b);
                }
                anchorKeeper?.observe(b);
                const mountedFar = (stagedBatch && i < batchFrom) || (freshRender && charsBefore >= REVEAL_FIRST_CHARS);
                offscreenSkipper?.observe(b, mountedFar, replaces);
            }
            else{
                const inst = mountInstances.get(currentHash)
                inst?.updateStreamingDisplay?.({
                    isOptimizedStreamingMessage: activeStreamingMessage,
                    streamingOptimizationMode: performanceMode,
                    rawStreamingText: message.data,
                })
                // A message that stopped being the reroll target must also drop its
                // swipe-delete control: onDeleteSwipe acts on the current last message.
                inst?.updateRerollTarget?.(rerollTargetState(message, isRerollTarget))
            }
            nextHash = currentHash;

        }

        //@ts-expect-error Set<T> requires type arg, and Set.difference needs 'esnext' lib (polyfilled by Core-js)
        const toRemove:Set = hashes.difference(currentHashes);
        toRemove.forEach((hash) => {
            const inst = mountInstances.get(hash);
            if(inst){
                unmount(inst);
                mountInstances.delete(hash);
            }
            const element = chatBody.querySelector(`[x-hashed="${hash}"]`);
            if(element){
                anchorKeeper?.unobserve(element);
                offscreenSkipper?.unobserve(element);
                chatBody.removeChild(element);
            }
        });

        hashes = currentHashes;
        // The newest message grows while a reply streams and is what "go to
        // the new message" measures: never skipped.
        offscreenSkipper?.setNewest(chatBody.firstElementChild);
        // Indices past the end (messages removed) keep no text alive.
        for (const k of dataHashMemo.keys()) if (k >= messages.length) dataHashMemo.delete(k);
    };

    onDestroy(() => {
        console.log('Unmounting Chats');
        cancelReveal();
        anchorKeeper?.destroy();
        anchorKeeper = null;
        offscreenSkipper?.destroy();
        offscreenSkipper = null;
        hashes.clear();
        dataHashMemo.clear();
        mountInstances.forEach((inst) => {
            unmount(inst);
        });
        mountInstances.clear();
    })

    function checkIfAtBottom() {
        if (!chatBody || !chatBody.parentElement) return true;
        const sc = chatBody.parentElement;
        const lastEl = chatBody.firstElementChild;
        if (!lastEl) return true;
        const rect = lastEl.getBoundingClientRect();
        const scRect = sc.getBoundingClientRect();
        return rect.top <= scRect.bottom + 100;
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
    let previousChatRoomId: string | null = null;

    $effect(() => {
        void $ReloadChatPointer; // Make $effect track ReloadChatPointer changes
        void revealTick; // the next batch of a staged fresh render
        ensureAnchorKeeper();
        ensureOffscreenSkipper();
        untrack(() => anchorKeeper?.beforeMutation());
        const wasAtBottom = checkIfAtBottom();
        updateChatBody()

        const currentChatRoomId = getCurrentChatRoomId();
        const isSameChat = currentChatRoomId === previousChatRoomId;
        untrack(() => anchorKeeper?.afterMutation({ sameChat: isSameChat }));

        // Only auto-scroll if it's the same chat and new messages were added
        if(isSameChat && messages.length > previousLength){
            const lastMsg = messages[messages.length - 1];
            if(lastMsg && lastMsg.role === 'char' && DBState.db.autoScrollToNewMessage){
                if(wasAtBottom || DBState.db.alwaysScrollToNewMessage){
                    setTimeout(() => {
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

</script>

<div class="flex flex-col-reverse" bind:this={chatBody}></div>
