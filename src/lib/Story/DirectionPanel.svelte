<script lang="ts">
    import { ClapperboardIcon, CheckIcon, SquareIcon, RefreshCwIcon } from '@lucide/svelte'
    import { untrack, type Snippet } from 'svelte'
    import {
        genres,
        missingRows,
        directionRequest,
        type DirectMode,
        type Guide,
        type Plan,
        type Recordings
    } from 'src/ts/story/director'
    import type { StagePatch, StageSettings } from 'src/ts/story/stageSettings'
    import type { CastBook } from 'src/ts/story/playbook.svelte'
    import type { Beat, StageImage, StageOverride } from 'src/ts/story/novel'
    import type { Standing } from 'src/ts/story/vnCast'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import DirectorRoute from './DirectorRoute.svelte'
    import DirectorPreview from './DirectorPreview.svelte'
    import SendPreview from './SendPreview.svelte'
    let {
        ko,
        chat,
        config,
        change,
        model,
        available,
        choice,
        authorized,
        plans,
        takes,
        book,
        guide,
        scopes,
        current,
        live,
        standing,
        direction,
        art,
        baseArt,
        pixelCode,
        repair = $bindable(false),
        undoable,
        undo,
        adjust,
        limit = $bindable(),
        spent,
        progress,
        problem,
        approve,
        manual,
        run,
        stop
    }: {
        ko: boolean
        chat: Chat
        config: StageSettings
        change: (patch: StagePatch) => void
        book: CastBook
        guide: Guide
        scopes: Snippet
        current: Beat
        live?: Plan
        standing: Standing[]
        direction: StageOverride
        art?: StageImage
        baseArt?: string | false
        pixelCode?: string
        repair: boolean
        undoable: boolean
        undo: () => void
        adjust: () => void
        model: { key: string; label: string; same: boolean }
        available: boolean
        choice: 'manual' | 'auto' | 'off' | undefined
        authorized: boolean
        plans: Plan[]
        takes: Recordings
        limit: number
        spent?: number
        progress: string
        problem: string
        approve: () => void
        manual: (mode: 'manual' | 'off') => void
        run: (which: DirectMode, note?: string) => void
        stop: () => void
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const todo = $derived(plans.filter((p) => missingRows(p, takes?.[p.group.key]).length))
    const preview = $derived(
        todo.length
            ? todo.map((p) => directionRequest(p, missingRows(p, takes?.[p.group.key]), guide))
            : plans.map((p) => p.input)
    )
    const waiting = $derived(todo.reduce((n, p) => n + missingRows(p, takes?.[p.group.key]).length, 0))
    const slot = $derived(live ? live.group.beats.findIndex((row) => row.token === current.token) + 1 : 0)
    const stored = $derived(live && takes?.[live.group.key]?.key === live.stamp ? takes[live.group.key] : undefined)
    const done = $derived(!!stored?.cues[current.token])
    let note = $state('')
    let tab = $state(untrack(() => (!choice || !available || !live ? 2 : problem ? 1 : 0)))
    const one = $derived(live ? directionRequest(live, [slot], guide, note) : null)
</script>

<div class="stage-panel">
    {#if progress}
        <p role="status">{t('연출 준비 중', 'Directing')} · {progress}</p>
        <button onclick={stop}><SquareIcon size={15} />{t('연출 중지', 'Stop directing')}</button>
    {/if}
    {#if problem}<p role="alert" class="st-warning">{problem}</p>{/if}
    {#if plans.length}
        <div class="vn-choice">
            <button aria-pressed={tab === 0} onclick={() => (tab = 0)}>{t('이 문장', 'Line')}</button>
            <button aria-pressed={tab === 1} onclick={() => (tab = 1)}>{t('답변 전체', 'Reply')}</button>
            <button aria-pressed={tab === 2} onclick={() => (tab = 2)}>{t('연출 설정', 'Settings')}</button>
        </div>
        <small class="st-muted"
            >{plans.length - todo.length} / {plans.length}
            {t('구간 저장됨', 'sections saved')}{#if waiting}
                · {t('남은 문장 ', 'Missing lines ')}{waiting}{/if}</small
        >
    {/if}
    {#if tab === 0 && live}
        <DirectorPreview {guide} {current} {standing} {direction} {art} {baseArt} {pixelCode} book={book.data} />
        <section class="vn-group retake">
            <label
                >{t('이 문장에만 쓸 연출 메모', 'Direction for this line only')}
                <textarea
                    bind:value={note}
                    maxlength="320"
                    disabled={!!progress}
                    rows="2"
                    placeholder={t(
                        '예) 카메라를 뒤로 빼고, 듣던 사람의 표정을 보여 줘.',
                        'Pull back and show the other person’s reaction.'
                    )}
                ></textarea>
            </label>
            <button class="st-primary" disabled={!available || !!progress} onclick={() => run('line', note)}>
                <RefreshCwIcon size={15} />{done
                    ? t('이 문장만 다시 연출 · 1회', 'Retake this line · 1 call')
                    : t('이 문장만 연출 · 1회', 'Direct this line · 1 call')}
            </button>
            <div class="vn-choice">
                {#if undoable}<button disabled={!!progress} onclick={undo}>{t('이전 연출 복원', 'Undo retake')}</button
                    >{/if}
                <button disabled={!!progress} onclick={adjust}>{t('직접 조정', 'Adjust manually')}</button>
            </div>
            <small class="st-muted"
                >{t(
                    '앞뒤 장면의 위치와 시선을 참고해요. 직접 바꾼 항목이 우선해요.',
                    'Uses neighbouring positions and eyelines. Manual adjustments take precedence.'
                )}</small
            >
            <SendPreview {ko} {model} requests={[one]} />
        </section>
    {:else if tab === 2 || !plans.length}
        {@render scopes()}
        <section class="vn-group">
            <h3><ClapperboardIcon size={17} />{t('AI 장면 연출', 'AI scene direction')}</h3>
            <p class="st-muted">
                {t(
                    '답변을 열 때 인물 배치와 표정, 듣는 사람의 반응, 카메라와 배경을 한 번에 짭니다. 대사는 원문 그대로 보여 줘요.',
                    'Opening a reply plans blocking, expressions, reactions, camera and scenery together. Dialogue stays verbatim.'
                )}
            </p>
            <div class="vn-choice">
                <button disabled={!!progress} aria-pressed={choice === 'off'} onclick={() => manual('off')}
                    >{t('끄기', 'Off')}</button
                >
                <button disabled={!!progress} aria-pressed={choice === 'manual'} onclick={() => manual('manual')}
                    >{t('요청할 때만', 'On request')}</button
                >
                <button disabled={!available || !!progress} aria-pressed={authorized} onclick={approve}
                    >{t('열 때 자동 연출', 'Direct on open')}</button
                >
            </div>
            <DirectorRoute {ko} {chat} disabled={!!progress} value={config.slot} choose={(slot) => change({ slot })} />
            <label class="vn-field"
                >{t('연출 장르', 'Direction')}<select
                    disabled={!!progress}
                    value={config.genre}
                    onchange={(e) => change({ genre: e.currentTarget.value as StageSettings['genre'] })}
                >
                    {#each Object.entries(genres) as [id, pair]}<option value={id}>{pair[ko ? 0 : 1]}</option>{/each}
                </select></label
            >
            <label
                >{t('이 캐릭터의 연출 메모 · 선택', 'Character direction notes · optional')}
                <textarea
                    maxlength="1200"
                    rows="3"
                    disabled={!book.ready || !!progress}
                    value={book.data.instructions ?? ''}
                    placeholder={t(
                        '예) 수사 장면에서는 표정보다 증거물을 먼저 보여 줘.',
                        'Show the evidence before the witness reacts.'
                    )}
                    oninput={(e) => book.edit({ instructions: e.currentTarget.value })}
                ></textarea>
            </label>
            {#each [['directorLore', '관련 로어북 본문 함께 보내기', 'Include matching lore entries'], ['proposals', '마지막에 다음 행동 제안받기', 'Suggest next actions'], ['touch', '인물을 누르면 부위별 반응 보기', 'Write responses to character taps'], ['waitDirector', '준비 중 대기 화면', 'Show a waiting screen']] as input}
                {@const key = input[0] as 'directorLore' | 'proposals' | 'touch' | 'waitDirector'}
                <label
                    ><input
                        type="checkbox"
                        disabled={!!progress}
                        checked={config[key]}
                        onchange={(e) => change({ [key]: e.currentTarget.checked })}
                    />{input[ko ? 1 : 2]}</label
                >
            {/each}
            {#if config.touch}
                <label
                    >{t('터치 반응 메모 · 선택', 'Touch direction · optional')}
                    <textarea
                        maxlength="520"
                        rows="2"
                        disabled={!book.ready || !!progress}
                        value={book.data.touchNotes ?? ''}
                        placeholder={t(
                            '손을 누르면 시계를 감추고, 두 번째엔 이유를 짧게 말해 줘.',
                            'Have her hide the watch at first, then explain it on the next tap.'
                        )}
                        oninput={(e) => book.edit({ touchNotes: e.currentTarget.value })}
                    ></textarea>
                </label>
            {/if}
            <label class="vn-field"
                >{t('이 채팅의 하루 자동 호출 한도', 'Automatic calls per day')}<input
                    style="width:6rem"
                    type="number"
                    min="1"
                    max="500"
                    bind:value={limit}
                /></label
            >
            <label
                ><input type="checkbox" bind:checked={repair} disabled={!!progress} />{t(
                    '빠진 구도 자동 보완 · 구간당 최대 1회 추가',
                    'Repair missing shots · up to 1 extra call per section'
                )}</label
            >
            <small class="st-muted"
                >{t(
                    '모델을 바꾸거나 로어북 사용을 바꾼 뒤에는 자동 연출을 다시 켜 주세요. 호출 한도와 자동 보완도 켤 때 저장돼요.',
                    'Enable again to apply a new model, lore setting daily cap, or repair preference.'
                )}
                {#if spent != null}
                    · {t('오늘 사용', 'Used today')} {spent}{/if}</small
            >
        </section>
    {:else}
        <section class="vn-group">
            <h3>{t('지금 보는 답변', 'Current reply')}</h3>
            {#if plans.length}
                <p class="st-muted">
                    {t(
                        '현재 구간, 바로 앞 두 문장, 인물·에셋 이름과 연출 설정을 보냅니다. 그림 파일은 전송하지 않아요. 직접 바꾼 항목이 우선해요.',
                        'Includes this section, up to two preceding lines, cast, asset labels and direction settings. Images stay local. Your edits take precedence.'
                    )}
                </p>
                <SendPreview {ko} {model} requests={preview} />
                {#if todo.length}
                    <button class="st-primary" disabled={!available || !!progress} onclick={() => run('new')}>
                        <CheckIcon size={15} />{t('남은 구간만 연출', 'Direct missing sections')} · {todo.length}{t(
                            '회',
                            ' calls'
                        )}</button
                    >
                {/if}
                <button disabled={!available || !!progress} onclick={() => run('part')}
                    ><RefreshCwIcon size={15} />{t(
                        '현재 구간 다시 연출 · 1회',
                        'Redirect this section · 1 call'
                    )}</button
                >
                {#if plans.length > 1 && todo.length !== plans.length}
                    <button disabled={!available || !!progress} onclick={() => run('redo')}
                        >{t('답변 전체 다시 연출', 'Redo entire reply')} · {plans.length}{t('회', ' calls')}</button
                    >
                {/if}
                {#each plans as plan}
                    {@const ids = missingRows(plan, takes?.[plan.group.key])}
                    <div class="board">
                        <small
                            >{t('구간 ', 'Part ')}{plan.group.index + 1} · {t('연출 완료 ', 'Directed ')}{plan.group
                                .beats.length - ids.length} / {plan.group.beats.length}</small
                        >
                        <div>
                            {#each plan.group.beats as beat, n}
                                <span class:complete={!ids.includes(n + 1)} class:here={beat.token === current.token}
                                    >{n + 1}</span
                                >
                            {/each}
                        </div>
                    </div>
                {/each}
            {:else}
                <p class="st-muted">
                    {t(
                        '내 메시지에서는 연출 요청을 보내지 않아요. 다음 답변부터 적용됩니다.',
                        'No request is sent for your own messages. Direction starts with the next reply.'
                    )}
                </p>
            {/if}
        </section>
    {/if}
</div>

<style>
    .retake textarea {
        min-height: 3.25em;
        line-height: 1.4;
        padding-block: 6px;
        font-size: 13px;
    }
    .board {
        display: grid;
        gap: 7px;
    }
    .board small {
        font-variant-numeric: tabular-nums;
        color: var(--st-muted);
    }
    .board div {
        display: grid;
        grid-template-columns: repeat(8, minmax(0, 1fr));
        gap: 5px;
    }
    .board span {
        padding: 6px 0;
        text-align: center;
        font-size: 12px;
        border-radius: 6px;
        background: var(--st-raise);
        color: var(--st-muted);
    }
    .board .complete {
        color: var(--st-tone);
        font-weight: 700;
        background: var(--st-tint);
    }
    .board .here {
        outline: 2px solid var(--st-accent);
    }
</style>
