<script lang="ts">
    import { emptyActing, positionBalloons } from 'src/ts/story/comicBlocking'
    import {
        type Acting,
        type Episode,
        type LetterKind,
        letter,
        splitLetter,
        angles,
        purpose
    } from 'src/ts/story/edition'
    import { views, gazes, anchors } from 'src/ts/story/storyboard'
    import { replaceArt } from 'src/ts/story/comicArt'
    import { adjustCrop } from 'src/ts/story/printPlan'
    import { PlusIcon, Trash2Icon, ScissorsIcon, Undo2Icon, ArrowUpIcon, ArrowDownIcon } from '@lucide/svelte'
    let {
        ko,
        work = $bindable(),
        n,
        chosen = $bindable(),
        mode,
        chooseArt,
        history,
        generate
    }: {
        ko: boolean
        work: Episode
        n: number
        chosen: string
        mode: number
        chooseArt: () => void
        history: () => void
        generate: () => void
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const cut = $derived(work.cuts[n])
    const manga = $derived(work.format === 'manga')
    const l = $derived(cut.letters.find((p) => p.id === chosen) ?? cut.letters[0])
    const i = $derived(cut.letters.indexOf(l))
    const kinds = $derived({
        speech: t('대사', 'Speech'),
        thought: t('생각', 'Thought'),
        caption: t('해설', 'Caption'),
        shout: t('외침', 'Shout'),
        overlay: t('글자만', 'Text only'),
        cover: t('가림판', 'Cover')
    })
    function direct(actor: string, patch: Partial<Acting>) {
        const rows = cut.acting ?? []
        const next = { ...(rows.find((r) => r.actor === actor) ?? emptyActing(actor)), ...patch }
        cut.acting = [...rows.filter((r) => r.actor !== actor), next]
        if (patch.position) positionBalloons(cut, work)
    }
    function setPanelText(text: string) {
        if (!l) {
            const caption = letter('', 'caption', 0, work.rtl)
            caption.text = text
            cut.letters.push(caption)
            chosen = caption.id
        } else l.text = text
    }
    function add() {
        const b = letter('', 'speech', cut.letters.length, work.rtl)
        cut.letters.push(b)
        chosen = b.id
    }
    function swap(d: number) {
        const idx = i
        const item = cut.letters.splice(idx, 1)[0]
        cut.letters.splice(idx + d, 0, item)
        chosen = item.id
    }
</script>

{#snippet slider(name: string, v: number, min: number, max: number, input: (v: number) => void, step = 1)}
    <label class="range"
        ><span>{name}</span><input
            type="range"
            value={v}
            {min}
            {max}
            {step}
            oninput={(e) => input(e.currentTarget.valueAsNumber)}
        /><output>{Math.round(v * 100) / 100}</output></label
    >
{/snippet}
<div class="st-stack properties">
    {#if mode === 0}
        <div class="st-row">
            <button class="st-fill" onclick={chooseArt}>{t('보관함', 'Gallery')}</button>
            <button class="st-fill st-primary" onclick={generate}>{t('V5 그리기', 'Draw with V5')}</button>
        </div>
        {#if cut.past?.length}
            <button onclick={history}>{t('이전 그림 비교', 'Compare art')} · {cut.past.length}</button>
        {/if}
        <label><input type="checkbox" bind:checked={cut.textOnly} />{t('글 컷으로 확정', 'Use as a text panel')}</label>
        {#if cut.textOnly}
            <label>
                <span
                    >{t('글 컷 문구', 'Panel text')}{cut.letters.length > 1
                        ? ' · ' + (i + 1) + ' / ' + cut.letters.length
                        : ''}</span
                >
                <textarea
                    aria-label={t('글 컷 문구', 'Panel text')}
                    placeholder={t('이 컷에 보일 글을 입력하세요.', 'Enter the text for this panel.')}
                    value={l?.text ?? ''}
                    oninput={(e) => setPanelText(e.currentTarget.value)}
                ></textarea>
            </label>
            {#if cut.letters.length > 1}
                <div class="st-row">
                    {#each cut.letters as b, j}
                        <button aria-pressed={l === b} onclick={() => (chosen = b.id)}>{j + 1}</button>
                    {/each}
                </div>
            {/if}
            <label
                >{t('글 컷 배경', 'Text panel background')}
                <select
                    class="st-fill"
                    value={cut.textBackground ?? 'tone'}
                    onchange={(e) => (cut.textBackground = e.currentTarget.value as typeof cut.textBackground)}
                >
                    <option value="tone">{t('옅은 톤', 'Light tone')}</option>
                    <option value="night">{t('밤하늘', 'Night')}</option>
                    <option value="blank">{t('종이 그대로', 'Paper')}</option>
                </select>
            </label>
        {/if}
        <label
            >{t('구도', 'Camera')}
            <select class="st-fill" bind:value={cut.shot}
                >{#each Object.entries(angles) as [key, title]}<option value={key}>{title[ko ? 0 : 1]}</option
                    >{/each}</select
            >
        </label>
        {#if cut.composition}
            <div class="st-note">
                <strong>{cut.composition.focus ? t('강조 컷', 'Key frame') : t('연출 의도', 'Page direction')}</strong>
                <div>{cut.composition.intention}</div>
            </div>
            <label
                >{t('카메라 시점', 'Viewpoint')}<select class="st-fill" bind:value={cut.composition.view}>
                    {#each Object.entries(views) as [key, labels]}<option value={key}>{labels[ko ? 0 : 1]}</option
                        >{/each}
                </select></label
            >
            <label
                >{t('인물 위치', 'Position')}<select class="st-fill" bind:value={cut.composition.anchor}>
                    {#each Object.entries(anchors) as [key, labels]}<option value={key}>{labels[ko ? 0 : 1]}</option
                        >{/each}
                </select></label
            >
            <label
                >{t('시선 방향', 'Gaze')}<select class="st-fill" bind:value={cut.composition.gaze}>
                    {#each Object.entries(gazes) as [key, labels]}<option value={key}>{labels[ko ? 0 : 1]}</option
                        >{/each}
                </select></label
            >
            {#if manga}
                <label
                    ><input type="checkbox" bind:checked={cut.composition.focus} />{t(
                        '이 컷을 크게 강조',
                        'Emphasize this frame'
                    )}</label
                >
                <label
                    >{t('칸 비중', 'Panel weight')}<input
                        type="range"
                        min=".65"
                        max="2.5"
                        step=".05"
                        bind:value={cut.composition.scale}
                    /></label
                >
            {/if}
        {/if}
        {#if cut.purpose}<small>{t('장면 역할', 'Beat')} · {purpose[cut.purpose][ko ? 0 : 1]}</small>{/if}
        <label class="vertical"
            >{t('그림에 담을 내용 · 영어 또는 일본어', 'Visual description · English or Japanese')}
            <textarea
                maxlength="1600"
                placeholder={t(
                    '등장인물, 한 장면의 동작과 장소를 적어 주세요.',
                    'Describe subjects, one action and the setting.'
                )}
                bind:value={cut.visual}
                oninput={() => (cut.custom = true)}
            ></textarea>
        </label>
        {#if work.continuity?.locations?.length}
            <label
                >{t('이 컷의 장소', 'Setting')}
                <select
                    class="st-fill"
                    value={cut.location ?? ''}
                    onchange={(e) => (cut.location = e.currentTarget.value || undefined)}
                >
                    <option value="">{t('따로 지정하지 않기', 'No setting reference')}</option>
                    {#each work.continuity.locations as place}<option value={place.id}>{place.name}</option>{/each}
                </select>
            </label>
        {/if}
        {#if work.cast.length}
            <h4>{t('등장인물', 'Characters')}</h4>
            <div class="st-row">
                {#each work.cast as c}
                    <button
                        aria-pressed={cut.actors.includes(c.id)}
                        onclick={() =>
                            (cut.actors = cut.actors.includes(c.id)
                                ? cut.actors.filter((id) => id !== c.id)
                                : [...cut.actors, c.id])}>{c.name}</button
                    >
                {/each}
            </div>
            {#if n > 0}<button onclick={() => (cut.actors = [...work.cuts[n - 1].actors])}
                    >{t('이전 컷 인물 사용', 'Use previous cast')}</button
                >{/if}
            {#each work.cast.filter((c) => cut.actors.includes(c.id)) as person (person.id)}
                {@const acting = cut.acting?.find((a) => a.actor === person.id) ?? emptyActing(person.id)}
                <details class="acting">
                    <summary>{person.name} · {t('이 컷의 연기', 'Acting for this panel')}</summary>
                    <div class="st-stack">
                        <div class="axes">
                            <label
                                >{t('위치', 'Position')}
                                <select
                                    value={acting.position}
                                    onchange={(e) =>
                                        direct(person.id, { position: e.currentTarget.value as Acting['position'] })}
                                >
                                    <option value="auto">{t('기본', 'Default')}</option>
                                    {#each ['left', 'center', 'right'] as const as key}<option value={key}
                                            >{anchors[key][ko ? 0 : 1]}</option
                                        >{/each}
                                </select>
                            </label>
                            <label
                                >{t('시선', 'Gaze')}
                                <select
                                    value={acting.gaze}
                                    onchange={(e) =>
                                        direct(person.id, { gaze: e.currentTarget.value as Acting['gaze'] })}
                                >
                                    {#each Object.entries(gazes) as [key, words]}<option value={key}
                                            >{words[ko ? 0 : 1]}</option
                                        >{/each}
                                </select>
                            </label>
                        </div>
                        {#if person.outfits?.length}
                            <label
                                >{t('의상', 'Outfit')}
                                <select
                                    class="st-fill"
                                    value={acting.outfit ?? ''}
                                    onchange={(e) => direct(person.id, { outfit: e.currentTarget.value || undefined })}
                                >
                                    <option value="">{t('인물 카드 설정', 'Cast default')}</option>
                                    {#each person.outfits as outfit}<option value={outfit.id}>{outfit.name}</option
                                        >{/each}
                                </select>
                            </label>
                        {/if}
                        <label
                            >{t('표정과 동작', 'Expression and pose')}
                            <textarea
                                maxlength="240"
                                value={acting.pose}
                                placeholder={t('예) 시계를 쥔 손을 가슴에 댄다', 'A hand holds the watch to the chest')}
                                oninput={(e) => direct(person.id, { pose: e.currentTarget.value })}
                            ></textarea>
                        </label>
                        {#if n > 0 && work.cuts[n - 1].acting?.some((a) => a.actor === person.id)}
                            <button
                                onclick={() =>
                                    direct(person.id, {
                                        ...work.cuts[n - 1].acting.find((a) => a.actor === person.id)
                                    })}>{t('직전 컷 연기 가져오기', 'Reuse last panel’s acting')}</button
                            >
                        {/if}
                    </div>
                </details>
            {/each}
        {/if}
        {#if cut.ref && !cut.textOnly}
            <label><input type="checkbox" bind:checked={cut.fit} />{t('그림 전체 맞춤', 'Fit whole image')}</label>
            {@render slider(t('확대', 'Zoom'), cut.zoom, 1, 3, (v) => (cut.zoom = v), 0.05)}
            {@render slider(t('가로 초점', 'Focus X'), cut.x, 0, 100, (v) => (cut.x = v))}
            {@render slider(t('세로 초점', 'Focus Y'), cut.y, 0, 100, (v) => (cut.y = v))}
            {#if cut.crop}
                <h4>{t('원화에서 이 칸의 범위', 'Source rectangle')}</h4>
                {@render slider('X', cut.crop.x, 0, 98, (v) => {
                    cut.crop.x = v
                    adjustCrop(cut)
                })}
                {@render slider('Y', cut.crop.y, 0, 98, (v) => {
                    cut.crop.y = v
                    adjustCrop(cut)
                })}
                {@render slider(t('폭', 'Width'), cut.crop.w, 2, 100 - cut.crop.x, (v) => (cut.crop.w = v))}
                {@render slider(t('높이', 'Height'), cut.crop.h, 2, 100 - cut.crop.y, (v) => (cut.crop.h = v))}
                <button onclick={() => (cut.crop = undefined)}>{t('자르기 해제', 'Remove crop')}</button>
            {:else}<button onclick={() => (cut.crop = { x: 0, y: 0, w: 100, h: 100 })}
                    >{t('원화 일부 자르기', 'Crop source')}</button
                >{/if}
            <button
                onclick={() => {
                    Object.assign(cut, replaceArt(cut))
                }}>{t('이 컷에서 그림 빼기', 'Detach image')}</button
            >
        {/if}
    {:else if mode === 1}
        <div class="st-row">
            {#each cut.letters as b, j}<button aria-pressed={l === b} onclick={() => (chosen = b.id)}>{j + 1}</button
                >{/each}
            <button onclick={add}><PlusIcon size={15} />{t('풍선', 'Balloon')}</button>
        </div>
        {#if l}
            <label
                >{t('종류', 'Type')}
                <select bind:value={l.kind}
                    >{#each Object.entries(kinds) as [k, name]}<option value={k}>{name}</option>{/each}</select
                >
            </label>
            <label>{t('화자', 'Speaker')}<input class="st-fill" maxlength="90" bind:value={l.who} /></label>
            <textarea
                bind:value={l.text}
                aria-label={t('대사', 'Dialogue')}
                placeholder={t('원래 채팅은 바뀌지 않아요.', 'Edits only change this comic.')}
            ></textarea>
            {#if l.text !== l.original}
                <div class="st-row">
                    <small>{t('작품에서 수정됨', 'Edited in comic')}</small>
                    <button class="st-push" onclick={() => (l.text = l.original)}
                        ><Undo2Icon size={14} />{t('원문 복원', 'Restore source')}</button
                    >
                </div>
            {/if}
            <div class="st-row">
                <button disabled={Array.from(l.text).length < 2} onclick={() => splitLetter(cut, i)}
                    ><ScissorsIcon size={14} />{t('나누기', 'Split')}</button
                >
                <button class="st-icon" aria-label={t('앞으로', 'Earlier')} disabled={!i} onclick={() => swap(-1)}
                    ><ArrowUpIcon size={15} /></button
                >
                <button
                    class="st-icon"
                    aria-label={t('뒤로', 'Later')}
                    disabled={i === cut.letters.length - 1}
                    onclick={() => swap(1)}><ArrowDownIcon size={15} /></button
                >
                <button
                    class="st-icon st-push"
                    aria-label={t('풍선 삭제', 'Remove balloon')}
                    onclick={() => {
                        cut.letters.splice(i, 1)
                        chosen = ''
                    }}><Trash2Icon size={15} /></button
                >
            </div>
            <label
                ><input type="checkbox" bind:checked={l.auto} />{t(
                    '겹치지 않게 자동 배치',
                    'Auto-place to avoid collisions'
                )}</label
            >
            <small
                >{t(
                    '위치를 조절하거나 그림에서 끌면 그 자리에 고정해요.',
                    'Drag or adjust coordinates to pin the balloon.'
                )}</small
            >
            {@render slider(t('가로', 'X'), l.x, 0, 100, (v) => {
                l.x = v
                l.auto = false
            })}
            {@render slider(t('세로', 'Y'), l.y, 0, 100, (v) => {
                l.y = v
                l.auto = false
            })}
            {@render slider(t('풍선 폭', 'Width'), l.width, 30, 94, (v) => (l.width = v))}
            {@render slider(t('글자 크기', 'Text size'), l.size, 0.55, 1.8, (v) => (l.size = v), 0.05)}
            {#if ['speech', 'thought'].includes(l.kind)}
                <label
                    ><input type="checkbox" bind:checked={l.oval} />{t(
                        '둥근 풍선과 대사 줄맞춤',
                        'Oval balloon with balanced lines'
                    )}</label
                >
                {#if l.oval && !cut.textOnly}
                    <label
                        >{t('꼬리 모양', 'Tail style')}
                        <select class="st-fill" bind:value={l.tail}>
                            <option value="short">{t('화자 쪽으로 짧게', 'Short, toward speaker')}</option>
                            <option value="full">{t('지정 위치까지', 'To target')}</option>
                            <option value="none">{t('숨기기', 'None')}</option>
                        </select>
                    </label>
                {/if}
                {#if !cut.textOnly && (!l.oval || l.tail !== 'none')}
                    {@render slider(t('꼬리 가로', 'Tail X'), l.tailX, 0, 100, (v) => (l.tailX = v))}
                    {@render slider(t('꼬리 세로', 'Tail Y'), l.tailY, 0, 100, (v) => (l.tailY = v))}
                {/if}
            {/if}
        {:else}<p>
                {t(
                    '무대사 컷이에요. 풍선을 추가하면 편집할 수 있어요.',
                    'Silent panel. Add a balloon to start lettering.'
                )}
            </p>{/if}
    {:else}
        {#if manga}
            <label
                >{t('쪽 배치', 'Page layout')}
                <select bind:value={work.layout}>
                    <option value="auto">{t('자동', 'Auto')}</option><option value="even"
                        >{t('균등 분할', 'Even')}</option
                    >
                    <option value="opening">{t('첫 칸 강조', 'Large opening')}</option>
                    <option value="rhythm">{t('크기 대비', 'Asymmetrical')}</option>
                    <option value="strips">{t('가로 연속 컷', 'Horizontal strips')}</option>
                    <option value="impact">{t('하단 강조', 'Large final panel')}</option><option value="side"
                        >{t('세로 긴 칸', 'Tall lead panel')}</option
                    >
                </select>
            </label>
            <label><input type="checkbox" bind:checked={work.rtl} />{t('오른쪽부터 읽기', 'Right to left')}</label>
            <label
                >{t('한 쪽 최대', 'Panels per page')}<select bind:value={work.max}
                    >{#each Array(6) as _, j}<option value={j + 1}>{j + 1}</option>{/each}</select
                ></label
            >
        {:else}
            <div class="st-row">
                {#each [32, 96, 320] as gap, j}<button aria-pressed={cut.gap === gap} onclick={() => (cut.gap = gap)}
                        >{[t('빠르게', 'Fast'), t('보통', 'Normal'), t('뜸 들이기', 'Pause')][j]}</button
                    >{/each}
            </div>
            {@render slider(t('앞 여백', 'Before'), cut.gap, 0, 550, (v) => (cut.gap = v))}
            {@render slider(t('폭', 'Width'), cut.width, 45, 100, (v) => (cut.width = v))}
            {@render slider(t('가로 위치', 'Horizontal position'), cut.align ?? 50, 0, 100, (v) => (cut.align = v))}
            {@render slider(t('세로 비율', 'Height'), cut.ratio, 0.45, 2.1, (v) => (cut.ratio = v), 0.05)}
        {/if}
        <label
            ><input type="checkbox" bind:checked={cut.breakBefore} disabled={n === 0} />{manga
                ? t('이 컷에서 쪽 넘기기', 'New page here')
                : t('여기서 내보내기 구간 나누기', 'Start a new export segment')}</label
        >
        <label>{t('종이색', 'Paper')}<input type="color" bind:value={work.paper} /></label>
        <label
            >{t('그림 색', 'Artwork')}
            <select bind:value={work.tone}
                ><option value="color">{t('원본', 'Original')}</option><option value="gray"
                    >{t('회색조', 'Grayscale')}</option
                ><option value="ink">{t('흑백 선화', 'Ink')}</option></select
            >
        </label>
        {@render slider(t('망점', 'Halftone'), work.dots, 0, 100, (v) => (work.dots = v))}
        <label
            ><input
                type="checkbox"
                checked={!!cut.guard}
                onchange={(e) => (cut.guard = e.currentTarget.checked ? { x: 35, y: 30, w: 30, h: 30 } : undefined)}
            />{t('풍선이 가리면 알릴 영역', 'Warn if lettering covers an area')}</label
        >
        {#if cut.guard}
            {@render slider('X', cut.guard.x, 0, 100 - cut.guard.w, (v) => (cut.guard.x = v))}
            {@render slider('Y', cut.guard.y, 0, 100 - cut.guard.h, (v) => (cut.guard.y = v))}
            {@render slider(t('폭', 'Width'), cut.guard.w, 5, 100 - cut.guard.x, (v) => (cut.guard.w = v))}
            {@render slider(t('높이', 'Height'), cut.guard.h, 5, 100 - cut.guard.y, (v) => (cut.guard.h = v))}
        {/if}
    {/if}
</div>

<style>
    .acting {
        border: 1px solid var(--st-line);
        border-radius: 9px;
        padding: 9px 12px;
    }
    .acting summary {
        cursor: pointer;
        font-weight: 600;
        overflow-wrap: anywhere;
    }
    .acting .st-stack {
        margin-top: 9px;
        gap: 8px;
    }
    .acting .axes {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 8px;
    }
    .acting label {
        min-width: 0;
        display: grid;
        gap: 4px;
        font-size: 12px;
    }
    .acting select {
        width: 100%;
        min-width: 0;
    }
    .acting textarea {
        min-height: 76px;
    }
    .properties {
        gap: 10px;
    }
    .vertical {
        flex-direction: column;
        align-items: stretch;
    }
    label.range {
        display: grid;
        grid-template-columns: 65px 1fr 33px;
        gap: 6px;
        font-size: 12px;
    }
    output {
        text-align: end;
        font-variant-numeric: tabular-nums;
    }
    input[type='range'] {
        width: 100%;
        min-height: 22px;
    }
    textarea {
        min-height: 100px;
    }
</style>
