<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import {
        CheckIcon,
        SearchCheckIcon,
        HistoryIcon,
        SlidersHorizontalIcon,
        Undo2Icon,
        ArrowRightIcon
    } from '@lucide/svelte'
    import type { Desk } from 'src/ts/story/desk'
    import { roomKey } from 'src/ts/story/library.svelte'
    import { targetFor } from 'src/ts/story/patches'
    import { undoChatEntry } from 'src/ts/chatManage/undoStack.svelte'
    import { editingReply, inProgress, saveEdit } from 'src/ts/story/editService'
    import { assist, submodel, jobError } from 'src/ts/story/assist'
    import { anchor, paragraphs, sameSource, sourceKey } from 'src/ts/story/passages'
    import { inChat } from 'src/ts/story/navigation'
    import { lineKey, sourceIndex, supported } from 'src/ts/story/evidence'
    import {
        pickCorrections,
        diffKey,
        finishReview,
        inspections,
        keepReview,
        reviewPlan,
        reverseReview,
        ruleSignature,
        validateReview,
        type Rules,
        type Suggestion
    } from 'src/ts/story/repair'
    import { reviewFor } from 'src/ts/story/repairService'
    import { reviews } from 'src/ts/story/reviewStatus'
    import RepairRules from './RepairRules.svelte'
    import SendPreview from './SendPreview.svelte'
    let { desk }: { desk: Desk } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    const chat = $derived(desk.chat)
    const room = $derived(roomKey(desk.char.chaId, chat.id))
    const book = $derived(reviewFor(room))
    const model = $derived(submodel(chat))
    const started = $derived($reviews.get(room))
    let tab = $state(untrack(() => (desk.page.selection ? 1 : 0)))
    let at = $state(untrack(() => desk.page.at))
    let range = $state(untrack(() => !!desk.page.paragraph))
    let from = $state(untrack(() => desk.page.paragraph ?? 1))
    let to = $state(untrack(() => desk.page.paragraph ?? 1))
    let error = $state('')
    let controller = $state<AbortController>()
    let rules = $state<Rules>()
    let picks = $state.raw<Suggestion[]>([])
    let saving = $state(false)
    let changed = $state(false)
    let undone = $state('')
    let edited = $state<{ entry: string; id: string; restored: boolean }>()
    function undoEdit() {
        if (!edited || saving || controller || edited.id !== target?.chatId || editingReply(edited.id)) return
        if (!undoChatEntry(edited.entry, false).ok) return problem()
        undone = edited.id
        edited = undefined
        changed = false
        restoring = false
        error = ''
        picks = []
    }
    let restoring = $state(false)
    let confirm = $state(false)
    const dirty = $derived(rules && ruleSignature(book.data.rules) !== ruleSignature(rules))
    const turns = $derived(
        Array.from(new Set(desk.lines.filter((p) => p.role === 'char' && !p.guarded).map((p) => p.at)))
    )
    const here = $derived(at ?? turns.at(-1))
    const target = $derived(turns.includes(here) ? chat.message[here] : null)
    const body = $derived(target ? paragraphs(target.data) : [])
    const past = $derived(desk.lines.filter((p) => p.at <= desk.end))
    const prior = $derived(sourceIndex(past, desk.end))
    const plan = $derived(
        target && rules ? reviewPlan(target.data, rules, past, here, ko, range ? [from, to] : undefined) : undefined
    )
    const status = $derived(book.data.history.find((r) => sameSource(r.source, target)))
    const stale = $derived(status?.dependencies.some((k) => !prior.rows.has(k)))
    const dismissed = $derived(status?.dismissed ?? [])
    const ideas = $derived(status && !stale ? status.proposed.filter((s) => !dismissed.includes(diffKey(s))) : [])
    const chosen = $derived(ideas.filter((s) => picks.includes(s)))
    const validSelection = $derived(chosen.length > 0 && !!pickCorrections(target, status, chosen))
    const canSend = $derived(
        plan &&
            plan.segments.length &&
            rules.types.length &&
            model.key &&
            (!range || (from >= 1 && to <= body.length && from <= to)) &&
            !controller &&
            !started?.busy &&
            !chat.isStreaming
    )
    const length = $derived(plan?.segments.reduce((n, r) => n + r.text.length, 0))
    $effect(() => {
        if (book.ready && !rules) rules = JSON.parse(JSON.stringify(book.data.rules))
    })
    function change(i: number) {
        at = i
        range = false
        from = 1
        to = 1
        error = ''
        restoring = false
        picks = []
        tab = 0
        changed = false
    }
    async function save() {
        if (!dirty) return true
        if (
            !rules.types.length ||
            rules.spellings.some((p) => !p.before.trim() || !p.after.trim() || p.before === p.after)
        ) {
            error = t('검사 항목을 선택하고 고정 표기를 확인하세요.', 'Select checks and complete spelling rules.')
            return false
        }
        try {
            await book.save({ ...book.data, rules: JSON.parse(JSON.stringify(rules)) })
            error = ''
            return true
        } catch (e) {
            error = jobError(e, ko)
            return false
        }
    }
    async function inspect() {
        if (!canSend || editingReply(target.chatId) || inProgress(chat.id)) {
            error = t('작성이나 편집을 마친 뒤 다시 시도해 주세요.', 'Finish generation or editing first.')
            return
        }
        const active = new AbortController()
        const msg = target,
            source = sourceKey(msg),
            settings = ruleSignature(rules),
            input = plan,
            selected = here
        const snapshot = JSON.stringify(plan.request)
        const connection = model.key
        controller = active
        undone = ''
        error = ''
        changed = false
        try {
            if (!(await save())) return
            const old = book.data
            const safe = () =>
                !active.signal.aborted &&
                selected === here &&
                target === msg &&
                sameSource(source, target) &&
                !inProgress(chat.id) &&
                !editingReply(source.id) &&
                book.data.version === old.version &&
                settings === ruleSignature(rules) &&
                snapshot === JSON.stringify(plan?.request)
            const raw = await assist({
                activity: 'repair',
                char: desk.char,
                chat,
                model: connection,
                request: input.request,
                signal: active.signal,
                safe
            })
            const result = finishReview(msg, input, validateReview(raw, input), false, false).result
            await book.save(keepReview(old, result), safe)
            picks = []
        } catch (e) {
            error = jobError(e, ko)
        } finally {
            controller = undefined
        }
    }
    function problem() {
        error = t(
            '원문이나 근거가 달라졌거나 편집 중이에요. 그대로 두었어요.',
            'Text changed or is busy. No changes made.'
        )
    }
    async function keep(s?: Suggestion) {
        if (!status || saving || controller || !sameSource(status.source, target)) return
        const updated = { ...status, dismissed: s ? [...dismissed, diffKey(s)] : [] }
        const old = book.data,
            reply = target
        saving = true
        try {
            await book.save({ ...old, history: old.history.map((item) => (item === status ? updated : item)) }, () =>
                sameSource(updated.source, reply)
            )
            picks = []
        } catch {
            problem()
        } finally {
            saving = false
        }
    }
    async function apply(selected: Suggestion[]) {
        if (!status || saving || !selected.every((s) => ideas.includes(s)) || editingReply(target.chatId))
            return problem()
        const prior = book.data,
            reply = target
        const batch = pickCorrections(reply, status, selected)
        if (!batch) return problem()
        const mark = targetFor(chat, reply, batch)
        const result = saveEdit(
            chat,
            desk.char.chaId,
            mark,
            batch.replacement,
            t('교정안 적용', 'Correction applied'),
            ko,
            true
        )
        if (result.ok === false) return problem()
        undone = ''
        edited = { entry: result.id, id: reply.chatId, restored: false }
        error = ''
        changed = true
        picks = []
        saving = true
        try {
            await book.save(keepReview(prior, batch.result), () => sameSource(batch.result.source, reply))
        } catch {
            error = t(
                '본문은 수정했지만 남은 제안을 저장하지 못했어요.',
                'Edited the reply. Could not save remaining suggestions.'
            )
        } finally {
            saving = false
        }
    }
    function restore() {
        const text = target && status && reverseReview(target, status)
        if (text == null || editingReply(target.chatId)) return problem()
        const mark = targetFor(chat, target, { start: 0, end: target.data.length })
        const result = saveEdit(
            chat,
            desk.char.chaId,
            mark,
            text,
            t('교정 전 본문으로 복원', 'Original reply restored'),
            ko,
            true
        )
        if (result.ok === false) return problem()
        undone = ''
        edited = { entry: result.id, id: target.chatId, restored: true }
        changed = false
        restoring = false
        error = ''
    }
    async function clear() {
        try {
            await book.save({ ...book.data, history: [] })
            confirm = false
        } catch (e) {
            error = jobError(e, ko)
        }
    }
    onDestroy(() => controller?.abort())
</script>

<div class="st-tabs">
    {#each [[t('이번 답변', 'Review'), SearchCheckIcon], [t('자동 검사와 기준', 'Rules & automation'), SlidersHorizontalIcon], [t('검사 기록', 'History'), HistoryIcon]] as pair, i}
        {@const Icon = pair[1] as typeof HistoryIcon}
        <button
            disabled={!!controller}
            aria-pressed={tab === i}
            onclick={() => {
                tab = i
                error = ''
                confirm = false
            }}><Icon size={15} />{pair[0]}{i === 1 && dirty ? ' •' : ''}</button
        >
    {/each}
</div>
{#if tab === 0 && edited && edited.id === target?.chatId}
    <div class="st-row saved-edit" role="status">
        <CheckIcon size={16} />
        <strong
            >{edited.restored
                ? t('교정 전 본문으로 복원했어요.', 'Original reply restored.')
                : t('교정안을 적용했어요.', 'Correction applied.')}</strong
        >
        <button class="st-push" disabled={saving || !!controller} onclick={undoEdit}
            ><Undo2Icon size={15} />{t('방금 수정 되돌리기', 'Undo last edit')}</button
        >
    </div>
{:else if tab === 0 && undone && undone === target?.chatId}
    <div class="st-row saved-edit" role="status">
        <Undo2Icon size={16} />{t('방금 수정을 되돌렸어요.', 'Edit undone.')}
    </div>
{/if}
{#snippet changeCard(s: Suggestion, applied = false)}
    <section class="st-stack st-card change">
        <div class="st-row">
            {#if !applied && ideas.length > 1}<input
                    type="checkbox"
                    aria-label={t('선택', 'Select') + ' ' + s.before}
                    checked={chosen.includes(s)}
                    onchange={(e) => (picks = e.currentTarget.checked ? [...chosen, s] : chosen.filter((x) => x !== s))}
                />{/if}
            <span class="st-tag">{inspections[s.type][ko ? 0 : 1]}</span>
            <strong>{applied ? t('자동 교정됨', 'Auto-corrected') : t('확인 필요', 'Suggestion')}</strong>
            <button
                class="st-push"
                onclick={() =>
                    inChat('show', { spot: anchor(desk.lines.find((p) => p.at === here && p.paragraph === s.para)) })}
                >¶{s.para} <ArrowRightIcon size={13} /></button
            >
        </div>
        <p>{s.reason}</p>
        <div class="diff"><del>{s.before}</del><ins>{s.after}</ins></div>
        {#if s.proof}
            {@const p = supported(s.proof, prior)}
            {#if p}<button class="st-quote" onclick={() => inChat('show', { spot: anchor(p) })}
                    >#{p.at + 1} · {s.proof.quote}</button
                >{/if}
        {/if}
        {#if !applied}
            <div class="st-row">
                <button onclick={() => keep(s)}>{t('그대로 두기', 'Keep original')}</button>
                <button
                    onclick={() =>
                        inChat('edit', {
                            spot: anchor(desk.lines.find((p) => p.at === here && p.paragraph === s.para))
                        })}>{t('직접 수정', 'Edit manually')}</button
                >
                <button class="st-primary st-push" disabled={!!controller} onclick={() => apply([s])}
                    ><CheckIcon size={15} />{t('이 구절만 적용', 'Apply this edit')}</button
                >
            </div>
        {/if}
    </section>
{/snippet}
<div class="st-scroll">
    <div class="st-stack review">
        {#if error}<div class="st-warning" role="alert">{error}</div>{/if}
        {#if book.failed}<button onclick={() => book.reload()}>{t('저장소 다시 열기', 'Retry device storage')}</button>
        {:else if !book.ready || !rules}<p role="status">{t('여는 중…', 'Opening…')}</p>
        {:else if tab === 1}
            <RepairRules {desk} bind:rules {save} {dirty} />
        {:else if tab === 2}
            <p class="st-muted">
                {t(
                    '이 기기에 최근 32회만 남겨요. 현재 본문과 일치하는 검사만 다시 열 수 있어요.',
                    'Only checks matching current text can be reopened. The last 32 checks stay on this device.'
                )}
            </p>
            {#each book.data.history as r}
                {@const n = turns.find((i) => sameSource(r.source, chat.message[i]))}
                {#if n != null}
                    <button class="history" onclick={() => change(n)}>
                        <strong>#{n + 1}</strong> <small>{new Date(r.time).toLocaleString()}</small>
                        <span class="st-push"
                            >{r.applied.length}{t('곳 적용', ' applied')} · {r.proposed.length}{t(
                                '곳 제안',
                                ' proposed'
                            )}</span
                        >
                    </button>
                {/if}
            {/each}
            {#if confirm}
                <div class="st-warning st-row">
                    {t('자동 교정 복원 정보도 사라져요.', 'This also removes rollback data.')}<button
                        onclick={() => (confirm = false)}>{t('취소', 'Cancel')}</button
                    ><button onclick={clear}>{t('삭제', 'Delete')}</button>
                </div>
            {:else if book.data.history.length}<button onclick={() => (confirm = true)}
                    >{t('검사 기록 지우기', 'Clear history')}</button
                >{/if}
        {:else}
            <div class="st-row">
                <label
                    >{t('AI 답변', 'AI reply')}
                    <select disabled={!!controller} value={here} onchange={(e) => change(+e.currentTarget.value)}>
                        {#if !target}<option value={here}>—</option>{/if}
                        {#each [...turns].reverse() as i}<option value={i}>#{i + 1}</option>{/each}
                    </select>
                </label>
                <button aria-pressed={range} disabled={!!controller} onclick={() => (range = !range)}
                    >{t('문단 지정', 'Select paragraphs')}</button
                >
                {#if range}
                    <label
                        >¶<input
                            type="number"
                            min="1"
                            disabled={!!controller}
                            max={body.length}
                            bind:value={from}
                        /></label
                    >
                    <label
                        >–<input
                            type="number"
                            min={from}
                            disabled={!!controller}
                            max={body.length}
                            bind:value={to}
                        /></label
                    >
                {/if}
            </div>
            {#if !target}
                <div class="st-message">
                    {t(
                        '확인할 수 있는 AI 답변을 선택하세요. 숨긴 글, 생성 중인 답변과 실행 코드가 든 문단은 제외해요.',
                        'Choose a completed assistant reply. Hidden text, scripts and active generations are excluded.'
                    )}
                </div>
            {:else}
                <small
                    >{plan.segments.length} / {body.length}{t('문단', ' paragraphs')} · {length.toLocaleString()}{t(
                        '자',
                        ' chars'
                    )} · {t('앞 대목과 근거', 'Context and evidence')}
                    {plan.proof.length}</small
                >
                <p class="st-quote">{plan.segments[0]?.text.slice(0, 280)}{length > 280 ? '…' : ''}</p>
                {#if status}
                    {#if status.applied.length}
                        {#each status.applied as s}
                            {#if !stale}{@render changeCard(s, true)}{/if}
                        {/each}
                        {#if restoring}<div class="st-row st-note">
                                {t(
                                    '자동으로 고친 부분을 모두 복원할까요? 이후 답변은 유지해요.',
                                    'Restore all automatic edits to this reply? Later messages will be kept.'
                                )}
                                <button onclick={() => (restoring = false)}>{t('취소', 'Cancel')}</button><button
                                    onclick={restore}>{t('복원', 'Restore')}</button
                                >
                            </div>
                        {:else}<button onclick={() => (restoring = true)}
                                ><Undo2Icon size={15} />{t(
                                    '자동 교정 전으로 복원',
                                    'Restore before auto correction'
                                )}</button
                            >{/if}
                    {/if}
                    {#if stale}<div class="st-note">
                            {t('이전 검사 근거가 바뀌었어요. 다시 검사하세요.', 'Evidence changed. Review again.')}
                        </div>
                    {:else}
                        <div class="st-row">
                            <strong
                                >{changed ? t('원문에 반영했어요', 'Applied') : t('최근 검사', 'Last review')}</strong
                            >
                            <small
                                >{new Date(status.time).toLocaleString()} · {status.scope.length}{t(
                                    '문단',
                                    ' paragraphs'
                                )} · {status.ignored}{t('개 무효', ' invalid')}</small
                            >
                            {#if dismissed.length}<button class="st-push" onclick={() => keep()}
                                    >{t('제안 다시 보기', 'Show all')}</button
                                >{/if}
                        </div>
                        {#each ideas as s}{@render changeCard(s)}{/each}
                        {#if chosen.length}
                            <div class="st-row">
                                {#if !validSelection}<small class="st-warning"
                                        >{t('겹치는 제안은 하나씩 골라 주세요.', 'Select one change per span.')}</small
                                    >{/if}
                                <button
                                    class="st-primary st-push"
                                    disabled={saving || !validSelection || !!controller}
                                    onclick={() => apply(chosen)}
                                >
                                    {ko
                                        ? '선택한 ' + chosen.length + '곳 적용'
                                        : 'Apply ' + chosen.length + ' selected edits'}
                                </button>
                            </div>
                        {/if}
                        {#if !ideas.length}<p class="st-note">
                                {t('남은 제안이 없어요.', 'No pending suggestions.')}
                            </p>{/if}
                    {/if}
                {/if}
                <div class="st-row">
                    {#each rules.types as type}<span class="st-tag">{inspections[type][ko ? 0 : 1]}</span>{/each}
                    <button class="st-push" disabled={!!controller} onclick={() => (tab = 1)}
                        >{t('기준 설정', 'Edit criteria')}</button
                    >
                </div>
                <SendPreview {ko} {model} requests={[plan.request]} />
                {#if length > 21000}<p class="st-warning">
                        {t(
                            '이 답변은 길어요. 검사할 문단을 지정해 주세요.',
                            'Select a smaller range for this long reply.'
                        )}
                    </p>{/if}
                {#if started?.busy}<button onclick={started.stop}>{t('자동 검사 중지', 'Stop automatic check')}</button>
                {:else if controller}<button onclick={() => controller.abort()}>{t('검사 중지', 'Stop review')}</button>
                {:else}<button class="st-primary" disabled={!canSend || length > 21000} onclick={inspect}
                        ><SearchCheckIcon size={16} />{dirty
                            ? t('기준 저장 후 이번만 검사', 'Save criteria and check once')
                            : t('이번만 검사 · 제안만 받기', 'Check once · suggestions only')}</button
                    >{/if}
            {/if}
        {/if}
    </div>
</div>

<style>
    .saved-edit {
        background: var(--st-tint);
        padding: 6px clamp(12px, 4vw, 32px);
        font-size: 13px;
        flex-shrink: 0;
    }
    .review {
        max-width: 850px;
        margin-inline: auto;
    }
    .change {
        gap: 11px;
    }
    .st-quote {
        font-size: 14px;
        max-height: 20dvh;
        overflow: auto;
    }
    .diff {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 9px;
        white-space: pre-wrap;
    }
    .diff > * {
        border-radius: 8px;
        padding: 12px;
        text-decoration: none;
    }
    del {
        background: #ef6d611b;
        border-left: 3px solid #e17169;
    }
    ins {
        background: #24a5741a;
        border-left: 3px solid #27ab78;
    }
    button.history {
        justify-content: start;
        flex-wrap: wrap;
    }
    input[type='number'] {
        width: 5.4rem;
    }
    @media (max-width: 600px) {
        .diff {
            grid-template-columns: 1fr;
        }
    }
</style>
