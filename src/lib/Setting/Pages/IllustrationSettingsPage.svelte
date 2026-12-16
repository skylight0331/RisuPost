<script lang="ts">
    import { ExternalLinkIcon, PaletteIcon, SlidersHorizontalIcon } from '@lucide/svelte'
    import SettingPage from 'src/lib/UI/GUI/SettingPage.svelte'
    import SettingTabs from 'src/lib/UI/GUI/SettingTabs.svelte'
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'
    import SelectInput from 'src/lib/UI/GUI/SelectInput.svelte'
    import OptionInput from 'src/lib/UI/GUI/OptionInput.svelte'
    import NumberInput from 'src/lib/UI/GUI/NumberInput.svelte'
    import ArtDirection from 'src/lib/PostTools/ArtDirection.svelte'
    import { DBState, OtherBotsSubmenuIndex, selectedCharID } from 'src/ts/stores.svelte'
    import { getShownChat } from 'src/ts/storage/database.svelte'
    import { requestImmediateSave } from 'src/ts/globalApi.svelte'
    import { artSupport, normalizeLook, providers, type IllustrationLook } from 'src/ts/postTools/illustrations'
    import { artPresets, type ArtPreset } from 'src/ts/postTools/artStudio'
    import { openPostPanel } from 'src/ts/postTools/panel'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { notifySuccess } from 'src/ts/alert'
    import { language } from 'src/lang'

    const lang = $derived(DBState.db.language)
    const ko = $derived(lang === 'ko')
    const tx = (k: string, en: string, ja: string, zh: string) =>
        lang === 'ko' ? k : lang === 'ja' ? ja : (lang === 'cn' || lang === 'zh-Hant') ? zh : en

    let tab = $state(0)

    const char = $derived($selectedCharID >= 0 ? DBState.db.characters[$selectedCharID] : undefined)
    const chat = $derived(char ? getShownChat() : undefined)
    const support = $derived(artSupport(DBState.db.sdProvider || ''))

    let look = $state<IllustrationLook>(normalizeLook())
    let presets = $state<ArtPreset[]>([])

    $effect(() => {
        if (chat?.postArt) {
            look = normalizeLook(chat.postArt.look)
            presets = artPresets(chat.postArt.presets)
        } else {
            look = normalizeLook()
            presets = []
        }
    })

    function saveChatLook() {
        if (!chat) return
        chat.postArt = {
            ...(chat.postArt ?? { items: [] }),
            look: normalizeLook(look),
            presets,
        }
        void requestImmediateSave()
        notifySuccess(tx('채팅 기본 삽화 설정을 저장했습니다.', 'Saved chat default illustration look.', 'チャットのデフォルト挿絵設定を保存しました。', '已保存聊天默认插画风格设置。'))
    }

    function setPresets(next: ArtPreset[]) {
        presets = next
        if (!chat) return
        chat.postArt = {
            ...(chat.postArt ?? { items: [] }),
            presets: next,
        }
        void requestImmediateSave()
    }

    function openProviderDetails() {
        OtherBotsSubmenuIndex.set(3)
        openSettings(SettingsRoute.OtherBots)
    }
</script>

<SettingPage title={tx('삽화', 'Illustration', '挿絵', '插画')}>
    <SettingTabs
        tabs={[
            { label: tx('화풍 · 연출', 'Style & Direction', '画風・演出', '画风与构图'), value: 0 },
            { label: tx('이미지 프로바이더', 'Image Provider', '画像プロバイダー', '图像提供商'), value: 1 },
        ]}
        bind:selected={tab}
    />

    {#if tab === 0}
        <div class="flex flex-col gap-4 mt-4">
            <div class="rounded-xl border border-darkborderc bg-darkbg/60 p-4 flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-start gap-2.5">
                    <PaletteIcon size={20} class="text-primary shrink-0 mt-0.5" />
                    <div>
                        <h3 class="text-sm font-bold text-textcolor">{tx('내장 삽화 스튜디오', 'Built-in Illustration Studio', '内蔵挿絵スタジオ', '内置插画工作室')}</h3>
                        <p class="text-xs text-textcolor2 mt-0.5">
                            {tx('현재 이미지 프로바이더:', 'Current image provider:', '現在の画像プロバイダー:', '当前图像提供商:')}
                            <strong class="text-textcolor">{providers[DBState.db.sdProvider] || tx('미설정', 'Not configured', '未設定', '未配置')}</strong>
                        </p>
                    </div>
                </div>
                <div class="flex items-center gap-2">
                    {#if char}
                        <ShButton size="sm" variant="primary" onclick={() => openPostPanel('illustration')}>
                            <ExternalLinkIcon size={14} />
                            {tx('삽화 스튜디오 열기', 'Open Illustration Studio', '挿絵スタジオを開く', '打开插画工作室')}
                        </ShButton>
                    {/if}
                    <ShButton size="sm" variant="outline" onclick={openProviderDetails}>
                        <SlidersHorizontalIcon size={14} />
                        {tx('프로바이더 상세 설정', 'Provider Details', 'プロバイダー詳細', '提供商详细设置')}
                    </ShButton>
                </div>
            </div>

            {#if char && chat}
                <div class="rounded-xl border border-darkborderc bg-darkbg/40 p-4 rp-art-embed">
                    <ArtDirection
                        {ko}
                        bind:look
                        {char}
                        {presets}
                        support={{ negative: support.negative, sampling: support.sampling }}
                        save={saveChatLook}
                        {setPresets}
                    />
                </div>
            {:else}
                <div class="rounded-xl border border-darkborderc bg-darkbg/40 p-4 text-sm text-textcolor2">
                    {tx('캐릭터 채팅을 선택하면 해당 채팅의 기본 화풍, 구도, 조명, 인물 외모, 네거티브 프롬프트, 화풍 프리셋을 여기서 바로 편집할 수 있습니다.', 'Select a character chat to edit its default illustration style, camera, lighting, cast appearance, negative prompt, and look presets directly here.', 'キャラクターチャットを選択すると、デフォルトの画風・構図・照明・登場人物・ネガティブプロンプト・プリセットをここで直接編集できます。', '选择任意角色聊天后，即可在此直接编辑默认画风、构图、光线、角色外观、负面提示词与画风预设。')}
                </div>
            {/if}
        </div>
    {:else}
        <div class="flex flex-col gap-4 mt-4 rounded-xl border border-darkborderc bg-darkbg/50 p-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                    <div class="text-sm font-semibold text-textcolor">{language.imageGeneration} {language.provider}</div>
                    <div class="text-xs text-textcolor2">{tx('내장 삽화 기능과 이미지 생성에 사용할 프로바이더를 선택합니다.', 'Select the provider used by built-in illustrations and image generation.', '内蔵挿絵機能および画像生成に使用するプロバイダーを選択します。', '选择内置插画与图像生成所使用的提供商。')}</div>
                </div>
                <SelectInput className="w-52" size="sm" bind:value={DBState.db.sdProvider}>
                    <OptionInput value="">None</OptionInput>
                    <OptionInput value="webui">Stable Diffusion WebUI</OptionInput>
                    <OptionInput value="novelai">Novel AI</OptionInput>
                    <OptionInput value="dalle">DALL·E</OptionInput>
                    <OptionInput value="stability">Stability API</OptionInput>
                    <OptionInput value="fal">Fal.ai</OptionInput>
                    <OptionInput value="comfyui">ComfyUI</OptionInput>
                    <OptionInput value="Imagen">Imagen</OptionInput>
                    <OptionInput value="openai-compat">OpenAI Compatible</OptionInput>
                    <OptionInput value="wavespeed">WaveSpeedAI</OptionInput>
                </SelectInput>
            </div>

            {#if DBState.db.sdProvider}
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-darkborderc/60">
                    <label class="flex flex-col gap-1 text-xs text-textcolor2">
                        <span>Width</span>
                        <NumberInput className="w-full" size="sm" padding min={64} max={2048} bind:value={DBState.db.sdConfig.width} />
                    </label>
                    <label class="flex flex-col gap-1 text-xs text-textcolor2">
                        <span>Height</span>
                        <NumberInput className="w-full" size="sm" padding min={64} max={2048} bind:value={DBState.db.sdConfig.height} />
                    </label>
                    <label class="flex flex-col gap-1 text-xs text-textcolor2">
                        <span>Steps</span>
                        <NumberInput className="w-full" size="sm" padding min={1} max={100} bind:value={DBState.db.sdSteps} />
                    </label>
                    <label class="flex flex-col gap-1 text-xs text-textcolor2">
                        <span>CFG Scale</span>
                        <NumberInput className="w-full" size="sm" padding min={0} max={20} bind:value={DBState.db.sdCFG} />
                    </label>
                </div>
            {/if}

            <div class="pt-2 border-t border-darkborderc/60 flex items-center justify-between gap-2">
                <span class="text-xs text-textcolor2">{tx('API 키, 모델, 엔드포인트 등 프로바이더별 세부 항목은 상세 설정에서 변경할 수 있습니다.', 'Configure API keys, models, and endpoints in provider details.', 'APIキーやモデル、エンドポイントはプロバイダー詳細から設定できます。', 'API 密钥、模型与端点等请在提供商详细设置中配置。')}</span>
                <ShButton size="sm" variant="primary" onclick={openProviderDetails}>
                    {tx('상세 설정 열기', 'Open Full Provider Settings', '詳細設定を開く', '打开详细设置')}
                </ShButton>
            </div>
        </div>
    {/if}
</SettingPage>

<style>
    .rp-art-embed {
        --ink: var(--risu-theme-textcolor);
        --soft: var(--risu-theme-textcolor2);
        --surface: var(--risu-theme-bgcolor);
        --inset: var(--risu-theme-darkbg);
        --edge: color-mix(in srgb, var(--risu-theme-textcolor) 16%, transparent);
        --line: color-mix(in srgb, var(--risu-theme-textcolor) 22%, transparent);
        --accent: var(--risu-theme-primary);
        --accent-ink: color-mix(in srgb, var(--risu-theme-primary) 75%, var(--risu-theme-textcolor));
        --tint: color-mix(in srgb, var(--risu-theme-primary) 16%, var(--risu-theme-bgcolor));
    }
    .rp-art-embed :global(.rp-stack) { display: flex; flex-direction: column; gap: 12px; }
    .rp-art-embed :global(.rp-row) { display: flex; align-items: center; gap: 8px; }
    .rp-art-embed :global(.rp-spread) { justify-content: space-between; }
    .rp-art-embed :global(.rp-grow) { flex: 1; min-width: 0; }
    .rp-art-embed :global(.rp-muted) { font-size: 12px; color: var(--soft); }
    .rp-art-embed :global(.rp-link) { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--edge); background: var(--surface); color: var(--ink); font-size: 12px; cursor: pointer; }
    .rp-art-embed :global(.rp-icon) { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 8px; border: 1px solid var(--edge); background: var(--surface); color: var(--soft); cursor: pointer; }
    .rp-art-embed :global(.rp-picked) { border-color: var(--accent) !important; background: var(--tint) !important; }
    .rp-art-embed :global(input),
    .rp-art-embed :global(select),
    .rp-art-embed :global(textarea) { border-radius: 8px; border: 1px solid var(--edge); background: var(--surface); color: var(--ink); padding: 6px 10px; font-size: 13px; }
</style>
