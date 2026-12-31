<script lang="ts">
    import { BookImageIcon, ImagePlusIcon, LoaderCircleIcon, PlayIcon, SquareIcon } from '@lucide/svelte'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import { illustrationAction, nextReference } from 'src/ts/postTools/artActivity'
    import { DBState } from 'src/ts/stores.svelte'
    import { openPostPanel } from 'src/ts/postTools/panel'

    let { chat, at, id, ko, draw }: { chat: Chat, at: number, id?: string, ko: boolean, draw: () => void } = $props()
    const t = (a: string, b: string) => ko ? a : b
    const { job, waiting, pending, prepared, remaining, comic, title, busy } = $derived(illustrationAction(chat, at, id, DBState.db.sdProvider, ko))
    const running = $derived(!!job && job.turn === id)
    const done = $derived(Array.isArray(pending?.frames) ? pending.frames.filter(f => !!f?.ref).length : 0)
    const stage = $derived({
        prepare: t('준비 중', 'Preparing'), analyze: t('장면·구도·인물 분석 중', 'Planning scenes & cast'), draw: t('그리는 중', 'Drawing'),
        compose: t('만화 조판 중', 'Laying out panels'), save: t('저장 중', 'Saving'),
    }[job?.stage])
</script>

<span class="post-art-actions" data-risu-art="actions">
    {#if running}
        <span role="status"><LoaderCircleIcon size={15} class="animate-spin"/>{stage}
            {#if job.total > 1 && job.current}{job.current} / {job.total}{/if}
        </span>
        <button type="button" title={t('삽화 생성 중지','Stop illustration')} aria-label={t('삽화 생성 중지','Stop illustration')}
            disabled={job.stage === 'save'} onclick={() => job.ctrl.abort()}><SquareIcon size={13}/>{t('중지','Stop')}</button>
    {:else if waiting || pending || prepared || remaining}
        <button type="button" class="important" title={title} aria-label={title} disabled={!!chat.isStreaming} onclick={draw}>
            <PlayIcon size={14}/>{title}
            {#if pending?.frames?.length > 1}{done} / {pending.frames.length}
            {:else if prepared && prepared.comic && prepared.parts.length > 1}0 / {prepared.parts.length}{/if}
        </button>
        {#if pending}<button type="button" onclick={() => openPostPanel('illustration')}>{t('보관함', 'Gallery')}</button>{/if}
    {:else}
        <button type="button" class="button-icon-illustration" class:chosen={nextReference.has(chat)}
            disabled={busy} title={title} aria-label={title} onclick={draw}>
            {#if comic}<BookImageIcon size={20}/>{:else}<ImagePlusIcon size={20}/>{/if}
        </button>
    {/if}
</span>
<style>
    .post-art-actions, .post-art-actions > * { display:inline-flex; gap:.38rem; align-items:center; flex-wrap:wrap; }
    /* A theme can use opposite backgrounds for the two speakers. Follow
       the same local foreground as the other message actions. */
    .post-art-actions { color:inherit; font-size:12px; line-height:1.4; user-select:none }
    .post-art-actions button { min-width:28px; min-height:28px; padding:5px 6px; border-radius:8px; color:inherit; font-size:12px; font-weight:500; line-height:1.4; }
    .post-art-actions button.button-icon-illustration { min-width:20px; min-height:20px; padding:0; border-radius:4px }
    :global(.rp-msg-story-bar) .post-art-actions button { min-height:29px; padding:4px 8px; border-radius:7px; background:color-mix(in srgb,currentColor 5%,transparent); border:1px solid color-mix(in srgb,currentColor 11%,transparent); }
    :global(.rp-msg-story-bar) .post-art-actions button.button-icon-illustration { min-width:29px; min-height:29px; padding:4px 7px; border-radius:7px; justify-content:center; }
    :global(.rp-msg-story-bar) .post-art-actions button:is(:hover,:focus-visible,.important,.chosen):enabled { background:color-mix(in srgb,currentColor 13%,transparent) }
    .post-art-actions span { font-size:12px; margin-left:.3rem }
    .post-art-actions button:is(:hover,:focus-visible,.important,.chosen):enabled { background:color-mix(in srgb,currentColor 12%,transparent) }
    .post-art-actions button:is(.important,.chosen):enabled { outline:1px solid color-mix(in srgb,currentColor 42%,transparent); outline-offset:-1px }
    .post-art-actions button:disabled { opacity:.45 }
    @media (pointer:coarse) { .post-art-actions button, .post-art-actions button.button-icon-illustration { min-width:32px; min-height:32px; justify-content:center } }
</style>
