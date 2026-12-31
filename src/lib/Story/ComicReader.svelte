<script lang="ts">
    import { onMount, onDestroy, untrack, tick } from 'svelte'
    import { DownloadIcon, ChevronLeftIcon, ChevronRightIcon, ArrowLeftIcon, BookOpenIcon } from '@lucide/svelte'
    import { type Episode, unfinished } from 'src/ts/story/edition'
    import { type Sheet, sheets, singleSheet } from 'src/ts/story/comicLayout'
    import { paint, printPages, type PageIssue } from 'src/ts/story/ink'
    import { DBState } from 'src/ts/stores.svelte'
    import ComicCanvas from './ComicCanvas.svelte'
    let {
        ko,
        work = $bindable(),
        close,
        publish,
        initial,
        locate,
        repair,
        warnings,
        check
    }: {
        ko: boolean
        work: Episode
        close: () => void
        publish: () => Promise<boolean>
        initial: number
        locate: (n: number) => void
        repair: (panel: number, letters: boolean) => void
        warnings: number
        check: () => void
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const page = $derived(work.format === 'manga')
    let single = $state(false)
    let spread = $state(false),
        width = $state(0)
    const actual = $derived(sheets(work))
    const pages = $derived(single ? work.cuts.map(singleSheet) : actual)
    let index = $state(
        untrack(() =>
            Math.max(
                0,
                actual.findIndex((s) => s.frames.some((f) => f.cut.id === work.cuts[initial]?.id))
            )
        )
    )
    const two = $derived(page && spread && !single && width > 840)
    const pos = $derived(page && two && index > 0 && index % 2 === 0 ? index - 1 : index)
    const visible = $derived(page || single ? pages.slice(pos, pos + (two && pos > 0 ? 2 : 1)) : pages)
    let reader: HTMLDivElement
    let stage = $state(false)
    let status = $state(''),
        progress = $state(''),
        problem = $state('')
    let busy = $state<AbortController>()
    let downloading = $state(false)
    let start = { x: 0, y: 0 }
    const current = $derived(
        actual.find((s) => s.frames.some((f) => f.cut.id === pages[index]?.frames[0].cut.id)) ?? actual[0]
    )
    const hidden = $derived(DBState.db.hideAllImages)
    const gaps = $derived(work.cuts.filter(unfinished).length)
    const gap = $derived(work.cuts.findIndex(unfinished))
    let issuePanel = $state(-1)
    let issueLetter = $state(false)
    const why = (issue: string) =>
        ({
            empty: t('그림을 채우거나 글 컷을 확정해 주세요.', 'Finish empty panels.'),
            overflow: t('대사가 잘려요. 풍선을 나누거나 크기를 조정하세요.', 'Split or resize overflowing text.'),
            missing: t('원화가 없어요. 보관함에서 다시 선택해 주세요.', 'Relink the missing artwork.'),
            overlap: t(
                '풍선끼리 또는 보호 영역과 겹쳐요. 배치를 확인하세요.',
                'Check balloon or protected area overlap.'
            )
        })[issue]
    function update(n: number) {
        index = Math.max(0, Math.min(n, pages.length - 1))
        const id = pages[index].frames[0].cut.id
        if (work.last !== id) work.last = id
    }
    function step(forward: boolean) {
        if (downloading) return
        update(forward ? Math.min(pages.length - 1, pos + visible.length) : Math.max(0, pos - (two && pos > 1 ? 2 : 1)))
        reader.scrollTop = 0
    }
    let trackRaf = 0
    function key(e: KeyboardEvent) {
        if (e.isComposing) return
        const target = e.target as HTMLElement | null
        if (target?.closest('input, textarea, select, [contenteditable]')) return
        if (e.key === 'Escape') {
            if (busy) return
            e.preventDefault()
            if (downloading) downloading = false
            else end()
            return
        }
        if ((!page && !single) || downloading) return
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            step((e.key === 'ArrowLeft') === work.rtl)
        } else if (e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) {
            e.preventDefault()
            step(true)
        } else if (e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
            e.preventDefault()
            step(false)
        }
    }
    async function mode() {
        const id = pages[index].frames[0].cut.id
        single = !single
        update(pages.findIndex((s) => s.frames.some((f) => f.cut.id === id)))
        await tick()
        jump()
    }
    function track() {
        if (!reader || page || single || downloading || trackRaf) return
        trackRaf = requestAnimationFrame(() => {
            trackRaf = 0
            if (!reader || page || single || downloading) return
            const bound = reader.getBoundingClientRect()
            const children = [...reader.querySelectorAll<HTMLElement>('[data-sheet]')]
            const item = children.find((el) => el.getBoundingClientRect().bottom > bound.y + bound.height * 0.35)
            if (item) update(+item.dataset.sheet)
        })
    }
    function jump() {
        if (!reader || page || single) return
        const item = reader.querySelector<HTMLElement>('[data-sheet="' + index + '"]')
        if (item) reader.scrollTop += item.getBoundingClientRect().top - reader.getBoundingClientRect().top
    }
    function end() {
        locate(work.cuts.findIndex((c) => c.id === pages[index].frames[0].cut.id))
        close()
    }
    async function run(kind: 'finish' | 'png' | 'zip') {
        if (busy || hidden) return
        const ctrl = new AbortController()
        busy = ctrl
        problem = ''
        issuePanel = -1
        status = ''
        const pages = kind === 'png' ? [current] : actual
        const set = (n: number) => (progress = n + ' / ' + actual.length)
        try {
            if (kind === 'finish') {
                const canvas = document.createElement('canvas')
                try {
                    let overlaps = 0
                    let firstOverlap = ''
                    for (const sheet of pages) {
                        set(sheet.number)
                        const result = await paint(canvas, sheet, work, ctrl.signal)
                        const issue = result.issues.find((i) => i.type !== 'overlap')
                        if (issue) {
                            issuePanel = work.cuts.findIndex((c) => c.id === issue.id)
                            issueLetter = issue.type === 'overflow'
                            problem = issuePanel + 1 + t('번 컷 · ', ' · ') + why(issue.type)
                            return
                        }
                        firstOverlap ||= result.issues[0]?.id || ''
                        overlaps += result.issues.length
                    }
                    if (overlaps && !stage) {
                        issuePanel = work.cuts.findIndex((c) => c.id === firstOverlap)
                        issueLetter = true
                        problem = overlaps + t('곳 · ', ' · ') + why('overlap')
                        stage = true
                        return
                    }
                    if (await publish())
                        status = t('완성본을 이 기기에 저장했어요.', 'Saved to your library on this device.')
                } finally {
                    canvas.width = canvas.height = 1
                }
            } else {
                await printPages(work, pages, ctrl.signal, set, kind === 'zip')
                status = t('파일을 준비했어요.', 'Download ready.')
            }
        } catch (e) {
            problem = ctrl.signal.aborted
                ? t('중지했어요.', 'Stopped.')
                : why(e.message) || t('저장하지 못했어요.', 'Could not save.')
        } finally {
            progress = ''
            busy = undefined
        }
    }
    onMount(() => {
        void tick().then(jump)
    })
    onDestroy(() => {
        cancelAnimationFrame(trackRaf)
        busy?.abort()
    })
</script>

<svelte:window onkeydown={key} />
<div class="st-row controls">
    <button onclick={end} disabled={!!busy}><ArrowLeftIcon size={16} />{t('편집', 'Edit')}</button>
    <strong class="st-fill">{work.title}</strong>
    {#if page && width > 840 && !single}<button aria-pressed={spread} onclick={() => (spread = !spread)}
            ><BookOpenIcon size={16} />{t('두 쪽', 'Spread')}</button
        >{/if}
    <button aria-pressed={single} onclick={mode} disabled={!!busy}>{t('컷별 읽기', 'Panels')}</button>
    <button class="st-primary" onclick={() => (downloading = !downloading)} disabled={!!busy}
        ><DownloadIcon size={15} />{t('저장', 'Save')}</button
    >
</div>
{#if downloading}
    <div class="st-stack save">
        <p>
            {page ? '1440 × 2048 px' : '1080 × ≤4096 px'} · PNG · {actual.length}{t('장', ' pages')} · {t(
                '그림과 식자만 포함',
                'Artwork and lettering only'
            )}
        </p>
        {#if warnings}<div class="st-row">
                <span>{t('빠지거나 중복된 대사 ', 'Missing or repeated lines ')}{warnings}</span><button
                    onclick={check}
                    disabled={!!busy}>{t('원문 대조', 'Check script')}</button
                >
            </div>{/if}
        {#if gaps}
            <div class="st-row st-warning">
                <span
                    >{gaps}{t('개 빈 칸 · ', ' unfinished · ')}{work.cuts[gap]?.textOnly
                        ? t('글 컷에 문구를 넣어 주세요.', 'Add text to the panel.')
                        : why('empty')}</span
                >
                <button disabled={!!busy} onclick={() => repair(gap, false)}
                    >{gap + 1}{t('번 컷 채우기', ' · Fill panel')}</button
                >
            </div>
        {/if}
        {#if busy}
            <div class="st-row" role="status">
                {progress}<button onclick={() => busy.abort()}>{t('중지', 'Stop')}</button>
            </div>
        {:else}
            <div class="st-row">
                <button disabled={!!gaps || hidden} onclick={() => run('finish')}
                    >{stage
                        ? t('겹침 확인 · 완성', 'Accept overlaps & finish')
                        : t('검수하고 완성본 저장', 'Check & finish')}</button
                >
                <button disabled={hidden} onclick={() => run('png')}>{t('현재 한 장', 'Current page')} · PNG</button>
                <button disabled={!!gaps || hidden} onclick={() => run('zip')}
                    >{t('한 화 전체', 'Full episode')} · ZIP</button
                >
            </div>
        {/if}
        {#if problem}
            <div class="st-row st-warning" role="alert">
                <span>{problem}</span>
                {#if issuePanel >= 0}<button onclick={() => repair(issuePanel, issueLetter)}
                        >{issuePanel + 1}{t('번 컷 수정', ' · Edit panel')}</button
                    >{/if}
            </div>
        {/if}
        {#if status}<p class="st-note" role="status">{status}</p>{/if}
    </div>
{/if}
<div
    class="reading"
    role="region"
    aria-label={t('만화 읽기', 'Read comic')}
    class:book={page || single}
    bind:clientWidth={width}
    bind:this={reader}
    onscroll={track}
    ontouchstart={(e) => {
        start = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    }}
    ontouchend={(e) => {
        if ((!page && !single) || e.changedTouches.length !== 1) return
        const dx = e.changedTouches[0].clientX - start.x,
            dy = e.changedTouches[0].clientY - start.y
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) step(dx > 0 === work.rtl)
    }}
>
    <div class="spread" class:rtl={page && work.rtl}>
        {#each visible as s, i (s.frames[0].cut.id)}
            <div
                data-sheet={i}
                class="sheet"
                style:max-width={page || single
                    ? 'min(' + 100 / visible.length + '%, ' + (s.w / s.h) * 100 + 'cqh)'
                    : '530px'}
            >
                <ComicCanvas {ko} sheet={s} look={work} />
            </div>
        {/each}
    </div>
    {#if page || single}
        <button
            class="turn left"
            aria-label={work.rtl ? t('다음', 'Next') : t('이전', 'Previous')}
            onclick={() => step(work.rtl)}
        ></button>
        <button
            class="turn right"
            aria-label={work.rtl ? t('이전', 'Previous') : t('다음', 'Next')}
            onclick={() => step(!work.rtl)}
        ></button>
    {/if}
</div>
{#if page || single}
    <div class="st-row turns">
        <button disabled={work.rtl ? pos + visible.length >= pages.length : pos === 0} onclick={() => step(work.rtl)}
            ><ChevronLeftIcon size={15} />{work.rtl ? t('다음', 'Next') : t('이전', 'Previous')}</button
        >
        <small>{pos + 1}{visible.length > 1 ? '–' + (pos + 2) : ''} / {pages.length}</small>
        <button disabled={work.rtl ? pos === 0 : pos + visible.length >= pages.length} onclick={() => step(!work.rtl)}
            >{work.rtl ? t('이전', 'Previous') : t('다음', 'Next')}<ChevronRightIcon size={15} /></button
        >
    </div>
{/if}

<style>
    .controls,
    .turns,
    .save {
        padding: 9px var(--st-pad);
        gap: 7px;
    }
    .controls strong {
        text-overflow: ellipsis;
        white-space: nowrap;
        overflow: hidden;
    }
    .turns {
        justify-content: center;
    }
    .save {
        overflow: auto;
        max-height: 34%;
        font-size: 13px;
    }
    .reading {
        position: relative;
        flex: 1;
        min-height: 0;
        overflow: auto;
        background: #202124;
        overscroll-behavior: contain;
        container-type: size;
    }
    .sheet {
        width: 100%;
        margin: auto;
    }
    .book .spread {
        display: flex;
        justify-content: center;
        align-items: center;
        width: 100%;
        height: 100%;
    }
    .spread.rtl {
        flex-direction: row-reverse;
    }
    .book .sheet {
        margin: 0;
    }
    button.turn {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 32%;
        border-radius: 0;
        background: transparent !important;
    }
    .left {
        left: 0;
    }
    .right {
        right: 0;
    }
    @media (max-width: 560px) {
        .controls strong {
            display: none;
        }
        .controls button:last-child {
            margin-left: auto;
        }
    }
</style>
