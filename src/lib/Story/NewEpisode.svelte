<script lang="ts">
    import SendPreview from './SendPreview.svelte'
    import DirectorRoute from './DirectorRoute.svelte'
    import { directorRoute } from 'src/ts/story/directorRoute'
    import { assist, jobError, submodel } from 'src/ts/story/assist'
    import { sameSource } from 'src/ts/story/passages'
    import {
        tempos,
        scriptGroups,
        scriptGroupsSingle,
        singlePassRequest,
        adaptRequest,
        panelRequest,
        adaptEpisode,
        localEpisode,
        type Preferences
    } from 'src/ts/story/adaptation'
    import { drawingKey, type Draft } from 'src/ts/story/adaptation'
    import { partialComicSingle, partialPanels } from 'src/ts/story/partialRows'
    import { compositionRequest } from 'src/ts/story/storyboard'
    import { readDevice, writeDevice } from 'src/ts/story/device'
    import { onDestroy, untrack } from 'svelte'
    import { CheckIcon, ArrowRightIcon, ArrowDownIcon, ArrowLeftIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import type { Desk } from 'src/ts/story/desk'
    import { selectedLore } from 'src/ts/story/director'
    import { afterEpisode, carryEpisode, closingShots } from 'src/ts/story/comicContinuity'
    import { lineKey } from 'src/ts/story/evidence'
    import { settingLook, scopedCards, effectiveCards } from 'src/ts/postTools/artOptions'
    import { maxCast } from 'src/ts/postTools/artCast'
    import { type Episode, type Shot, type Format, angles, composeEpisode } from 'src/ts/story/edition'
    let {
        desk,
        create,
        count,
        previous
    }: { previous?: Episode; desk: Desk; create: (episode: Episode) => void; count: number } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    const max = $derived(desk.lines.at(-1)?.at + 1 || 1)
    const offset = $derived(previous ? afterEpisode(previous, desk.lines) : 0)
    const first = $derived(previous ? (desk.lines[offset]?.at ?? max) + 1 : 1)
    let carry = $state(untrack(() => !!previous))
    const initial = untrack(() =>
        previous
            ? Math.max(first - 1, Math.min(first + 1, desk.end < 0 ? first - 1 : desk.end))
            : (desk.page.at ?? (desk.end < 0 ? max - 1 : desk.end))
    )
    let start = $state(
        untrack(() => (previous ? first : desk.page.at == null ? Math.max(1, initial - 2) : initial + 1))
    )
    let end = $state(initial + 1)
    let title = $state(untrack(() => desk.chat.name + ' · ' + String(count + 1).padStart(2, '0')))
    let format = $state<Format>(untrack(() => previous?.format ?? 'webtoon'))
    let shot = $state<Shot>('auto')
    let quotes = $state(true),
        auto = $state(untrack(() => !previous || (previous.min === 1 && previous.max === 6))),
        low = $state(untrack(() => previous?.min ?? 2)),
        high = $state(untrack(() => previous?.max ?? 4))
    let filter = $state(''),
        limit = $state(60)
    let initialPara = $state(untrack(() => desk.page.paragraph))
    let omitted = $state<string[]>([])
    const scope = $derived(
        desk.lines.filter(
            (p, i) =>
                offset >= 0 &&
                i >= offset &&
                p.at >= start - 1 &&
                p.at < end &&
                (!initialPara || p.paragraph === initialPara)
        )
    )
    const selected = $derived(scope.filter((p) => !omitted.includes(lineKey(p))))
    const matches = $derived(scope.filter((p) => !filter || p.text.toLowerCase().includes(filter.toLowerCase())))
    const valid = $derived(
        selected.length > 0 &&
            selected.length <= 600 &&
            start >= first &&
            end <= max &&
            title.trim() &&
            (auto || low <= high)
    )
    function change() {
        initialPara = undefined
        omitted = []
        limit = 60
    }
    let tempo = $state<Preferences['tempo']>('natural')
    let show = $state(false)
    let guide = $state(''),
        keepAll = $state(false),
        discover = $state(true),
        useNotes = $state(false),
        multiPass = $state(false)
    const castNotes = $derived(
        discover && useNotes
            ? selectedLore(
                  [...(desk.char.globalLore ?? []), ...(desk.chat.localLore ?? [])],
                  selected.map((row) => row.text).join('\n')
              ).slice(0, 4)
            : undefined
    )
    let slot = $state(untrack(() => directorRoute(previous?.directorSlot)))
    let draft = $state.raw<Draft>()
    let failedSave = $state(false)
    let lookup = $state(false)
    let controller = $state<AbortController>()
    let progress = $state('')
    let error = $state('')
    const model = $derived(submodel(desk.chat, slot))
    const options = $derived({
        shot,
        dialogue: quotes,
        tempo,
        planPages: true,
        singlePass: !multiPass,
        guide,
        discover,
        castNotes,
        previousEpisode: carry && previous ? closingShots(previous) : undefined,
        keepAll: quotes && keepAll
    })
    function make(rows = selected) {
        const look = settingLook(desk.chat.postArt?.look)
        const cast = effectiveCards(scopedCards(DBState.db, desk.char, desk.chat), undefined, maxCast)
        const work = composeEpisode(
            title.trim(),
            format,
            rows,
            look,
            cast,
            auto ? 1 : low,
            auto ? 6 : high,
            shot,
            quotes
        )
        work.directorSlot = slot
        return carry && previous ? carryEpisode(work, previous) : work
    }
    const groups = $derived(valid ? (multiPass ? scriptGroups(selected) : scriptGroupsSingle(selected)) : [])
    const callsPerGroup = $derived(multiPass ? 3 : 1)
    const stamp = $derived(
        JSON.stringify([
            title,
            format,
            auto,
            low,
            high,
            ...(slot === 'submodel' ? [] : [slot]),
            options,
            selected.map((p) => [lineKey(p), p.version])
        ])
    )
    const base = $derived(valid ? make([]) : undefined)
    const checkpoint = $derived(valid ? drawingKey(desk.shelf.key, model.key, stamp, base) : '')
    const missing = $derived(
        draft?.panels?.length
            ? draft.beats.map((_, i) => i + 1).filter((n) => !draft.panels.some((p) => p.beat === n))
            : []
    )
    const skipped = $derived((draft?.batch ?? 0) * callsPerGroup + Number(!!draft?.beats) + Number(!!draft?.plan))
    const remaining = $derived(Math.max(0, groups.length * callsPerGroup - skipped))
    $effect(() => {
        const key = checkpoint
        draft = undefined
        lookup = !!key
        if (!key) return
        let alive = true
        const timer = setTimeout(() => {
            void readDevice<Draft>(key)
                .then(
                    (record) => {
                        if (!alive) return
                        if (record?.saved > Date.now() - 30 * 86400000 && Array.isArray(record.cuts)) draft = record
                        else if (record) void writeDevice(key, null).catch(() => {})
                    },
                    () => {
                        if (alive) failedSave = true
                    }
                )
                .finally(() => {
                    if (alive) lookup = false
                })
        }, 120)
        return () => {
            alive = false
            clearTimeout(timer)
        }
    })
    async function reset() {
        draft = undefined
        await writeDevice(checkpoint, null).catch(() => {
            failedSave = true
        })
    }
    const requests = $derived.by(() => {
        if (!show || !valid) return []
        const current = { ...base, cast: draft?.cast ?? base.cast, continuity: draft?.continuity ?? base.continuity }
        if (!multiPass) {
            return groups
                .map((g, i) => singlePassRequest(current, g, options, draft?.batch === i ? (draft?.cuts ?? []) : []))
                .slice(skipped)
        }
        return groups
            .flatMap((g, i) => {
                const part = draft?.batch === i ? draft : undefined
                const previous = part?.cuts ?? []
                return [
                    adaptRequest(current, g, options, previous),
                    compositionRequest(current, part?.beats ?? [], options, previous),
                    panelRequest(current, part?.beats ?? [], options, previous, part?.plan, part?.panels)
                ]
            })
            .slice(skipped)
    })
    async function adapt() {
        if (!valid || controller || lookup || !model.canDirect) return
        const token = new AbortController(),
            guard = stamp,
            lines = selected,
            { char, chat } = desk
        const route = model.key,
            key = checkpoint
        controller = token
        error = ''
        const safe = () =>
            guard === stamp &&
            key === checkpoint &&
            route === model.key &&
            !token.signal.aborted &&
            lines.every((p) => sameSource(p, chat.message[p.at]))
        try {
            const result = await adaptEpisode(
                make(),
                lines,
                options,
                (request, step, i) => {
                    progress =
                        (groups.length > 1 ? i + 1 + ' / ' + groups.length + ' · ' : '') +
                        (step === 'single'
                            ? t('각색·배치·작화 지시 한 번에 생성 중', 'Adapting, staging and directing in 1 call')
                            : step === 'beats'
                              ? t('지문을 장면으로 각색하는 중', 'Adapting story beats')
                              : step === 'pages'
                                ? t('페이지와 강조 컷 배치 중', 'Staging emphasis and pages')
                                : t('구도와 시선, 여백 정리 중', 'Directing panels'))
                    return assist({
                        activity: step === 'beats' ? 'beats' : step === 'pages' ? 'board' : 'artPlan',
                        char,
                        chat,
                        slot,
                        model: route,
                        signal: token.signal,
                        request,
                        safe,
                        noLengthLimit: step === 'single',
                        recoverJson:
                            step === 'single' ? partialComicSingle : step === 'panels' ? partialPanels : undefined
                    })
                },
                {
                    draft,
                    save: async (record) => {
                        if (!safe()) throw Error('changed')
                        const copy = JSON.parse(JSON.stringify(record)) as Draft
                        draft = copy
                        await writeDevice(key, copy).catch(() => {
                            failedSave = true
                        })
                    }
                }
            )
            if (safe()) {
                create(result)
                void writeDevice(key, null).catch(() => {})
            }
        } catch (e) {
            error =
                missing.length && e.message === 'format'
                    ? t(
                          '일부 컷의 작화 지시를 받지 못했어요. 확인된 컷은 유지했어요.',
                          'Some directions were missing. Valid panels have been kept.'
                      )
                    : jobError(e, ko)
        } finally {
            progress = ''
            controller = undefined
        }
    }
    onDestroy(() => controller?.abort())
    function submit() {
        if (valid && !controller) create(localEpisode(make(), selected, options))
    }
</script>

<div class="st-stack">
    <div class="st-row" inert={!!controller}>
        <h3>{t('새 회차', 'New episode')}</h3>
        <input class="st-fill" maxlength="100" aria-label={t('회차 제목', 'Title')} bind:value={title} />
    </div>
    {#if previous}
        <div class="st-note" inert={!!controller}>
            <strong>{previous.title} · {t('다음 회차', 'Continue')}</strong>
            {#if offset < 0}
                <p class="st-warning">
                    {t('앞 회차의 원문이나 답변 후보가 바뀌었어요.', 'Previous source is no longer active.')}
                </p>
            {:else}
                <p>#{first} · ¶{desk.lines[offset].paragraph} {t('부터 고를 수 있어요.', 'and later.')}</p>
                <label
                    ><input type="checkbox" bind:checked={carry} />{t(
                        '인물·의상·장소와 화풍 이어 쓰기 · AI 각색 시 직전 두 컷의 묘사 포함',
                        'Carry cast, wardrobe, locations and style. AI receives the last two panel descriptions.'
                    )}</label
                >
            {/if}
        </div>
    {/if}
    <div class="columns" inert={!!controller}>
        <section class="st-stack st-card">
            <div class="st-row">
                <h3>01　{t('대화 고르기', 'Pick source text')}</h3>
                <small class="st-push">{selected.length}{t('문단', ' paragraphs')}</small>
            </div>
            <div class="st-row">
                <label>#{' '}<input type="number" min={first} {max} bind:value={start} oninput={change} /></label>
                <label>– <input type="number" min={start} {max} bind:value={end} oninput={change} /></label>
                {#if desk.end >= first - 1}<button
                        onclick={() => {
                            change()
                            end = desk.end + 1
                            start = Math.min(start, end)
                        }}>{t('읽은 곳까지', 'To read mark')}</button
                    >{/if}
                {#if initialPara}<button onclick={change}>{t('문단 제한 풀기', 'All paragraphs')}</button>{/if}
            </div>
            <input type="search" placeholder={t('원문에서 찾기', 'Search source text')} bind:value={filter} />
            <div class="range">
                {#each matches.slice(0, limit) as p}
                    {@const key = lineKey(p)}
                    <label
                        ><input
                            type="checkbox"
                            checked={!omitted.includes(key)}
                            onchange={(e) =>
                                (omitted = e.currentTarget.checked
                                    ? omitted.filter((id) => id !== key)
                                    : [...omitted, key])}
                        />
                        <span
                            ><small>#{p.at + 1} · ¶{p.paragraph}　{p.speaker}</small>{p.text.slice(0, 220)}{p.text
                                .length > 220
                                ? '…'
                                : ''}</span
                        ></label
                    >
                {/each}
                {#if matches.length > limit}<button onclick={() => (limit += 60)}>{t('더 보기', 'More')}</button>{/if}
            </div>
            <div class="st-row">
                <button onclick={() => (omitted = [])}>{t('모두 선택', 'Select all')}</button>
                <button onclick={() => (omitted = scope.map(lineKey))}>{t('모두 해제', 'Deselect all')}</button>
            </div>
            <small
                >{t(
                    '체크한 문단을 원문 순서로 넣어요. 숨긴 글과 작성 중인 답변은 제외해요.',
                    'Checked paragraphs stay in source order. Hidden and unfinished replies are excluded.'
                )}</small
            >
        </section>
        <section class="st-stack st-card">
            <h3>02　{t('읽는 방식', 'Reading format')}</h3>
            <div class="choices">
                <button aria-pressed={format === 'webtoon'} onclick={() => (format = 'webtoon')}>
                    <div class="strip"><span></span><span></span><span></span></div>
                    <strong>{t('세로 웹툰', 'Webtoon')}</strong>
                    <small><ArrowDownIcon size={13} />{t('아래로 스크롤', 'Scroll down')}</small>
                </button>
                <button aria-pressed={format === 'manga'} onclick={() => (format = 'manga')}>
                    <div class="page"><span>2</span><span>1</span><span>3</span></div>
                    <strong>{t('일본식 망가', 'Manga')}</strong>
                    <small><ArrowLeftIcon size={13} />{t('오른쪽 위부터', 'Top right first')}</small>
                </button>
            </div>
            <div class="st-row">
                <strong>{t('묶음당 컷 수', 'Group size')}</strong>
                <button aria-pressed={auto} onclick={() => (auto = true)}>{t('자동', 'Auto')}</button>
                <button aria-pressed={!auto} onclick={() => (auto = false)}>{t('범위 지정', 'Range')}</button>
            </div>
            {#if !auto}
                <div class="st-row">
                    <label
                        >{t('최소', 'Min')}<select bind:value={low}
                            >{#each Array(6) as _, i}<option value={i + 1}>{i + 1}</option>{/each}</select
                        ></label
                    >
                    <label
                        >{t('최대', 'Max')}<select bind:value={high}
                            >{#each Array(6) as _, i}<option value={i + 1}>{i + 1}</option>{/each}</select
                        ></label
                    >
                    {#if high < low}<small>{t('최솟값을 확인하세요.', 'Check the minimum.')}</small>{/if}
                </div>
            {/if}
            <label
                >{t('컷 연출', 'Camera')}<select bind:value={shot}
                    >{#each Object.entries(angles) as [id, name]}<option value={id}>{name[ko ? 0 : 1]}</option
                        >{/each}</select
                ></label
            >
            <label
                ><input type="checkbox" bind:checked={quotes} />{t(
                    '필요한 대사만 말풍선에 넣기',
                    'Select dialogue for balloons'
                )}</label
            >
            {#if quotes}
                <label
                    ><input type="checkbox" bind:checked={keepAll} />{t(
                        '원문 대사 빠짐없이 넣기',
                        'Keep every line of dialogue'
                    )}</label
                >
            {/if}
            <label
                >{t('장면 호흡', 'Pacing')}
                <select bind:value={tempo}
                    >{#each Object.entries(tempos) as [id, name]}<option value={id}>{name[ko ? 0 : 1]}</option
                        >{/each}</select
                >
            </label>
            <small
                >{format === 'webtoon'
                    ? t('스크롤 길이와 여백으로 동작과 여운을 나눠요.', 'Pace each beat with height and gaps.')
                    : t(
                          '큰 칸과 작은 칸을 섞고 오른쪽에서 왼쪽으로 시선을 이어요.',
                          'Vary panel size and lead the eye from right to left.'
                      )}</small
            >
            {#if selected.length > 600}<p class="st-warning">
                    {t(
                        '한 회차에 최대 600문단까지 고를 수 있어요. 구간을 줄여 주세요.',
                        'Choose a shorter range, up to 600 paragraphs per episode.'
                    )}
                </p>{/if}
            <h3>03　{t('AI 콘티 만들기', 'AI storyboard')}</h3>
            <p>
                {t(
                    '지문을 동작과 표정으로 각색하고, 컷 배치와 시선 흐름을 잡아 V5에 보낼 그림 묘사까지 작성해요. 그림 생성은 콘티 확인 후에 요청할 수 있어요.',
                    'Adapt prose to acting, plan the reading path, then write each V5 image prompt. Request art after reviewing the board.'
                )}
            </p>
            <DirectorRoute {ko} chat={desk.chat} value={slot} choose={(id) => (slot = id)} disabled={!!controller} />
            <textarea
                rows="2"
                maxlength="700"
                aria-label={t('연출 메모', 'Art direction notes')}
                placeholder={t(
                    '연출 메모 · 예) 주인공의 표정은 마지막 컷에만 보여 줘.',
                    'Optional directions for the artist'
                )}
                bind:value={guide}
            ></textarea>
            <label
                ><input type="checkbox" bind:checked={discover} />{t(
                    '이 회차의 인물·의상·장소 자동 정리',
                    'Track cast, outfits and locations in this episode'
                )}</label
            >
            {#if discover}
                <small
                    >{t(
                        '각색할 때 함께 정리해요. 삽화 설정의 원본 카드는 바뀌지 않아요.',
                        'Part of adaptation. Original illustration cards stay unchanged.'
                    )}</small
                >
                <label
                    ><input type="checkbox" bind:checked={useNotes} />{t(
                        '관련 로어북 내용도 모델에 보내기',
                        'Send matching lore to the director'
                    )}{useNotes ? ' · ' + (castNotes?.length ?? 0) : ''}</label
                >
            {/if}
            {#if draft}
                <div class="st-note">
                    {t('저장된 연출부터 이어서 만들어요.', 'Continue from the saved plan.')}
                    {skipped} / {groups.length * callsPerGroup}
                    {#if missing.length}
                        <p>
                            {draft.batch + 1}{t('번째 묶음 · ', ' · Group · ')}{draft.panels.length} / {draft.beats
                                .length}{t('컷 저장', ' panels saved')}
                        </p>
                        <p>{missing.join(', ')}{t('번 컷만 다시 요청해요.', ' · Request only these panels again.')}</p>
                    {/if}
                    <button disabled={!!controller} onclick={reset}>{t('처음부터 다시', 'Start over')}</button>
                </div>
            {/if}
            <label
                ><input type="checkbox" bind:checked={multiPass} />{t(
                    '단계별 분리 호출 (각색 · 배치 · 컷 묘사를 3회로 나눠 요청)',
                    'Split into 3-pass multi-batch calls (beats · layout · panels)'
                )}</label
            >
            <small
                >{model.label || t('연출할 모델을 연결해 주세요.', 'Connect a language model.')} · {#if !multiPass && remaining === 1}{t(
                        '통합 1회 호출',
                        '1 unified request'
                    )}{:else}{groups.length}{t('묶음', ' groups')} · {t('최대 ', 'Up to ')}{remaining}{t(
                        '회 요청',
                        ' requests'
                    )}{/if}{t(' · 비용이 발생할 수 있어요.', ' · charges may apply.')}</small
            >
            {#if failedSave}<p class="st-warning">
                    {t(
                        '기기 저장소에 콘티 진행 상황을 저장하지 못했어요. 이 화면에서는 이어서 진행할 수 있어요.',
                        'Could not save progress on this device. You can continue in this view.'
                    )}
                </p>{/if}
            {#if error}<p class="st-warning" role="status">{error}</p>{/if}
            <button class="st-primary" disabled={!valid || !model.canDirect || lookup || !!controller} onclick={adapt}>
                {draft ? t('이어서 콘티 만들기', 'Resume storyboard') : t('AI로 콘티 만들기', 'Create AI storyboard')}
                <ArrowRightIcon size={17} />
            </button>
            <button disabled={!valid} aria-pressed={show} onclick={() => (show = !show)}
                >{t('보낼 내용 미리 보기', 'Preview requests')}</button
            >
            {#if show && valid}
                <small
                    >{!multiPass
                        ? t(
                              '원고 각색·컷 배치·그림 지시를 단 한 번의 요청으로 통합해 호출 수를 최소화해요.',
                              'Combines adaptation, layout, and panel prompts into a single request to minimize API calls.'
                          )
                        : t(
                              '두 번째 요청부터 각색한 장면을 넣고, 세 번째에는 구도와 회차에서 찾은 인물·장소 특징을 추가해요. 다음 묶음에는 직전 두 컷의 묘사를 넣어요.',
                              'The layout pass adds adapted beats, then the drawing pass adds framing and discovered character and location traits. Later groups receive the previous two images’ descriptions.'
                          )}</small
                >
                <SendPreview {ko} {model} {requests} />
            {/if}
            <button disabled={!valid || !!controller} onclick={submit}
                >{t('기기에서 콘티 만들기', 'Build storyboard locally')}</button
            >
        </section>
    </div>
    {#if controller}
        <div class="st-note st-row waiting">
            <strong role="status">{progress}</strong>
            <button class="st-push" onclick={() => controller.abort()}>{t('중지', 'Stop')}</button>
        </div>
    {/if}
</div>

<style>
    .waiting {
        position: sticky;
        bottom: 0;
        background: var(--st-raise);
    }
    .columns,
    .choices {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
    }
    .choices button {
        flex-direction: column;
        padding: 14px 4px;
    }
    .choices small {
        display: flex;
        align-items: center;
        gap: 4px;
        text-align: center;
    }
    .strip,
    .page {
        width: 86px;
        height: 108px;
        display: grid;
        padding: 5px;
        background: #fff;
        box-shadow: 0 4px 12px #0002;
    }
    .strip {
        grid-template-rows: 1.15fr 1.7fr 0.9fr;
        gap: 8px;
    }
    .strip span {
        background: linear-gradient(140deg, #1b3650, #5c8aac 48%, #dfd6bd);
    }
    .strip span:nth-child(2) {
        margin-inline: 11px;
        background: linear-gradient(37deg, #402b44, #d89686);
    }
    .page {
        grid-template-columns: 1fr 1fr;
        gap: 4px;
        grid-template-rows: 1fr 1.5fr;
    }
    .page span {
        background: repeating-linear-gradient(-45deg, #dadada, #dadada 2px, #fff 3px, #fff 5px);
        color: black;
        border: 2px solid black;
        display: grid;
        place-content: center;
    }
    .page span:last-child {
        grid-column: span 2;
        background: #303031;
        color: white;
    }
    .columns > section {
        min-width: 0;
    }
    .range {
        overflow-y: auto;
        max-height: 37dvh;
        min-height: 80px;
    }
    .range label {
        display: flex;
        align-items: start;
        gap: 10px;
        border-bottom: 1px solid var(--st-line);
        padding: 11px 4px;
        cursor: pointer;
    }
    .range small {
        display: block;
        margin-bottom: 5px;
    }
    input[type='number'] {
        width: 6rem;
    }
    @media (max-width: 740px) {
        .columns {
            grid-template-columns: 1fr;
        }
        .range {
            max-height: 28dvh;
        }
    }
</style>
