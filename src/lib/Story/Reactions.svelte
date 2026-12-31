<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { MessagesSquareIcon, SparklesIcon } from '@lucide/svelte'
    import type { Library, Standing } from 'src/ts/story/vnCast'
    import type { StageOverride, Zone } from 'src/ts/story/novel'
    import { jobError, type ModelInput } from 'src/ts/story/assist'
    import { zoneNames } from 'src/ts/story/touchRegions'
    import {
        maxReaction,
        reactionsFor,
        replyZones,
        reactionPlan,
        decodeResponses,
        type ResponseSet,
        type Reply
    } from 'src/ts/story/stageReplies'

    let {
        ko,
        cast,
        cue,
        material,
        recent,
        note,
        model,
        ask,
        apply
    }: {
        ko: boolean
        cast: Standing[]
        cue: StageOverride
        material: Library
        recent: string[]
        note: string
        model: string
        ask: (input: ModelInput, signal: AbortSignal) => Promise<unknown>
        apply: (name: string, set: ResponseSet, parts: Zone[]) => void
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    let actor = $state(untrack(() => cast.find((row) => row.active)?.name ?? cast[0]?.name ?? ''))
    let zone = $state<Zone>('head')
    let edit = $state<ResponseSet>({})
    let status = $state('')
    let alert = $state('')
    let job = $state.raw<AbortController>()
    const selected = $derived(cast.find((p) => p.name === actor))
    const available = $derived(material.expressions.get(actor) ?? [])
    const current = $derived(reactionsFor(cue, actor, !!selected?.active))
    const drafts = $derived({ ...current, ...edit })
    const modified = $derived(replyZones.filter((key) => !!edit[key]))
    const existing = $derived(cue.responses?.find((set) => set.name === actor)?.values)
    const value = $derived(drafts[zone] ?? {})
    const preview = $derived(selected ? reactionPlan(actor, [zone], recent, available, note) : undefined)
    function patch(value: Reply) {
        edit = { ...edit, [zone]: { ...drafts[zone], ...value } }
        status = ''
        alert = ''
    }
    function choose(name: string) {
        actor = name
        edit = {}
        status = ''
        alert = ''
    }
    function commit() {
        if (!selected || job || !modified.length) return
        apply(actor, edit, modified)
        edit = {}
        status = t('이 문장에 적용했어요.', 'Saved for this line.')
        alert = ''
    }
    function reset() {
        apply(actor, {}, [zone])
        status = t('이 위치의 연출을 복원했어요.', 'Original response restored.')
        alert = ''
    }
    async function write(all: boolean) {
        if (!selected || job || !model) return
        const controller = new AbortController()
        job = controller
        alert = ''
        status = ''
        try {
            const plan = reactionPlan(actor, all ? replyZones : [zone], recent, available, note)
            const raw = await ask(plan.request, controller.signal)
            if (controller.signal.aborted) return
            const answers = decodeResponses(raw, plan)
            const parts = plan.zones.filter((key) => answers[key])
            edit = { ...edit, ...answers }
            if (!answers[zone]) zone = parts[0]
            status = t(
                parts.length + '곳의 시안을 만들었어요. 적용 전까지 기존 반응을 유지해요.',
                'Drafted ' + parts.length + ' responses. Existing lines stay in use until you apply.'
            )
            if (parts.length < plan.zones.length)
                alert = t('빠진 위치는 그대로 두었어요.', 'Kept the original for missing parts.')
        } catch (e) {
            if (!controller.signal.aborted) alert = jobError(e, ko)
        } finally {
            if (job === controller) job = undefined
        }
    }
    onDestroy(() => job?.abort())
</script>

<section class="vn-group reactions">
    <h3><MessagesSquareIcon size={17} />{t('이 문장의 터치 반응', 'Tap reactions for this line')}</h3>
    {#if !cast.length}
        <p class="st-muted">
            {t('무대에 인물이 보이는 문장에서 반응을 만들 수 있어요.', 'Choose a line with a visible actor on stage.')}
        </p>
    {:else}
        <p class="sample">{recent.at(-1)}</p>
        <div class="vn-choice">
            {#each cast as person}
                <button
                    aria-pressed={person.name === actor}
                    disabled={!!job || modified.length > 0}
                    onclick={() => choose(person.name)}>{person.name}</button
                >
            {/each}
        </div>
        {#if selected}
            <div class="vn-choice">
                {#each replyZones as part}
                    <button class="part" disabled={!!job} aria-pressed={part === zone} onclick={() => (zone = part)}>
                        {zoneNames[part][ko ? 0 : 1]}
                        {#if edit[part]}<small>{t('시안', 'Draft')}</small>{:else if current[part]?.first}<span
                                aria-hidden="true">✓</span
                            >{/if}
                    </button>
                {/each}
            </div>
            <label
                >{t('처음 눌렀을 때', 'First tap')}
                <input
                    class="st-fill"
                    maxlength={maxReaction}
                    disabled={!!job}
                    value={value.first ?? ''}
                    oninput={(e) => patch({ first: e.currentTarget.value })}
                />
            </label>
            <label
                >{t('다시 눌렀을 때', 'Repeat tap')}
                <input
                    class="st-fill"
                    maxlength={maxReaction}
                    disabled={!!job}
                    value={value.again ?? ''}
                    oninput={(e) => patch({ again: e.currentTarget.value })}
                />
            </label>
            {#if available.length}
                <label class="vn-field"
                    >{t('누를 때 표정', 'Expression')}
                    <select
                        value={value.face ?? ''}
                        disabled={!!job}
                        onchange={(e) => patch({ face: e.currentTarget.value })}
                    >
                        <option value="">{t('현재 표정 유지', 'Keep current face')}</option>
                        {#each available as entry}
                            <option value={entry.key}>{entry.name}</option>
                        {/each}
                    </select>
                </label>
            {/if}
            {#if job}
                <div class="st-row">
                    <span role="status">{t('반응 대사를 쓰는 중…', 'Drafting reactions…')}</span>
                    <button onclick={() => job.abort()}>{t('중지', 'Stop')}</button>
                </div>
            {:else}
                {#if status}<p class="st-muted" role="status">{status}</p>{/if}
                {#if alert}<p class="st-warning" role="alert">{alert}</p>{/if}
                {#if modified.length}
                    <div class="st-row">
                        <button onclick={() => choose(actor)}>{t('시안 버리기', 'Discard drafts')}</button>
                        <button class="st-primary st-push" onclick={commit}
                            >{t('반응 적용', 'Apply reactions')} · {modified.length}</button
                        >
                    </div>
                {:else if existing?.[zone]}
                    <button onclick={reset}>{t('이 위치만 원래 반응으로', 'Restore this part')}</button>
                {/if}
                {#if model && preview}
                    <div class="st-row">
                        <button disabled={!!edit[zone]} onclick={() => write(false)}
                            ><SparklesIcon size={15} />{t('이 위치만 다시 쓰기', 'Rewrite this part')}</button
                        >
                        <button disabled={!!modified.length} onclick={() => write(true)}
                            >{t('모든 위치 채우기', 'Draft all parts')}</button
                        >
                    </div>
                    <small class="st-muted"
                        >{model} · {t(
                            '버튼마다 모델을 1회 호출해요. 이 문장의 구도와 채팅 원문은 유지돼요.',
                            'One call per action. Framing and chat text stay unchanged.'
                        )}</small
                    >
                    <details>
                        <summary>{t('보낼 내용 확인', 'Review input')}</summary>
                        <pre>{JSON.stringify(preview.request.payload, null, 2)}</pre>
                        <small
                            >{t(
                                '모든 위치를 선택하면 머리·얼굴·어깨·손을 한 번에 보내요.',
                                'Draft all includes head, face, shoulder and hand together.'
                            )}</small
                        >
                    </details>
                {:else}
                    <small class="st-muted"
                        >{t(
                            '직접 쓰거나 AI 연출에서 모델을 연결하세요.',
                            'Write directly or select a director model.'
                        )}</small
                    >
                {/if}
            {/if}
        {/if}
    {/if}
</section>

<style>
    .reactions {
        min-width: 0;
    }
    label {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 6px;
        font-size: 0.9em;
    }
    .sample {
        font-size: 0.96em;
        line-height: 1.55;
        max-height: 4.65em;
        overflow: auto;
        overflow-wrap: anywhere;
        border-inline-start: 2px solid currentColor;
        padding-inline-start: 10px;
    }
    small {
        line-height: 1.48;
    }
    summary {
        cursor: pointer;
        font-size: 0.85em;
    }
    pre {
        max-height: 14em;
        overflow: auto;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font: 0.84em/1.52 monospace;
    }
    .reactions .st-fill {
        width: 100%;
        min-width: 0;
        max-width: none;
    }
    :global(.novel) .reactions .vn-choice button {
        white-space: normal;
        overflow-wrap: anywhere;
        min-width: 0;
    }
    :global(.novel) .reactions .vn-choice button.part {
        padding: 6px 3px;
        flex: 1;
        min-height: 39px;
        gap: 4px;
        word-break: keep-all;
    }
</style>
