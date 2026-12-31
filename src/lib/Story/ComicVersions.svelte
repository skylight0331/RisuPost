<script lang="ts">
    import { ArrowLeftIcon, ChevronLeftIcon, ChevronRightIcon, CheckIcon, Trash2Icon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { gallery } from 'src/ts/postTools/illustrations'
    import { comicPage } from 'src/ts/postTools/comic'
    import type { Desk } from 'src/ts/story/desk'
    import type { Episode } from 'src/ts/story/edition'
    import type { Sheet } from 'src/ts/story/comicLayout'
    import { sampleFrame, relatedFrames, replaceArt, historySize } from 'src/ts/story/comicArt'
    import ComicCanvas from './ComicCanvas.svelte'

    let {
        desk,
        work = $bindable(),
        sheet,
        n,
        close
    }: {
        desk: Desk
        work: Episode
        sheet: Sheet
        n: number
        close: () => void
    } = $props()
    const ko = $derived(desk.ko)
    const t = (koText: string, enText: string) => (ko ? koText : enText)
    let at = $state(0),
        letters = $state(true),
        group = $state(false),
        remove = $state(false)
    let preview = $state<'both' | 'current' | 'candidate'>('both')
    const cut = $derived(work.cuts[n])
    const art = $derived(cut.past?.[at])
    const hidden = $derived(DBState.db.hideAllImages)
    const current = $derived(sampleFrame(sheet, cut, undefined, letters))
    const candidate = $derived(sampleFrame(sheet, cut, art, letters))
    const related = $derived(relatedFrames(sheet, cut, art))
    const refs = $derived.by(() => {
        const visible = new Set<string>()
        for (const item of gallery(desk.chat)) {
            const src = item.source
            if (src && !desk.lines.some((p) => p.id === src.id && p.version === src.hash)) continue
            visible.add(item.ref)
            for (const frame of comicPage(item.comic)?.frames ?? []) visible.add(frame.ref)
        }
        return visible
    })
    const available = $derived(!hidden && art && refs.has(art.ref))
    const title = $derived(t('비교 그림', 'Candidate') + ' ' + (at + 1) + ' / ' + (cut.past?.length ?? 0))
    let failed = $state(false)
    function move(d: number) {
        const length = cut.past?.length ?? 0
        if (!length) return
        at = (at + d + length) % length
        failed = false
        group = false
        remove = false
    }
    function forget() {
        if (!remove) {
            remove = true
            return
        }
        cut.past = cut.past.filter((_, i) => i !== at)
        if (!cut.past.length) {
            cut.past = undefined
            close()
            return
        }
        move(0)
    }
    function restore() {
        if (!available || !related.has(cut.id) || failed) return
        work.cuts = work.cuts.map((c) => {
            const item = (group || c.id === cut.id) && related.get(c.id)
            return item ? replaceArt(c, item) : c
        })
        close()
    }
</script>

<section class="versions st-stack">
    <header class="st-row">
        <button aria-label={t('편집으로', 'Editor')} onclick={close}><ArrowLeftIcon size={15} /></button>
        <h3>{n + 1}{t('번 컷 · 이전 그림 비교', ' · Compare panel artwork')}</h3>
        <label class="st-push"><input type="checkbox" bind:checked={letters} />{t('말풍선', 'Lettering')}</label>
    </header>
    {#if hidden}
        <p class="st-message">{t('그림 숨김이 켜져 있어요.', 'Images are hidden.')}</p>
    {:else if art}
        <nav class="st-row">
            <button aria-pressed={preview === 'both'} onclick={() => (preview = 'both')}
                >{t('나란히', 'Side by side')}</button
            >
            <button aria-pressed={preview === 'current'} onclick={() => (preview = 'current')}
                >{t('현재 크게', 'Current')}</button
            >
            <button aria-pressed={preview === 'candidate'} onclick={() => (preview = 'candidate')}
                >{t('이전 크게', 'Candidate')}</button
            >
        </nav>
        <div class="pair" class:both={preview === 'both'}>
            {#if preview !== 'candidate'}
                <div class="version">
                    <strong>{t('현재 컷', 'Current panel')}</strong>
                    <div style:width={'min(100%, ' + (current.w / current.h) * 49 + 'dvh)'}>
                        <ComicCanvas {ko} sheet={current} look={work} editing />
                    </div>
                </div>
            {/if}
            {#if preview !== 'current'}
                <div class="version proposed">
                    <strong>{title}</strong>
                    {#if available}
                        <div style:width={'min(100%, ' + (candidate.w / candidate.h) * 49 + 'dvh)'}>
                            {#key art}
                                <ComicCanvas
                                    {ko}
                                    sheet={candidate}
                                    look={work}
                                    report={(list) => (failed = list.some((i) => i.type === 'missing'))}
                                />
                            {/key}
                        </div>
                    {/if}
                    {#if !available || failed}<small class="st-warning"
                            >{t('이 원화를 찾을 수 없어요.', 'Artwork unavailable.')}</small
                        >{/if}
                </div>
            {/if}
        </div>
        <div class="st-row controls">
            <button disabled={cut.past.length === 1} aria-label={t('앞 그림', 'Previous')} onclick={() => move(-1)}
                ><ChevronLeftIcon size={16} /></button
            >
            <span aria-live="polite">{title}</span>
            <button disabled={cut.past.length === 1} aria-label={t('다음 그림', 'Next')} onclick={() => move(1)}
                ><ChevronRightIcon size={16} /></button
            >
        </div>
        <small
            >{t(
                '확대와 자르기는 당시 설정을 쓰고, 대사와 말풍선은 지금 그대로 둬요. 컷마다 이전 그림을 최대 ',
                'Zoom and crop are restored. Lettering stays as edited. Keeps up to '
            )}{historySize}{t('개 보관해요.', ' previous images per panel.')}</small
        >
        {#if work.format === 'manga' && related.size > 1 && available}
            <label
                ><input type="checkbox" bind:checked={group} />
                {t('같은 쪽에서 이 원화를 썼던 ', 'Also restore the ')}{related.size}{t(
                    '컷 함께 복원',
                    ' panels on this page that shared this image'
                )}</label
            >
        {/if}
        <div class="st-row">
            <button onclick={forget}
                ><Trash2Icon size={15} />{remove
                    ? t('비교 목록에서만 삭제 확인', 'Confirm removal from history only')
                    : t('목록에서 빼기', 'Remove from history')}</button
            >
            {#if remove}<button onclick={() => (remove = false)}>{t('취소', 'Cancel')}</button>{/if}
            <button class="st-primary st-push" disabled={!available || failed} onclick={restore}>
                <CheckIcon size={15} />{group && related.size > 1
                    ? related.size + t('컷 함께 복원', ' · Restore panels')
                    : t('이 그림으로 복원', 'Restore this image')}
            </button>
        </div>
    {/if}
</section>

<style>
    .versions {
        max-width: 1010px;
        margin: auto;
        padding: clamp(0.32rem, 2vw, 1.34rem);
    }
    .versions header,
    .controls,
    nav {
        flex-wrap: wrap;
    }
    .versions small {
        line-height: 1.62;
        color: var(--st-muted);
    }
    .pair {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 0.58rem;
    }
    .both {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .version {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.64rem;
        border-radius: 13px;
        padding: clamp(0.27rem, 1.13vw, 0.83rem);
        border: 1px solid var(--st-line);
        background: var(--st-raise);
    }
    .version strong {
        font-size: 0.83rem;
        padding-block: 0.28rem;
    }
    .proposed {
        border-color: var(--st-accent);
    }
    .controls,
    nav {
        justify-content: center;
    }
    .versions label {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
    }
</style>
