<script lang="ts">
    import { onDestroy, untrack, tick } from 'svelte'
    import {
        AlertTriangleIcon,
        ArrowLeftIcon,
        ArrowRightIcon,
        ImagePlusIcon,
        SaveIcon,
        WandSparklesIcon,
        SquareIcon,
        Undo2Icon,
        ListOrderedIcon,
        BookOpenIcon,
        SlidersHorizontalIcon,
        SparklesIcon
    } from '@lucide/svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { DBState } from 'src/ts/stores.svelte'
    import { trackChatForSave } from 'src/ts/storage/saveLoop.svelte'
    import { screenRest } from 'src/ts/sync/screenRest.svelte'
    import {
        artId,
        artRequest,
        artSupport,
        gallery,
        imageSeed,
        providers,
        type Illustration
    } from 'src/ts/postTools/illustrations'
    import { artOptions, sceneCountLabel, sceneCountRange, scopedCards, settingLook } from 'src/ts/postTools/artOptions'
    import { beginTool } from 'src/ts/postTools/activity'
    import { artJobs, nextReference, unsavedArt } from 'src/ts/postTools/artActivity'
    import { getStudy, initialStudy, saveStudy, lookForBeat, studyTags, type ArtBeat } from 'src/ts/postTools/artBoard'
    import { eligiblePeople, planArtScenes } from 'src/ts/postTools/artDirector'
    import { isShown } from 'src/ts/postTools/model'
    import { tagPresets, styleImage, type StyleRequest } from 'src/ts/postTools/artTags'
    import {
        cardReferences,
        inspectNaiSampling,
        referenceStamp,
        isNaiV5,
        preciseSupported,
        recommendedNaiSampling
    } from 'src/ts/postTools/artReference'
    import { supportsPortraits, maxCast, legacyCastLimit } from 'src/ts/postTools/artCast'
    import { artModelInfo, askIllustrator } from 'src/ts/postTools/artLanguage'
    import { requestIllustration, saveArtChanges } from 'src/ts/postTools/illustrationRun'
    import { allowsScene, sceneParagraphs, sourceOf } from 'src/ts/postTools/sceneSources'
    import ArtAnalysis from './ArtAnalysis.svelte'
    import ArtSelection from './ArtSelection.svelte'
    import ArtModelPicker from './ArtModelPicker.svelte'
    import ArtPrompt from './ArtPrompt.svelte'
    import ArtPeople from './ArtPeople.svelte'
    import ArtFinishing from './ArtFinishing.svelte'
    import ArtRecovery from './ArtRecovery.svelte'
    import ArtComparison from './ArtComparison.svelte'
    import ArtProofRefs from './ArtProofRefs.svelte'

    let {
        char,
        chat,
        at,
        paragraph,
        original,
        ko,
        onback
    }: {
        char: character
        chat: Chat
        at: number
        paragraph?: number
        original?: Illustration
        ko: boolean
        onback: (ref?: string) => void
    } = $props()
    const t = (k: string, en: string) => (ko ? k : en)
    const source = untrack(() => sourceOf(chat.message[at]))
    const lines = untrack(() => sceneParagraphs(chat, at))
    const options = untrack(() => artOptions(chat.postArt?.options))
    let coordsMode = $state<'auto' | 'fixed'>(untrack(() => options.coords))
    function toggleCoordsMode() {
        const next = coordsMode === 'fixed' ? 'auto' : 'fixed'
        coordsMode = next
        const nextOpts = artOptions({ ...chat.postArt?.options, coords: next })
        chat.postArt = { ...chat.postArt, items: gallery(chat), options: nextOpts }
        trackChatForSave(char.chaId, chat.id)
    }
    const draft = untrack(() => getStudy(chat, at))
    const base = untrack(() => settingLook(chat.postArt?.look))
    let look = $state(untrack(() => (original ? settingLook(original) : { ...base, ...draft?.tags })))
    const provider = $derived(DBState.db.sdProvider)
    const model = $derived(provider === 'novelai' ? DBState.db.NAIImgModel : undefined)
    const support = $derived(artSupport(provider))
    const limit = $derived(isNaiV5(model) ? maxCast : legacyCastLimit)
    const precise = $derived(supportsPortraits(provider, model))
    const lowNaiScale = $derived(
        provider === 'novelai'
            ? inspectNaiSampling(model, DBState.db.NAIImgConfig, { steps: look.steps, guidance: look.guidance }).find(
                  (w) => w.kind === 'low_scale'
              )
            : undefined
    )
    function fixNaiScale() {
        const preset = recommendedNaiSampling(model)
        if (typeof look.guidance === 'number' && look.guidance < 1.5) look.guidance = undefined
        if (DBState.db.NAIImgConfig.scale < 1.5) DBState.db.NAIImgConfig.scale = preset.scale
    }
    const cards = $derived(eligiblePeople(scopedCards(DBState.db, char, chat)))
    const initial = untrack(() => initialStudy(lines, look, cards, options, limit, draft, paragraph, original))
    let beats = $state<ArtBeat[]>(initial.beats)
    let selected = $state(initial.selected)
    let waiting = $state(initial.waiting)
    const initialRange = untrack(() => sceneCountRange(options.sceneCount, lines.length))
    let rangeMin = $state(Math.max(1, initialRange.min))
    let rangeMax = $state(Math.max(1, initialRange.max))
    let undo = $state.raw<{ beats: ArtBeat[]; selected: number }>()
    let note = $state('')
    let includePeople = $state(true)
    let keep = $state<boolean>()
    let excluded = $state<string[]>([])
    let style = $state<StyleRequest>()
    let tab = $state<'text' | 'edit' | 'cast'>(initial.waiting ? 'text' : 'edit')
    let resultView = $state(false)
    let center = $state<HTMLElement>()
    let busy = $state.raw<AbortController>()
    let task = $state<'ai' | 'draw' | 'save'>()
    let info = $state(''),
        error = $state('')
    const i = $derived(beats.findIndex((b) => b.paragraph === selected))
    const beat = $derived(beats[i])
    const valid = $derived(
        allowsScene(chat, at) &&
            source.id === chat.message[at]?.chatId &&
            sourceOf(chat.message[at]).hash === source.hash
    )
    const disabled = $derived(
        !!busy || unsavedArt.has(chat) || !!chat.isStreaming || artJobs.has(chat) || screenRest.resting || !valid
    )
    const images = $derived(gallery(chat))
    const result = $derived(beat?.result ? images.find((img) => artId(img.ref) === beat.result) : undefined)
    const previous = $derived(
        result?.parentImage ? images.find((img) => artId(img.ref) === result.parentImage) : undefined
    )
    const reference = $derived(support.reference ? nextReference.get(chat) : undefined)
    const direction = $derived(beat ? lookForBeat(look, beat, cards) : undefined)
    const payload = $derived(beat ? artRequest(beat.scene, direction, provider, model) : undefined)
    const refs = $derived(
        direction && provider === 'novelai' && !reference
            ? cardReferences(
                  DBState.db,
                  char,
                  chat,
                  cards,
                  new Set(direction.characters.map((p) => p.id)),
                  model,
                  direction.characters
              )
            : []
    )
    const refId = (r: { owner: string; ref: string }) => JSON.stringify([r.owner, r.ref])
    const included = $derived(refs.filter((r) => !excluded.includes(refId(r))))
    const cover = $derived(
        !reference && provider === 'novelai' && preciseSupported(model)
            ? tagPresets(DBState.db.illustrationTagPresets).find((p) => p.cover && p.tags === look.extra?.trim())
            : undefined
    )
    const selectedStyle = $derived(cover && style ? styleImage([cover], look.extra, style) : undefined)
    const activeRefs = $derived(selectedStyle ? [...included, selectedStyle] : included)
    $effect(() => {
        if (style && !selectedStyle) style = undefined
    })
    const unchangedTags = JSON.stringify(studyTags(base))
    const editedTags = $derived(JSON.stringify(studyTags(look)) !== unchangedTags ? studyTags(look) : undefined)
    const next = $derived(beats.slice(i + 1).find((row) => !row.result) ?? beats.slice(0, i).find((row) => !row.result))
    const undrawn = $derived(beats.filter((row) => !row.result && row.scene.trim()))
    const maxDeskCount = $derived(Math.max(1, Math.min(lines.length, 6)))
    const deskCounts = $derived(Array.from({ length: maxDeskCount }, (_, idx) => idx + 1))
    const blocker = $derived(
        !valid
            ? t('원문이 바뀌었어요. 채팅에서 다시 열어 주세요.', 'The reply changed. Reopen it from chat.')
            : !beat
              ? t('그릴 수 있는 본문이 없어요.', 'No story text available.')
              : chat.postArt?.pending
                ? t(
                      '보관함에 진행 중인 작업이 있어요. 먼저 이어 그리거나 정리해 주세요.',
                      'Resume or discard the unfinished job in the gallery first.'
                  )
                : DBState.db.hideAllImages
                  ? t('이미지 숨김이 켜져 있어요.', 'Images are hidden.')
                  : !Object.hasOwn(providers, provider)
                    ? t(
                          '삽화 설정에서 이미지 제공자를 선택해 주세요.',
                          'Choose an image provider in Illustration settings.'
                      )
                    : beat.people.length > limit
                      ? t('인물 수가 모델 한도를 넘어요.', 'This model supports fewer people.')
                      : direction.characters.length !== beat.people.length
                        ? t(
                              '인물이나 외형이 변경됐어요. 인물 탭에서 확인해 주세요.',
                              'Check unavailable characters or forms in Cast.'
                          )
                        : support.seed && Number.isNaN(imageSeed(beat.seed))
                          ? t('시드는 0~4294967295 범위의 정수예요.', 'Use a seed between 0 and 4294967295.')
                          : !beat.scene.trim() || !payload.prompt.trim()
                            ? t('그릴 장면을 적어 주세요.', 'Describe the scene to draw.')
                            : ''
    )
    const fingerprint = $derived(JSON.stringify([beats, editedTags]))
    let recorded = untrack(() => fingerprint)
    const changed = () => fingerprint !== recorded
    function remember() {
        if (!valid || !isShown(char, chat) || !saveStudy(chat, at, source, beats, editedTags)) return false
        recorded = fingerprint
        trackChatForSave(char.chaId, chat.id)
        return true
    }
    // A fast close or tab change must not lose a manually arranged scene.
    $effect(() => {
        if (!changed() || busy) return
        const timer = setTimeout(() => {
            if (changed() && !busy) remember()
        }, 650)
        return () => clearTimeout(timer)
    })
    onDestroy(() => {
        busy?.abort()
        if (changed()) remember()
    })
    function choose(n: number, show = false) {
        selected = n
        keep = undefined
        style = undefined
        resultView = show
        tab = 'edit'
        note = info = error = ''
        if (center) center.scrollTop = 0
    }
    function add(n: number) {
        const entry = initialStudy(
            lines,
            look,
            cards,
            options,
            limit,
            undefined,
            n,
            (original?.paragraph ?? lines.length) === n ? original : undefined
        ).beats[0]
        if (entry && entry.paragraph === n && beats.length < 6 && !beats.some((b) => b.paragraph === n)) {
            beats = [...beats, entry].sort((a, b) => a.paragraph - b.paragraph)
            if (waiting === n) waiting = undefined
            choose(n)
        }
    }
    function remove(n: number) {
        if (beats.length < 2) return
        beats = beats.filter((b) => b.paragraph !== n)
        if (waiting) {
            add(waiting)
            return
        }
        if (selected === n) choose(beats[0].paragraph)
        tab = 'text'
    }
    function restore() {
        if (!undo || disabled) return
        const saved = undo
        undo = undefined
        beats = saved.beats
        choose(saved.selected)
    }
    type Scope = 'single' | 'all' | 'picked'
    const staged = $derived(keep ?? !!result)
    const plan = (scope: Scope) =>
        planArtScenes(chat, at, options, look, cards, model, {
            count: scope === 'all' ? 0 : 1,
            ...(scope === 'all' ? { range: { min: rangeMin, max: Math.max(rangeMin, rangeMax) } } : {}),
            paragraph: scope === 'single' ? selected : undefined,
            note,
            includePeople,
            provider,
            picked: scope === 'picked' ? beats : undefined,
            keep: scope !== 'all' && staged,
            previous: scope === 'single' ? beats[i - 1] : undefined,
            current:
                scope === 'single' && (staged || result || beat?.scene !== lines[selected - 1]?.text || note.trim())
                    ? beat
                    : undefined
        })
    async function act(kind: 'ai' | 'draw' | 'save', run: (signal: AbortSignal) => Promise<void>) {
        if (disabled || !isShown(char, chat)) return false
        const ctrl = (busy = new AbortController())
        task = kind
        const release = beginTool('illustration', ctrl.signal)
        const abort = () => ctrl.abort()
        window.addEventListener('risu-session-deactivated', abort)
        info = error = ''
        try {
            await run(ctrl.signal)
            ctrl.signal.throwIfAborted()
            if (kind === 'draw') {
                // The illustration request already flushed the plan with the gallery item.
                recorded = fingerprint
                return true
            }
            if (!remember()) throw Error(t('원문이 바뀌어 저장을 멈췄어요.', 'The source changed. Saving stopped.'))
            task = 'save'
            await saveArtChanges(char, chat)
            if (!info) info = t('연출을 저장했어요.', 'Plan saved.')
            return true
        } catch (e) {
            if (ctrl.signal.aborted || e?.name === 'AbortError')
                info = t('중지했어요. 연출은 그대로예요.', 'Stopped. Your plan is still here.')
            else if (!unsavedArt.has(chat))
                error =
                    e instanceof Error && e.message
                        ? e.message.slice(0, 240)
                        : t('완료하지 못했어요. 설정과 연결을 확인해 주세요.', 'Check your settings and connection.')
            return false
        } finally {
            release()
            window.removeEventListener('risu-session-deactivated', abort)
            busy = undefined
            task = undefined
        }
    }
    async function analyze(scope: Scope) {
        const guide = plan(scope)
        if (!guide) return false
        return await act('ai', async (signal) => {
            if (!artModelInfo(char, chat).id)
                throw Error(t('삽화 분석 모델을 먼저 선택해 주세요.', 'Select an art planning model.'))
            const raw = await askIllustrator(
                char,
                chat,
                [
                    { role: 'system', content: guide.system },
                    { role: 'user', content: JSON.stringify(guide.wireInput) }
                ],
                signal,
                360 * guide.max + 240
            )
            signal.throwIfAborted()
            if (!valid || !isShown(char, chat) || chat.isStreaming || screenRest.resting)
                throw new DOMException('Cancelled', 'AbortError')
            let proposed: ArtBeat[]
            try {
                proposed = guide.parse(raw)
            } catch {
                throw Error(
                    t(
                        '쓸 수 있는 연출이 없어 기존 내용을 유지했어요. 다시 시도하거나 직접 수정해 주세요.',
                        'No usable plan. Retry or edit your current plan.'
                    )
                )
            }
            undo = { beats: $state.snapshot(beats), selected }
            if (scope === 'all') {
                beats = proposed.map((row) => {
                    const prior = beats.find((b) => b.paragraph === row.paragraph)
                    return { ...row, result: prior?.result, place: prior?.place ?? row.place }
                })
                waiting = undefined
            } else if (scope === 'picked') {
                beats = beats.map((beat) => proposed.find((row) => row.paragraph === beat.paragraph) ?? beat)
            } else beats[i] = { ...proposed[0], place: beat.place, result: beat.result }
            choose(proposed[0].paragraph)
            info =
                guide.requested > proposed.length
                    ? t('유효한 연출만 반영했어요.', 'Applied valid entries only.') +
                      ' ' +
                      proposed.length +
                      ' / ' +
                      guide.requested
                    : t('연출을 준비했어요. 그림은 한 장씩 확인하며 생성해요.', 'Plan ready. Draw one image at a time.')
            await tick()
        })
    }
    async function draw() {
        if (blocker) return
        await act('draw', async (signal) => {
            if (!remember()) throw Error(t('연출을 먼저 저장해 주세요.', 'Save the plan first.'))
            const completed = await requestIllustration(char, chat, at, 'manual', undefined, {
                source,
                provider,
                model,
                beat: selected,
                scene: beat.scene.trim(),
                look: direction,
                seed: beat.seed,
                paragraph: beat.place === 'footer' ? undefined : selected,
                attach: beat.place !== 'gallery',
                previous: result?.ref,
                reference,
                style: selectedStyle ? { ...style } : undefined,
                included: new Set(included.map(refId)),
                referenceStamp: referenceStamp(activeRefs),
                signal
            })
            signal.throwIfAborted()
            if (!completed)
                throw Error(
                    t(
                        '이미지 생성을 시작하지 못했어요. 설정을 확인해 주세요.',
                        'Could not start. Check illustration settings.'
                    )
                )
            beats[i].result = artId(completed.ref)
            if (completed.seed != null) beats[i].seed = String(completed.seed)
            undo = undefined
            choose(selected, true)
            info = completed.attached
                ? t('채팅에 붙이고 보관함에 저장했어요.', 'Attached and saved to the gallery.')
                : t('보관함에 저장했어요.', 'Saved to the gallery.')
            await tick()
        })
    }
    async function drawAll(autoPlanFirst = false) {
        if (disabled) return
        if (autoPlanFirst) {
            const ok = await analyze('all')
            if (!ok) return
        }
        const targets = beats.filter((row) => !row.result && row.scene.trim())
        if (!targets.length) {
            info = t('모든 장면에 이미 그림이 있어요.', 'All planned scenes already have images.')
            return
        }
        await act('draw', async (signal) => {
            if (!remember()) throw Error(t('연출을 먼저 저장해 주세요.', 'Save the plan first.'))
            await requestIllustration(char, chat, at, 'manual', undefined, undefined, {
                source,
                provider,
                model,
                look,
                beats: targets,
                reference,
                style: selectedStyle ? { ...style } : undefined,
                excluded: new Set(excluded),
                signal
            })
            signal.throwIfAborted()
            const refreshed = getStudy(chat, at)
            if (refreshed?.beats.length) beats = refreshed.beats
            undo = undefined
            choose(beats.find((row) => row.paragraph === selected)?.paragraph ?? beats[0].paragraph, true)
            info = t('장면을 모두 생성해 문단에 배치했어요.', 'Generated and placed all planned scenes.') + ' · ' + targets.length + t('장', '')
            await tick()
        })
    }
</script>

<div class="art-desk">
    <div class="desk-head">
        <button class="ghost" disabled={!!busy} onclick={() => onback()}
            ><ArrowLeftIcon size={16} />{t('보관함', 'Gallery')}</button
        >
        <h3>{t('삽화 연출', 'Art direction')}<span class="num">#{at + 1}</span></h3>
        <button class="save" disabled={disabled || !beat} onclick={() => act('save', async () => {})}
            ><SaveIcon size={14} />{t('연출 저장', 'Save plan')}</button
        >
    </div>
    {#if lowNaiScale}
        <div class="desk-warn line spread" role="alert">
            <span class="line"
                ><AlertTriangleIcon size={15} />{t(
                    `NovelAI CFG 강도(Scale)가 ${lowNaiScale.value}로 너무 낮아 그림이 뭉개질 수 있습니다. (권장 4.5~6.5)`,
                    `NovelAI CFG Scale is ${lowNaiScale.value} (below 1.5; recommended 4.5–6.5).`
                )}</span
            >
            <button type="button" class="pick" onclick={fixNaiScale}>{t('5.5로 수정', 'Fix to 5.5')}</button>
        </div>
    {/if}
    <ArtRecovery
        {chat}
        {char}
        {ko}
        done={(item, where) => {
            const mark = beats.find((b) => b.paragraph === where)
            if (mark && item.source?.id === source.id && item.source.hash === source.hash) {
                mark.result = artId(item.ref)
                if (item.seed != null) mark.seed = String(item.seed)
                recorded = fingerprint
                choose(where, true)
            }
            error = ''
            info = t('재생성 없이 저장했어요.', 'Saved without regenerating.')
        }}
    />
    {#if beat && valid}
        <div class="choice desk-tabs">
            <button aria-pressed={tab === 'text'} onclick={() => (tab = 'text')}
                >{t('본문', 'Text')} · {beats.length}</button
            >
            <button aria-pressed={tab === 'edit'} onclick={() => (tab = 'edit')}>{t('연출', 'Direct')} · {i + 1}</button
            >
            <button aria-pressed={tab === 'cast'} onclick={() => (tab = 'cast')}
                >{t('인물', 'Cast')} · {beat.people.length}</button
            >
        </div>
        <div class="workspace">
            <section class="sources vflow scroll" class:reveal={tab === 'text'}>
                {#if waiting}<p class="callout">
                        {waiting}{t(
                            '문단을 추가하려면 아래에서 한 문단을 빼 주세요.',
                            ' · Remove one moment to add this paragraph.'
                        )}
                    </p>{/if}
                <ArtSelection {lines} {beats} {ko} {selected} {disabled} {choose} {remove} {add} />
                {#if beats.length > 1}
                    <button class="pick batch" {disabled} onclick={() => analyze('picked')}
                        ><WandSparklesIcon size={15} />{t('고른 문단만 연출 · 1회', 'Direct selected once')}</button
                    >
                {/if}
                <section class="scope compact-flow">
                    <h4 class="line">
                        <ListOrderedIcon size={15} />{t('답변 전체에서 고르기', 'Plan the full reply')}
                        <span class="num">{sceneCountLabel({ min: rangeMin, max: Math.max(rangeMin, rangeMax) })}{t('장', '')}</span>
                    </h4>
                    <div class="pair">
                        <label>{t('최소', 'Min')}
                            <select
                                {disabled}
                                aria-label={t('최소 삽화 수', 'Min images')}
                                value={rangeMin}
                                onchange={(e) => {
                                    rangeMin = Number(e.currentTarget.value)
                                    if (rangeMax < rangeMin) rangeMax = rangeMin
                                }}
                            >
                                {#each deskCounts as n}<option value={n}>{n}{t('장', '')}</option>{/each}
                            </select>
                        </label>
                        <label>{t('최대', 'Max')}
                            <select
                                {disabled}
                                aria-label={t('최대 삽화 수', 'Max images')}
                                value={rangeMax}
                                onchange={(e) => {
                                    rangeMax = Number(e.currentTarget.value)
                                    if (rangeMin > rangeMax) rangeMin = rangeMax
                                }}
                            >
                                {#each deskCounts as n}<option value={n}>{n}{t('장', '')}</option>{/each}
                            </select>
                        </label>
                    </div>
                    <button class="pick" {disabled} onclick={() => analyze('all')}
                        ><SparklesIcon size={15} />{t('AI로 장면 고르기 · 1회', 'AI · Pick scenes once')}</button
                    >
                    <button class="solid" disabled={disabled || !Object.hasOwn(providers, provider) || DBState.db.hideAllImages || !!chat.postArt?.pending} onclick={() => drawAll(true)}
                        ><ImagePlusIcon size={15} />{t('1회 분석 + 바로 전체 생성', 'Plan once & draw all')}</button
                    >
                    <small class="sub"
                        >{lines.length}{t('문단을 1회 분석해 위치·구도·인물을 정합니다.', ' paragraphs · single-call planning.')}</small
                    >
                </section>
                <ArtModelPicker {ko} {char} {chat} {disabled} />
                <ArtAnalysis
                    {ko}
                    {plan}
                    multiple={beats.length > 1}
                    people={cards.length > 0}
                    bind:includePeople
                    {disabled}
                />
            </section>
            <section class="middle scroll" bind:this={center} class:reveal={tab === 'edit'}>
                <div class="scene-head line spread">
                    <h4 class="line">
                        <BookOpenIcon size={15} />{selected}{t('문단', '¶')}
                        <span class="num">{i + 1} / {beats.length}</span>
                    </h4>
                    {#if result}
                        <div class="choice">
                            <button aria-pressed={!resultView} onclick={() => (resultView = false)}
                                >{t('연출', 'Plan')}</button
                            >
                            <button aria-pressed={resultView} onclick={() => (resultView = true)}
                                >{t('그림', 'Image')}</button
                            >
                        </div>
                    {:else if beats.length > 1}
                        <button class="ghost" {disabled} onclick={() => choose(beats[(i + 1) % beats.length].paragraph)}
                            >{t('다음 문단', 'Next')}<ArrowRightIcon size={14} /></button
                        >
                    {/if}
                </div>
                {#if resultView && result}
                    <div class="vflow">
                        {#key result.ref}<ArtComparison item={result} {previous} {ko} />{/key}
                        <div class="line spread">
                            <span class="num"
                                >{result.width} × {result.height}{#if result.seed != null}
                                    · {t('시드', 'Seed')} {result.seed}{/if}</span
                            >
                            <button class="link" {disabled} onclick={() => onback(result.ref)}
                                >{t('그림 상세 보기', 'View details')}<ArrowRightIcon size={15} /></button
                            >
                        </div>
                        {#if previous}
                            <p class="sub">
                                {t('이전 그림도 보관함에 남아 있어요.', 'The previous image is still in the gallery.')}
                            </p>
                        {/if}
                        {#if support.reference}
                            <button
                                {disabled}
                                onclick={() => {
                                    nextReference.set(chat, { item: result, strength: 0.6 })
                                    resultView = false
                                    tab = 'cast'
                                }}
                                >{t('이 그림을 참조해 다시 그리기 준비', 'Use this image as a starting point')}</button
                            >
                        {/if}
                        {#if next}
                            <button class="pick" {disabled} onclick={() => choose(next.paragraph)}
                                >{t('다음 장면으로', 'Next moment')} · {next.paragraph}{t('문단', '¶')}<ArrowRightIcon
                                    size={15}
                                /></button
                            >
                        {/if}
                    </div>
                {:else}
                    <div class="editor compact-flow">
                        <blockquote class="scroll">{lines[selected - 1]?.text}</blockquote>
                        <label class="brief">
                            <span>{t('연출 메모', 'Direction')}<small>{t('선택', 'Optional')}</small></span>
                            <input
                                {disabled}
                                aria-label={t('연출 메모', 'Direction')}
                                type="text"
                                maxlength="800"
                                bind:value={note}
                                placeholder={t(
                                    '예) 종이를 뒤집는 손을 더 가까이',
                                    'e.g. Move closer to the hand holding the letter'
                                )}
                            />
                        </label>
                        <div class="local-ai">
                            <button class="pick" {disabled} onclick={() => analyze('single')}>
                                <WandSparklesIcon size={15} />{result
                                    ? t('AI로 연출 수정 · 1회', 'AI · Revise once')
                                    : t('AI로 이 문단 연출 · 1회', 'AI · Direct this paragraph once')}
                            </button>
                        </div>
                        <label class="toggle lock"
                            ><input
                                type="checkbox"
                                {disabled}
                                checked={staged}
                                onchange={(e) => (keep = e.currentTarget.checked)}
                            />{t('AI 수정 시 인물·의상·구도 고정', 'Keep cast, outfits and framing on AI edits')}</label
                        >
                        <label class="scene"
                            >{t('장면 묘사', 'Scene description')}
                            <textarea
                                {disabled}
                                aria-label={t('장면 묘사', 'Scene description')}
                                rows="4"
                                maxlength="4000"
                                bind:value={beats[i].scene}
                            ></textarea>
                        </label>
                        <ArtFinishing bind:look bind:beat={beats[i]} {ko} {support} {disabled} />
                        <ArtPrompt {ko} request={payload} />
                    </div>
                {/if}
            </section>
            <section class="cast vflow scroll" class:reveal={tab === 'cast'}>
                {#key selected}
                    <ArtPeople
                        previous={beats[i - 1]}
                        bind:beat={beats[i]}
                        {cards}
                        {ko}
                        {precise}
                        {disabled}
                        {limit}
                        seedSupported={support.seed}
                        {coordsMode}
                        onToggleCoords={toggleCoordsMode}
                    />
                {/key}
                <ArtProofRefs
                    {ko}
                    {refs}
                    {cover}
                    bind:style
                    v5={isNaiV5(model)}
                    bind:excluded
                    original={reference}
                    {disabled}
                    clear={() => nextReference.delete(chat)}
                    strength={(value) => nextReference.set(chat, { ...reference, strength: value })}
                />
            </section>
        </div>
    {/if}
    {#if !unsavedArt.has(chat) && (info || error || blocker || undo || busy)}
        {@const activeJob = artJobs.get(chat)}
        <div class="feedback line spread">
            <span class="flexible" role="status" class:bad={!!error || !!blocker}>
                {busy
                    ? task === 'ai'
                        ? t('분석 모델이 연출을 짜고 있어요.', 'Planning…')
                        : task === 'save'
                          ? t('저장 중…', 'Saving…')
                          : activeJob && activeJob.total > 1
                            ? t('삽화 그리는 중…', 'Drawing illustrations…') + ' ' + activeJob.current + ' / ' + activeJob.total
                            : t('한 장 그리는 중…', 'Drawing one image…')
                    : error || blocker || info}
            </span>
            {#if undo && !busy}
                <button class="link" {disabled} onclick={restore}
                    ><Undo2Icon size={14} />{t('연출 되돌리기', 'Undo AI edit')}</button
                >
            {/if}
        </div>
    {/if}
    {#if beat && valid}
        <div class="bottom">
            <span class="engine"
                >{providers[provider] || '—'}{isNaiV5(model) ? ' V5' : ''}
                {#if reference || activeRefs.length}<button class="link" onclick={() => (tab = 'cast')}
                        >{t('참조', 'Refs')} {reference ? 1 : activeRefs.length}</button
                    >{/if}
            </span>
            <select aria-label={t('그림 표시 위치', 'Placement')} {disabled} bind:value={beats[i].place}>
                <option value="paragraph">{t('이 문단 아래', 'Below paragraph')}</option>
                <option value="footer">{t('답변 맨 아래', 'End of reply')}</option>
                <option value="gallery">{t('보관함에만', 'Gallery only')}</option>
            </select>
            {#if busy}
                <button
                    class="danger"
                    disabled={task === 'save' || artJobs.get(chat)?.stage === 'save'}
                    onclick={() => busy.abort()}><SquareIcon size={15} />{t('중지', 'Stop')}</button
                >
            {:else if resultView && result}
                <button class="solid" {disabled} onclick={() => (resultView = false)}
                    ><SlidersHorizontalIcon size={15} />{t('다시 편집', 'Edit again')}</button
                >
            {:else}
                {#if undrawn.length > 1}
                    <button class="pick" disabled={disabled || !!chat.postArt?.pending || DBState.db.hideAllImages || !Object.hasOwn(providers, provider)} onclick={() => drawAll(false)}
                        ><SparklesIcon size={15} />{t('남은 장면 모두 그리기', 'Draw all')} · {undrawn.length}{t('장', '')}</button
                    >
                {/if}
                <button class="solid" disabled={disabled || !!blocker} onclick={draw}
                    ><ImagePlusIcon size={16} />{result
                        ? t('다시 그리기', 'Redraw')
                        : t('한 장 그리기', 'Draw one')}</button
                >
            {/if}
        </div>
    {/if}
</div>

<style>
    .art-desk {
        display: flex;
        flex-direction: column;
        min-height: 0;
        flex: 1;
        min-width: 0;
        isolation: isolate;
    }
    .desk-head,
    .bottom {
        display: flex;
        align-items: center;
        flex: none;
        gap: 12px;
        padding: 9px 18px;
    }
    .desk-head {
        border-bottom: 1px solid var(--edge);
    }
    .desk-warn {
        padding: 8px 16px;
        border-bottom: 1px solid color-mix(in srgb, #e5484d 45%, var(--edge));
        background: color-mix(in srgb, #e5484d 10%, var(--surface));
        font-size: 12.5px;
        color: var(--ink);
        gap: 10px;
    }
    .desk-warn :global(svg) {
        color: #e5484d;
        flex: none;
    }
    .desk-head h3 {
        display: flex;
        align-items: baseline;
        gap: 8px;
        flex: 1;
    }
    .workspace {
        display: grid;
        flex: 1;
        min-height: 0;
        min-width: 0;
        grid-template-columns: minmax(192px, 24%) minmax(0, 1fr) minmax(236px, 28%);
        grid-template-rows: minmax(0, 1fr);
    }
    .workspace > section {
        padding: 17px 18px;
    }
    .workspace .sources {
        background: var(--base);
        border-right: 1px solid var(--edge);
    }
    .workspace .cast {
        border-left: 1px solid var(--edge);
        background: var(--art-paper);
    }
    .workspace .middle {
        padding: 14px 22px 20px;
    }
    .workspace .batch {
        font-size: 12px;
        margin-top: -6px;
    }
    .editor .lock {
        font-size: 12px;
    }
    .scope {
        padding-top: 16px;
        border-top: 1px solid var(--edge);
        gap: 8px;
    }
    .scope label,
    .scope select {
        font-size: 13px;
    }
    .scope select {
        padding-block: 6px;
    }
    .scope h4 {
        font-size: 13px;
    }
    .scope button {
        font-size: 12px;
    }
    .scene-head {
        min-height: 35px;
        margin-bottom: 10px;
    }
    .scene-head button {
        min-height: 28px;
        padding: 4px 10px;
    }
    .editor blockquote {
        border-left: 3px solid var(--accent);
        background: var(--tint);
        color: var(--ink);
        border-radius: 0 9px 9px 0;
        padding: 11px 14px;
        margin: 0 0 6px;
        max-height: 125px;
        font-size: 14px;
        line-height: 1.7;
        user-select: text;
    }
    .brief span {
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .brief small {
        font-size: 11px;
        opacity: 0.75;
    }
    .local-ai button {
        width: 100%;
    }
    .scene {
        margin-top: 5px;
    }
    .scene textarea {
        font-size: 14px;
        line-height: 1.65;
    }
    .bottom {
        justify-content: flex-end;
        border-top: 1px solid var(--edge);
        background: var(--art-paper);
    }
    .bottom select {
        width: auto;
        font-size: 13px;
    }
    .bottom > button {
        min-width: 132px;
        min-height: 39px;
    }
    .engine {
        display: flex;
        align-items: center;
        font-size: 13px;
        color: var(--soft);
        margin-right: auto;
        gap: 6px;
    }
    .engine button {
        font-size: 12px;
        min-height: 27px;
    }
    .feedback {
        font-size: 12px;
        padding: 7px 18px;
        min-height: 33px;
        background: var(--tint);
        color: var(--accent-ink);
        border-top: 1px solid var(--edge);
    }
    .feedback button {
        padding: 3px 4px;
        min-height: 26px;
        font-size: 12px;
    }
    .art-desk .desk-tabs {
        display: none;
    }
    @media (max-width: 1040px) {
        .workspace > section,
        .workspace .middle {
            padding: 14px;
        }
    }
    @media (max-width: 850px) {
        .workspace {
            grid-template-columns: minmax(0, 1fr);
        }
        .workspace .sources,
        .workspace .cast {
            border: 0;
        }
        .workspace > section:not(.reveal) {
            display: none;
        }
        .art-desk .desk-tabs {
            display: flex;
            margin: 8px 14px 0;
        }
        .desk-head {
            gap: 7px;
            padding: 5px 12px;
        }
        .desk-head h3 {
            font-size: 14px;
            justify-content: center;
        }
        .desk-head button {
            font-size: 12px;
            padding: 4px 8px;
            min-height: 32px;
        }
        .workspace .middle {
            padding-top: 8px;
        }
        .bottom {
            padding: 8px 12px;
            gap: 7px;
        }
        .engine {
            gap: 2px;
            font-size: 11px;
            flex-wrap: wrap;
        }
        .engine button {
            padding: 1px;
            min-height: 19px;
        }
        .bottom select {
            padding-inline: 6px;
            max-width: 44%;
            font-size: 12px;
        }
        .bottom > button {
            min-width: 105px;
            font-size: 12px;
            padding: 6px 9px;
        }
        .feedback {
            padding: 5px 14px;
        }
        .scene-head {
            margin-bottom: 5px;
        }
    }
    @media (max-width: 380px) {
        .bottom .engine {
            display: none;
        }
        .bottom {
            justify-content: space-between;
        }
        .desk-head h3 .num {
            display: none;
        }
        .editor blockquote {
            max-height: 83px;
        }
    }
</style>
