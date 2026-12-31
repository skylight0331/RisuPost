<script lang="ts">
    import { ChevronDownIcon, MountainIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { lowSpecState } from 'src/ts/gui/lowSpec.svelte'
    import { prefs, preferences, preferenceError } from 'src/ts/story/preferences'
    import {
        chatPixelSettings,
        novelPixelsEnabled,
        novelPixelSwitch,
        type ChatPixelSettings
    } from 'src/ts/story/pixelPreferences'
    import { sceneFrom, titleOf } from 'src/ts/story/pixel/catalog'
    import { combinedSettings } from 'src/ts/story/stageSettings'
    import PixelSwitch from './PixelSwitch.svelte'

    let { ko, hub = false }: { ko: boolean; hub?: boolean } = $props()
    let expanded = $state(false)
    let choosing = $state(false)
    const t = (a: string, b: string) => (ko ? a : b)
    const chat = $derived($prefs.chatPixels)
    const hidden = $derived(!!DBState.db.hideAllImages)
    const novel = $derived(novelPixelsEnabled($prefs))
    function set(patch: Partial<ChatPixelSettings>) {
        preferences({ chatPixels: chatPixelSettings({ ...chat, ...patch }) })
    }
</script>

<section class="pixel-settings st-card" class:hub data-pixel-settings>
    <div class="quick">
        <button type="button" class="expand" aria-expanded={expanded} onclick={() => (expanded = !expanded)}>
            <MountainIcon size={17} />{t('픽셀 배경', 'Pixel scenery')}<ChevronDownIcon size={15} />
        </button>
        <div class="switches">
            <PixelSwitch
                label={t('일반 채팅', 'Chat')}
                name={t('일반 채팅 픽셀 배경', 'Chat pixel scenery')}
                checked={chat.enabled}
                change={(enabled) => set({ enabled })}
            />
            <PixelSwitch
                label={t('비주얼노벨', 'Visual novel')}
                name={t('비주얼노벨 픽셀 배경', 'Visual novel pixel scenery')}
                checked={novel}
                change={(enabled) => preferences(novelPixelSwitch($prefs, enabled))}
            />
        </div>
    </div>
    {#if hidden && (novel || chat.enabled)}
        <p class="st-muted">
            {t('이미지 숨김이 켜져 있어 배경을 표시하지 않아요.', 'Scenery is hidden by your image settings.')}
        </p>
    {/if}
    {#if hub && $preferenceError}<p class="st-warning" role="alert">
            {t('이 기기에 설정을 저장할 수 없어요.', 'Unable to save preferences on this device.')}
        </p>{/if}
    {#if expanded}
        <div class="detail">
            <strong>{t('일반 채팅 배경', 'Chat backdrop')}</strong>
            <div class="modes" role="group" aria-label={t('배경 전환', 'Scene changes')}>
                {#each [['auto', '본문 자동', 'Story'], ['tags', '태그만', 'Tags'], ['fixed', '고정', 'Fixed']] as mode}
                    <button
                        type="button"
                        aria-pressed={chat.mode === mode[0]}
                        onclick={() => set({ mode: mode[0] as ChatPixelSettings['mode'] })}>{mode[ko ? 1 : 2]}</button
                    >
                {/each}
            </div>
            <small
                >{chat.mode === 'auto'
                    ? t(
                          '스크롤하면 읽는 곳의 장면 태그와 본문에 맞춰 바뀌어요. 기기 안에서 처리해요.',
                          'Follows the tags and story at your reading position, entirely on this device.'
                      )
                    : chat.mode === 'tags'
                      ? t(
                            '기존 <bg>장소/날씨/시간</bg> 태그만 따라가요.',
                            'Follow only <bg>place/weather/time</bg> tags.'
                        )
                      : t('어느 대화에서나 같은 장면을 보여줘요.', 'Keep one scene across conversations.')}</small
            >
            {#if chat.mode !== 'fixed'}
                <PixelSwitch
                    label={t('단서가 없으면 첫 배경 사용', 'Use a starting scene when there are no cues')}
                    checked={chat.fill}
                    change={(fill) => set({ fill })}
                />
            {/if}
            {#if chat.mode === 'fixed' || chat.fill}
                {#if chat.mode !== 'fixed'}
                    <button type="button" aria-expanded={choosing} onclick={() => (choosing = !choosing)}>
                        {t('첫 배경', 'Starting scene')} · {titleOf(sceneFrom(chat.fallback), ko)}
                        <ChevronDownIcon size={14} />
                    </button>
                {/if}
                {#if chat.mode === 'fixed' || choosing}
                    {#await import('./SceneChooser.svelte') then picker}
                        <picker.default
                            {ko}
                            code={chat.fallback}
                            config={combinedSettings({
                                weather: chat.weather,
                                scaleTime: chat.scaleTime,
                                dim: chat.dim,
                                nightAdapt: false
                            })}
                            hide={hidden}
                            choose={(fallback) => set({ fallback })}
                        />
                    {/await}
                {/if}
            {/if}
            <label class="strength"
                >{t('채팅 배경 어둡기', 'Chat dimming')}
                <input
                    type="range"
                    aria-label={t('일반 채팅 배경 어둡기', 'Chat background dimming')}
                    min="0"
                    max="100"
                    step="1"
                    value={chat.dim}
                    oninput={(e) => set({ dim: +e.currentTarget.value })}
                />
                <output>{chat.dim}%</output>
            </label>
            <label class="strength"
                >{t('채팅 배경 블러', 'Chat backdrop blur')}
                <input
                    type="range"
                    aria-label={t('일반 채팅 배경 블러', 'Chat background blur')}
                    min="0"
                    max="12"
                    step="0.5"
                    value={chat.blur}
                    oninput={(e) => set({ blur: +e.currentTarget.value })}
                />
                <output>{chat.blur}px</output>
            </label>
            {#if novel}
                {@const vnDim = $prefs.production?.dim ?? combinedSettings().dim}
                {@const vnBlur = $prefs.production?.blur ?? combinedSettings().blur}
                <label class="strength"
                    >{t('비주얼노벨 배경 어둡기', 'Visual novel dimming')}
                    <input
                        type="range"
                        aria-label={t('비주얼노벨 픽셀 배경 어둡기', 'Visual novel pixel dimming')}
                        min="0"
                        max="100"
                        step="1"
                        value={vnDim}
                        oninput={(e) =>
                            preferences({ production: { ...$prefs.production, dim: +e.currentTarget.value } })}
                    />
                    <output>{vnDim}%</output>
                </label>
                <label class="strength"
                    >{t('비주얼노벨 배경 블러', 'Visual novel backdrop blur')}
                    <input
                        type="range"
                        aria-label={t('비주얼노벨 배경 블러', 'Visual novel background blur')}
                        min="0"
                        max="12"
                        step="0.5"
                        value={vnBlur}
                        oninput={(e) =>
                            preferences({ production: { ...$prefs.production, blur: +e.currentTarget.value } })}
                    />
                    <output>{vnBlur}px</output>
                </label>
            {/if}
            <PixelSwitch
                label={t('배경 애니메이션', 'Animate scenery')}
                checked={chat.motion}
                change={(motion) => set({ motion })}
            />
            {#if lowSpecState.on && chat.motion}<small
                    >{t('저사양 모드에서는 정지 화면으로 보여요.', 'Low-spec mode shows a still frame.')}</small
                >{/if}
            <details>
                <summary>{t('빛 · 날씨 · 화질', 'Lighting, weather & quality')}</summary>
                <div class="more">
                    <PixelSwitch
                        label={t('시간대에 맞춰 빛 바꾸기', 'Time-of-day lighting')}
                        checked={chat.scaleTime}
                        change={(scaleTime) => set({ scaleTime })}
                    />
                    <PixelSwitch
                        label={t('날씨와 입자 효과', 'Weather and particles')}
                        checked={chat.weather}
                        change={(weather) => set({ weather })}
                    />
                    <label
                        >{t('해상도', 'Resolution')}
                        <select
                            value={chat.quality}
                            onchange={(e) => set({ quality: e.currentTarget.value as ChatPixelSettings['quality'] })}
                        >
                            <option value="auto">{t('기기 맞춤', 'Automatic')}</option>
                            <option value="economy">{t('절전', 'Economy')}</option>
                            <option value="high">{t('고화질', 'High')}</option>
                            <option value="ultra">{t('최고 화질 · 최대 4K', 'Ultra · up to 4K')}</option>
                        </select>
                    </label>
                </div>
            </details>
            <small
                >{t(
                    '이 기기에서 두 화면을 따로 켜고 꺼요. 비주얼노벨의 장면과 대화별 예외는 무대의 배경 설정에서 바꿔요.',
                    'The two switches apply to this device. Choose scenes and room overrides in the visual novel backdrop panel.'
                )}</small
            >
        </div>
    {/if}
</section>

<style>
    .pixel-settings.st-card {
        container-type: inline-size;
        padding-block: 9px;
        flex-shrink: 0;
    }
    .pixel-settings.hub {
        padding-inline: 10px;
    }
    .quick,
    .switches,
    .more label,
    .strength {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    }
    .expand {
        background: transparent;
        padding-inline: 5px;
        font-size: 14px;
        font-weight: 650;
    }
    .expand :global(svg:first-child) {
        color: var(--st-tone);
    }
    .expand[aria-expanded='true'] :global(svg:last-child) {
        transform: rotate(180deg);
    }
    .detail,
    .more {
        display: grid;
        gap: 8px;
        grid-template-columns: minmax(0, 1fr);
    }
    .detail {
        margin-top: 8px;
        padding-block: 14px 6px;
        border-top: 1px solid var(--st-line);
    }
    .modes {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 5px;
    }
    .modes button {
        padding-inline: 3px;
    }
    .strength {
        padding: 6px;
        font-size: 13px;
    }
    .strength input {
        flex: 1;
        width: 70px;
    }
    output {
        font-variant-numeric: tabular-nums;
    }
    details {
        border-top: 1px solid var(--st-line);
    }
    summary {
        cursor: pointer;
        padding: 10px 4px;
        font-size: 13px;
    }
    .more {
        padding-block-end: 8px;
    }
    @container (max-width: 413px) {
        .quick {
            align-items: stretch;
            flex-direction: column;
            gap: 0;
        }
        .expand {
            justify-content: flex-start;
        }
        .expand :global(svg:last-child) {
            margin-inline-start: auto;
        }
        .switches {
            gap: 4px;
        }
        .switches :global(button) {
            flex: 1;
        }
    }
</style>
