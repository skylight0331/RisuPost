<script lang="ts">
    import { AlertTriangleIcon, Settings2Icon, SparklesIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { getShownCharacter, getShownChat } from 'src/ts/storage/database.svelte'
    import { trackChatForSave } from 'src/ts/storage/saveLoop.svelte'
    import { artSupport, providers } from 'src/ts/postTools/illustrations'
    import {
        inspectNaiSampling,
        isNaiV5,
        isNaiV5Medium,
        preciseSupported,
        recommendedNaiSampling
    } from 'src/ts/postTools/artReference'
    import { supportsPortraits } from 'src/ts/postTools/artCast'

    let { openProviderDetails }: { openProviderDetails: () => void } = $props()
    const lang = $derived(DBState.db.language)
    const t = (a: string, b: string) => lang === 'ko' ? a : b
    const tx = (k: string, en: string, ja: string, zh: string) =>
        lang === 'ko' ? k : lang === 'ja' ? ja : (lang === 'cn' || lang === 'zh-Hant') ? zh : en
    const provider = $derived(DBState.db.sdProvider || '')
    const support = $derived(artSupport(provider))
    const v5 = $derived(isNaiV5(DBState.db.NAIImgModel))
    const v5Medium = $derived(isNaiV5Medium(DBState.db.NAIImgModel))
    const models = [
        ['nai-diffusion-5-full','V5 Full'], ['nai-diffusion-5-full-medium','V5 Full (Medium Effort)'], ['nai-diffusion-5-curated','V5 Curated'],
        ['nai-diffusion-4-5-full','V4.5 Full'], ['nai-diffusion-4-5-curated','V4.5 Curated'],
        ['nai-diffusion-4-full','V4 Full'], ['nai-diffusion-4-curated-preview','V4 Curated'],
        ['nai-diffusion-3','V3'], ['nai-diffusion-furry-3','Furry V3'], ['nai-diffusion-2','V2'],
    ]
    const v4Samplers = [
        ['k_euler_ancestral', 'Euler Ancestral'],
        ['k_dpmpp_2s_ancestral', 'DPM++ 2S Ancestral'],
        ['k_dpmpp_2m_sde', 'DPM++ 2M SDE'],
        ['k_euler', 'Euler'],
        ['k_dpmpp_2m', 'DPM++ 2M'],
        ['k_dpmpp_sde', 'DPM++ SDE'],
    ] as const
    const noiseSchedules = ['karras', 'native', 'exponential', 'polyexponential'] as const
    const separate = $derived(supportsPortraits(provider, DBState.db.NAIImgModel))
    const naiWarnings = $derived(
        provider === 'novelai' ? inspectNaiSampling(DBState.db.NAIImgModel, DBState.db.NAIImgConfig) : []
    )
    const recommended = $derived(recommendedNaiSampling(DBState.db.NAIImgModel))
    function applyRecommended() {
        const preset = recommendedNaiSampling(DBState.db.NAIImgModel)
        DBState.db.NAIImgConfig.steps = preset.steps
        DBState.db.NAIImgConfig.scale = preset.scale
        DBState.db.NAIImgConfig.cfg_rescale = preset.cfg_rescale
        DBState.db.NAIImgConfig.sampler = preset.sampler
        DBState.db.NAIImgConfig.noise_schedule = preset.noise_schedule
        const activeChar = getShownCharacter()
        const activeChat = getShownChat()
        if (
            activeChar &&
            activeChat?.postArt?.look &&
            typeof activeChat.postArt.look.guidance === 'number' &&
            activeChat.postArt.look.guidance < 1.5
        ) {
            activeChat.postArt.look.guidance = undefined
            trackChatForSave(activeChar.chaId, activeChat.id)
        }
    }
</script>

{#snippet numberField(title: string, value: number, change: (value: number) => void, max: number, min = 0, step = 1, disabled = false)}
    <label>{title}
        <input type="number" {value} {min} {max} {step} {disabled} onchange={e => {
            const input = e.currentTarget
            if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) input.value = String(value)
            else change(input.valueAsNumber)
        }}/>
    </label>
{/snippet}

<div class="vflow provider">
    <div class="line spread">
        <div class="flexible">
            <h3>{tx('이미지 제공자','Image provider','画像プロバイダー','图像提供商')}</h3>
            <p class="sub">{t('내장 삽화와 일반 이미지 생성에 함께 적용됩니다.', 'These settings apply to illustrations and regular image generation.')}</p>
        </div>
        <select bind:value={DBState.db.sdProvider} aria-label={t('이미지 제공자','Image provider')}>
            <option value="">{tx('미설정','Not configured','未設定','未配置')}</option>
            {#each Object.entries(providers) as [id,label]}
                {#if id !== 'comfy' || provider === 'comfy'}
                    <option value={id}>{label}</option>
                {/if}
            {/each}
        </select>
    </div>
    {#if provider}
        <div class="line capabilities">
            {#each [
                [support.seed,t('시드','Seed')], [support.shape,t('비율','Orientation')],
                [support.negative,t('제외 요소','Negative prompt')], [support.reference,t('참조 그림','Reference')],
                [support.sampling,t('샘플링','Sampling')], [separate,t('인물별 프롬프트','Character prompts')],
                [provider === 'novelai' && preciseSupported(DBState.db.NAIImgModel), t('캐릭터 참조','Character reference')]
            ] as feature}
                {#if feature[0]}<span>{feature[1]}</span>{/if}
            {/each}
        </div>
        {#if provider === 'novelai'}
            <div class="line spread">
                <div class="flexible">
                    <h4>{t('NovelAI 모델','NovelAI model')}</h4>
                    <p class="sub">{t('인물별 프롬프트와 참조 이미지는 등장인물 탭에서 설정합니다.', 'Configure character prompts and reference images in Cast.')}</p>
                </div>
                <select bind:value={DBState.db.NAIImgModel} aria-label={t('NovelAI 모델','NovelAI model')}>
                    {#if !models.some(([id]) => id === DBState.db.NAIImgModel)}
                        <option value={DBState.db.NAIImgModel}>{DBState.db.NAIImgModel || t('미설정','Not configured')}</option>
                    {/if}
                    {#each models as [id, label]}
                        <option value={id}>NovelAI {label}</option>
                    {/each}
                </select>
            </div>
            <div class="numbers">
                {@render numberField(t('너비','Width'), DBState.db.NAIImgConfig.width, v => DBState.db.NAIImgConfig.width = v, 2048, 64, 64)}
                {@render numberField(t('높이','Height'), DBState.db.NAIImgConfig.height, v => DBState.db.NAIImgConfig.height = v, 2048, 64, 64)}
                {@render numberField(t('단계 수 (Steps)','Steps'), v5Medium ? 14 : DBState.db.NAIImgConfig.steps, v => DBState.db.NAIImgConfig.steps = v, 50, 1, 1, v5Medium)}
                {@render numberField(t('CFG 강도 (Scale)','CFG Scale'), DBState.db.NAIImgConfig.scale, v => DBState.db.NAIImgConfig.scale = v, v5 ? 10 : 30, v5 ? 0.1 : 0, 0.1)}
            </div>
            <div class="numbers nai-extra">
                {@render numberField(t('CFG Rescale (0~1)','CFG Rescale'), v5Medium ? 0 : (DBState.db.NAIImgConfig.cfg_rescale ?? 0), v => DBState.db.NAIImgConfig.cfg_rescale = v, 1, 0, 0.05, v5Medium)}
                <label>{t('샘플러','Sampler')}
                    <select bind:value={DBState.db.NAIImgConfig.sampler} disabled={v5Medium}>
                        {#each v4Samplers as [id, label]}
                            <option value={id}>{label}</option>
                        {/each}
                    </select>
                </label>
                <label>{t('노이즈 스케줄','Noise schedule')}
                    <select bind:value={DBState.db.NAIImgConfig.noise_schedule}>
                        {#each noiseSchedules as id}
                            <option value={id}>{id}</option>
                        {/each}
                    </select>
                </label>
                <div class="preset-cell">
                    <span>{t('추천 샘플링','Recommended')}</span>
                    <button type="button" class="pick" onclick={applyRecommended}>
                        <SparklesIcon size={14}/>{t('권장값 적용','Apply preset')}
                    </button>
                </div>
            </div>
            {#if v5Medium}
                <p class="sub">{t('V5 Full (Medium Effort)는 14단계·Euler Ancestral·기본 품질/UC 프리셋으로 빠르게 생성합니다.', 'V5 Full (Medium Effort) runs with 14 steps, Euler Ancestral, and built-in quality/UC presets.')}</p>
            {:else}
                <p class="sub">{t('NovelAI V4.5/V5 권장: 단계 수 23~28 · CFG 강도(Scale) 4.5~6.5 · CFG Rescale 0~0.5', 'NovelAI V4.5/V5 recommended: Steps 23–28 · CFG Scale 4.5–6.5 · CFG Rescale 0–0.5')}</p>
            {/if}
            {#if naiWarnings.length}
                <div class="sampling-warn" role="alert">
                    <div class="line spread">
                        <strong class="line"><AlertTriangleIcon size={15}/>{t('샘플링 설정을 확인해 주세요','Check your sampling values')}</strong>
                        <button type="button" class="solid" onclick={applyRecommended}>
                            {t(`권장값 적용 (${recommended.steps}단계 · CFG ${recommended.scale} · Rescale ${recommended.cfg_rescale})`, `Apply recommended (${recommended.steps} steps · CFG ${recommended.scale} · Rescale ${recommended.cfg_rescale})`)}
                        </button>
                    </div>
                    {#each naiWarnings as w}
                        {#if w.kind === 'low_scale'}
                            <p>{t(`현재 CFG 강도(Scale)가 ${w.value}로 너무 낮습니다. 1.5 미만(특히 1 미만)이면 프롬프트가 제대로 반영되지 않아 그림이 뭉개지거나 추상적으로 깨집니다. 권장값은 4.5~6.5이며, 0~1 소수점은 CFG Rescale 항목입니다.`, `CFG Scale is ${w.value} (below 1.5). Values under 1.0 cancel prompt guidance and produce melted/abstract output. Recommended CFG Scale is 4.5–6.5; use CFG Rescale for 0–1 values.`)}</p>
                        {:else if w.kind === 'high_rescale'}
                            <p>{t(`CFG Rescale(${w.value})이 0.75보다 높으면 색감이 탁해지거나 선이 뭉개질 수 있습니다. 권장값은 0~0.5입니다.`, `CFG Rescale (${w.value}) above 0.75 can wash out colors and soften details. Recommended: 0–0.5.`)}</p>
                        {:else if w.kind === 'low_steps'}
                            <p>{t(`단계 수(${w.value})가 15 미만이면 디테일이 크게 떨어질 수 있습니다. 권장값은 23~28입니다.`, `Steps (${w.value}) below 15 can severely reduce detail. Recommended: 23–28.`)}</p>
                        {/if}
                    {/each}
                </div>
            {/if}
        {:else if provider === 'webui' || provider === 'fal'}
            <div class="numbers">
                {@render numberField(t('너비','Width'), DBState.db.sdConfig.width, v => DBState.db.sdConfig.width = v, 2048, 64)}
                {@render numberField(t('높이','Height'), DBState.db.sdConfig.height, v => DBState.db.sdConfig.height = v, 2048, 64)}
                {#if provider === 'webui'}
                    {@render numberField(t('단계 수','Steps'), DBState.db.sdSteps, v => DBState.db.sdSteps = v, 100, 1)}
                    {@render numberField(t('강도','Guidance'), DBState.db.sdCFG, v => DBState.db.sdCFG = v, 30, 0, 0.1)}
                {/if}
            </div>
        {/if}
    {/if}
    <div class="line spread provider-actions">
        <p class="sub flexible">{tx('API 키, 모델, 주소와 참조 이미지는 상세 설정에서 변경합니다.', 'Manage API keys, models, endpoints and references in provider details.', 'APIキーやモデル、参照画像は詳細設定から変更できます。', '在详细设置中配置 API 密钥、模型、端点和参考图。')}</p>
        <button onclick={openProviderDetails}><Settings2Icon size={15}/>{tx('상세 설정 열기', 'Provider details', '詳細設定を開く', '打开详细设置')}</button>
    </div>
</div>

<style>
    .provider { container-type:inline-size }
    .provider .line select { width:min(215px,100%) }
    .provider-actions { border-top:1px solid var(--edge); padding-top:16px; margin-top:6px }
    .capabilities span { background:var(--tint); color:var(--accent-ink); padding:4px 9px; font-size:12px; border-radius:6px }
    .numbers { display:grid; gap:12px; grid-template-columns:repeat(4,minmax(0,1fr)); align-items:end }
    .nai-extra select { width:100% }
    .preset-cell { display:grid; gap:6px; font-size:13px; color:var(--soft) }
    .preset-cell button { width:100%; justify-content:center }
    .sampling-warn { display:grid; gap:8px; padding:12px 14px; border-radius:12px; border:1px solid color-mix(in srgb, #e5484d 55%, var(--edge)); background:color-mix(in srgb, #e5484d 10%, var(--surface)); font-size:13px; line-height:1.5 }
    .sampling-warn strong { color:#e5484d }
    .sampling-warn p { margin:0; color:var(--ink) }
    @container(max-width:620px) { .numbers { grid-template-columns:repeat(2,minmax(0,1fr)) } }
    @container(max-width:400px) { .provider .line select { width:100% } }
</style>
