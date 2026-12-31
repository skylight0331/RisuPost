<script lang="ts" module>
    import type { EditTarget } from 'src/ts/story/patches'
    import { forgetDraft, remember, recoverDraft, type Draft } from 'src/ts/story/editDrafts'
    let active: HTMLElement
    let hot: (() => void) | undefined

    type FixedEntry = { el: HTMLElement; clear: () => void; follow: () => void }
    const fixedEntries = new Set<FixedEntry>()
    let sharedListenersAttached = false
    let scrollRaf = 0

    function onSharedScroll() {
        if (hot) hot()
        if (!fixedEntries.size || scrollRaf) return
        scrollRaf = requestAnimationFrame(() => {
            scrollRaf = 0
            if (document.hidden) return
            const mid = innerHeight * 0.4
            for (const entry of fixedEntries) {
                const rect = entry.el.getBoundingClientRect()
                if (rect.bottom >= mid && rect.top <= mid) {
                    entry.follow()
                    break
                }
            }
        })
    }

    function onSharedResize() {
        if (hot) hot()
    }

    function ensureSharedListeners() {
        if (sharedListenersAttached || typeof window === 'undefined') return
        sharedListenersAttached = true
        window.addEventListener('scroll', onSharedScroll, { capture: true, passive: true })
        window.addEventListener('resize', onSharedResize, { passive: true })
    }

    function releaseSharedListenersIfIdle() {
        if (!sharedListenersAttached || fixedEntries.size > 0 || activeInstances > 0) return
        sharedListenersAttached = false
        if (scrollRaf) {
            cancelAnimationFrame(scrollRaf)
            scrollRaf = 0
        }
        window.removeEventListener('scroll', onSharedScroll, true)
        window.removeEventListener('resize', onSharedResize)
    }

    let activeInstances = 0
</script>

<script lang="ts">
    import { onDestroy, tick } from 'svelte'
    import {
        ImagePlusIcon,
        PencilIcon,
        CheckIcon,
        Undo2Icon,
        ChevronUpIcon,
        ChevronDownIcon,
        XIcon
    } from '@lucide/svelte'
    import { toast } from 'svelte-sonner'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import { postPanel } from 'src/ts/postTools/panel'
    import { isMenuOpen } from 'src/lib/UI/ContextMenu/contextMenu.svelte'
    import { editingTurns } from 'src/ts/sync/screenRest.svelte'
    import { latestRangeUndo, undoChatEntry } from 'src/ts/chatManage/undoStack.svelte'
    import { prefs } from 'src/ts/story/preferences'
    import { paragraphs, matchingParagraphs, sameSource, type Paragraph, type Anchor } from 'src/ts/story/passages'
    import { blockOf, blocks, renderedIndex, atPoint, flash } from 'src/ts/story/paragraphDom'
    import { targetFor } from 'src/ts/story/patches'
    import { saveEdit, holdReply, inProgress } from 'src/ts/story/editService'
    import { paragraphEditors } from 'src/ts/search/findDom'
    import { selectEditorText } from 'src/ts/search/findEditor'
    import './story.css'

    let {
        root,
        chat,
        cha,
        at,
        ko,
        follow,
        illustrate,
        onwrite
    }: {
        root: HTMLElement
        chat: Chat
        cha: string
        at: number
        ko: boolean
        follow: boolean
        illustrate?: (block: HTMLElement) => void
        onwrite: (value: string) => void
    } = $props()
    const msg = $derived(chat.message[at])
    const visible = $derived(
        $prefs.pencil === 'hover' || $prefs.pencil === 'fixed' || ($prefs.pencil === 'follow' && follow)
    )
    const draftKey = $derived(JSON.stringify([cha, chat.id, msg?.chatId, msg?.swipeId]))
    const t = (k: string, en: string) => (ko ? k : en)
    let pin = $state<{ x: number; y: number }>()
    let area = $state<HTMLTextAreaElement>()
    let initialBlock: HTMLElement
    let hover: HTMLElement
    let mouse = { x: 0, y: 0 }
    let pinTime: ReturnType<typeof setTimeout>
    let show = $state<'pick' | 'choose' | 'write' | 'discard' | 'delete' | 'replace' | 'conflict' | ''>('')
    let parts = $state.raw<Paragraph[]>([])
    let candidates = $state.raw<number[]>([])
    let pos = $state(0)
    let text = $state('')
    let raw = $state('')
    let base = $state.raw<EditTarget>()
    let key = $state('')
    let caret = 0
    let anchorY = 0
    let fixed = $state(false)
    let chosen = $state(false)
    let activeUndo = $state('')
    let warning = $state('')
    let savedDraft = $state.raw<Draft>()
    let resumed = $state.raw<Draft>()
    let composing = false
    let picker = $state<HTMLElement>()
    let release: () => void
    let offset = 0
    let savedTarget = $state('')
    const dirty = $derived(!!base && text !== base.old.slice(base.start, base.end))

    function float(node: HTMLElement) {
        document.body.appendChild(node)
        return { destroy: () => node.remove() }
    }
    $effect(() => {
        if (pin && ($postPanel || isMenuOpen())) clear()
    })
    function clear() {
        clearTimeout(pinTime)
        pin = undefined
    }
    function hoverAt(block: HTMLElement, x: number, y: number) {
        if (show || active || !block || !block.isConnected || !block.textContent?.trim()) return
        if (hot !== clear) hot?.()
        hot = clear
        mouse = { x, y }
        hover = block
        clearTimeout(pinTime)
        const rect = block.getBoundingClientRect()
        const top = Math.max(8, Math.min(innerHeight - 48, Math.max(rect.top - 5, Math.min(y - 18, rect.bottom - 32))))
        pin = { x: Math.max(0, Math.min(innerWidth - 45, rect.right + 3)), y: top }
    }
    function stopPin() {
        clearTimeout(pinTime)
        pinTime = setTimeout(clear, 320)
    }

    $effect(() => {
        if (!root || !visible) return
        const el = root
        function move(e: PointerEvent) {
            if (e.buttons || e.pointerType === 'touch' || window.getSelection()?.toString()) return
            const block = blockOf(el, e.target as Element)
            if (block) hoverAt(block, e.clientX, e.clientY)
            else stopPin()
        }
        let down: { x: number; y: number; at: number } | undefined
        function startTap(e: PointerEvent) {
            down = e.pointerType === 'touch' && e.isPrimary ? { x: e.clientX, y: e.clientY, at: Date.now() } : undefined
        }
        function endTap(e: PointerEvent) {
            const from = down
            down = undefined
            if (
                !from ||
                e.pointerType !== 'touch' ||
                Date.now() - from.at > 430 ||
                Math.hypot(from.x - e.clientX, from.y - e.clientY) > 9 ||
                window.getSelection()?.toString() ||
                (e.target as Element)?.closest('a,input,button,textarea,select,summary,[contenteditable]')
            )
                return
            const block = blockOf(el, e.target as Element)
            if (block) {
                hoverAt(block, e.clientX, e.clientY)
                clearTimeout(pinTime)
                pinTime = setTimeout(clear, 4500)
            }
        }
        function leave(e: PointerEvent) {
            if (e.pointerType !== 'touch') stopPin()
        }
        const followLine = () => {
            clear()
            if ($prefs.pencil !== 'fixed' || document.hidden) return
            const rect = el.getBoundingClientRect()
            if (rect.bottom < innerHeight * 0.4 || rect.top > innerHeight * 0.4) return
            const x = rect.left + rect.width * 0.53,
                y = innerHeight * 0.4
            const b = document.elementFromPoint(x, y)
            const item = b && blockOf(el, b)
            if (item) hoverAt(item, x, y)
        }
        const fixedEntry: FixedEntry = { el, clear, follow: followLine }
        activeInstances++
        ensureSharedListeners()
        if ($prefs.pencil === 'fixed') {
            fixedEntries.add(fixedEntry)
            requestAnimationFrame(followLine)
        }
        el.addEventListener('pointermove', move, { passive: true })
        el.addEventListener('pointerleave', leave)
        el.addEventListener('pointerdown', startTap, { passive: true })
        el.addEventListener('pointerup', endTap, { passive: true })
        return () => {
            clear()
            fixedEntries.delete(fixedEntry)
            activeInstances = Math.max(0, activeInstances - 1)
            el.removeEventListener('pointermove', move)
            el.removeEventListener('pointerleave', leave)
            el.removeEventListener('pointerdown', startTap)
            el.removeEventListener('pointerup', endTap)
            if (hot === clear) hot = undefined
            releaseSharedListenersIfIdle()
        }
    })

    $effect(() => {
        const el = root
        if (!el) return
        paragraphEditors.set(el, (hit, node) => {
            if (!el.contains(node) || hit.ref !== at || hit.text !== msg?.data || !begin()) return false
            const index = parts.findIndex(p => !p.guarded && p.start <= hit.start && hit.end <= p.end)
            if (index < 0) {
                done()
                return false
            }
            initialBlock = blockOf(el, node instanceof Element ? node : node.parentElement)
            startWriting(index, undefined, hit)
            return true
        })
        return () => { paragraphEditors.delete(el) }
    })

    export function selected(value: string) {
        const node = window.getSelection()?.anchorNode
        const el = node instanceof Element ? node : node?.parentElement
        const item = el && blockOf(root, el)
        if (!item || !root.contains(item) || !item.textContent.includes(value)) return false
        open(item, 0, 0, value)
        window.getSelection()?.removeAllRanges()
        return true
    }
    function outline(el: HTMLElement) {
        initialBlock?.classList.remove('rp-picking')
        initialBlock = el
        initialBlock?.classList.add('rp-picking')
    }
    function point(el: HTMLElement) {
        const nodes = blocks(root)
        return renderedIndex(
            parts,
            nodes.map((b) => b.textContent),
            nodes.indexOf(el)
        )
    }
    function begin() {
        if (active || !root || !msg?.chatId || msg.role !== 'char' || show) return false
        if (inProgress(chat.id) || chat.isStreaming) {
            toast.info(t('답변이 끝나면 고칠 수 있어요.', 'Wait for the reply to finish.'))
            return false
        }
        active = root
        release = holdReply(msg.chatId)
        savedTarget = msg.chatId
        key = draftKey
        raw = msg.data
        parts = paragraphs(raw)
        warning = ''
        candidates = []
        pos = 0
        text = ''
        base = undefined
        caret = 0
        chosen = false
        savedDraft = recoverDraft(key, msg)
        resumed = undefined
        activeUndo = latestRangeUndo(cha, chat.id, msg.chatId)
        clear()
        return true
    }

    export function open(target?: HTMLElement, x = 0, y = 0, selection = '') {
        if (!begin()) return
        const list = blocks(root)
        if (!target) {
            const onScreen = list.find((b) => {
                const r = b.getBoundingClientRect()
                return r.bottom > 80 && r.top < innerHeight - 72
            })
            if (onScreen) {
                outline(onScreen)
                show = 'pick'
                void tick().then(() => picker?.focus({ preventScroll: true }))
                return
            }
            choose()
            return
        }
        const index = point(target)
        initialBlock = target
        if (index < 0) {
            choose(target.textContent)
            return
        }
        const range = parts[index]
        const rawBlock = raw.slice(range.start, range.end)
        const cursor = atPoint(target, x, y)
        caret = Math.max(0, cursor)
        if (
            selection &&
            rawBlock.includes(selection) &&
            rawBlock.indexOf(selection) === rawBlock.lastIndexOf(selection) &&
            !range.guarded
        ) {
            const start = range.start + rawBlock.indexOf(selection)
            chosen = true
            caret = 0
            startWriting(index, { start, end: start + selection.length })
        } else startWriting(index)
    }

    function choose(near = '') {
        outline(undefined)
        candidates = near ? matchingParagraphs(parts, near) : []
        if (!candidates.length) candidates = parts.map((_, i) => i)
        show = 'choose'
        void tick().then(() => picker?.focus({ preventScroll: true }))
    }
    function select(index: number) {
        const list = blocks(root)
        const direct = list[index]
        initialBlock = direct && point(direct) === index ? direct : undefined
        startWriting(index)
    }
    function startWriting(index: number, range?: { start: number; end: number }, find?: {start:number; end:number}) {
        const p = parts[index]
        if (!p || p.guarded) {
            choose(p?.text)
            warning = t(
                '이 구간은 숨긴 내용이나 변환 문법이 있어 일반 문단만 수정할 수 있어요.',
                'This block contains protected formatting. Choose a plain paragraph.'
            )
            return
        }
        if (msg.chatId !== savedTarget || key !== draftKey || msg.data !== raw) {
            warning = t('원문이 바뀌었어요. 다시 열어 주세요.', 'The original changed. Reopen the editor.')
            choose()
            return
        }
        pos = index
        initialBlock?.classList.remove('rp-picking')
        let { start, end } = range ?? p
        if (!range) {
            const prefix = /^\s*(?:(?:>+\s*)|(?:[*+-]|\d+[.)]|#{1,6})\s+)/.exec(raw.slice(start, end))
            if (prefix) start += prefix[0].length
        }
        base = targetFor(chat, msg, { start, end })
        text = raw.slice(start, end)
        anchorY = initialBlock?.getBoundingClientRect().top ?? 0
        fixed =
            innerWidth < 680 ||
            !initialBlock?.isConnected ||
            chosen ||
            initialBlock.getBoundingClientRect().height > innerHeight * 0.8
        show = 'write'
        void focusField(find && {start:find.start - start, end:find.end - start})
    }
    async function focusField(find?: {start:number; end:number}) {
        await tick()
        if (!area) return
        area.focus({ preventScroll: true })
        if (find && find.start >= 0 && find.end <= text.length) {
            selectEditorText(area, {text, start:find.start, end:find.end})
        } else {
            const index = Math.min(text.length, caret)
            area.setSelectionRange(index, index)
            // Browsers scroll their textarea to a programmatically focused selection.
            if (text.length > 700)
                area.scrollTop = area.scrollHeight * (index / Math.max(1, text.length)) - area.clientHeight * 0.35
        }
        const r = area.getBoundingClientRect()
        if (!fixed && (r.bottom > innerHeight - 94 || r.top < 16))
            area.scrollIntoView({ block: 'center', behavior: 'instant' })
    }

    function mountEditor(node: HTMLElement) {
        if (fixed || !initialBlock?.isConnected) return float(node)
        const block = initialBlock
        const prior = block.style.display
        block.before(node)
        block.style.display = 'none'
        // An asynchronous rerender can remove the entire Markdown subtree.
        const changed = new MutationObserver(() => {
            if (!node.isConnected && show) {
                fixed = true
                document.body.append(node)
                void focusField()
            }
        })
        changed.observe(root, { childList: true, subtree: true })
        return {
            destroy: () => {
                changed.disconnect()
                block.style.display = prior
                node.remove()
            }
        }
    }
    function done(saved = false) {
        if (!show && active !== root) return
        initialBlock?.classList.remove('rp-picking')
        const index = pos,
            y = anchorY,
            wasWriting = !!base
        const id = savedTarget
        show = ''
        if (active === root) active = undefined
        release?.()
        release = undefined
        base = undefined
        text = ''
        raw = ''
        parts = []
        initialBlock = undefined
        anchorY = 0
        if (wasWriting)
            void tick().then(() =>
                requestAnimationFrame(() => {
                    if (!root?.isConnected || msg?.chatId !== id) return
                    const block = blocks(root)[index]
                    if (block) {
                        if (saved) flash(block)
                        if (y > 0 && y < innerHeight && block.closest('.risu-chat')) {
                            const diff = block.getBoundingClientRect().top - y
                            let scroller = block.parentElement
                            while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY))
                                scroller = scroller.parentElement
                            if (scroller && Math.abs(diff) > 1 && block.scrollHeight < innerHeight * 0.8)
                                scroller.scrollTop += diff
                        }
                        if (!block.hasAttribute('tabindex')) block.tabIndex = -1
                        block.focus({ preventScroll: true })
                    }
                })
            )
    }
    function cancel() {
        if (show === 'delete' || show === 'discard' || show === 'replace') {
            show = 'write'
            return
        }
        if (dirty) {
            show = 'discard'
            return
        }
        done()
    }
    function save(confirmed = false) {
        if (!base || composing || !dirty) return
        if (!confirmed && savedDraft && text.trim()) {
            show = 'replace'
            return
        }
        if (!confirmed && !text.trim()) {
            show = 'delete'
            return
        }
        const result = saveEdit(chat, cha, base, text, t('문단을 수정했어요.', 'Paragraph updated.'), ko)
        if (result.ok === false) {
            if (result.reason === 'changed' || result.reason === 'missing') {
                show = 'conflict'
                return
            }
            warning =
                result.reason === 'empty'
                    ? t('메시지 전체를 비울 수 없어요.', 'A message cannot be empty.')
                    : t('지금은 저장할 수 없어요. 잠시 후 다시 시도하세요.', 'Cannot save now. Try again later.')
            show = 'write'
            return
        }
        const session = key
        // Keep a recovery copy until the server acknowledges this exact save.
        const pending = remember(session, { target: base, text, index: pos, selected: chosen }, result.undo)
        void result.settled.then((saved) => {
            if (saved) {
                forgetDraft(session, pending)
                if (savedDraft === pending) savedDraft = undefined
            }
        })
        onwrite(msg.data)
        done(true)
    }
    function reopen() {
        if (!base || key !== draftKey || msg.chatId !== savedTarget) return
        const latest = paragraphs(msg.data)
        if (latest.length !== parts.length || latest[pos]?.guarded || !latest[pos]) return
        raw = msg.data
        parts = latest
        base = targetFor(chat, msg, latest[pos])
        fixed = true
        show = 'write'
        warning = t('최신 문단과 비교한 다음 저장하세요.', 'Check the latest paragraph before saving.')
        void focusField()
    }
    function resume() {
        if (!savedDraft || dirty) return
        const { target, index } = savedDraft
        if (
            !sameSource(target, msg) ||
            target.chat !== chat.id ||
            target.owner !== msg.role ||
            !parts[index] ||
            parts[index].guarded ||
            target.start < parts[index].start ||
            target.end > parts[index].end
        ) {
            warning = t(
                '임시본을 쓰던 원문이 바뀌었어요. 복사한 후 다시 열어 주세요.',
                'The draft source changed. Copy it and reopen.'
            )
            return
        }
        const pending = savedDraft
        resumed = savedDraft
        savedDraft = undefined
        chosen = !!pending.selected
        initialBlock = undefined
        startWriting(pending.index, pending.target)
        text = pending.text
        caret = text.length
    }
    function undo() {
        const result = undoChatEntry(activeUndo)
        if (result.ok) {
            onwrite(msg.data)
            done(true)
        } else warning = t('수정 이후 바뀐 문단은 덮어쓰지 않아요.', 'Cannot undo over newer changes.')
    }

    function next(move: number) {
        const items = blocks(root)
        const block = items[Math.max(0, Math.min(items.length - 1, items.indexOf(initialBlock) + move))]
        if (block) {
            outline(block)
            block.scrollIntoView({ block: 'nearest' })
        }
    }
    function usePicked() {
        const block = initialBlock
        if (!block) {
            choose()
            return
        }
        const i = point(block)
        if (i < 0) choose(block.textContent)
        else startWriting(i)
    }

    $effect(() => {
        if (!root) return
        const holder = root.closest<HTMLElement>('[data-chat-index]')
        function locateEvent(event: CustomEvent<{ spot?: Anchor; edit: boolean; chatId: string; pos: number }>) {
            const { spot, edit, chatId, pos } = event.detail
            if (chatId !== chat.id || pos !== at || active) return
            if (!spot || !sameSource(spot, msg)) {
                if (edit) open()
                return
            }
            const list = blocks(root)
            const index = spot.paragraph - 1
            const item = list[index]
            if (
                item &&
                renderedIndex(
                    paragraphs(msg.data),
                    list.map((el) => el.textContent),
                    index
                ) === index
            ) {
                item.scrollIntoView({ block: 'center' })
                if (edit && begin()) {
                    initialBlock = item
                    caret = spot.offset
                    startWriting(index)
                } else flash(item)
            } else if (edit && begin()) choose()
        }
        holder?.addEventListener('risupost:locate', locateEvent)
        return () => holder?.removeEventListener('risupost:locate', locateEvent)
    })
    $effect(() => {
        if (!show || !root) return
        const el = root
        editingTurns.update((v) => v + 1)
        function click(e: MouseEvent) {
            if ((e.target as Element).closest('[data-rp-editor]')) return
            if (show === 'pick') {
                const block = blockOf(el, e.target as Element)
                if (!block) return
                e.preventDefault()
                e.stopImmediatePropagation()
                outline(block)
                caret = atPoint(block, e.clientX, e.clientY)
                usePicked()
            }
        }
        function track(e: PointerEvent) {
            if (show === 'pick' && e.pointerType === 'mouse') {
                const block = blockOf(el, e.target as Element)
                if (block) outline(block)
            }
        }
        function keydown(e: KeyboardEvent) {
            if (e.isComposing || composing || e.keyCode === 229) return
            if (e.key === 'Escape') {
                e.preventDefault()
                e.stopImmediatePropagation()
                cancel()
            } else if (
                show === 'pick' &&
                ['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key) &&
                !(e.target as Element)?.closest('button')
            ) {
                e.preventDefault()
                e.stopImmediatePropagation()
                if (e.key === 'Enter') usePicked()
                else next(e.key === 'ArrowUp' ? -1 : 1)
            } else if (show === 'write' && e.target === area && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.stopImmediatePropagation()
                e.preventDefault()
                save()
            }
        }
        function back(e: Event) {
            e.preventDefault()
            cancel()
        }
        function metrics() {
            offset = Math.max(
                0,
                innerHeight - (visualViewport?.height ?? innerHeight) - (visualViewport?.offsetTop ?? 0)
            )
            const modal = document.querySelector<HTMLElement>('[data-rp-editor]')
            modal?.style.setProperty('--kb', offset + 'px')
            modal?.style.setProperty('--vh', (visualViewport?.height ?? innerHeight) + 'px')
        }
        function pagehide(event: PageTransitionEvent) {
            if (!event.persisted) keepInterruptedEdit()
        }
        window.addEventListener('pagehide', pagehide)
        window.addEventListener('keydown', keydown, true)
        window.addEventListener('risupost:edit-back', back)
        visualViewport?.addEventListener('resize', metrics)
        visualViewport?.addEventListener('scroll', metrics)
        void tick().then(metrics)
        el.addEventListener('click', click, true)
        el.addEventListener('pointermove', track)
        return () => {
            editingTurns.update((v) => v - 1)
            window.removeEventListener('pagehide', pagehide)
            window.removeEventListener('keydown', keydown, true)
            window.removeEventListener('risupost:edit-back', back)
            visualViewport?.removeEventListener('resize', metrics)
            visualViewport?.removeEventListener('scroll', metrics)
            el.removeEventListener('click', click, true)
            el.removeEventListener('pointermove', track)
        }
    })
    function keepInterruptedEdit() {
        // The derived dirty flag may already have been torn down when the
        // row leaves the viewport. Read the editor state itself instead.
        if (!show || !base || !key || savedDraft || text === base.old.slice(base.start, base.end)) return
        remember(key, { target: base, text, index: pos, selected: chosen })
    }
    onDestroy(() => {
        keepInterruptedEdit()
        if (show) done()
        clear()
    })
</script>

{#if pin && !show}
    <!-- Keep the conditional's DOM range in the chat. Moving its first
         sibling alone lets Svelte remove later body portals on teardown. -->
    <span style="display:contents"
        ><span use:float style="display:contents">
            <button
                type="button"
                class="rp-pencil"
                style:left={pin.x + 'px'}
                style:top={pin.y + 'px'}
                title={t('이 문단 수정', 'Edit paragraph')}
                aria-label={t('이 문단 수정', 'Edit paragraph')}
                onpointerenter={() => clearTimeout(pinTime)}
                onpointerleave={stopPin}
                onclick={() => open(hover, mouse.x, mouse.y)}
            >
                <PencilIcon size={16} />
            </button>
            {#if illustrate}
                <button
                    type="button"
                    class="rp-pencil-art"
                    style:left={pin.x + 'px'}
                    style:top={(pin.y > innerHeight - 86 ? pin.y - 38 : pin.y + 38) + 'px'}
                    title={t('이 문단에 삽화 그리기', 'Illustrate this paragraph')}
                    aria-label={t('이 문단에 삽화 그리기', 'Illustrate this paragraph')}
                    onpointerenter={() => clearTimeout(pinTime)}
                    onpointerleave={stopPin}
                    onclick={() => {
                        const block = hover
                        clear()
                        illustrate(block)
                    }}
                >
                    <ImagePlusIcon size={16} />
                </button>
            {/if}
        </span></span
    >
{/if}

{#snippet draftActions()}
    {#if savedDraft}
        <div class="st-row st-note">
            <small>{savedDraft.after ? t('저장 미확인', 'Save unconfirmed') : t('아직 저장 안 됨', 'Unsaved')}</small>
            {#if !dirty && sameSource(savedDraft.target, msg)}
                <button onclick={resume}>{t('임시본 이어 쓰기', 'Resume draft')}</button>
            {/if}
            <button onclick={() => navigator.clipboard?.writeText(savedDraft.text)}
                >{t('임시본 복사', 'Copy draft')}</button
            >
            <button
                onclick={() => {
                    forgetDraft(key, savedDraft)
                    savedDraft = undefined
                }}>{t('임시본 지우기', 'Remove draft')}</button
            >
        </div>
    {/if}
{/snippet}
{#if show === 'pick'}
    <div
        class="story-ui rp-picker"
        data-rp-editor
        role="group"
        aria-label={t('문단 선택', 'Select paragraph')}
        tabindex="-1"
        bind:this={picker}
    >
        <span>{t('고칠 문단을 누르세요', 'Choose a paragraph')}</span>
        <button aria-label={t('이전', 'Previous')} onclick={() => next(-1)}><ChevronUpIcon size={16} /></button>
        <button aria-label={t('다음', 'Next')} onclick={() => next(1)}><ChevronDownIcon size={16} /></button>
        <button class="st-primary" onclick={usePicked}>{t('수정', 'Edit')}</button>
        <button aria-label={t('닫기', 'Close')} onclick={cancel}><XIcon size={16} /></button>
        {#if activeUndo}<button onclick={undo}><Undo2Icon size={14} />{t('수정 취소', 'Undo edit')}</button>{/if}
        {@render draftActions()}
        {#if warning}<span role="alert">{warning}</span>{/if}
    </div>
{:else if show === 'choose'}
    <div
        class="story-ui rp-choose st-stack"
        data-rp-editor
        role="dialog"
        aria-label={t('원문 선택', 'Find source')}
        tabindex="-1"
        bind:this={picker}
    >
        <div class="st-row">
            <h3 class="st-fill">{t('원문에서 고칠 위치를 선택하세요', 'Choose the original passage')}</h3>
            <button class="st-icon" onclick={cancel} aria-label={t('닫기', 'Close')}><XIcon size={17} /></button>
        </div>
        {@render draftActions()}
        {#if warning}<div role="alert" class="st-warning">{warning}</div>{/if}
        <div class="st-scroll st-stack">
            {#each candidates as i}
                <button disabled={parts[i].guarded} onclick={() => select(i)}>
                    <small>¶ {i + 1} {parts[i].guarded ? t('· 보호된 구간', '· Protected') : ''}</small>
                    {#if parts[i - 2]}<small>{parts[i - 2].text.slice(-80)}</small>{/if}
                    {#if parts[i - 1]}<small>{parts[i - 1].text.slice(-80)}</small>{/if}
                    {parts[i].text.slice(0, 260)}
                    {#if parts[i + 1]}<small>{parts[i + 1].text.slice(0, 80)}</small>{/if}
                </button>
            {:else}
                <p class="st-muted">
                    {t(
                        '수정 가능한 본문을 찾지 못했어요. 전체 수정에서 확인하세요.',
                        'No editable text found. Open the full editor.'
                    )}
                </p>
            {/each}
        </div>
    </div>
{:else if show}
    <div
        class="story-ui rp-line-edit"
        class:fixedEdit={fixed}
        data-rp-editor
        use:mountEditor
        role="group"
        aria-label={t('이 문단 수정', 'Edit paragraph')}
    >
        <div class="st-row top">
            <PencilIcon size={14} /><strong
                >{chosen ? t('선택한 글 수정', 'Edit selection') : t('이 문단 수정', 'Edit paragraph')}</strong
            >
            <small class="st-push">{t('원문', 'Original')} · {pos + 1} / {parts.length}</small>
        </div>
        {@render draftActions()}
        {#if warning}<p role="alert" class="st-warning">{warning}</p>{/if}
        {#if show === 'conflict'}
            <div class="version">
                <h3>{t('이 답변이 바뀌었어요', 'This reply changed')}</h3>
                <small>{t('처음 글', 'Original')}</small>
                <p>{base.old.slice(base.start, base.end)}</p>
                {#if key === draftKey && msg.chatId === savedTarget}
                    <small>{t('현재 문단', 'Latest paragraph')}</small>
                    <p>{paragraphs(msg.data)[pos]?.text}</p>
                {/if}
                <small>{t('내 수정', 'Your change')}</small>
                <p>{text}</p>
            </div>
            <div class="st-row">
                <button onclick={() => done()}>{t('최신 글 유지', 'Keep latest')}</button>
                <button onclick={() => navigator.clipboard?.writeText(text)}>{t('내 문장 복사', 'Copy mine')}</button>
                {#if key === draftKey && !chosen && paragraphs(msg.data).length === parts.length && !parts[pos]?.guarded}
                    <button class="st-primary" onclick={reopen}
                        >{t('두 글을 보며 다시 수정', 'Compare and edit')}</button
                    >
                {/if}
            </div>
        {:else if show === 'discard'}
            <div class="st-row">
                <button onclick={() => (show = 'write')}>{t('계속 수정', 'Keep editing')}</button>
                <button
                    onclick={() => {
                        remember(key, { target: base, text, index: pos, selected: chosen })
                        done()
                    }}>{savedDraft ? t('임시본 교체', 'Replace draft') : t('임시로 두기', 'Keep draft')}</button
                >
                <button
                    onclick={() => {
                        forgetDraft(key, resumed)
                        done()
                    }}>{t('버리기', 'Discard')}</button
                >
            </div>
        {:else if show === 'replace'}
            <p>
                {t(
                    '저장하면 이 답변의 이전 임시본이 사라져요. 필요한 내용은 먼저 복사하세요.',
                    'Saving replaces the earlier draft of this reply. Copy anything you need first.'
                )}
            </p>
            <div class="st-row">
                <button onclick={cancel}>{t('계속 수정', 'Keep editing')}</button>
                <button class="st-primary" onclick={() => save(true)}
                    >{t('임시본 교체하고 저장', 'Replace draft and save')}</button
                >
            </div>
        {:else if show === 'delete'}
            {#if savedDraft}<p>
                    {t('이 답변의 이전 임시본도 지워져요.', 'This will also remove the earlier draft of this reply.')}
                </p>{/if}
            <div class="st-row">
                {t('이 문단을 지울까요?', 'Delete this paragraph?')}<button onclick={cancel}
                    >{t('취소', 'Cancel')}</button
                ><button onclick={() => save(true)}>{t('지우기', 'Delete')}</button>
            </div>
        {:else}
            {#if fixed && parts[pos - 1]}<small class="neighbor">{parts[pos - 1].text.slice(-130)}</small>{/if}
            {#if warning && base}<p class="st-quote">{base.old.slice(base.start, base.end)}</p>{/if}
            <textarea
                aria-label={t('문단 내용', 'Paragraph text')}
                bind:this={area}
                bind:value={text}
                rows={Math.min(12, Math.max(2, text.split('\n').length + Math.ceil(text.length / 55)))}
                oncompositionstart={() => (composing = true)}
                oncompositionend={() => (composing = false)}
                onkeydown={(e) => e.stopPropagation()}
            ></textarea>
            {#if fixed && parts[pos + 1]}<small class="neighbor">{parts[pos + 1].text.slice(0, 130)}</small>{/if}
            <div class="st-row actions">
                {#if activeUndo && !dirty}<button
                        onclick={undo}
                        aria-label={t('이전 수정 되돌리기', 'Undo previous edit')}><Undo2Icon size={14} /></button
                    >{/if}
                <small>{text.includes('\n\n') ? t('새 문단 포함', 'Multiple paragraphs') : 'Ctrl / ⌘ + Enter'}</small>
                <button class="st-push" onclick={cancel}>{t('취소', 'Cancel')}</button>
                <button class="st-primary" disabled={!dirty} onclick={() => save()}
                    ><CheckIcon size={16} />{t('저장', 'Save')}</button
                >
            </div>
        {/if}
    </div>
{/if}

<style>
    :global(.rp-picking) {
        outline: 1px solid var(--risu-theme-primary);
        outline-offset: 3px;
        background: color-mix(in srgb, var(--risu-theme-primary) 12%, transparent);
        border-radius: 6px;
        cursor: text;
    }
    .rp-pencil,
    .rp-pencil-art {
        position: fixed;
        width: 38px;
        height: 36px;
        display: grid;
        place-items: center;
        background: var(--risu-theme-bgcolor);
        color: var(--risu-theme-textcolor);
        border: 1px solid color-mix(in srgb, var(--risu-theme-primary) 48%, transparent);
        box-shadow: 0 2px 9px #0002;
        cursor: pointer;
        border-radius: 11px;
        z-index: 55;
    }
    .rp-pencil:hover,
    .rp-pencil-art:hover {
        background: var(--risu-theme-primary);
        color: white;
    }
    .rp-line-edit,
    .rp-picker,
    .rp-choose {
        background: var(--st-bg);
        border: 1px solid var(--st-accent);
        border-radius: 15px;
        box-shadow: 0 7px 25px #0002;
        padding: 13px 16px;
        max-width: 100%;
        white-space: normal;
        letter-spacing: normal;
        text-align: start;
    }
    .rp-picker,
    .rp-choose,
    .fixedEdit {
        position: fixed;
        z-index: 1550;
        inset-inline: 0;
        margin: auto;
        bottom: calc(14px + env(safe-area-inset-bottom) + var(--kb, 0px));
        max-width: 96vw;
        max-height: calc(var(--vh, 100dvh) - 24px);
        overflow: auto;
        width: min(600px, 96vw);
        overscroll-behavior: contain;
    }
    .rp-picker {
        width: fit-content;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        flex-wrap: wrap;
        padding: 8px 12px;
    }
    .rp-choose {
        height: min(78dvh, 630px);
        top: 0;
    }
    .rp-choose .st-scroll {
        padding: 5px;
    }
    .rp-choose .st-scroll button {
        flex-direction: column;
        align-items: stretch;
        text-align: start;
    }
    .rp-line-edit {
        font-size: inherit;
        line-height: inherit;
        margin-block: 8px;
        background: color-mix(in srgb, var(--st-accent) 5%, var(--st-bg));
    }
    .rp-line-edit .top {
        font-size: 13px;
        line-height: 1.5;
        color: var(--st-tone);
        margin-bottom: 8px;
    }
    .rp-line-edit textarea {
        font: inherit;
        line-height: inherit;
        border: 0;
        background: none;
        max-height: min(48dvh, 420px);
        min-height: 2.8em;
        padding: 2px 1px;
        outline: none !important;
        field-sizing: content;
        resize: vertical;
        box-shadow: none;
        color: var(--st-ink);
        margin: 5px 0;
    }
    .rp-line-edit .actions {
        gap: 6px;
        border-top: 1px solid var(--st-line);
        padding-top: 9px;
        margin-top: 9px;
    }
    .rp-line-edit .neighbor {
        display: block;
        white-space: nowrap;
        text-overflow: ellipsis;
        overflow: hidden;
    }
    .rp-line-edit.fixedEdit {
        font-size: 16px;
        line-height: 1.65;
        background: var(--st-bg);
        box-shadow: 0 0 0 100vmax #0005;
    }
    .rp-line-edit.fixedEdit textarea {
        max-height: calc(var(--vh, 100dvh) * 0.38);
        background: var(--st-raise);
        padding: 9px;
    }
    .version {
        max-height: 35dvh;
        overflow: auto;
    }
    .version p {
        margin: 4px 0 12px;
        color: var(--st-ink);
        white-space: pre-wrap;
    }
    @media (max-width: 530px) {
        .rp-line-edit.fixedEdit {
            width: 100%;
            max-width: 100%;
            border-radius: 18px 18px 0 0;
            bottom: var(--kb, 0px);
            margin: 0;
            padding-bottom: max(12px, env(safe-area-inset-bottom));
        }
        .actions small {
            display: none;
        }
    }
</style>
