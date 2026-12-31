<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { SparklesIcon, CheckIcon, UploadIcon, PanelTopIcon } from '@lucide/svelte'
    import type { Desk } from 'src/ts/story/desk'
    import { DBState } from 'src/ts/stores.svelte'
    import { artJobs } from 'src/ts/postTools/artActivity'
    import { artPresets } from 'src/ts/postTools/artStudio'
    import { settingLook } from 'src/ts/postTools/artOptions'
    import { gallery, type Illustration } from 'src/ts/postTools/illustrations'
    import { comicPage } from 'src/ts/postTools/comic'
    import { sourceIndex } from 'src/ts/story/evidence'
    import { addArtwork, imagePreview, drawPicture } from 'src/ts/story/editionService'
    import { type Cut, type Episode, copy, cutSources, validCut, angles, panelSets } from 'src/ts/story/edition'
    import type { Sheet } from 'src/ts/story/comicLayout'
    import { keepAlternative, freshFraming, camera } from 'src/ts/story/comicArt'
    import { placePage } from 'src/ts/story/printPlan'
    import DirectorRoute from './DirectorRoute.svelte'
    import { directorRoute } from 'src/ts/story/directorRoute'
    import { assist, submodel, jobError } from 'src/ts/story/assist'
    import { boardPrompt, decodeBoard } from 'src/ts/story/comicRetake'
    import { partialPanels } from 'src/ts/story/partialRows'
    import { gazes, views, anchors } from 'src/ts/story/storyboard'
    import ArtImage from '../PostTools/ArtImage.svelte'
    import PanelSketch from './PanelSketch.svelte'
    import SendPreview from './SendPreview.svelte'
    let {
        desk,
        work = $bindable(),
        n,
        mode,
        sheet,
        close,
        attach,
        persist,
        settings,
        busy = $bindable()
    }: {
        desk: Desk
        work: Episode
        n: number
        mode: string
        sheet: Sheet
        close: () => void
        attach: (ref: string) => void
        persist: () => Promise<boolean>
        settings: () => Promise<void>
        busy: boolean
    } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    const slot = $derived(directorRoute(work.directorSlot))
    const model = $derived(submodel(desk.chat, slot))
    const cut = $derived(work.cuts[n])
    const page = $derived(work.format === 'manga')
    const index = $derived(sourceIndex(desk.lines, Infinity).rows)
    const group = $derived(
        page
            ? sheet.frames.map((f) => f.cut)
            : (panelSets(work.cuts, work.min, work.max).find((list) => list.some((c) => c.id === cut.id)) ?? [cut])
    )
    const presets = $derived(artPresets(desk.chat.postArt?.presets))
    const activeJob = $derived(artJobs.has(desk.chat) || !!desk.chat.postArt?.pending || desk.chat.isStreaming)
    const items = $derived.by(() => {
        const all: Pick<Illustration, 'ref' | 'width' | 'height' | 'scene'>[] = []
        for (const item of gallery(desk.chat).reverse()) {
            const p = item.source
            if (p && !desk.lines.some((l) => l.id === p.id && l.version === p.hash)) continue
            all.push(item)
            for (const frame of comicPage(item.comic)?.frames ?? []) all.push({ ...frame, width: 640, height: 860 })
        }
        return all
    })
    let limit = $state(24),
        search = $state('')
    let controller = $state<AbortController>()
    let error = $state('')
    let whole = $state(false)
    let one = $state(false)
    let note = $state(''),
        context = $state(true),
        acceptedInput = $state('')
    let selected = $state<number[]>([])
    let response = $state.raw<Cut[]>()
    let generated = $state('')
    const targets = $derived(whole && page ? sheet.frames.map((f) => f.cut) : [cut])
    const shot = $derived(imagePreview(desk, work, targets, whole && page ? sheet : undefined))
    const board = $derived(one ? [cut] : group)
    const input = $derived(boardPrompt(board, index, work, sheet, note, context))
    const visible = $derived(items.filter((i) => i.scene.toLowerCase().includes(search.trim().toLowerCase())))
    const available = $derived(!DBState.db.hideAllImages && targets.every((c) => validCut(c, index)))
    async function task(run: (signal: AbortSignal) => Promise<void>) {
        if (controller) return
        const ctrl = new AbortController()
        controller = ctrl
        busy = true
        error = ''
        try {
            await run(ctrl.signal)
        } catch (e) {
            if (ctrl.signal.aborted)
                error = t(
                    '중지했어요. 이미 보낸 요청에는 비용이 들 수 있어요.',
                    'Stopped. Sent requests may be billed.'
                )
            else if (e.message === 'asset') error = t('참조 그림을 확인해 주세요.', 'Check your references.')
            else if (e.message === 'image')
                error = t(
                    '작업을 완료하지 못했어요. V5 설정과 잔액을 확인해 주세요.',
                    'Check your V5 configuration and balance.'
                )
            else error = jobError(e, ko)
        } finally {
            controller = undefined
            busy = false
        }
    }
    async function upload(input: HTMLInputElement) {
        const files = Array.from(input.files ?? [])
        input.value = ''
        if (!files.length) return
        let placed = false
        await task(async (signal) => {
            for (const file of files) {
                if (file.size > 32 * 1024 * 1024) throw Error('asset')
                const ref = await addArtwork(desk, new Uint8Array(await file.arrayBuffer()), file.name, signal)
                if (files.length === 1) {
                    attach(ref)
                    placed = true
                }
            }
        })
        if (placed) close()
    }
    function suggest() {
        return task(async (signal) => {
            const payload = input,
                chosen = board,
                stamp = JSON.stringify(payload)
            const raw = await assist({
                activity: 'artPlan',
                char: desk.char,
                chat: desk.chat,
                model: model.key,
                slot,
                request: payload,
                recoverJson: partialPanels,
                signal,
                safe: () => chosen.every((c) => validCut(c, index)) && stamp === JSON.stringify(input)
            })
            const result = decodeBoard(raw, chosen, work, index)
            if (!result.some(Boolean)) throw Error('format')
            acceptedInput = stamp
            response = result
            selected = result.flatMap((c, i) => (c && !chosen[i].custom ? [i] : []))
        })
    }
    function adopt() {
        if (!response || acceptedInput !== JSON.stringify(input) || !board.every((c) => validCut(c, index))) {
            error = jobError(Error('changed'), ko)
            return
        }
        const accepted = response.filter((p, i) => p && selected.includes(i))
        work.cuts = work.cuts.map((c) => accepted.find((p) => p.id === c.id) ?? c)
        close()
    }
    function draw() {
        return task(async (signal) => {
            const snapshot = copy(shot)
            const id = cut.id
            if (!(await persist())) throw new Error('save')
            const check = () => available && id === cut.id && JSON.stringify(shot) === JSON.stringify(snapshot)
            generated = await drawPicture(desk, snapshot, cut, check, signal)
        })
    }
    function keepPrevious() {
        if (!generated || !available) return close()
        if (whole && page) {
            const alternative = placePage(work.cuts, sheet, generated)
            for (const [i, alt] of alternative.entries()) {
                if (alt.ref === generated) keepAlternative(work.cuts[i], camera(alt))
            }
        } else keepAlternative(cut, freshFraming(generated, undefined, cut.fit))
        close()
    }
    function useImage(ref: string) {
        if (whole && page) work.cuts = placePage(work.cuts, sheet, ref)
        else attach(ref)
        close()
    }
    onDestroy(() => controller?.abort())
</script>

<div class="st-stack source">
    <div class="st-row">
        <h3>
            {mode === 'gallery'
                ? t('그림 고르기', 'Select artwork')
                : mode === 'board'
                  ? t('콘티 다듬기', 'Refine storyboard')
                  : mode === 'style'
                    ? t('회차 그림 설정', 'Episode artwork')
                    : 'NovelAI Diffusion V5'}
        </h3>
        <button class="st-push" disabled={busy} onclick={close}>{t('돌아가기', 'Back')}</button>
    </div>
    {#if error}<p class="st-warning" role="alert">{error}</p>{/if}
    {#if controller}
        <div class="st-note st-row" role="status">
            {t('작업 중…', 'Working…')}<button class="st-push" onclick={() => controller.abort()}
                >{t('중지', 'Stop')}</button
            >
        </div>
    {/if}
    {#if mode === 'gallery'}
        <div class="st-row">
            <input class="st-fill" type="search" bind:value={search} placeholder={t('보관함 검색', 'Search gallery')} />
            <label class="st-button"
                ><UploadIcon size={16} />{t('그림 가져오기', 'Import images')}<input
                    type="file"
                    class="sr-only"
                    accept="image/png,image/webp,image/jpeg,image/avif"
                    multiple
                    disabled={busy || !available}
                    onchange={(e) => upload(e.currentTarget)}
                /></label
            >
        </div>
        {#if page}
            <label
                ><input type="checkbox" bind:checked={whole} />{t(
                    '원화 한 장에서 이 쪽의 칸들을 잘라 쓰기',
                    'Use a single image across this page'
                )}</label
            >
            {#if whole}<small
                    >{t(
                        '현재 페이지의 배치대로 잘라요. 적용 후 각 컷의 범위를 직접 조정할 수 있어요.',
                        'Crop to current layout. You can edit each source rectangle afterward.'
                    )}</small
                >{/if}
        {/if}
        {#if available}
            <div class="library">
                {#each visible.slice(0, limit) as item}
                    <button
                        disabled={busy}
                        aria-label={t('이 그림 사용', 'Use image') + ' ' + item.scene.slice(0, 50)}
                        onclick={() => useImage(item.ref)}
                    >
                        <ArtImage {item} {ko} compact />
                    </button>
                {/each}
            </div>
            {#if !visible.length}<p class="st-message">
                    {t('기기의 그림을 가져오거나 글 컷으로 시작해 보세요.', 'Import images or start with text panels.')}
                </p>{/if}
            {#if visible.length > limit}<button onclick={() => (limit += 24)}>{t('더 보기', 'More')}</button>{/if}
        {:else}<p>{t('그림 숨김과 원문 상태를 확인해 주세요.', 'Check image visibility and source text.')}</p>{/if}
    {:else if mode === 'style'}
        <p class="st-muted">
            {t(
                '이 회차에서만 바뀌어요. 네 칸 태그 중 앞의 세 칸은 실제 전송 때 한 줄로 합쳐요.',
                'Applies only to this episode. The first three positive fields are combined on dispatch.'
            )}
        </p>
        {#if presets.length}
            <div class="st-row">
                {#each presets as preset}<button onclick={() => (work.look = settingLook(copy(preset.look)))}
                        >{preset.name}</button
                    >{/each}
            </div>
        {/if}
        <div class="twocol">
            <label
                >{t('그림체 태그', 'Style tags')}<textarea maxlength="1600" bind:value={work.look.extra}
                ></textarea></label
            >
            <label
                >{t('서브 태그', 'Sub tags')}<textarea maxlength="1600" bind:value={work.look.subTags}
                ></textarea></label
            >
            <label
                >{t('보조 태그', 'Auxiliary tags')}<textarea maxlength="1600" bind:value={work.look.auxiliaryTags}
                ></textarea></label
            >
            <label
                >{t('네거티브 태그', 'Negative tags')}<textarea maxlength="1600" bind:value={work.look.negative}
                ></textarea></label
            >
        </div>
        <label
            ><input type="checkbox" bind:checked={work.references} />{t(
                '이 컷에 선택한 인물의 활성 참조 사용',
                'Use enabled references for selected characters'
            )}</label
        >
        {#if work.continuity?.locations?.length}
            <h4>{t('장소별 공통 묘사', 'Recurring settings')}</h4>
            {#each work.continuity.locations as place}
                <details class="st-card">
                    <summary
                        >{place.name} · {work.cuts.filter((c) => c.location === place.id).length}{t(
                            '컷',
                            ' panels'
                        )}</summary
                    >
                    <label
                        >{t('이 장소가 나오는 컷에 같이 보내요', 'Sent for each panel at this location')}
                        <textarea maxlength="240" bind:value={place.description}></textarea>
                    </label>
                </details>
            {/each}
        {/if}
        {#if work.cast.length}<h4>{t('인물과 의상', 'Cast and outfits')}</h4>{/if}
        {#each work.cast as person}
            <details class="st-card">
                <summary
                    >{person.name}{#if work.continuity?.actors.includes(person.id)}
                        · {t('이 회차에서 발견', 'From this episode')}{/if}</summary
                >
                <div class="st-stack">
                    <label
                        >{t('인물 프롬프트', 'Character prompt')}<textarea maxlength="1600" bind:value={person.prompt}
                        ></textarea></label
                    >
                    <label
                        >{t('제외', 'Negative')}<input
                            class="st-fill"
                            maxlength="320"
                            bind:value={person.negative}
                        /></label
                    >
                    {#if person.outfits?.length}
                        <label
                            >{t('의상', 'Outfit')}<select bind:value={person.outfit}
                                ><option value="">—</option>{#each person.outfits as o}<option value={o.id}
                                        >{o.name}</option
                                    >{/each}</select
                            ></label
                        >
                        {#each person.outfits as look}
                            <label
                                >{look.name}
                                <textarea rows="2" maxlength="320" bind:value={look.tags}></textarea>
                            </label>
                        {/each}
                    {/if}
                </div>
            </details>
        {/each}
        <button onclick={settings}>{t('삽화 설정에서 인물·참조 관리', 'Manage cast and references')}</button>
    {:else if mode === 'board'}
        <p>
            {t(
                '지금 칸 크기에 맞춰 구도·시선·인물 연기를 다시 짜요. 대사와 수동으로 배치한 말풍선, 그림은 그대로 유지해요.',
                'Restage the camera, gaze and acting inside the current layout. Dialogue, hand-positioned balloons and placed images stay in place.'
            )}
        </p>
        {#if !response}
            <div class="st-row">
                <button aria-pressed={!one} disabled={busy} onclick={() => (one = false)}
                    >{page ? t('이 페이지', 'Page') : t('이 묶음', 'Group')} · {group.length}</button
                >
                <button aria-pressed={one} disabled={busy} onclick={() => (one = true)}
                    >{t('이 컷만', 'This panel')}</button
                >
            </div>
            <label class="st-stack">
                {t('다시 연출할 방향', 'Direction note')}
                <textarea
                    rows="2"
                    maxlength="520"
                    bind:value={note}
                    disabled={busy}
                    placeholder={t(
                        '예) 인물의 어깨 너머로 시계가 먼저 보이게',
                        'Show the watch over their shoulder first'
                    )}
                ></textarea>
            </label>
            <label
                ><input type="checkbox" bind:checked={context} disabled={busy} />
                {t('앞뒤 한 컷씩 참고하기', 'Include the surrounding frames')}</label
            >
            <small
                >{t(
                    '선택한 원문과 현재 구도, 자동 생성한 컷 묘사를 참고해요. 참조 파일과 직접 쓴 그림 지시문은 보내지 않아요.',
                    'Includes selected source, camera, and automatic scene descriptions. Reference files and hand-edited prompts stay local.'
                )}</small
            >
            <DirectorRoute
                {ko}
                chat={desk.chat}
                value={slot}
                choose={(id) => (work.directorSlot = id)}
                disabled={busy}
            />
            <SendPreview {ko} {model} requests={[input]} />
            <button
                class="st-primary"
                disabled={busy || !model.canDirect || !board.every((c) => validCut(c, index))}
                onclick={suggest}><SparklesIcon size={16} />{t('연출 모델 요청 1회', 'Request once')}</button
            >
        {:else}
            {#each board as c, i}
                {@const suggestion = response[i]}
                <div class="st-stack st-card">
                    <strong
                        >{work.cuts.findIndex((item) => item.id === c.id) + 1}{t('번 컷', ' · Panel')} · {angles[
                            c.shot
                        ][ko ? 0 : 1]}{#if suggestion}
                            → {angles[suggestion.shot][ko ? 0 : 1]}{/if}</strong
                    >
                    {#each cutSources(c, index) as p}{#if p}<p class="st-quote">{p.text}</p>{/if}{/each}
                    {#if suggestion}
                        <div class="camera-pair">
                            {#each [c, suggestion] as panel, j}
                                <div>
                                    <PanelSketch
                                        cut={panel}
                                        {sheet}
                                        manga={page}
                                        label={angles[panel.shot][ko ? 0 : 1]}
                                    />
                                    <span
                                        >{j ? t('제안', 'Suggested') : t('현재', 'Current')} · {angles[panel.shot][
                                            ko ? 0 : 1
                                        ]}</span
                                    >
                                </div>
                            {/each}
                        </div>
                        <small
                            >{t(
                                '구도 참고용 스케치예요. 실제 인물과 동작은 그림 지시문을 따라요.',
                                'Framing guides only. The drawing request specifies the cast and pose.'
                            )}</small
                        >
                        <label
                            ><input
                                type="checkbox"
                                checked={selected.includes(i)}
                                onchange={(e) =>
                                    (selected = e.currentTarget.checked
                                        ? [...selected, i]
                                        : selected.filter((n) => n !== i))}
                            />
                            {suggestion.composition.intention || t('제안 사용', 'Use suggestion')}</label
                        >
                        {@const next = suggestion.composition}
                        <div class="st-row">
                            <span class="st-tag">{views[next.view][ko ? 0 : 1]}</span>
                            <span class="st-tag">{anchors[next.anchor][ko ? 0 : 1]}</span>
                            {#if next.gaze !== 'none'}<span class="st-tag"
                                    >{t('시선', 'Gaze')} · {gazes[next.gaze][ko ? 0 : 1]}</span
                                >{/if}
                        </div>
                        <p>{suggestion.visual}</p>
                        {#each suggestion.acting as a}
                            <small>{work.cast.find((p) => p.id === a.actor)?.name} · {a.pose}</small>
                        {/each}
                        {#if c.custom}<small
                                >{t('직접 작성한 지시문이 있어요.', 'Contains your edited prompt.')} {c.visual}</small
                            >{/if}
                    {:else}<small
                            >{t(
                                '제안을 검증할 수 없어 이 컷은 유지해요.',
                                'Invalid suggestion. This panel remains unchanged.'
                            )}</small
                        >{/if}
                </div>
            {/each}
            <button
                onclick={() => {
                    response = undefined
                    error = ''
                }}>{t('요청 다시 편집', 'Edit request')}</button
            >
            <button class="st-primary" disabled={!selected.length} onclick={adopt}
                ><CheckIcon size={16} />{t('선택한 연출 반영', 'Apply selected directions')}</button
            >
        {/if}
    {:else if generated}
        <h4>{t('새 그림은 보관함에도 저장했어요.', 'This drawing is also in your gallery.')}</h4>
        <small
            >{t(
                '기존 그림을 유지해도 새 그림을 이 컷의 비교 목록에 남겨요.',
                'Keeping the current art also saves this alternative for comparison.'
            )}</small
        >
        <div class="proof">
            <ArtImage
                item={gallery(desk.chat).find((i) => i.ref === generated) ?? {
                    ref: generated,
                    scene: '',
                    width: 1024,
                    height: 1536
                }}
                {ko}
            />
        </div>
        <div class="st-row">
            <button onclick={keepPrevious}>{t('기존 그림 유지', 'Keep previous artwork')}</button>
            <button class="st-primary st-push" onclick={() => useImage(generated)}
                >{whole ? t('쪽 배치에 맞춰 자르기', 'Crop to layout') : t('이 컷에 사용', 'Use on panel')}</button
            >
        </div>
    {:else}
        {#if page && sheet.frames.length > 1}
            <div class="st-row">
                <button aria-pressed={!whole} disabled={busy} onclick={() => (whole = false)}
                    >{t('한 컷', 'Single panel')}</button
                >
                <button aria-pressed={whole} disabled={busy} onclick={() => (whole = true)}
                    ><PanelTopIcon size={15} />{t('한 쪽 통째로', 'Entire page')} · {sheet.frames.length}{t(
                        '컷',
                        ' panels'
                    )}</button
                >
            </div>
        {/if}
        {#each targets as target}
            <div class="st-stack st-card">
                <strong>{work.cuts.findIndex((c) => c.id === target.id) + 1}{t('번 컷', ' · Panel')}</strong>
                {#each cutSources(target, index) as p}{#if p}<p class="st-quote">{p.text}</p>{/if}{/each}
                <textarea
                    aria-label={t('그림 지시문', 'Visual prompt')}
                    maxlength="1600"
                    disabled={busy}
                    bind:value={target.visual}
                    oninput={() => (target.custom = true)}
                    placeholder={t(
                        '영어 또는 일본어로 장면을 적거나 콘티를 다듬으세요.',
                        'Describe the scene or refine the storyboard.'
                    )}
                ></textarea>
            </div>
        {/each}
        <div class="st-stack st-note">
            <strong
                >{shot.model || 'NovelAI Diffusion V5'} · {t('그림 1장 · 비용 미상', '1 image · cost unknown')}</strong
            >
            {#if shot.ready}<small>{shot.endpoint} · {shot.width} × {shot.height} px</small>{/if}
            <p class="prompt">{shot.request.prompt}</p>
            {#if shot.request.portraits?.length}<p class="prompt">{JSON.stringify(shot.request.portraits)}</p>{/if}
            <p class="prompt">− {shot.request.negative}</p>
            <span>{t('인물 참조', 'References')} {shot.refs.length} · {t('별도 과금 가능', 'May cost extra')}</span>
            {#each shot.refs as ref}<small>{ref.title} · {ref.type} · {ref.strength}</small>{/each}
            <small
                >{t(
                    '그림 한 장만 요청해요. 이미 보낸 요청은 취소해도 과금될 수 있어요.',
                    'A single request. Cancelling after dispatch may incur charges.'
                )}</small
            >
        </div>
        {#if !shot.ready}<button onclick={settings}
                >{t('삽화 설정에서 NovelAI V5 연결', 'Connect NovelAI V5 in illustration settings')}</button
            >
        {:else if activeJob && !busy}<p>
                {t('먼저 진행 중인 삽화 작업을 마쳐 주세요.', 'Finish the existing illustration job first.')}
            </p>
        {:else if shot.hasLetter}<p class="st-warning">
                {t(
                    '프롬프트에 인용부호나 대사가 있어요. 그림 지시문만 남겨 주세요.',
                    'Remove dialogue and quotes from the image prompt.'
                )}
            </p>
        {:else}
            <button
                class="st-primary"
                disabled={busy || !available || activeJob || targets.some((c) => !c.visual.trim())}
                onclick={draw}
            >
                {whole
                    ? sheet.number + t('쪽 그리기 · 1장', ' · Draw page once')
                    : n + 1 + t('번 컷 그리기 · 1장', ' · Draw panel once')}
            </button>
        {/if}
    {/if}
</div>

<style>
    .source {
        max-width: 760px;
        margin: auto;
    }
    .camera-pair {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 9px;
    }
    .camera-pair > div {
        display: grid;
        align-items: center;
        padding: 8px 8px 4px;
        gap: 6px;
        border-radius: 10px;
        background: var(--st-raise);
    }
    .camera-pair span {
        font-size: 12px;
        text-align: center;
        color: var(--st-muted);
    }
    .library {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
        gap: 9px;
    }
    .library button {
        padding: 0;
        overflow: hidden;
        min-height: 100px;
    }
    .proof {
        max-width: 420px;
        margin: auto;
        width: 100%;
    }
    .prompt {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-size: 13px;
    }
    .st-quote {
        max-height: 12rem;
        overflow: auto;
    }
    summary {
        cursor: pointer;
    }
    .twocol {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 270px), 1fr));
        gap: 12px;
    }
    .twocol label {
        display: grid;
    }
</style>
