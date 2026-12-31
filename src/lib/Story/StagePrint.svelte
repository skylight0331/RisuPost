<script lang="ts">
    import { onDestroy } from 'svelte'
    import { BrushIcon, SparklesIcon, PinIcon } from '@lucide/svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { DBState } from 'src/ts/stores.svelte'
    import { stagePlates, platesFor, plateKey } from 'src/ts/story/stageAlbum'
    import { imagePlan, imageWords } from 'src/ts/story/stagePainting'
    import { type ModelInput, jobError, type submodel } from 'src/ts/story/assist'
    import type { Beat, StageOverride } from 'src/ts/story/novel'
    import { sameSource } from 'src/ts/story/passages'
    import { providers, artSupport, artRequest } from 'src/ts/postTools/illustrations'
    import { illustrationAction, nextReference } from 'src/ts/postTools/artActivity'
    import { artOptions, effectiveCards, scopedCards, settingLook } from 'src/ts/postTools/artOptions'
    import { isNaiV5, cardReferences } from 'src/ts/postTools/artReference'
    import { maxCast, legacyCastLimit } from 'src/ts/postTools/artCast'
    import { frameLook } from 'src/ts/postTools/storyboard'
    import StageImage from './StageImage.svelte'
    import SendPreview from './SendPreview.svelte'

    let {
        ko,
        beats,
        at,
        cue,
        who,
        model,
        char,
        chat,
        background,
        plates,
        ask,
        choose,
        resize,
        active,
        locked
    }: {
        ko: boolean
        beats: Beat[]
        at: number
        cue: StageOverride
        who: string
        model: ReturnType<typeof submodel>
        char: character
        chat: Chat
        background: string
        plates: ReturnType<typeof stagePlates>
        locked: boolean
        ask: (request: ModelInput, signal: AbortSignal) => Promise<unknown>
        resize: (value: StageOverride['shotFit']) => void
        choose: (pin: string, mode: 'scene' | 'cast' | 'auto') => void
        active: string
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const target = $derived(beats[at])
    const engine = $derived(DBState.db.sdProvider)
    const title = $derived(Object.hasOwn(providers, engine) ? providers[engine] : '')
    const imageModel = $derived(engine === 'novelai' ? DBState.db.NAIImgModel : undefined)
    const drawing = $derived(illustrationAction(chat, target.line.at, target.line.id, engine, ko))
    const shots = $derived(platesFor(target, plates.indexed) ?? [])
    let note = $state('')
    let prompt = $state('')
    let prior = $state('')
    let job = $state.raw<AbortController>()
    let alert = $state('')
    let starting = $state(false)
    const support = $derived(artSupport(engine))
    const plan = $derived(imagePlan(beats, at, who, cue, background, note, chat.postArt?.look?.format === 'tags'))
    const busy = $derived(locked || !!job || starting || drawing.busy)
    const selected = $derived(shots.find((shot) => plateKey(shot.image) === active))
    const view = $derived.by(() => {
        const look = settingLook(chat.postArt?.look)
        const cards = scopedCards(DBState.db, char, chat)
        look.characters = effectiveCards(
            cards,
            artOptions(chat.postArt?.options).match ? plan.context : undefined,
            isNaiV5(imageModel) ? maxCast : legacyCastLimit
        )
        const match = frameLook(look, {})
        const text = artRequest(prompt, match, engine, imageModel)
        const picked = support.reference && nextReference.get(chat)
        const included = new Set(match.characters.filter((c) => c.enabled).map((c) => c.id))
        const refs = picked
            ? 1
            : engine === 'novelai'
              ? cardReferences(DBState.db, char, chat, cards, included, imageModel).length
              : 0
        return { text, refs }
    })
    const fresh = () => sameSource(target.line, chat.message[target.line.at]) && !DBState.db.hideAllImages
    let alive = true
    async function describe() {
        if (busy || !fresh() || !model.canDirect) return
        const controller = new AbortController()
        job = controller
        alert = ''
        try {
            const answer = await ask(plan.request, controller.signal)
            if (controller.signal.aborted || !fresh()) return
            const next = imageWords(answer)
            prior = prompt
            prompt = next
        } catch (e) {
            if (!controller.signal.aborted) alert = jobError(e, ko)
        } finally {
            if (job === controller) job = undefined
        }
    }
    async function draw() {
        if (busy || !fresh() || chat.postArt?.pending || !title || !prompt.trim()) return
        const token = target.token,
            source = target.line,
            old = shots.find((shot) => shot.exact)?.image?.art?.ref
        const room = chat,
            person = char,
            provider = engine,
            name = imageModel
        const print = { id: source.id, version: source.version, prompt, context: plan.context, target: plan.target }
        starting = true
        alert = ''
        try {
            const { requestIllustration } = await import('src/ts/postTools/illustrationRun')
            if (
                !alive ||
                !fresh() ||
                target.token !== token ||
                room !== chat ||
                person !== char ||
                engine !== provider ||
                imageModel !== name
            )
                return
            await requestIllustration(person, room, source.at, 'manual', print)
            if (!alive || target.token !== token || !fresh()) return
            const current = shots.find((shot) => shot.exact)?.image.art?.ref
            if (current && current !== old) choose(current, 'scene')
            else
                alert = t(
                    '새 그림이 저장되지 않았어요. 삽화 제공자와 설정을 확인해 주세요.',
                    'No new image was saved. Check your image provider and settings.'
                )
        } catch (e) {
            alert = e instanceof Error && e.message ? e.message : jobError(e, ko)
        } finally {
            starting = false
        }
    }
    onDestroy(() => {
        alive = false
        job?.abort()
    })
</script>

<div class="stage-panel shot-print">
    <p class="st-quote">{plan.moment}</p>
    {#if shots.length}
        <section class="vn-group">
            <h3><PinIcon size={16} />{t('이 문장의 그림', 'Art for this line')}</h3>
            <div class="rail">
                {#each shots as shot, i}
                    {@const ref = plateKey(shot.image)}
                    <button
                        disabled={busy}
                        aria-pressed={ref === active}
                        aria-label={t('그림 선택 ', 'Select image ') + (i + 1)}
                        onclick={() => choose(ref, 'scene')}
                    >
                        <StageImage {ko} image={shot.image} name="" fit compact />
                    </button>
                {/each}
            </div>
            <div class="vn-choice">
                <button disabled={busy} onclick={() => choose('', 'cast')}
                    >{t('그림 대신 인물 표시', 'Show actors')}</button
                >
                <button disabled={busy} onclick={() => choose('', 'auto')}>{t('자동 선택', 'Auto select')}</button>
                {#if selected?.exact && selected.image.art?.scene}
                    <button
                        disabled={busy}
                        onclick={() => {
                            prior = prompt
                            prompt = selected.image.art.scene
                        }}>{t('묘사 재사용', 'Reuse prompt')}</button
                    >
                {/if}
            </div>
            {#if selected}
                <label class="vn-field"
                    >{t('이 문장의 화면 맞춤', 'This line’s image size')}
                    <select
                        value={cue.shotFit ?? ''}
                        onchange={(e) => resize((e.currentTarget.value || undefined) as StageOverride['shotFit'])}
                    >
                        <option value="">{t('화면 비율에 맞게', 'Adaptive')}</option>
                        <option value="fit">{t('그림 전체 보기', 'Fit entire image')}</option>
                        <option value="cover">{t('화면 가득 채우기', 'Fill the frame')}</option>
                    </select>
                </label>
            {/if}
        </section>
    {/if}
    {#if drawing.job}
        <div class="st-row">
            <p role="status">{t('그림을 준비하고 있어요.', 'Preparing artwork.')}</p>
            <button disabled={drawing.job.stage === 'save'} onclick={() => drawing.job.ctrl.abort()}
                >{t('삽화 생성 중지', 'Stop illustration')}</button
            >
        </div>
    {:else if chat.postArt?.pending}
        <p class="st-warning">
            {t(
                '보관함의 이전 작업을 이어 그리거나 정리해 주세요.',
                'Resume or clear the pending drawing in the gallery first.'
            )}
        </p>
    {:else if !title}
        <p class="st-muted">
            {t(
                '설정의 삽화 메뉴에서 이미지 제공자를 먼저 선택해 주세요.',
                'Select an image provider in illustration settings.'
            )}
        </p>
    {:else}
        {#if model.canDirect}
            <section class="vn-group">
                <label
                    >{t('그림 연출 메모 · 선택', 'Art direction · optional')}
                    <textarea
                        rows="2"
                        maxlength="360"
                        disabled={busy}
                        bind:value={note}
                        placeholder={t('예) 손에 쥔 시계를 가까이 보여 줘.', 'Focus on the watch in her hand.')}
                    ></textarea>
                </label>
                {#if job}
                    <button onclick={() => job.abort()}>{t('묘사 요청 중지', 'Cancel prompt request')}</button>
                {:else}
                    <button disabled={busy} onclick={describe}
                        ><SparklesIcon size={16} />{t(
                            'AI로 이 문장 묘사하기 · 1회',
                            'Describe this line · 1 call'
                        )}</button
                    >
                {/if}
                <SendPreview {ko} {model} requests={[plan.request]} />
            </section>
        {/if}
        <section class="vn-group">
            <label
                >{t('그림 묘사', 'Image prompt')}
                <textarea
                    rows="4"
                    maxlength="2300"
                    disabled={busy}
                    bind:value={prompt}
                    placeholder={t(
                        '영문 묘사나 태그를 직접 적어도 돼요.',
                        'Enter your own English description or tags.'
                    )}
                ></textarea>
            </label>
            {#if prior}<button
                    disabled={busy}
                    onclick={() => {
                        prompt = prior
                        prior = ''
                    }}>{t('이전 묘사 복원', 'Restore previous prompt')}</button
                >{/if}
            <small class="st-muted">{title} {imageModel ?? ''} · {t('참조 그림', 'References')} {view.refs}</small>
            {#if prompt.trim()}
                <details>
                    <summary>{t('그림체와 캐릭터 태그 확인', 'Review style and cast prompts')}</summary>
                    <pre>{JSON.stringify(view.text, null, 2)}</pre>
                </details>
            {/if}
            <button class="st-primary" disabled={busy || !prompt.trim() || !view.text.prompt.trim()} onclick={draw}>
                <BrushIcon size={16} />{t('이 문장에 한 장 그리기', 'Draw one image for this line')}
            </button>
            <small class="st-muted"
                >{t(
                    '삽화 설정의 그림체와 참조를 사용해 한 장만 요청해요. 비용이 들 수 있어요. 비주얼노벨과 삽화 보관함에서 볼 수 있어요.',
                    'Uses your style and reference settings for one paid image request. Shown here and saved to the gallery.'
                )}</small
            >
        </section>
    {/if}
    {#if alert}<p role="alert" class="st-warning">{alert}</p>{/if}
</div>

<style>
    .rail {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
        gap: 8px;
        overflow-y: auto;
        max-height: 216px;
    }
    .rail button {
        aspect-ratio: 0.88;
        min-width: 0;
        overflow: hidden;
        padding: 2px;
    }
    .rail button[aria-pressed='true'] {
        box-shadow: inset 0 0 0 2px var(--st-main, currentColor);
    }
    label {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 6px;
    }
    :global(.novel) .shot-print .vn-choice button {
        white-space: normal;
        word-break: keep-all;
        overflow-wrap: anywhere;
        line-height: 1.42;
    }
    section label textarea {
        resize: vertical;
        min-width: 0;
        max-width: none;
        width: 100%;
        line-height: 1.55;
    }
    summary {
        cursor: pointer;
        font-size: 0.9em;
    }
    pre {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        max-height: 12em;
        overflow: auto;
        font-size: 0.83em;
    }
</style>
