<script lang="ts">
    import {
        AlertTriangleIcon,
        BookOpenIcon,
        CrosshairIcon,
        EyeOffIcon,
        FolderOpenIcon,
        ImagePlusIcon,
        Loader2Icon,
        MinusIcon,
        PlusIcon,
        RotateCcwIcon,
        Settings2Icon,
        SlidersHorizontalIcon,
        SparklesIcon,
        SquareIcon,
        XIcon
    } from '@lucide/svelte'
    import { onDestroy } from 'svelte'
    import { notifyInfo } from 'src/ts/alert'
    import { DBState, selectedCharID, settingsOpen } from 'src/ts/stores.svelte'
    import { getShownChat } from 'src/ts/storage/database.svelte'
    import { trackChatForSave } from 'src/ts/storage/saveLoop.svelte'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { story } from 'src/ts/story/navigation'
    import { openPostPanel, postPanel } from 'src/ts/postTools/panel'
    import { artJobs } from 'src/ts/postTools/artActivity'
    import {
        artOptions,
        isAuto,
        sceneCountLabel,
        sceneCountRange,
        setAuto,
        type ArtOptions
    } from 'src/ts/postTools/artOptions'
    import { artSupport, gallery, normalizeLook, providers, type IllustrationLook } from 'src/ts/postTools/illustrations'
    import { supportsPortraits } from 'src/ts/postTools/artCast'
    import { inspectNaiSampling, isNaiV5, recommendedNaiSampling } from 'src/ts/postTools/artReference'
    import { panelLabel, panelRange } from 'src/ts/postTools/panelOptions'
    import { hiddenTurns } from 'src/ts/postTools/hiddenTurns'
    import { requestIllustration } from 'src/ts/postTools/illustrationRun'
    import { clampFloatPos, floatPosFromBox, type FloatPos } from 'src/lib/NewUI/yumiFloatingDrag'
    import {
        artFloating,
        resetArtFloatingPos,
        setArtChatButtonEnabled,
        setArtFloatingEnabled,
        setArtFloatingPos
    } from 'src/ts/postTools/artFloating.svelte'

    const BTN_SIZE = 44
    const DRAG_THRESHOLD = 5

    const ko = $derived(DBState.db.language === 'ko')
    const t = (a: string, b: string) => (ko ? a : b)

    const char = $derived($selectedCharID >= 0 ? DBState.db.characters[$selectedCharID] : undefined)
    const chat = $derived(char ? getShownChat() : undefined)
    const ready = $derived(
        !!char &&
            !!chat &&
            !chat._placeholder &&
            !$settingsOpen &&
            !$story &&
            !$postPanel &&
            !DBState.db.hideAllImages &&
            artFloating.enabled
    )

    const provider = $derived(DBState.db.sdProvider || '')
    const configured = $derived(Object.hasOwn(providers, provider))
    const model = $derived(provider === 'novelai' ? DBState.db.NAIImgModel : '')
    const support = $derived(artSupport(provider))
    const separate = $derived(supportsPortraits(provider, model))
    const options = $derived(ready ? artOptions(chat.postArt?.options) : artOptions())
    const look = $derived(ready ? normalizeLook(chat.postArt?.look) : normalizeLook())
    const autoOn = $derived(ready && isAuto(DBState.db, char, chat))
    const job = $derived(ready ? artJobs.get(chat) : undefined)
    const pending = $derived(ready ? chat.postArt?.pending : undefined)
    const comic = $derived(options.output === 'comic')
    const range = $derived(comic ? panelRange(options.panels) : sceneCountRange(options.sceneCount))
    const rangeText = $derived(comic ? panelLabel(options.panels) : sceneCountLabel(options.sceneCount))
    const isAutoRange = $derived(comic ? options.panels === 'auto' : options.sceneCount === 'auto')

    const lowNaiScale = $derived(
        provider === 'novelai'
            ? inspectNaiSampling(model, DBState.db.NAIImgConfig, { steps: look.steps, guidance: look.guidance }).find(
                  (w) => w.kind === 'low_scale'
              )
            : undefined
    )

    const lastTurn = $derived.by(() => {
        if (!ready || !chat.message?.length) return -1
        const hidden = hiddenTurns(chat)
        const msgs = chat.message
        let cutAt = -1
        for (let i = msgs.length - 1; i >= 0; i--) {
            if (msgs[i]?.disabled === 'allBefore') {
                cutAt = i
                break
            }
        }
        const ok = (idx: number) => {
            if (idx < cutAt) return false
            const m = msgs[idx]
            return !!(m && !m.disabled && !m.isComment && m.data?.trim() && (!m.chatId || !hidden.has(m.chatId)))
        }
        for (let idx = msgs.length - 1; idx >= Math.max(0, cutAt); idx--) {
            if (msgs[idx]?.role === 'char' && ok(idx)) return idx
        }
        for (let idx = msgs.length - 1; idx >= Math.max(0, cutAt); idx--) {
            if (ok(idx)) return idx
        }
        return -1
    })

    const pendingTurn = $derived.by(() => {
        if (!ready || !pending?.source?.id) return -1
        return chat.message.findIndex((m) => m?.chatId === pending.source.id)
    })

    let open = $state(false)
    let dragging = $state(false)
    let dragPos = $state<FloatPos | null>(null)
    let wrapEl = $state<HTMLDivElement | null>(null)
    let viewW = $state(typeof window !== 'undefined' ? window.innerWidth : 1280)
    let viewH = $state(typeof window !== 'undefined' ? window.innerHeight : 800)

    const clamped = $derived(
        clampFloatPos(dragPos ?? artFloating.pos, { width: BTN_SIZE, height: BTN_SIZE }, { width: viewW, height: viewH })
    )
    const anchorStyle = $derived(
        `${clamped.h}:${clamped.x}px;${clamped.h === 'left' ? 'right:auto' : 'left:auto'};` +
            `${clamped.v}:${clamped.y}px;${clamped.v === 'top' ? 'bottom:auto' : 'top:auto'};`
    )

    let dragState: { id: number; sx: number; sy: number; left: number; top: number; moved: boolean } | null = null
    let suppressClickUntil = 0

    function onResize() {
        viewW = window.innerWidth
        viewH = window.innerHeight
    }

    function cancelDrag() {
        if (!dragState) return
        dragging = false
        dragPos = null
        dragState = null
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerEnd)
        window.removeEventListener('pointercancel', onPointerEnd)
    }

    function onPointerDown(e: PointerEvent) {
        if (dragState || (e.pointerType === 'mouse' && e.button !== 0)) return
        const btn = e.currentTarget as HTMLElement
        const rect = btn.getBoundingClientRect()
        dragState = {
            id: e.pointerId,
            sx: e.clientX,
            sy: e.clientY,
            left: rect.left,
            top: rect.top,
            moved: false
        }
        window.addEventListener('pointermove', onPointerMove, { passive: false })
        window.addEventListener('pointerup', onPointerEnd)
        window.addEventListener('pointercancel', onPointerEnd)
    }

    function onPointerMove(e: PointerEvent) {
        if (!dragState || e.pointerId !== dragState.id) return
        const dx = e.clientX - dragState.sx
        const dy = e.clientY - dragState.sy
        if (!dragState.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
        if (!dragState.moved) {
            dragState.moved = true
            dragging = true
        }
        e.preventDefault()
        dragPos = floatPosFromBox(
            dragState.left + dx,
            dragState.top + dy,
            { width: BTN_SIZE, height: BTN_SIZE },
            { width: viewW, height: viewH }
        )
    }

    function onPointerEnd(e: PointerEvent) {
        if (!dragState || e.pointerId !== dragState.id) return
        if (dragState.moved) {
            suppressClickUntil = Date.now() + 260
            if (dragPos) setArtFloatingPos(dragPos)
        }
        cancelDrag()
    }

    function onToggleClick() {
        if (Date.now() <= suppressClickUntil) {
            suppressClickUntil = 0
            return
        }
        open = !open
    }

    function onWindowPointerDown(e: PointerEvent) {
        if (open && wrapEl && !wrapEl.contains(e.target as Node)) open = false
    }

    function onWindowKeydown(e: KeyboardEvent) {
        if (open && e.key === 'Escape') {
            open = false
            e.stopPropagation()
        }
    }

    $effect(() => {
        if (!ready) {
            open = false
            cancelDrag()
        }
    })

    onDestroy(() => {
        cancelDrag()
    })

    function mutateChatArt(fn: (opts: ArtOptions, nextLook: IllustrationLook) => void) {
        if (!ready) return
        const nextOpts = artOptions(chat.postArt?.options)
        const nextLook = normalizeLook(chat.postArt?.look)
        fn(nextOpts, nextLook)
        chat.postArt = {
            ...chat.postArt,
            items: gallery(chat),
            options: artOptions(nextOpts),
            look: normalizeLook(nextLook)
        }
        trackChatForSave(char.chaId, chat.id)
    }

    function setOutput(mode: 'image' | 'comic') {
        mutateChatArt((opts) => {
            opts.output = mode
        })
    }

    function toggleAutoRange() {
        mutateChatArt((opts) => {
            if (opts.output === 'comic') {
                opts.panels = opts.panels === 'auto' ? { min: 2, max: 4 } : 'auto'
            } else {
                opts.sceneCount = opts.sceneCount === 'auto' ? { min: 1, max: 3 } : 'auto'
                opts.moments = 0
            }
        })
    }

    function stepBound(side: 'min' | 'max', delta: number) {
        mutateChatArt((opts) => {
            const cur = opts.output === 'comic' ? panelRange(opts.panels) : sceneCountRange(opts.sceneCount)
            const nextVal = Math.max(1, Math.min(6, (side === 'min' ? cur.min : cur.max) + delta))
            const next =
                side === 'min'
                    ? { min: nextVal, max: Math.max(nextVal, cur.max) }
                    : { min: Math.min(nextVal, cur.min), max: nextVal }
            if (opts.output === 'comic') {
                opts.panels = next
            } else {
                opts.sceneCount = next
                opts.moments = next.min === next.max ? next.min : 0
            }
        })
    }

    function setOrientation(next?: IllustrationLook['orientation']) {
        mutateChatArt((_, nextLook) => {
            nextLook.orientation = next
        })
    }

    function toggleCoords() {
        mutateChatArt((opts) => {
            opts.coords = opts.coords === 'fixed' ? 'auto' : 'fixed'
        })
    }

    function fixNaiScale() {
        const preset = recommendedNaiSampling(model)
        if (typeof look.guidance === 'number' && look.guidance < 1.5) {
            mutateChatArt((_, nextLook) => {
                nextLook.guidance = undefined
            })
        }
        if (DBState.db.NAIImgConfig.scale < 1.5) {
            DBState.db.NAIImgConfig.scale = preset.scale
        }
    }

    function triggerGenerate() {
        if (!ready) return
        if (job) {
            job.ctrl.abort()
            return
        }
        if (!configured) {
            open = false
            openSettings(SettingsRoute.Illustration)
            return
        }
        if (pending && pendingTurn >= 0) {
            open = false
            void requestIllustration(char, chat, pendingTurn, 'resume')
            return
        }
        if (lastTurn >= 0) {
            open = false
            void requestIllustration(char, chat, lastTurn, 'manual')
        }
    }

    function openCompose() {
        if (!ready || lastTurn < 0) return
        open = false
        openPostPanel('illustration', lastTurn, undefined, { compose: true })
    }

    function openGallery() {
        if (!ready) return
        open = false
        openPostPanel('illustration', lastTurn >= 0 ? lastTurn : undefined)
    }
</script>

<svelte:window onresize={onResize} onpointerdown={onWindowPointerDown} onkeydown={onWindowKeydown} />

{#if ready}
    <div
        class="rp-art-fab-wrap"
        class:dragging
        data-h={clamped.h}
        data-v={clamped.v}
        style={anchorStyle}
        bind:this={wrapEl}
    >
        <button
            type="button"
            class="rp-art-fab"
            class:busy={!!job}
            class:auto={autoOn}
            class:warn={!!lowNaiScale}
            aria-label={t('삽화 빠른 도구 (드래그하여 이동)', 'Illustration quick controls (drag to move)')}
            aria-expanded={open}
            title={t('삽화 빠른 도구 · 드래그해서 이동', 'Illustration quick controls · Drag to move')}
            onpointerdown={onPointerDown}
            onclick={onToggleClick}
        >
            {#if job}
                <Loader2Icon size={18} class="rp-spin" />
                {#if job.total > 1}
                    <span class="rp-fab-badge">{Math.max(1, job.current)}/{job.total}</span>
                {/if}
            {:else}
                <ImagePlusIcon size={19} />
                <span class="rp-fab-badge">{isAutoRange ? (ko ? '자' : 'A') : rangeText}</span>
            {/if}
            {#if lowNaiScale}
                <span class="rp-fab-dot warn" aria-hidden="true"></span>
            {:else if autoOn}
                <span class="rp-fab-dot auto" aria-hidden="true"></span>
            {/if}
        </button>

        {#if open}
            <section class="rp-art-fab-panel" aria-label={t('삽화 빠른 조작', 'Illustration quick panel')}>
                <header class="rp-fab-head">
                    <div class="rp-fab-title">
                        <SparklesIcon size={15} />
                        <strong>{t('삽화 도구', 'Illustration')}</strong>
                        <span class="rp-fab-engine">
                            {configured ? providers[provider] : t('미설정', 'Unset')}{provider === 'novelai' && isNaiV5(model)
                                ? ' V5'
                                : ''}
                        </span>
                    </div>
                    <div class="rp-fab-head-actions">
                        <button type="button" class="rp-fab-ico" title={t('삽화 보관함', 'Gallery')} onclick={openGallery}>
                            <FolderOpenIcon size={15} />
                        </button>
                        <button
                            type="button"
                            class="rp-fab-ico"
                            title={t('삽화 설정', 'Illustration settings')}
                            onclick={() => {
                                open = false
                                openSettings(SettingsRoute.Illustration)
                            }}
                        >
                            <Settings2Icon size={15} />
                        </button>
                        <button type="button" class="rp-fab-ico" title={t('닫기', 'Close')} onclick={() => (open = false)}>
                            <XIcon size={15} />
                        </button>
                    </div>
                </header>

                {#if lowNaiScale}
                    <div class="rp-fab-warn" role="alert">
                        <span>
                            <AlertTriangleIcon size={14} />
                            {t(`CFG 강도 ${lowNaiScale.value} (권장 4.5~6.5)`, `CFG Scale ${lowNaiScale.value} (rec. 4.5–6.5)`)}
                        </span>
                        <button type="button" onclick={fixNaiScale}>{t('5.5로 수정', 'Fix 5.5')}</button>
                    </div>
                {/if}

                <div class="rp-fab-primary">
                    <button
                        type="button"
                        class="rp-fab-run"
                        class:danger={!!job}
                        disabled={!job && (chat.isStreaming || (configured && !pending && lastTurn < 0))}
                        onclick={triggerGenerate}
                    >
                        {#if job}
                            <SquareIcon size={14} />
                            <span>
                                {t('생성 중지', 'Stop')}{job.total > 1
                                    ? ` (${Math.max(1, job.current)}/${job.total})`
                                    : ''}
                            </span>
                        {:else if !configured}
                            <Settings2Icon size={14} />
                            <span>{t('제공자 설정하기', 'Set up provider')}</span>
                        {:else if pending && pendingTurn >= 0}
                            <ImagePlusIcon size={14} />
                            <span>{pending.awaiting ? t('준비한 삽화 그리기', 'Draw planned') : t('이어 그리기', 'Resume')}</span>
                        {:else}
                            <ImagePlusIcon size={14} />
                            <span>{comic ? t('마지막 답변 만화 생성', 'Draw comic') : t('마지막 답변 삽화 생성', 'Illustrate reply')}</span>
                        {/if}
                    </button>
                    {#if !comic && lastTurn >= 0 && !job}
                        <button
                            type="button"
                            class="rp-fab-sec"
                            title={t('문단별 연출 편집', 'Edit scene beats')}
                            onclick={openCompose}
                        >
                            <SlidersHorizontalIcon size={14} />
                            <span>{t('연출', 'Direct')}</span>
                        </button>
                    {/if}
                </div>

                <div class="rp-fab-section">
                    <div class="rp-fab-row">
                        <span class="rp-fab-label">{t('방식', 'Output')}</span>
                        <div class="rp-fab-seg">
                            <button type="button" aria-pressed={!comic} onclick={() => setOutput('image')}>
                                <ImagePlusIcon size={13} />{t('삽화', 'Art')}
                            </button>
                            <button type="button" aria-pressed={comic} onclick={() => setOutput('comic')}>
                                <BookOpenIcon size={13} />{t('만화', 'Comic')}
                            </button>
                        </div>
                    </div>

                    <div class="rp-fab-row">
                        <span class="rp-fab-label">{comic ? t('컷 수', 'Panels') : t('장수', 'Count')}</span>
                        <div class="rp-fab-count">
                            <button
                                type="button"
                                class="rp-fab-chip"
                                aria-pressed={isAutoRange}
                                onclick={toggleAutoRange}
                            >
                                {t('자동', 'Auto')}
                            </button>
                            {#if !isAutoRange}
                                <div class="rp-fab-stepper" title={t('최소', 'Min')}>
                                    <button
                                        type="button"
                                        aria-label={t('최소 감소', 'Decrease min')}
                                        disabled={range.min <= 1}
                                        onclick={() => stepBound('min', -1)}
                                    >
                                        <MinusIcon size={12} />
                                    </button>
                                    <span>{range.min}</span>
                                    <button
                                        type="button"
                                        aria-label={t('최소 증가', 'Increase min')}
                                        disabled={range.min >= 6}
                                        onclick={() => stepBound('min', 1)}
                                    >
                                        <PlusIcon size={12} />
                                    </button>
                                </div>
                                <span class="rp-fab-tilde">~</span>
                                <div class="rp-fab-stepper" title={t('최대', 'Max')}>
                                    <button
                                        type="button"
                                        aria-label={t('최대 감소', 'Decrease max')}
                                        disabled={range.max <= 1}
                                        onclick={() => stepBound('max', -1)}
                                    >
                                        <MinusIcon size={12} />
                                    </button>
                                    <span>{range.max}</span>
                                    <button
                                        type="button"
                                        aria-label={t('최대 증가', 'Increase max')}
                                        disabled={range.max >= 6}
                                        onclick={() => stepBound('max', 1)}
                                    >
                                        <PlusIcon size={12} />
                                    </button>
                                </div>
                            {:else}
                                <span class="rp-fab-val">1–6{comic ? t('컷', '') : t('장', '')}</span>
                            {/if}
                        </div>
                    </div>

                    {#if support.shape}
                        <div class="rp-fab-row">
                            <span class="rp-fab-label">{t('비율', 'Shape')}</span>
                            <div class="rp-fab-seg four">
                                {#each [
                                    [undefined, t('기본', 'Auto')],
                                    ['landscape', t('가로', 'Wide')],
                                    ['portrait', t('세로', 'Tall')],
                                    ['square', t('정방', 'Sq')]
                                ] as [val, lbl]}
                                    <button
                                        type="button"
                                        aria-pressed={look.orientation === val}
                                        onclick={() => setOrientation(val as IllustrationLook['orientation'])}
                                    >
                                        {lbl}
                                    </button>
                                {/each}
                            </div>
                        </div>
                    {/if}

                    {#if separate}
                        <div class="rp-fab-row">
                            <span class="rp-fab-label">{t('배치', 'Coords')}</span>
                            <button
                                type="button"
                                class="rp-fab-toggle-btn"
                                aria-pressed={options.coords === 'auto'}
                                onclick={toggleCoords}
                            >
                                <CrosshairIcon size={13} />
                                <span>
                                    {options.coords === 'fixed'
                                        ? t('지정 좌표 사용', 'Fixed coords')
                                        : t('AI 자동 배치 (권장)', "AI's Choice")}
                                </span>
                            </button>
                        </div>
                    {/if}

                    <div class="rp-fab-row">
                        <span class="rp-fab-label">{t('답변 후 자동', 'Auto reply')}</span>
                        <button
                            type="button"
                            class="rp-fab-switch"
                            role="switch"
                            aria-label={t('답변 후 자동 삽화 생성', 'Auto-illustrate after reply')}
                            aria-checked={autoOn}
                            disabled={!autoOn && !configured}
                            onclick={() => setAuto(DBState.db, char, chat, !autoOn)}
                        >
                            <span></span>
                        </button>
                    </div>
                    <div class="rp-fab-row">
                        <span class="rp-fab-label">{t('답변 끝 삽화 버튼', 'Reply art button')}</span>
                        <button
                            type="button"
                            class="rp-fab-switch"
                            role="switch"
                            aria-label={t('채팅 답변에 삽화 버튼 표시', 'Show illustration button on chat replies')}
                            aria-checked={artFloating.chatButton}
                            onclick={() => setArtChatButtonEnabled(!artFloating.chatButton)}
                        >
                            <span></span>
                        </button>
                    </div>
                </div>

                <footer class="rp-fab-foot">
                    <button type="button" onclick={resetArtFloatingPos}>
                        <RotateCcwIcon size={12} />{t('위치 초기화', 'Reset pos')}
                    </button>
                    <button
                        type="button"
                        onclick={() => {
                            open = false
                            setArtFloatingEnabled(false)
                            notifyInfo(
                                t(
                                    '삽화 플로팅 버튼을 숨겼어요. 설정 → 디스플레이 또는 삽화에서 다시 켤 수 있어요.',
                                    'Hidden the floating illustration button. Re-enable it in Settings → Display or Illustration.'
                                )
                            )
                        }}
                    >
                        <EyeOffIcon size={12} />{t('버튼 숨기기', 'Hide button')}
                    </button>
                </footer>
            </section>
        {/if}
    </div>
{/if}

<style>
    .rp-art-fab-wrap {
        position: fixed;
        z-index: 45;
        pointer-events: none;
        user-select: none;
        -webkit-user-select: none;
    }
    .rp-art-fab {
        position: relative;
        pointer-events: auto;
        width: 44px;
        height: 44px;
        border-radius: 999px;
        border: 1px solid color-mix(in srgb, var(--risu-theme-textcolor, #e5e7eb) 18%, transparent);
        background: color-mix(in srgb, var(--risu-theme-darkbg, #18181f) 86%, transparent);
        color: var(--risu-theme-textcolor, #f3f4f6);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.36);
        display: grid;
        place-items: center;
        cursor: grab;
        touch-action: none;
        transition: transform 0.14s ease, border-color 0.15s ease, background 0.15s ease;
    }
    .rp-art-fab:hover {
        border-color: color-mix(in srgb, var(--risu-theme-primary, #6366f1) 70%, transparent);
        transform: scale(1.04);
    }
    .rp-art-fab-wrap.dragging .rp-art-fab {
        cursor: grabbing;
        transform: scale(1.06);
    }
    .rp-art-fab.auto {
        border-color: color-mix(in srgb, var(--risu-theme-primary, #6366f1) 62%, transparent);
    }
    .rp-art-fab.warn {
        border-color: rgba(229, 72, 77, 0.8);
    }
    .rp-fab-badge {
        position: absolute;
        bottom: -4px;
        right: -4px;
        min-width: 18px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px;
        background: var(--risu-theme-primary, #6366f1);
        color: #fff;
        font-size: 9.5px;
        font-weight: 700;
        line-height: 16px;
        text-align: center;
        font-variant-numeric: tabular-nums;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
    }
    .rp-fab-dot {
        position: absolute;
        top: 2px;
        right: 2px;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        border: 1.5px solid var(--risu-theme-darkbg, #18181f);
    }
    .rp-fab-dot.auto {
        background: #22c55e;
    }
    .rp-fab-dot.warn {
        background: #e5484d;
    }
    .rp-art-fab :global(.rp-spin) {
        animation: rp-art-spin 0.9s linear infinite;
    }
    @keyframes rp-art-spin {
        to {
            transform: rotate(360deg);
        }
    }

    .rp-art-fab-panel {
        position: absolute;
        pointer-events: auto;
        width: min(300px, calc(100vw - 24px));
        max-height: calc(100dvh - 24px);
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 12px;
        border-radius: 14px;
        border: 1px solid color-mix(in srgb, var(--risu-theme-textcolor, #e5e7eb) 14%, transparent);
        background: color-mix(in srgb, var(--risu-theme-bgcolor, #1d1e26) 94%, transparent);
        color: var(--risu-theme-textcolor, #f3f4f6);
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
        display: grid;
        gap: 10px;
        font-size: 12.5px;
    }
    .rp-art-fab-wrap[data-h='right'] .rp-art-fab-panel {
        right: 0;
    }
    .rp-art-fab-wrap[data-h='left'] .rp-art-fab-panel {
        left: 0;
    }
    .rp-art-fab-wrap[data-v='bottom'] .rp-art-fab-panel {
        bottom: calc(100% + 10px);
    }
    .rp-art-fab-wrap[data-v='top'] .rp-art-fab-panel {
        top: calc(100% + 10px);
    }

    .rp-fab-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .rp-fab-title {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
    }
    .rp-fab-title strong {
        font-size: 13px;
        font-weight: 700;
    }
    .rp-fab-engine {
        font-size: 10.5px;
        padding: 2px 6px;
        border-radius: 999px;
        background: color-mix(in srgb, var(--risu-theme-primary, #6366f1) 18%, transparent);
        color: var(--risu-theme-textcolor, #f3f4f6);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 110px;
    }
    .rp-fab-head-actions {
        display: flex;
        align-items: center;
        gap: 2px;
    }
    .rp-fab-ico {
        width: 28px;
        height: 28px;
        border-radius: 8px;
        border: 0;
        background: transparent;
        color: var(--risu-theme-textcolor2, #9ca3af);
        display: grid;
        place-items: center;
        cursor: pointer;
    }
    .rp-fab-ico:hover {
        background: color-mix(in srgb, currentColor 12%, transparent);
        color: var(--risu-theme-textcolor, #f3f4f6);
    }

    .rp-fab-warn {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 6px 8px;
        border-radius: 9px;
        border: 1px solid rgba(229, 72, 77, 0.5);
        background: rgba(229, 72, 77, 0.14);
        font-size: 11.5px;
    }
    .rp-fab-warn span {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
    }
    .rp-fab-warn :global(svg) {
        color: #f87171;
        flex: none;
    }
    .rp-fab-warn button {
        border: 0;
        border-radius: 6px;
        padding: 3px 8px;
        font-size: 11px;
        font-weight: 600;
        background: #e5484d;
        color: #fff;
        cursor: pointer;
        white-space: nowrap;
    }

    .rp-fab-primary {
        display: flex;
        gap: 6px;
    }
    .rp-fab-run,
    .rp-fab-sec {
        border: 0;
        border-radius: 9px;
        min-height: 34px;
        padding: 0 11px;
        font-size: 12.5px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        cursor: pointer;
    }
    .rp-fab-run {
        flex: 1;
        background: var(--risu-theme-primary, #6366f1);
        color: #fff;
    }
    .rp-fab-run:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
    .rp-fab-run.danger {
        background: #dc2626;
    }
    .rp-fab-sec {
        background: color-mix(in srgb, var(--risu-theme-textcolor, #e5e7eb) 10%, transparent);
        color: var(--risu-theme-textcolor, #f3f4f6);
    }

    .rp-fab-section {
        display: grid;
        gap: 8px;
        padding-top: 8px;
        border-top: 1px solid color-mix(in srgb, var(--risu-theme-textcolor, #e5e7eb) 10%, transparent);
    }
    .rp-fab-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-height: 28px;
    }
    .rp-fab-label {
        font-size: 12px;
        color: var(--risu-theme-textcolor2, #9ca3af);
        white-space: nowrap;
    }
    .rp-fab-seg {
        display: inline-grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 2px;
        padding: 2px;
        border-radius: 8px;
        background: color-mix(in srgb, var(--risu-theme-darkbg, #111) 70%, transparent);
    }
    .rp-fab-seg.four {
        grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .rp-fab-seg button {
        border: 0;
        border-radius: 6px;
        padding: 4px 8px;
        font-size: 11.5px;
        background: transparent;
        color: var(--risu-theme-textcolor2, #9ca3af);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        cursor: pointer;
        white-space: nowrap;
    }
    .rp-fab-seg button[aria-pressed='true'] {
        background: color-mix(in srgb, var(--risu-theme-primary, #6366f1) 24%, var(--risu-theme-bgcolor, #222));
        color: var(--risu-theme-textcolor, #fff);
        font-weight: 600;
    }

    .rp-fab-count {
        display: flex;
        align-items: center;
        gap: 5px;
    }
    .rp-fab-chip {
        border: 1px solid color-mix(in srgb, var(--risu-theme-textcolor, #e5e7eb) 14%, transparent);
        border-radius: 7px;
        padding: 3px 8px;
        font-size: 11.5px;
        background: transparent;
        color: var(--risu-theme-textcolor2, #9ca3af);
        cursor: pointer;
    }
    .rp-fab-chip[aria-pressed='true'] {
        border-color: color-mix(in srgb, var(--risu-theme-primary, #6366f1) 70%, transparent);
        background: color-mix(in srgb, var(--risu-theme-primary, #6366f1) 20%, transparent);
        color: var(--risu-theme-textcolor, #fff);
        font-weight: 600;
    }
    .rp-fab-stepper {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        padding: 2px;
        border-radius: 7px;
        background: color-mix(in srgb, var(--risu-theme-darkbg, #111) 70%, transparent);
        font-variant-numeric: tabular-nums;
    }
    .rp-fab-stepper button {
        width: 28px;
        height: 28px;
        border: 0;
        border-radius: 5px;
        background: transparent;
        color: var(--risu-theme-textcolor, #f3f4f6);
        display: grid;
        place-items: center;
        cursor: pointer;
    }
    .rp-fab-stepper button:disabled {
        opacity: 0.35;
        cursor: not-allowed;
    }
    .rp-fab-stepper span {
        min-width: 14px;
        text-align: center;
        font-size: 12px;
        font-weight: 600;
    }
    .rp-fab-tilde,
    .rp-fab-val {
        font-size: 11.5px;
        color: var(--risu-theme-textcolor2, #9ca3af);
        font-variant-numeric: tabular-nums;
    }

    .rp-fab-toggle-btn {
        border: 1px solid color-mix(in srgb, var(--risu-theme-textcolor, #e5e7eb) 14%, transparent);
        border-radius: 8px;
        padding: 4px 9px;
        font-size: 11.5px;
        background: transparent;
        color: var(--risu-theme-textcolor, #f3f4f6);
        display: inline-flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;
    }
    .rp-fab-toggle-btn[aria-pressed='true'] {
        border-color: color-mix(in srgb, var(--risu-theme-primary, #6366f1) 60%, transparent);
        background: color-mix(in srgb, var(--risu-theme-primary, #6366f1) 16%, transparent);
    }

    .rp-fab-switch {
        width: 38px;
        height: 22px;
        padding: 2px;
        border-radius: 999px;
        border: 0;
        background: color-mix(in srgb, var(--risu-theme-textcolor2, #6b7280) 45%, transparent);
        cursor: pointer;
        display: block;
    }
    .rp-fab-switch span {
        display: block;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: #fff;
        transition: transform 0.15s ease;
    }
    .rp-fab-switch[aria-checked='true'] {
        background: var(--risu-theme-primary, #6366f1);
    }
    .rp-fab-switch[aria-checked='true'] span {
        transform: translateX(16px);
    }
    .rp-fab-switch:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }

    .rp-fab-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-top: 8px;
        border-top: 1px solid color-mix(in srgb, var(--risu-theme-textcolor, #e5e7eb) 10%, transparent);
    }
    .rp-fab-foot button {
        border: 0;
        background: transparent;
        color: var(--risu-theme-textcolor2, #9ca3af);
        font-size: 11px;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        cursor: pointer;
        padding: 3px 4px;
        border-radius: 6px;
    }
    .rp-fab-foot button:hover {
        color: var(--risu-theme-textcolor, #f3f4f6);
        background: color-mix(in srgb, currentColor 10%, transparent);
    }
</style>
