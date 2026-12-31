<script lang="ts" module>
    type RootWatch = {
        observer: MutationObserver
        callbacks: Set<() => void>
        raf: number
        placing: boolean
    }
    const rootWatches = new WeakMap<HTMLElement, RootWatch>()

    function watchRoot(root: HTMLElement, cb: () => void): () => void {
        let entry = rootWatches.get(root)
        if (!entry) {
            const callbacks = new Set<() => void>()
            const state: RootWatch = {
                callbacks,
                raf: 0,
                placing: false,
                observer: new MutationObserver((changes) => {
                    if (state.placing) return
                    if (!changes.some((row) => !(row.target as Element).closest?.('[data-risu-art]'))) return
                    if (state.raf) return
                    state.raf = requestAnimationFrame(() => {
                        state.raf = 0
                        state.placing = true
                        try {
                            for (const fn of state.callbacks) fn()
                        } finally {
                            state.placing = false
                        }
                    })
                })
            }
            state.observer.observe(root, { childList: true, subtree: true })
            rootWatches.set(root, state)
            entry = state
        }
        entry.callbacks.add(cb)
        return () => {
            entry!.callbacks.delete(cb)
            if (entry!.callbacks.size === 0) {
                cancelAnimationFrame(entry!.raf)
                entry!.observer.disconnect()
                rootWatches.delete(root)
            }
        }
    }

    function runPlacing(root: HTMLElement | undefined, fn: () => void) {
        const entry = root ? rootWatches.get(root) : undefined
        if (!entry) {
            fn()
            return
        }
        entry.placing = true
        try {
            fn()
        } finally {
            entry.placing = false
        }
    }
</script>

<script lang="ts">
    import {
        ChevronLeftIcon,
        ChevronRightIcon,
        CopyIcon,
        DownloadIcon,
        EyeOffIcon,
        ImagePlusIcon,
        Loader2Icon,
        Maximize2Icon,
        PaintbrushIcon,
        RefreshCwIcon,
        SquareIcon,
        Trash2Icon
    } from '@lucide/svelte'
    import { alertConfirm, notifyError, notifyInfo, notifySuccess } from 'src/ts/alert'
    import { DBState, exportingChat } from 'src/ts/stores.svelte'
    import type { character, Chat } from 'src/ts/storage/databaseTypes'
    import { screenRest } from 'src/ts/sync/screenRest.svelte'
    import { blocks } from 'src/ts/story/paragraphDom'
    import { illustrationVersions, renderedArtParagraph } from 'src/ts/postTools/artBoard'
    import { artJobs, nextReference } from 'src/ts/postTools/artActivity'
    import {
        artId,
        artSupport,
        removeIllustration,
        saveIllustration,
        type Illustration
    } from 'src/ts/postTools/illustrations'
    import { paragraphText } from 'src/ts/postTools/sceneSources'
    import { openPostPanel } from 'src/ts/postTools/panel'
    import { getInlayAssetBlob } from 'src/ts/process/files/inlays'
    import { copyImageBlobToClipboard, downloadImageBlob } from 'src/ts/postTools/chatImageMenu'
    import { contextMenu, type NativeReason } from 'src/lib/UI/ContextMenu/contextMenuAction'
    import { tidyEntries, type MenuEntry } from 'src/lib/UI/ContextMenu/menuModel'
    import ArtImage from './ArtImage.svelte'

    let {
        items,
        ko,
        turn,
        root,
        text,
        char,
        chat
    }: {
        char: character
        chat: Chat
        items: Illustration[]
        ko: boolean
        turn: number
        root?: HTMLElement
        text: string
    } = $props()
    const paragraphs = $derived(items.some((i) => i.paragraph) ? paragraphText(text) : [])

    const inlineWidth = $derived(chat.postArt?.options?.inlineWidth)
    const custom = $derived(Number.isInteger(inlineWidth) && inlineWidth >= 30 && inlineWidth <= 100)
    let switching = $state(false)
    const activeJob = $derived(artJobs.get(chat))
    const turnJob = $derived(
        activeJob && chat.message[turn]?.chatId && activeJob.turn === chat.message[turn].chatId ? activeJob : undefined
    )
    const locked = $derived(switching || !!activeJob || chat.isStreaming || screenRest.resting)
    const t = (k: string, en: string) => (ko ? k : en)
    const ART_MENU_NATIVE: NativeReason[] = ['editable', 'selection']

    async function downloadOriginal(item: Illustration) {
        try {
            const img = await getInlayAssetBlob(artId(item.ref))
            if (!img || img.type !== 'image') throw new Error()
            await downloadImageBlob(img.data, 'RisuPost-' + item.at, img.ext)
        } catch {
            notifyError(t('그림 원본을 찾을 수 없습니다.', 'The original image is unavailable.'))
        }
    }

    async function copyOriginal(item: Illustration) {
        try {
            const img = await getInlayAssetBlob(artId(item.ref))
            if (!img || img.type !== 'image') throw new Error()
            await copyImageBlobToClipboard(img.data)
            notifySuccess(t('이미지를 클립보드에 복사했어요.', 'Copied image to clipboard.'))
        } catch {
            notifyError(t('이미지를 복사할 수 없습니다.', 'Could not copy the image.'))
        }
    }

    async function rerollNow(item: Illustration) {
        if (locked) return
        try {
            const { rerollIllustration } = await import('src/ts/postTools/illustrationRun')
            await rerollIllustration(char, chat, turn, item)
        } catch (err) {
            notifyError(err)
        }
    }

    async function hideFromChat(item: Illustration) {
        if (locked) return
        switching = true
        try {
            const [{ isShown }, { saveArtChanges }] = await Promise.all([
                import('src/ts/postTools/model'),
                import('src/ts/postTools/illustrationRun')
            ])
            if (!isShown(char, chat) || chat.isStreaming || artJobs.has(chat) || screenRest.resting) return
            if (!saveIllustration(chat, { ...item, attached: false })) return
            await saveArtChanges(char, chat)
            notifyInfo(t('채팅에서 숨겼어요. 보관함에서 다시 볼 수 있어요.', 'Hidden from chat. Still available in the gallery.'))
        } catch (err) {
            notifyError(err)
        } finally {
            switching = false
        }
    }

    async function deleteArt(item: Illustration) {
        if (locked) return
        const ok = await alertConfirm(
            t('이 삽화를 영구적으로 삭제할까요?', 'Permanently delete this illustration?')
        )
        if (!ok || locked) return
        switching = true
        try {
            const [{ isShown }, { saveArtChanges }] = await Promise.all([
                import('src/ts/postTools/model'),
                import('src/ts/postTools/illustrationRun')
            ])
            if (!isShown(char, chat) || chat.isStreaming || artJobs.has(chat) || screenRest.resting) return
            if (nextReference.get(chat)?.item.ref === item.ref) nextReference.delete(chat)
            removeIllustration(chat, item.ref)
            await saveArtChanges(char, chat)
            notifyInfo(t('삽화를 삭제했어요.', 'Illustration deleted.'))
        } catch (err) {
            notifyError(err)
        } finally {
            switching = false
        }
    }

    function artContextMenu(item: Illustration): MenuEntry[] {
        const canRedraw = !!item.scene && item.provider !== 'local' && !item.comic
        const canRef = artSupport(DBState.db.sdProvider).reference
        return tidyEntries([
            canRedraw && {
                id: 'art-reroll',
                label: t('바로 다시 그리기', 'Redraw now'),
                icon: RefreshCwIcon,
                disabled: locked,
                onSelect: () => {
                    void rerollNow(item)
                }
            },
            canRedraw && {
                id: 'art-edit',
                label: t('연출 편집 · 다시 그리기', 'Edit & redraw'),
                icon: PaintbrushIcon,
                disabled: locked,
                onSelect: () => {
                    openPostPanel('illustration', turn, undefined, {
                        compose: true,
                        ref: item.ref,
                        paragraph: item.paragraph
                    })
                }
            },
            { type: 'separator' },
            {
                id: 'art-zoom',
                label: t('크게 보기 · 상세', 'View details'),
                icon: Maximize2Icon,
                onSelect: () => {
                    openPostPanel('illustration', turn, undefined, { ref: item.ref })
                }
            },
            {
                id: 'art-download',
                label: t('원본 저장', 'Save original'),
                icon: DownloadIcon,
                onSelect: () => {
                    void downloadOriginal(item)
                }
            },
            {
                id: 'art-copy',
                label: t('이미지 복사', 'Copy image'),
                icon: CopyIcon,
                onSelect: () => {
                    void copyOriginal(item)
                }
            },
            canRef && {
                id: 'art-reference',
                label: t('다음 생성 참조로 사용', 'Use as next reference'),
                icon: ImagePlusIcon,
                disabled: locked,
                onSelect: () => {
                    nextReference.set(chat, { item, strength: 0.6 })
                    notifyInfo(t('다음 수동 삽화 생성에 이 그림을 참조합니다.', 'Will use this image as reference for the next manual draw.'))
                }
            },
            { type: 'separator' },
            {
                id: 'art-hide',
                label: t('채팅에서 숨기기', 'Hide from chat'),
                icon: EyeOffIcon,
                disabled: locked,
                onSelect: () => {
                    void hideFromChat(item)
                }
            },
            {
                id: 'art-delete',
                label: t('삽화 삭제', 'Delete illustration'),
                icon: Trash2Icon,
                danger: true,
                disabled: locked,
                onSelect: () => {
                    void deleteArt(item)
                }
            }
        ])
    }
    async function switchTo(e: MouseEvent, choice: Illustration) {
        e.stopPropagation()
        if (locked || !choice) return
        switching = true
        try {
            const [{ isShown }, { saveArtChanges }] = await Promise.all([
                import('src/ts/postTools/model'),
                import('src/ts/postTools/illustrationRun')
            ])
            if (!isShown(char, chat) || chat.isStreaming || artJobs.has(chat) || screenRest.resting) return
            const saved = illustrationVersions(chat, choice).find((row) => row.ref === choice.ref)
            if (!saved || !saveIllustration(chat, { ...saved, attached: true })) return
            await saveArtChanges(char, chat)
        } catch (err) {
            notifyError(err)
        } finally {
            switching = false
        }
    }
    // Keep Svelte's own button and its listeners. The chat renderer can
    // replace all of its HTML at any time (translation, markdown, swipes).
    // Use a paragraph only if its correspondence is unambiguous. Never
    // interpolate image markup into message data or parsed chat HTML.
    function place(home: HTMLElement, params: { root?: HTMLElement; paragraph?: number; parts: string[] }) {
        const element = home.firstElementChild as HTMLElement
        let unwatch: (() => void) | undefined
        function position() {
            const { root: body, paragraph, parts } = params
            runPlacing(body, () => {
                const expected = parts[paragraph - 1]
                if (body && expected) {
                    const rendered = blocks(body)
                    const index = renderedArtParagraph(
                        parts,
                        rendered.map((el) => el.textContent),
                        paragraph
                    )
                    const block = rendered[index]
                    if (block && !block.closest('li,table,blockquote,pre') && body.contains(block)) {
                        if (block.nextElementSibling !== element) block.after(element)
                        return
                    }
                }
                if (element.parentElement !== home) home.append(element)
            })
        }
        function update(next: typeof params) {
            unwatch?.()
            unwatch = undefined
            params = next
            position()
            if (!params.root || !params.paragraph) return
            unwatch = watchRoot(params.root, position)
        }
        update(params)
        return {
            update,
            destroy() {
                unwatch?.()
                element.remove()
            }
        }
    }
</script>

{#each items as item (item.ref)}
    {@const versions = illustrationVersions(chat, item)}
    {@const current = versions.findIndex((v) => v.ref === item.ref)}
    <span class="post-slot" use:place={{ root, paragraph: item.paragraph, parts: paragraphs }}>
        <span class="post-proof" data-risu-art="picture">
            <button
                type="button"
                class="post-inline-art"
                style:width={custom ? inlineWidth + '%' : undefined}
                style:max-width={(65 * item.width) / item.height + 'vh'}
                use:contextMenu={{
                    items: () => artContextMenu(item),
                    native: ART_MENU_NATIVE,
                    label: t('삽화 메뉴', 'Illustration menu'),
                    enabled: !$exportingChat
                }}
                onclick={(e) => {
                    e.stopPropagation()
                    openPostPanel('illustration', turn, undefined, { ref: item.ref })
                }}
                aria-label={(ko ? '삽화 크게 보기' : 'View illustration') +
                    (item.paragraph ? ' · ' + item.paragraph + (ko ? '문단' : '¶') : '')}
            >
                <ArtImage {item} {ko} />
            </button>
            {#if !$exportingChat && current >= 0}
                <span class="variants">
                    {#if versions.length > 1}
                        <span class="arrows">
                            <button
                                type="button"
                                disabled={locked}
                                aria-label={t('이전 시안', 'Previous variation')}
                                onclick={(e) => switchTo(e, versions.at(current - 1))}
                                ><ChevronLeftIcon size={16} /></button
                            >
                            <span>{current + 1} / {versions.length}</span>
                            <button
                                type="button"
                                disabled={locked}
                                aria-label={t('다음 시안', 'Next variation')}
                                onclick={(e) => switchTo(e, versions[(current + 1) % versions.length])}
                                ><ChevronRightIcon size={16} /></button
                            >
                        </span>
                    {/if}
                    {#if turnJob}
                        <span class="art-busy" role="status">
                            <Loader2Icon size={13} class="rp-spin" />
                            <span>
                                {turnJob.stage === 'analyze'
                                    ? t('장면 분석 중…', 'Planning…')
                                    : t('삽화 생성 중…', 'Drawing…')}{turnJob.total > 1
                                    ? ` (${Math.max(1, turnJob.current)}/${turnJob.total})`
                                    : ''}
                            </span>
                            <button type="button" class="stop-art" onclick={(e) => { e.stopPropagation(); turnJob.ctrl.abort() }}>
                                <SquareIcon size={11} />{t('중지', 'Stop')}
                            </button>
                        </span>
                    {:else if item.scene && item.provider !== 'local'}
                        <button
                            type="button"
                            class="retake"
                            disabled={locked}
                            onclick={(e) => {
                                e.stopPropagation()
                                openPostPanel('illustration', turn, undefined, {
                                    compose: true,
                                    ref: item.ref,
                                    paragraph: item.paragraph
                                })
                            }}
                        >
                            <PaintbrushIcon size={13} />{t('다시 그리기', 'Redraw')}
                        </button>
                    {/if}
                </span>
            {/if}
        </span>
    </span>
{/each}

<style>
    .post-slot {
        display: contents;
    }
    .post-proof {
        display: block;
        min-width: 0;
        /* The controls need their own hit area even for a 30% thumbnail. */
        width: 100%;
        max-width: 100%;
        margin: 1rem auto;
        overflow: hidden;
        isolation: isolate;
    }
    .post-proof .variants {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        margin: 5px auto 0;
        color: var(--risu-theme-textcolor2);
        font: 12px/1.4 system-ui;
        font-variant-numeric: tabular-nums;
    }
    .post-proof .variants:empty {
        display: none;
    }
    .variants button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        min-height: 29px;
        min-width: 30px;
        border-radius: 7px;
        padding: 3px 7px;
        color: inherit;
        cursor: pointer;
        background: transparent;
        border: 1px solid transparent;
    }
    .variants button:hover,
    .variants button:focus-visible {
        background: color-mix(in srgb, currentColor 10%, transparent);
        border-color: color-mix(in srgb, currentColor 18%, transparent);
    }
    .variants button:disabled {
        opacity: 0.45;
    }
    .variants button.retake {
        font-size: 12px;
    }
    .art-busy {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 12px;
        color: var(--risu-theme-textcolor);
    }
    .art-busy :global(.rp-spin) {
        animation: rp-art-inline-spin 0.9s linear infinite;
    }
    @keyframes rp-art-inline-spin {
        to {
            transform: rotate(360deg);
        }
    }
    .variants button.stop-art {
        color: #f87171;
        min-height: 24px;
        padding: 2px 7px;
        font-size: 11.5px;
    }
    .post-proof .variants {
        flex-wrap: wrap;
    }
    .variants .arrows {
        display: inline-flex;
        align-items: center;
        white-space: nowrap;
        flex-wrap: nowrap;
        justify-content: center;
        gap: 6px;
    }
    @media (pointer: coarse) {
        .variants button {
            min-width: 38px;
            min-height: 38px;
        }
    }
    .post-inline-art {
        display: block;
        min-width: 0;
        width: min(100%, 32rem);
        margin: 0 auto;
        padding: 0;
        border: 0;
        border-radius: 10px;
        overflow: hidden;
        background: transparent;
        cursor: zoom-in;
    }
    .post-inline-art :global(img) {
        margin: 0;
    }
    .post-inline-art:focus-visible {
        outline: 2px solid var(--risu-theme-primary);
        outline-offset: -2px;
    }
</style>
