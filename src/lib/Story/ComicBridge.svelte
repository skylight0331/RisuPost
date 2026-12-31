<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { ArrowLeftIcon, SparklesIcon, Trash2Icon } from '@lucide/svelte'
    import type { Desk } from 'src/ts/story/desk'
    import { type Episode, type Cut, angles, purpose, cutSources, validCut } from 'src/ts/story/edition'
    import { bridgeCuts, bridgeRequest } from 'src/ts/story/comicBridge'
    import { sheets, type Sheet } from 'src/ts/story/comicLayout'
    import { sourceIndex } from 'src/ts/story/evidence'
    import { assist, jobError, submodel } from 'src/ts/story/assist'
    import { directorRoute, type DirectorRoute as Slot } from 'src/ts/story/directorRoute'
    import { DBState } from 'src/ts/stores.svelte'
    import DirectorRoute from './DirectorRoute.svelte'
    import SendPreview from './SendPreview.svelte'
    import PanelSketch from './PanelSketch.svelte'

    let {
        desk,
        work,
        n,
        sheet,
        busy = $bindable(),
        close,
        apply
    }: {
        desk: Desk
        work: Episode
        n: number
        sheet: Sheet
        busy: boolean
        close: () => void
        apply: (start: number, remove: number, cuts: Cut[], queue: boolean, slot?: Slot) => void
    } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    const manga = $derived(work.format === 'manga')
    const source = $derived(sourceIndex(desk.lines, Infinity).rows)
    const first = $derived(manga ? work.cuts.findIndex((c) => c.id === sheet.frames[0].cut.id) : n)
    const amount = $derived(manga ? sheet.frames.length : 1)
    const here = $derived(manga ? sheet.number + t('쪽', ' · Page') : n + 1 + t('번 컷', ' · Panel'))
    let after = $state(true),
        note = $state(''),
        count = $state<1 | 2>(1)
    let slot = $state(untrack(() => directorRoute(work.directorSlot)))
    let proposal = $state.raw<Cut[]>(),
        stamp = $state(''),
        error = $state(''),
        confirm = $state(false)
    let job = $state<AbortController>()
    const options = $derived({ at: first + (after ? amount : 0), count, note })
    const model = $derived(submodel(desk.chat, slot))
    const input = $derived(bridgeRequest(work, source, options))
    const preview = $derived(proposal ? sheets({ ...work, cuts: proposal }) : [])
    const allowance = $derived(600 - work.cuts.length)
    const limit = $derived(work.min * count > allowance)
    const left = $derived(work.cuts[options.at - 1])
    const right = $derived(work.cuts[options.at])
    const fingerprint = () => JSON.stringify([work.id, left?.id, right?.id, model.key, slot, input])
    const safe = () => [left, right].every((c) => !c || validCut(c, source)) && stamp === fingerprint()
    const sample = (c: Cut, end: boolean) => {
        const words = cutSources(c, source)
            .map((p) => p?.text)
            .join(' ')
            .trim()
        return words.length <= 88 ? words : end ? '…' + words.slice(-86) : words.slice(0, 86) + '…'
    }
    async function plan() {
        if (job || limit) return
        const ctrl = new AbortController()
        job = ctrl
        busy = true
        stamp = fingerprint()
        error = ''
        confirm = false
        try {
            const raw = await assist({
                activity: 'artPlan',
                char: desk.char,
                chat: desk.chat,
                slot,
                model: model.key,
                request: input,
                safe,
                signal: ctrl.signal
            })
            proposal = bridgeCuts(raw, work, source, options)
        } catch (reason) {
            error = ctrl.signal.aborted
                ? t('멈췄어요. 이미 보낸 요청에는 비용이 들 수 있어요.', 'Stopped. Sent requests may be billed.')
                : jobError(reason, ko)
        } finally {
            job = undefined
            busy = false
        }
    }
    function insert(queue = false) {
        if (!proposal || !safe()) {
            error = jobError(Error('changed'), ko)
            return
        }
        apply(options.at, 0, proposal, queue, slot)
    }
    onDestroy(() => {
        job?.abort()
    })
</script>

<section class="bridge st-stack">
    <header class="st-row">
        <h3>{manga ? t('쪽 추가', 'Insert pages') : t('사이 장면 추가', 'Insert sequence')}</h3>
        <button class="st-push" disabled={busy} onclick={close}
            ><ArrowLeftIcon size={15} />{t('편집으로', 'Editor')}</button
        >
    </header>
    {#if error}<p role="alert" class="st-warning">{error}</p>{/if}
    {#if proposal}
        <div class="st-row">
            <strong
                >{here}
                {after ? t('뒤', ' · After') : t('앞', ' · Before')} · {proposal.length}{t('컷', ' panels')}</strong
            >
            <button
                class="st-push"
                onclick={() => {
                    proposal = undefined
                    error = ''
                }}>{t('조건 바꾸기', 'Revise')}</button
            >
        </div>
        <small
            >{t(
                '대사 없이 이어지는 구도 예시예요. 인물과 소품의 실제 모습은 그림 지시문을 따라요.',
                'Silent framing guides. The image prompts specify the actual cast and objects.'
            )}</small
        >
        {#each preview as s}
            <article class="st-card proposal">
                {#if !DBState.db.hideAllImages}
                    <div class="proof">
                        <PanelSketch
                            {manga}
                            sheet={s}
                            cut={s.frames[0].cut}
                            page
                            label={t('구도 스케치', 'Framing guide')}
                        />
                    </div>
                {/if}
                <div class="st-stack">
                    <strong>{s.frames[0].cut.composition.intention}</strong>
                    {#each s.frames as f}
                        {@const c = f.cut}
                        <details>
                            <summary>
                                <span>{String(proposal.indexOf(c) + 1).padStart(2, '0')}</span>
                                {purpose[c.purpose][ko ? 0 : 1]} · {angles[c.shot][ko ? 0 : 1]}
                                {#if c.composition.focus}<small class="st-tag">{t('강조', 'Focus')}</small>{/if}
                            </summary>
                            <p>{c.visual}</p>
                        </details>
                    {/each}
                </div>
            </article>
        {/each}
        <div class="st-row">
            <button onclick={() => insert()}>{t('콘티에 넣기', 'Insert')}</button>
            {#if !DBState.db.hideAllImages}
                <button class="st-primary" onclick={() => insert(true)}
                    >{t('넣고 그림 요청 확인', 'Insert & review drawings')}</button
                >
            {/if}
        </div>
        <small
            >{t(
                '기존 그림과 대사는 그대로예요. 그림 요청은 다음 화면에서 확인하고 시작해요.',
                'Keeps existing art and dialogue. Confirm image requests separately on the next screen.'
            )}</small
        >
    {:else}
        <div class="st-row">
            <strong>{here}</strong>
            <button disabled={busy} aria-pressed={!after} onclick={() => (after = false)}
                >{t('앞에 넣기', 'Before')}</button
            >
            <button disabled={busy} aria-pressed={after} onclick={() => (after = true)}
                >{t('뒤에 넣기', 'After')}</button
            >
        </div>
        <div class="edges">
            {#each [left, right] as c, i}
                {#if i === 1}<span class="between"
                        ><SparklesIcon size={14} />{count}{manga ? t('쪽', ' page(s)') : t('묶음', ' group(s)')} · {work.min ===
                        work.max
                            ? work.min
                            : work.min + '–' + work.max}{t('컷씩', ' panels each')}</span
                    >{/if}
                <div>
                    {#if c}
                        <small
                            >{i ? options.at + 1 : options.at}{t('번 컷', ' · Panel')} · {angles[c.shot][
                                ko ? 0 : 1
                            ]}</small
                        >
                        <p>{sample(c, !i)}</p>
                    {:else}<small>{i ? t('회차 끝', 'End of episode') : t('회차 시작', 'Start of episode')}</small>{/if}
                </div>
            {/each}
        </div>
        <div class="st-row">
            {#each [1, 2] as size}
                <button disabled={busy} aria-pressed={count === size} onclick={() => (count = size === 1 ? 1 : 2)}
                    >{size}{manga
                        ? t('쪽', size === 1 ? ' page' : ' pages')
                        : t('묶음', size === 1 ? ' group' : ' groups')}</button
                >
            {/each}
            <span>{t('무대사로 연결', 'Silent transition')}</span>
        </div>
        <label class="st-stack"
            >{t('연출 메모', 'Direction note')}
            <textarea
                rows="2"
                disabled={busy}
                maxlength="520"
                bind:value={note}
                placeholder={t(
                    '예) 주머니 속 시계를 꽉 쥐는 손과 망설이는 눈을 차례로 보여줘',
                    'Show the hand closing around the watch, then the hesitation in her eyes.'
                )}
            ></textarea>
        </label>
        <small
            >{t(
                '양옆 컷의 원문 일부와 구도, 등장인물 정보를 참고해요. 직접 쓴 그림 지시문과 참조 이미지는 보내지 않아요.',
                'Uses source excerpts, framing and cast from the adjacent panels. Excludes custom art prompts and reference images.'
            )}</small
        >
        <DirectorRoute {ko} chat={desk.chat} value={slot} choose={(id) => (slot = id)} disabled={busy} />
        <SendPreview {ko} {model} requests={[input]} />
        {#if busy}
            <div class="st-row" role="status">
                {t('두 장면을 잇는 중…', 'Planning…')}<button onclick={() => job?.abort()}>{t('중지', 'Stop')}</button>
            </div>
        {:else if limit}
            <p class="st-warning">{t('한 회차에 600컷까지 넣을 수 있어요.', 'An episode holds up to 600 panels.')}</p>
        {:else}
            <button class="st-primary" disabled={!model.canDirect} onclick={plan}
                ><SparklesIcon size={16} />{t('사이 장면 연출하기 · 1회', 'Plan transition · 1 request')}</button
            >
        {/if}
        {#if manga && amount < work.cuts.length && !busy}
            <div class="remove">
                {#if confirm}
                    <p>
                        {here} · {amount}{t(
                            '컷과 이 쪽의 식자를 뺄까요? 원화는 보관함에 남아요.',
                            ' panels and their lettering will be removed. Artwork stays in your gallery.'
                        )}
                    </p>
                    <div class="st-row">
                        <button onclick={() => (confirm = false)}>{t('취소', 'Cancel')}</button>
                        <button onclick={() => apply(first, amount, [], false)}
                            >{t('이 쪽 삭제 확인', 'Confirm removal')}</button
                        >
                    </div>
                {:else}
                    <button onclick={() => (confirm = true)}
                        ><Trash2Icon size={14} />{t('현재 쪽 빼기', 'Remove current page')}</button
                    >
                {/if}
            </div>
        {/if}
    {/if}
</section>

<style>
    .bridge {
        width: min(100%, 720px);
        margin: auto;
        padding: 12px 0 24px;
        overflow-wrap: anywhere;
    }
    .edges {
        border: 1px solid var(--st-line);
        border-radius: 12px;
        overflow: hidden;
    }
    .edges > div {
        padding: 11px 14px;
    }
    .edges p {
        margin-top: 4px;
        font-size: 14px;
        line-height: 1.5;
    }
    .bridge small,
    .bridge .st-row > span {
        color: var(--st-muted);
        font-size: 13px;
        line-height: 1.55;
    }
    .between {
        display: flex;
        gap: 10px;
        align-items: center;
        padding: 6px 14px;
        color: var(--st-tone);
        background: var(--st-raise);
        font-size: 13px;
    }
    .between::after {
        content: '';
        height: 0;
        border-top: 1px dashed;
        flex: 1;
        opacity: 0.55;
    }
    .proposal {
        display: grid;
        grid-template-columns: minmax(0, 40%) minmax(0, 1fr);
        align-items: center;
        gap: 16px;
    }
    .proposal > div:only-child {
        grid-column: 1/-1;
    }
    .proof {
        --guide-height: 336px;
    }
    .proposal details {
        border-top: 1px solid var(--st-line);
        padding-top: 8px;
        font-size: 14px;
    }
    .proposal details span {
        margin-right: 6px;
        color: var(--st-muted);
    }
    .proposal summary {
        cursor: pointer;
    }
    .proposal details p {
        font-size: 13px;
        line-height: 1.6;
        padding-top: 7px;
    }
    .remove {
        margin-top: 10px;
        padding-top: 14px;
        border-top: 1px solid var(--st-line);
    }
    .remove p {
        margin-bottom: 10px;
    }
    @media (max-width: 540px) {
        .proposal {
            grid-template-columns: 1fr;
        }
        .proof {
            --guide-height: 260px;
        }
    }
</style>
