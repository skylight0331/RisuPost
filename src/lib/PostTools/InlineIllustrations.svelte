<script lang="ts">
    import { ChevronLeftIcon, ChevronRightIcon, PaintbrushIcon } from '@lucide/svelte'
    import { notifyError } from 'src/ts/alert'
    import { exportingChat } from 'src/ts/stores.svelte'
    import type { character, Chat } from 'src/ts/storage/databaseTypes'
    import { screenRest } from 'src/ts/sync/screenRest.svelte'
    import { blocks } from 'src/ts/story/paragraphDom'
    import { illustrationVersions, renderedArtParagraph } from 'src/ts/postTools/artBoard'
    import { artJobs } from 'src/ts/postTools/artActivity'
    import { saveIllustration, type Illustration } from 'src/ts/postTools/illustrations'
    import { paragraphText } from 'src/ts/postTools/sceneSources'
    import { openPostPanel } from 'src/ts/postTools/panel'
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
    const locked = $derived(switching || artJobs.has(chat) || chat.isStreaming || screenRest.resting)
    const t = (k: string, en: string) => (ko ? k : en)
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
        let observer: MutationObserver
        function position() {
            const { root: body, paragraph, parts } = params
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
        }
        function update(next: typeof params) {
            observer?.disconnect()
            params = next
            position()
            if (!params.root || !params.paragraph) return
            observer = new MutationObserver((changes) => {
                if (changes.some((row) => !(row.target as Element).closest?.('[data-risu-art]'))) position()
            })
            observer.observe(params.root, { childList: true, subtree: true })
        }
        update(params)
        return {
            update,
            destroy() {
                observer?.disconnect()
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
                    {#if item.scene && item.provider !== 'local'}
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
