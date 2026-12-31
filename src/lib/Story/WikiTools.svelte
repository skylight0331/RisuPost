<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import type { Desk } from 'src/ts/story/desk'
    import { roomKey } from 'src/ts/story/library.svelte'
    import { batches, excerpts, type Extract, turnsOf } from 'src/ts/story/evidence'
    import { defaultWikiOptions, decodeWiki, includeFacts, wikiQuery, type WikiOptions } from 'src/ts/story/wiki'
    import { wikiFor, cancelWiki, stillRead, unfinished, wikiSignature } from 'src/ts/story/wikiService'
    import { assist, jobError, submodel } from 'src/ts/story/assist'
    import { LoaderCircleIcon, SparklesIcon } from '@lucide/svelte'
    import Automatic from './Automatic.svelte'
    import SendPreview from './SendPreview.svelte'

    let { desk, end, close }: { desk: Desk; end: number; close: () => void } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    const room = $derived(roomKey(desk.char.chaId, desk.chat.id))
    const book = $derived(wikiFor(room))
    const model = $derived(submodel(desk.chat))
    const lines = $derived(desk.lines.filter((p) => p.at <= end))
    const initial = $derived(book.data.settings ?? defaultWikiOptions)
    let options = $state<WikiOptions>(untrack(() => ({ ...initial })))
    let scope = $state('recent')
    let start = $state(untrack(() => Math.max(1, end - 28)))
    let to = $state(untrack(() => end + 1))
    let repeat = $state(false)
    let progress = $state(0),
        saved = $state(0),
        rejected = $state(0)
    let error = $state('')
    let total = $state(0)
    let controller = $state<AbortController>()
    let review = $state.raw<{ result: ReturnType<typeof decodeWiki>; parts: Extract[]; version: number }[]>([])
    const first = $derived(scope === 'recent' ? Math.max(0, end - 29) : scope === 'all' ? 0 : start - 1)
    const last = $derived(scope === 'custom' ? Math.min(end, to - 1) : end)
    const selected = $derived(lines.filter((p) => p.at >= first && p.at <= last))
    const turns = $derived(turnsOf(selected))
    const parts = $derived(repeat ? excerpts(selected) : unfinished(selected, book.data))
    const groups = $derived(batches(parts))
    const requests = $derived(groups.map((group) => wikiQuery(group, options)))
    const lock = $derived(!!controller || !!review.length)
    const eligible = $derived(review.filter((r) => stillRead(desk.chat, desk.shelf, r.parts)))
    const fresh = $derived(
        eligible.flatMap((r) => r.result.facts).filter((f) => !book.data.facts.find((x) => x.id === f.id))
    )
    const skipped = $derived(eligible.reduce((n, r) => n + r.result.facts.length, 0) - fresh.length)
    let ignore = $state<string[]>([])
    const signature = $derived(wikiSignature(options))
    async function remember() {
        if (wikiSignature(initial) === signature) return true
        try {
            await book.save({ ...book.data, settings: { ...options } })
            return true
        } catch (e) {
            error = jobError(e, ko)
            return false
        }
    }
    async function organize() {
        if (lock || !requests.length || !model.key) return
        const queue = groups,
            inputs = requests,
            key = model.key,
            { char, chat, shelf } = desk
        const cancel = new AbortController()
        controller = cancel
        progress = 0
        saved = 0
        total = queue.length
        error = ''
        rejected = 0
        ignore = []
        try {
            if (!(await remember())) return
            const version = book.data.version
            for (let i = 0; i < queue.length; i++) {
                if (cancel.signal.aborted) break
                const parts = queue[i]
                const input = await assist({
                    activity: 'wiki',
                    char,
                    chat,
                    model: key,
                    request: inputs[i],
                    signal: cancel.signal,
                    safe: () => book.data.version === version && stillRead(chat, shelf, parts)
                })
                const result = decodeWiki(input, parts)
                review = [...review, { parts, result, version }]
                rejected += result.rejected
                progress++
            }
        } catch (e) {
            error = jobError(e, ko)
        } finally {
            controller = undefined
        }
    }
    async function apply() {
        if (!eligible.length) return
        try {
            const old = book.data
            if (eligible[0].version !== old.version) throw new Error('changed')
            let next = old
            const approved = eligible
            for (const { result } of approved)
                next = includeFacts(next, { ...result, facts: result.facts.filter((f) => !ignore.includes(f.id)) })
            const count = next.facts.length - old.facts.length
            await book.save(next, () => approved.every((r) => stillRead(desk.chat, desk.shelf, r.parts)))
            review = []
            saved = count
            progress = 0
            ignore = []
            if (count) close()
            else error = t('처리한 구간을 기록했어요. 새로 추가된 문장은 없어요.', 'Coverage saved. No new statements.')
        } catch (e) {
            error = jobError(e, ko)
        }
    }
    onDestroy(() => controller?.abort())
</script>

<div class="st-stack">
    <section class="st-stack st-card">
        <div class="st-row">
            <h3>{t('어디까지 정리할까요?', 'What should be indexed?')}</h3>
            <button class="st-push" disabled={!!controller} onclick={close}>{t('닫기', 'Close')}</button>
        </div>
        <fieldset class="st-stack" disabled={lock}>
            <div class="st-row">
                {#each [['recent', '최근 30개', 'Recent 30'], ['all', '읽은 범위 전체', 'All read'], ['custom', '직접 선택', 'Custom']] as button}
                    <button aria-pressed={scope === button[0]} onclick={() => (scope = button[0])}
                        >{button[ko ? 1 : 2]}</button
                    >
                {/each}
                {#if scope === 'custom'}
                    <label>#{' '}<input type="number" min={1} max={end + 1} bind:value={start} /></label>
                    <label>–<input type="number" min={start} max={end + 1} bind:value={to} /></label>
                {/if}
                <label class="st-push"
                    ><input type="checkbox" bind:checked={repeat} />{t(
                        '이미 정리한 글 포함',
                        'Include indexed text'
                    )}</label
                >
            </div>
            <p>
                {t('대상', 'Scope')} #{first + 1} – {last + 1} · {turns.length}{t('개 본문', ' messages')} · {Math.max(
                    0,
                    last - first + 1 - turns.length
                )}{t('개 제외', ' excluded')} · {t('보낼 본문', 'Sending')}
                {turnsOf(parts.map((e) => e.line)).length}
            </p>
            <label
                >{t('더 살펴볼 내용', 'Topics')}<input
                    class="st-fill"
                    maxlength="260"
                    bind:value={options.focus}
                    placeholder={t('물건의 이동과 별칭을 자세히', 'Track handovers and aliases')}
                /></label
            >
            <div class="st-row">
                <label
                    >{t('언어', 'Language')}<select bind:value={options.language}
                        ><option value="auto">{t('대화 언어', 'Use story language')}</option><option value="ko"
                            >한국어</option
                        ><option value="en">English</option></select
                    ></label
                >
                <label><input type="checkbox" bind:checked={options.full} />{t('자세히 정리', 'More detail')}</label>
                {#if signature !== wikiSignature(initial)}<button class="st-push" onclick={remember}
                        >{t('조건만 저장', 'Save preferences only')}</button
                    >{/if}
            </div>
        </fieldset>
        {#if !review.length}
            <SendPreview {ko} {model} {requests} />
        {/if}
        {#if controller}
            <div class="st-row" role="status">
                <LoaderCircleIcon class="animate-spin" size={16} />{progress} / {total}
                {t('묶음 완료', 'batches complete')}<button class="st-push" onclick={() => controller.abort()}
                    >{t('중지', 'Stop')}</button
                >
            </div>
        {:else if !review.length}
            {#if !parts.length}<p class="st-note">
                    {t('이 범위에 새로 정리할 대목이 없어요.', 'No new text in this range.')}
                </p>{/if}
            <button
                class="st-primary"
                disabled={!model.key || !parts.length || !(first >= 0 && last <= end && first <= last)}
                onclick={organize}
            >
                <SparklesIcon size={16} />{t('지금 한 번 정리', 'Index now')} · {requests.length}{t(
                    '회 요청',
                    ' requests'
                )}</button
            >
        {/if}
        {#if error}<p role="status" class="st-warning">{error}</p>{/if}
        {#if review.length && !controller}
            <h3>{t('추가할 기록 선택', 'Choose entries')} · {fresh.length - ignore.length}</h3>
            <small
                >{t('보호한 기존 항목', 'Existing entries kept')}
                {skipped} · {t('근거 미확인', 'Unverified')}
                {rejected} · {t('바뀐 묶음 제외', 'Stale batches excluded')}
                {review.length - eligible.length}</small
            >
            <div class="reviews st-stack">
                {#each fresh as f}
                    <label
                        ><input
                            type="checkbox"
                            checked={!ignore.includes(f.id)}
                            onchange={(e) =>
                                (ignore = e.currentTarget.checked
                                    ? ignore.filter((id) => id !== f.id)
                                    : [...ignore, f.id])}
                        />
                        <span><strong>{f.title}</strong> · {f.summary}<small>{f.source.quote}</small></span>
                    </label>
                {/each}
            </div>
            <div class="st-row">
                <button
                    onclick={() => {
                        review = []
                        ignore = []
                        error = ''
                    }}>{t('결과 버리기', 'Discard')}</button
                ><button class="st-primary st-push" disabled={!eligible.length} onclick={apply}
                    >{t('확인한 내용 저장', 'Save selection')}</button
                >
            </div>
        {/if}
    </section>
    <Automatic {desk} worker="wiki" rules={signature} before={remember} stop={() => cancelWiki(room)} locked={lock} />
    {#if book.data.pending?.length || book.data.log}
        <div class="st-row">
            <small
                >{t('대기', 'Queued')}
                {book.data.pending?.length ?? 0} / 8
                {#if book.data.log}
                    · {book.data.log === 'working'
                        ? t('정리 중', 'Indexing')
                        : book.data.log === 'done'
                          ? t('완료', 'Done')
                          : book.data.log === 'long'
                            ? t('긴 묶음은 직접 정리해 주세요', 'Long batch skipped · index manually')
                            : book.data.log === 'limit'
                              ? t('오늘 한도 도달', 'Limit reached')
                              : t('미완료 · 직접 확인', 'Incomplete · review manually')}{/if}
            </small>
            {#if book.data.log === 'working'}<button onclick={() => cancelWiki(room)}>{t('중지', 'Stop')}</button>{/if}
        </div>
    {/if}
</div>

<style>
    input[type='number'] {
        width: 6rem;
    }
    fieldset {
        min-width: 0;
    }
    .reviews {
        max-height: 38dvh;
        overflow: auto;
    }
    .reviews label {
        align-items: start;
    }
    .reviews small {
        display: block;
    }
</style>
