<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { CheckIcon, SquareIcon, PaintbrushIcon, PanelTopIcon, ArrowLeftIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { artJobs } from 'src/ts/postTools/artActivity'
    import { gallery } from 'src/ts/postTools/illustrations'
    import type { Desk } from 'src/ts/story/desk'
    import { sourceIndex } from 'src/ts/story/evidence'
    import { type Episode, copy, validCut } from 'src/ts/story/edition'
    import { sheets } from 'src/ts/story/comicLayout'
    import { imagePreview, drawPicture } from 'src/ts/story/editionService'
    import { jobError } from 'src/ts/story/assist'
    import { emptyFrames, attachDrawing, renderQueue, type RenderGroup } from 'src/ts/story/comicQueue'
    import PanelSketch from './PanelSketch.svelte'
    import ArtImage from '../PostTools/ArtImage.svelte'

    let {
        desk,
        initial = [],
        work = $bindable(),
        busy = $bindable(),
        close,
        persist,
        settings
    }: {
        desk: Desk
        initial?: string[]
        work: Episode
        busy: boolean
        close: () => void
        persist: () => Promise<boolean>
        settings: () => Promise<void>
    } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    let together = $state(true)
    const queueOpts = { bundleWebtoon: true, bundlePartial: true, maxBundle: 4 }
    let checked = $state<string[]>(
        untrack(() => {
            if (!initial.length) return []
            const initialSet = new Set(initial)
            const initialPending = emptyFrames(work, sheets(work), true, queueOpts)
            return initialPending.filter((r) => r.cuts.every((c) => initialSet.has(c.id))).map((r) => r.key)
        })
    ),
        limit = $state(24)
    let controller = $state<AbortController>()
    let error = $state(''),
        active = $state('')
    let done = $state(0),
        total = $state(0),
        last = $state('')
    const source = $derived(sourceIndex(desk.lines, Infinity).rows)
    const collection = $derived(sheets(work))
    const sheetByCut = $derived.by(() => {
        const map = new Map<string, (typeof collection)[number]>()
        for (const s of collection) {
            for (const f of s.frames) map.set(f.cut.id, s)
        }
        return map
    })
    const pending = $derived(emptyFrames(work, collection, together, queueOpts))
    const placed = $derived(work.cuts.filter((c) => !!c.ref && !c.textOnly).length)
    const drawn = $derived(last ? gallery(desk.chat).find((i) => i.ref === last) : undefined)
    const busyElsewhere = $derived(artJobs.has(desk.chat) || !!desk.chat.postArt?.pending || desk.chat.isStreaming)
    function plan(row: RenderGroup) {
        const shot = imagePreview(desk, work, row.cuts, row.sheet)
        const issue = row.cuts.some((c) => !validCut(c, source))
            ? t('원문 바뀜', 'Source changed')
            : row.cuts.some((c) => !c.visual?.trim())
              ? t('그림 묘사 없음', 'Missing prompt')
              : shot.hasLetter
                ? t('대사나 인용부호 있음', 'Lettering in prompt')
                : ''
        return { ...row, shot, issue }
    }
    const inserted = $derived(new Set(initial))
    const added = (row: RenderGroup) => row.cuts.every((c) => inserted.has(c.id))
    const rows = $derived.by(() => {
        if (controller) return []
        const all = pending.map(plan)
        return inserted.size ? all.sort((a, b) => Number(added(b)) - Number(added(a))) : all
    })
    const selected = $derived(new Set(checked))
    const valid = $derived(rows.filter((row) => !row.issue))
    const picks = $derived(valid.filter((row) => selected.has(row.key)))
    const example = $derived(rows[0]?.shot)
    const selectedCutCount = $derived(picks.reduce((sum, p) => sum + p.cuts.length, 0))
    const savedCalls = $derived(Math.max(0, selectedCutCount - picks.length))
    function label(row: RenderGroup) {
        if (row.sheet) {
            if (work.format === 'manga') {
                return (
                    row.number +
                    t('쪽', ' · Page') +
                    ' · ' +
                    row.cuts.length +
                    t('컷', ' panels') +
                    (row.partial ? t(' (빈칸 묶음)', ' (empty)') : '')
                )
            }
            const firstIdx = work.cuts.findIndex((c) => c.id === row.cuts[0]?.id) + 1
            const lastIdx = work.cuts.findIndex((c) => c.id === row.cuts.at(-1)?.id) + 1
            return (
                row.number +
                t('묶음', ' · Sheet') +
                ' · ' +
                row.cuts.length +
                t('컷', ' panels') +
                (firstIdx > 0 && lastIdx >= firstIdx ? ` (#${firstIdx}–${lastIdx})` : '')
            )
        }
        return row.number + t('번 컷', ' · Panel')
    }
    function mode(isPage: boolean) {
        together = isPage
        limit = 24
        checked = valid.filter(added).map((row) => row.key)
        error = ''
    }
    function toggle(key: string, value: boolean) {
        if (value === selected.has(key)) return
        checked = value ? [...checked, key] : checked.filter((item) => item !== key)
    }
    async function request() {
        if (
            controller ||
            !picks.length ||
            busyElsewhere ||
            DBState.db.hideAllImages ||
            !picks.every((p) => p.shot.ready)
        )
            return
        const id = work.id,
            chat = desk.chat,
            char = desk.char,
            db = DBState.db,
            token = db.NAIApiKey,
            url = db.NAIImgUrl
        const config = JSON.stringify(db.NAIImgConfig)
        const chosen = copy(picks)
        const refCache = new Map<string, string>()
        const job = new AbortController()
        total = chosen.length
        controller = job
        done = 0
        error = ''
        active = ''
        last = ''
        busy = true
        try {
            await renderQueue(chosen, job.signal, {
                persist,
                active: (item) => {
                    if (
                        work.id !== id ||
                        desk.chat !== chat ||
                        desk.char !== char ||
                        db !== DBState.db ||
                        db.NAIApiKey !== token ||
                        db.NAIImgUrl !== url ||
                        DBState.db.hideAllImages ||
                        chat.isStreaming ||
                        JSON.stringify(db.NAIImgConfig) !== config
                    )
                        return false
                    const row = pending.find((g) => g.key === item.key)
                    return (
                        !!row &&
                        !plan(row).issue &&
                        JSON.stringify(imagePreview(desk, work, row.cuts, row.sheet)) === JSON.stringify(item.shot)
                    )
                },
                render: (item, valid) => drawPicture(desk, item.shot, item.cuts[0], valid, job.signal, refCache),
                attach: (item, ref) => {
                    attachDrawing(work, item, ref)
                    last = ref
                    checked = checked.filter((k) => k !== item.key)
                },
                progress: (n, row) => {
                    done = n
                    if (row) active = label(row)
                }
            })
        } catch (e) {
            const reason = (e as Error).message
            const prefix = active ? active + ' · ' : ''
            error =
                prefix +
                (job.signal.aborted || (e as Error).name === 'AbortError' || reason === 'Aborted'
                    ? t('중단했어요. 이미 보낸 요청은 과금될 수 있어요.', 'Stopped. Sent requests may be billed.')
                    : reason === 'image' || reason === 'busy'
                      ? t(
                            '그림을 받지 못했어요. 연결과 V5 잔액을 확인해 주세요.',
                            'No drawing received. Check connection and V5 balance.'
                        )
                      : reason === 'asset'
                        ? t('참조 이미지를 확인해 주세요.', 'Check the reference images.')
                        : jobError(e, ko))
        } finally {
            controller = undefined
            busy = false
        }
    }
    onDestroy(() => controller?.abort())
</script>

<div class="queue st-stack">
    <header class="st-row">
        <h3>{t('빈칸 이어 그리기', 'Draw missing artwork')}</h3>
        <button class="st-push" disabled={busy} onclick={close}
            ><ArrowLeftIcon size={15} />{t('편집으로', 'Editor')}</button
        >
    </header>
    {#if total}
        <div class="result">
            {#if drawn && !DBState.db.hideAllImages}<div class="proof"><ArtImage item={drawn} {ko} compact /></div>{/if}
            <div class="st-fill" role="status">
                <strong>{busy ? active : t('이번에 저장한 그림', 'Saved drawings')} · {done} / {total}</strong>
                <progress value={done} max={total}></progress>
                <small>{t('회차에 배치된 그림', 'Panels with art')} · {placed} / {work.cuts.length}</small>
            </div>
            {#if busy}<button onclick={() => controller?.abort()}><SquareIcon size={15} />{t('중지', 'Stop')}</button
                >{/if}
        </div>
    {/if}
    {#if error}<p role="alert" class="st-warning">{error}</p>{/if}
    {#if DBState.db.hideAllImages}
        <p class="st-muted">{t('그림 숨김이 켜져 있어요.', 'Images are hidden.')}</p>
    {:else if !busy}
        <div class="vn-choice">
            <button aria-pressed={together} onclick={() => mode(true)}
                ><PanelTopIcon size={15} />{work.format === 'manga'
                    ? t('한 쪽에 한 장 (호출 절감)', 'By page (fewer calls)')
                    : t('최대 4컷 묶어 그리기 (호출 절감)', 'Bundle up to 4 panels (fewer calls)')}</button
            >
            <button aria-pressed={!together} onclick={() => mode(false)}
                ><PaintbrushIcon size={15} />{t('컷마다 한 장', 'By panel')}</button
            >
        </div>
        <p class="st-muted">
            {t('그림이 이미 있는 컷과 글 전용 컷은 건너뛰어요.', 'Existing art and text-only panels are skipped.')}
            {#if together}{work.format === 'manga'
                    ? t(
                          '쪽의 빈 컷들을 한 장으로 묶어 요청하고 현재 배치로 자동 자르기해 호출 수를 줄여요.',
                          'Draws empty panels on each page in a single request and crops them to the layout.'
                      )
                    : t(
                          '연속된 빈 웹툰 컷 2~4개를 한 장의 시트로 묶어 생성한 뒤 각 컷으로 자동 분할해 이미지 호출 수를 최대 4배 줄여요.',
                          'Bundles 2–4 consecutive empty webtoon panels into one portrait sheet and auto-crops each panel, cutting image calls up to 4x.'
                      )}{/if}
        </p>
        {#if !rows.length}
            <p class="st-message">{t('이 방식으로 그릴 빈칸이 없어요.', 'No empty slots in this mode.')}</p>
        {:else}
            <div class="controls">
                <div>
                    <strong>{example.model || 'NovelAI V5'}</strong>
                    <small>{example.endpoint}</small>
                </div>
                <div>
                    <strong
                        >{picks.length}{t('회 요청', ' requests')}{#if savedCalls > 0}
                            · {selectedCutCount}{t('컷', ' panels')} ({savedCalls}{t('회 절감', ' saved')}){/if}</strong
                    >
                    <small>{t('참조 포함', 'With reference')} · {picks.filter((p) => p.shot.refs.length).length}</small>
                </div>
                {#if !example.ready}
                    <button class="st-primary" onclick={settings}>{t('V5 연결', 'Connect V5')}</button>
                {:else}
                    <button class="st-primary" disabled={busyElsewhere || !picks.length} onclick={request}>
                        <PaintbrushIcon size={15} />{t('선택한 ', 'Draw ')}{picks.length}{t('장 그리기', ' images')}
                    </button>
                {/if}
                <small class="notice"
                    >{t(
                        '한 장씩 요청하고 바로 회차에 저장해요. 매 요청과 인물 참조에 비용이 들 수 있고, 실패하면 다음 요청 전에 멈춰요.',
                        'Requests and references may incur charges. Saves each image into this episode before starting the next. Stops on failure.'
                    )}</small
                >
                {#if busyElsewhere}<small class="notice"
                        >{t('진행 중인 생성 작업을 먼저 완료해 주세요.', 'Finish the current generation first.')}</small
                    >{/if}
            </div>
            <div class="st-row">
                {#if initial.length}
                    <button onclick={() => (checked = valid.filter(added).map((v) => v.key))}
                        >{t('추가한 장면만', 'Inserted only')}</button
                    >
                {/if}
                <button onclick={() => (checked = valid.map((v) => v.key))}
                    ><CheckIcon size={15} />{t('빈칸 모두 선택', 'Select empty slots')} · {valid.length}</button
                >
                <button onclick={() => (checked = [])}>{t('선택 해제', 'Clear')}</button>
            </div>
            {#each rows.slice(0, limit) as row (row.key)}
                <section class="item" class:picked={selected.has(row.key) && !row.issue}>
                    <label>
                        <input
                            type="checkbox"
                            checked={selected.has(row.key)}
                            onchange={(e) => toggle(row.key, e.currentTarget.checked)}
                            value={row.key}
                            disabled={!!row.issue}
                        />
                        <strong>{label(row)}</strong>{#if added(row)}<small class="st-tag">{t('추가됨', 'New')}</small
                            >{/if}
                        <small class="st-push">{row.issue || row.shot.width + ' × ' + row.shot.height}</small>
                    </label>
                    <div class="overview">
                        <div>
                            <PanelSketch
                                cut={row.cuts[0]}
                                manga={work.format === 'manga'}
                                sheet={row.sheet ?? sheetByCut.get(row.cuts[0].id)}
                                page={!!row.sheet}
                                label={t('구도 참고용 스케치', 'Framing guide')}
                            />
                        </div>
                        <div>
                            {#if row.cuts[0].composition?.intention}<p>{row.cuts[0].composition.intention}</p>{/if}
                            <small
                                >{row.sheet
                                    ? work.format === 'manga'
                                        ? t('쪽 전체 구도', 'Page framing')
                                        : t('묶음 시트 구도 · 자동 분할', 'Bundled sheet · auto-cropped')
                                    : row.cuts[0].visual.slice(0, 100)}</small
                            >
                        </div>
                    </div>
                    <details>
                        <summary
                            >{t('보낼 내용', 'Request preview')} · {t('참조', 'References')}
                            {row.shot.refs.length}</summary
                        >
                        <p>{row.shot.request.prompt}</p>
                        {#each row.shot.request.portraits ?? [] as person}<p>{person.prompt}</p>
                            {#if person.negative}<p>− {person.negative}</p>{/if}{/each}
                        <p>− {row.shot.request.negative}</p>
                        {#each row.shot.refs as ref}<p>{ref.title} · {ref.type} · {ref.strength}</p>{/each}
                    </details>
                </section>
            {/each}
            {#if rows.length > limit}<button onclick={() => (limit += 24)}>{t('더 보기', 'Show more')}</button>{/if}
        {/if}
    {/if}
</div>

<style>
    .queue {
        width: min(740px, 100%);
        margin: auto;
    }
    .queue .controls,
    .queue .item,
    .result {
        border: 1px solid var(--st-line);
        padding: 15px 16px;
        border-radius: 14px;
        background: var(--st-raise);
    }
    .controls,
    .result {
        display: flex;
        align-items: center;
        gap: 14px;
        flex-wrap: wrap;
    }
    .controls > div {
        flex: auto;
        min-width: 0;
        display: grid;
        gap: 3px;
        overflow-wrap: anywhere;
    }
    .controls .notice {
        flex-basis: 100%;
        font-size: 12px;
    }
    .queue .picked {
        border-color: var(--st-tone);
        background: var(--st-tint);
    }
    .queue label {
        display: flex;
        align-items: center;
        gap: 9px;
        cursor: pointer;
    }
    .queue small,
    .item p,
    .queue .st-muted {
        color: var(--st-muted);
        line-height: 1.55;
    }
    .item p {
        margin: 6px 0 8px;
        font-size: 13px;
        overflow-wrap: anywhere;
    }
    .overview {
        display: grid;
        grid-template-columns: minmax(74px, 20%) minmax(0, 1fr);
        gap: 14px;
        margin: 9px 0 12px;
        align-items: center;
    }
    .overview > div {
        min-width: 0;
        overflow-wrap: anywhere;
        --guide-height: 96px;
    }
    .overview p {
        margin: 0 0 4px;
    }
    .overview small {
        font-size: 12px;
        opacity: 0.88;
    }
    .item summary {
        cursor: pointer;
        font-size: 12px;
        color: var(--st-tone);
    }
    .queue progress {
        display: block;
        margin: 6px 0;
        height: 8px;
        width: 100%;
        accent-color: var(--st-accent);
    }
    .proof {
        width: 85px;
        overflow: hidden;
        border-radius: 8px;
    }
    @media (max-width: 510px) {
        .controls button {
            width: 100%;
        }
        .proof {
            width: 52px;
        }
        .queue .controls,
        .queue .item,
        .result {
            padding: 12px;
        }
        .controls,
        .result {
            gap: 9px;
        }
    }
</style>
