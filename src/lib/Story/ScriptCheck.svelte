<script lang="ts">
    import { ArrowLeftIcon, LocateFixedIcon, PlusIcon } from '@lucide/svelte'
    import type { Episode } from 'src/ts/story/edition'
    import { type Comparison, putBack } from 'src/ts/story/lettering'
    let {
        ko,
        work = $bindable(),
        panel,
        items,
        close,
        jump
    }: {
        ko: boolean
        work: Episode
        panel: number
        items: Comparison[]
        close: () => void
        jump: (n: number, id?: string) => void
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const labels = $derived({
        same: t('원문 유지', 'Unchanged'),
        omitted: t('생략', 'Excluded'),
        missing: t('빠짐', 'Missing'),
        different: t('작품에서 수정', 'Adapted'),
        duplicate: t('중복', 'Repeated')
    })
    const count = (status: Comparison['status']) => items.filter((i) => i.status === status).length
    let filter = $state(''),
        limit = $state(40)
    const visible = $derived(items.filter((i) => !filter || i.status === filter))
    function omit(row: Comparison) {
        const old = work.omitted ?? []
        work.omitted = row.status === 'omitted' ? old.filter((s) => s !== row.id) : [...old, row.id]
    }
</script>

<div class="st-scroll st-stack script">
    <div class="st-row">
        <button onclick={close}><ArrowLeftIcon size={16} />{t('편집', 'Edit')}</button>
        <h3>{t('원문 대조', 'Check script')}</h3>
    </div>
    <p>
        {t(
            '처음 고른 문단과 직접 인용한 대사를 비교해요. 제외는 검수 목록에서만 적용돼요.',
            'Check selected passages and direct quotes. Exclusions only affect this checklist.'
        )}
    </p>
    <nav class="st-row">
        <button aria-pressed={!filter} onclick={() => (filter = '')}>{t('전체', 'All')} {items.length}</button>
        {#each Object.entries(labels) as [key, name]}
            <button aria-pressed={filter === key} onclick={() => (filter = key)}
                >{name} {count(key as Comparison['status'])}</button
            >
        {/each}
    </nav>
    {#each visible.slice(0, limit) as row (row.id)}
        <section class="st-card st-stack">
            <div class="st-row">
                <strong>#{row.line.at + 1} · ¶{row.line.paragraph}</strong>
                <span class="st-tag">{labels[row.status]}</span>
                {#if row.panel >= 0}
                    <button class="st-push" onclick={() => jump(row.panel, row.balloon)}
                        ><LocateFixedIcon size={14} />{row.panel + 1}{t('번 컷', ' · Panel')}</button
                    >
                {/if}
            </div>
            <p class="st-quote">{row.original}</p>
            {#if row.current !== row.original && row.current}<p>{row.current}</p>{/if}
            {#if row.status !== 'same'}
                <div class="st-row">
                    {#if row.status === 'missing' || (row.status === 'omitted' && !row.current)}
                        {@const i = row.panel >= 0 ? row.panel : panel}
                        <button onclick={() => jump(i, putBack(work, row, i))}
                            ><PlusIcon size={15} />{i + 1}{t('번 컷에 복원', ' · Restore here')}</button
                        >
                    {/if}
                    <button onclick={() => omit(row)}
                        >{row.status === 'omitted'
                            ? t('제외 취소', 'Include again')
                            : t('확인 후 제외', 'Exclude from check')}</button
                    >
                </div>
            {/if}
        </section>
    {/each}
    {#if visible.length > limit}<button onclick={() => (limit += 40)}>{t('더 보기', 'More')}</button>{/if}
</div>

<style>
    .script {
        width: 100%;
        max-width: 820px;
        margin: auto;
    }
    .script p {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }
</style>
