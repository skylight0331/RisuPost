<script lang="ts">
    import { ApertureIcon, MapPinIcon, RotateCcwIcon } from '@lucide/svelte'
    import { sceneFrom, titleOf } from 'src/ts/story/pixel/catalog'
    import type { StageSettings, StagePatch } from 'src/ts/story/stageSettings'
    import type { ResolvedScene } from 'src/ts/story/scenery'
    import SceneChooser from './SceneChooser.svelte'
    import PixelSwitch from './PixelSwitch.svelte'
    import { prefs, preferences } from 'src/ts/story/preferences'
    import { novelPixelsEnabled, novelPixelSwitch } from 'src/ts/story/pixelPreferences'
    let {
        config,
        ko,
        change,
        active,
        hide,
        assets
    }: {
        config: StageSettings
        ko: boolean
        change: (patch: StagePatch) => void
        active: ResolvedScene
        hide: boolean
        assets: string[]
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const option = $derived(config.scenery)
    const enabled = $derived(novelPixelsEnabled($prefs))
    const current = $derived(sceneFrom(active?.key))
    let browse = $state(false)
</script>

{#snippet toggle(key: keyof StageSettings, label: string)}
    <label class="vn-field"
        >{label}<input
            type="checkbox"
            checked={!!config[key]}
            onchange={(e) => change({ [key]: e.currentTarget.checked })}
        /></label
    >
{/snippet}
{#snippet slide(key: keyof StageSettings, label: string, low: number, high: number, suffix = '%', step = 1)}
    <label class="vn-adjust"
        >{label}<output>{String(config[key])}{suffix}</output>
        <input
            type="range"
            aria-label={label}
            min={low}
            max={high}
            {step}
            value={Number(config[key])}
            oninput={(e) => change({ [key]: +e.currentTarget.value })}
        /></label
    >
{/snippet}

<div class="stage-panel">
    <div class="vn-group">
        <div class="st-row">
            <h3 class="st-fill"><MapPinIcon size={16} />{t('픽셀 배경', 'Pixel scenery')}</h3>
            <PixelSwitch
                checked={enabled}
                label={t('이 기기', 'This device')}
                name={t('비주얼노벨 픽셀 배경', 'Visual novel pixel scenery')}
                change={(value) => preferences(novelPixelSwitch($prefs, value))}
            />
        </div>
        {#if hide}<p class="st-muted">
                {t('이미지 숨김이 켜져 있어 배경을 표시하지 않아요.', 'Images are hidden in your settings.')}
            </p>{/if}
        {#if enabled}
            <div class="vn-choice">
                {#each [['auto', '본문 자동', 'Story'], ['tags', '태그만', 'Tags'], ['fixed', '고정', 'Fixed'], ['off', '이 범위 끄기', 'Off here']] as item}
                    <button
                        aria-pressed={option === item[0]}
                        onclick={() => change({ scenery: item[0] as StageSettings['scenery'] })}
                        >{item[ko ? 1 : 2]}</button
                    >
                {/each}
            </div>
            {#if option === 'off'}
                <p class="st-muted">
                    {t(
                        '이 범위에서는 꺼져 있어요. 위에서 전환 방식을 선택하면 다시 켜져요.',
                        'Off for this scope. Choose a mode above to turn it back on.'
                    )}
                </p>
            {:else}
                {#if option !== 'fixed'}
                    <p class="st-muted">
                        {option === 'auto'
                            ? t(
                                  '장면 태그와 앞에서 읽은 본문을 기기에서 분석해요. 모델 호출은 없어요.',
                                  'Read scene tags and the text up to here locally. No model calls.'
                              )
                            : t(
                                  '기존 <bg>장소/날씨/시간</bg> 태그를 따라가요.',
                                  'Follow existing <bg>place/weather/time</bg> tags.'
                              )}
                    </p>
                    {#if current && active.origin !== 'fallback'}<strong>{titleOf(current, ko)}</strong>{/if}
                    {@render toggle(
                        'fill',
                        t('장면 단서가 없으면 첫 배경 사용', 'Use a starting scene when there are no cues')
                    )}
                {/if}
                {#if option === 'fixed' || config.fill}
                    {#if option === 'fixed' || browse}
                        <SceneChooser
                            {ko}
                            {config}
                            code={config.fallback}
                            choose={(fallback) => change({ fallback })}
                            {hide}
                        />
                    {:else}<button onclick={() => (browse = true)}
                            >{t('첫 배경 고르기', 'Choose the first backdrop')}</button
                        >{/if}
                {/if}
                {@render toggle('preferPixel', t('봇 배경보다 먼저 표시', 'Prioritize over character backdrops'))}
                {@render toggle('scaleTime', t('시간대에 맞춰 빛 바꾸기', 'Use time-of-day lighting'))}
                {@render toggle('nightAdapt', t('밤 장면에서 암막 옅게', 'Reduce dimming at night'))}
                {@render toggle('weather', t('날씨와 입자 효과', 'Weather and particles'))}
                {#if config.weather}{@render slide('strength', t('날씨 강도', 'Weather intensity'), 0, 150)}{/if}
                <label class="vn-field"
                    >{t('해상도', 'Resolution')}
                    <select
                        value={config.quality}
                        onchange={(e) => change({ quality: e.currentTarget.value as StageSettings['quality'] })}
                    >
                        <option value="auto">{t('기기 맞춤', 'Automatic')}</option>
                        <option value="economy">{t('절전', 'Economy')}</option>
                        <option value="high">{t('고화질', 'High')}</option>
                        <option value="ultra">{t('최고 화질 · 최대 4K', 'Ultra · up to 4K')}</option>
                    </select>
                </label>
                <p class="st-muted">
                    {t(
                        '세로 화면은 장소마다 중심을 다시 잡아요. 높은 해상도에선 전력 사용량이 늘어날 수 있어요.',
                        'Portrait scenes are reframed for the subject. Higher resolutions can use more power.'
                    )}
                </p>
                {@render slide('fps', t('초당 프레임', 'Frame rate'), 6, 30, ' fps', 3)}
                {@render slide('speed', t('움직임 속도', 'Motion speed'), 25, 200, '%', 5)}
                {@render slide('zoom', t('확대', 'Zoom'), 100, 220)}
                <button onclick={() => change({ focus: config.focus < 0 ? 256 : -1 })}>
                    {#if config.focus < 0}{t('가로 위치 직접 조절', 'Adjust horizontal framing')}{:else}<RotateCcwIcon
                            size={14}
                        />{t('추천 구도로', 'Reset crop')}{/if}
                </button>
                {#if config.focus >= 0}{@render slide('focus', t('가로 중심', 'Focus'), 0, 512, '')}{/if}
            {/if}
        {:else}
            <p class="st-muted">
                {t(
                    '이 기기의 비주얼노벨에서만 꺼져 있어요. 저장한 배경 설정은 그대로 남아요.',
                    'Pixel scenery is off in visual novels on this device. Your scene choices are preserved.'
                )}
            </p>
        {/if}
    </div>
    <div class="vn-group">
        <h3><ApertureIcon size={16} />{t('무대 바탕', 'Stage backdrop')}</h3>
        <label class="vn-field"
            >{t('기본 바탕', 'Base layer')}
            <select
                value={config.backdrop}
                onchange={(e) => change({ backdrop: e.currentTarget.value as StageSettings['backdrop'] })}
            >
                <option value="dark">{t('기본 무대', 'Theme')}</option>
                <option value="asset">{t('봇 배경', 'Character asset')}</option>
                <option value="illustration">{t('최근 삽화', 'Latest illustration')}</option>
            </select>
        </label>
        {#if config.backdrop === 'asset'}
            <label class="vn-field"
                >{t('이미지', 'Image')}
                <select value={config.backdropAsset} onchange={(e) => change({ backdropAsset: e.currentTarget.value })}>
                    <option value="">{t('기본 배경 찾기', 'Find default backdrop')}</option>
                    {#each assets as name}<option value={name}>{name}</option>{/each}
                </select>
            </label>
            {#if !assets.length}<p class="st-muted">
                    {t('사용할 수 있는 봇 배경이 없어요.', 'This character has no image assets.')}
                </p>{/if}
        {/if}
        {#if config.backdrop !== 'dark'}{@render slide(
                'backgroundY',
                t('그림 세로 위치', 'Image position'),
                0,
                100
            )}{/if}
        {@render toggle('grading', t('배경 보정', 'Backdrop effects'))}
        {#if config.grading}
            {@render slide('dim', t('배경 어둡기', 'Background dimming'), 0, 100)}
            {@render slide('blur', t('흐림', 'Blur'), 0, 12, 'px', 0.5)}
            {@render slide('vignette', t('가장자리 그늘', 'Vignette'), 0, 100)}
        {/if}
        {@render toggle('letterbox', t('영화 화면 비율', 'Letterbox'))}
        {#if config.letterbox}
            {@render slide('bars', t('띠 높이', 'Bar height'), 2, 16)}
            {@render slide('feather', t('경계 흐림', 'Edge softness'), 0, 40, 'px')}
        {/if}
    </div>
</div>
