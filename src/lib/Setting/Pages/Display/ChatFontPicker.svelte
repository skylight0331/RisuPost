<script lang="ts">
    import { CheckIcon, RotateCcwIcon, Trash2Icon, TypeIcon, UploadIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import {
        CHAT_FONT_PRESETS,
        SYSTEM_FONT_SUGGESTIONS,
        chatFont,
        removeUploadedChatFont,
        resetChatFont,
        resolveChatFontCss,
        setChatCustomFontName,
        setChatFontPreset,
        setChatFontWeight,
        uploadChatFont,
        type ChatFontPresetId,
        type ChatFontWeight,
    } from 'src/ts/gui/chatFont.svelte'

    const isKo = $derived(DBState.db.language === 'ko')
    const t = (ko: string, en: string) => (isKo ? ko : en)

    let fileInput = $state<HTMLInputElement>()
    let uploading = $state(false)
    let uploadError = $state('')

    const activeCss = $derived(resolveChatFontCss(chatFont))
    const activeWeight = $derived(chatFont.weight === 'auto' ? undefined : chatFont.weight)
    const isCustomized = $derived(chatFont.preset !== 'theme' || chatFont.weight !== 'auto')

    const weights: { value: ChatFontWeight; labelKo: string; labelEn: string }[] = [
        { value: 'auto', labelKo: '기본', labelEn: 'Auto' },
        { value: 300, labelKo: '가늘게', labelEn: 'Light' },
        { value: 400, labelKo: '보통', labelEn: 'Regular' },
        { value: 500, labelKo: '약간 굵게', labelEn: 'Medium' },
        { value: 600, labelKo: '굵게', labelEn: 'SemiBold' },
    ]

    async function handleFileChange(event: Event) {
        const input = event.currentTarget as HTMLInputElement
        const file = input.files?.[0]
        input.value = ''
        if (!file) return
        uploading = true
        uploadError = ''
        try {
            await uploadChatFont(file)
        } catch {
            uploadError = t(
                '글꼴 파일을 불러올 수 없습니다. 24MB 이하의 .ttf, .otf, .woff, .woff2 파일을 선택해 주세요.',
                'Could not load the font file. Choose a .ttf, .otf, .woff, or .woff2 file up to 24 MB.'
            )
        } finally {
            uploading = false
        }
    }

    function selectPreset(id: ChatFontPresetId) {
        uploadError = ''
        setChatFontPreset(id)
    }
</script>

<div class="flex flex-col gap-3 py-4 border-t border-darkborderc">
    <div class="flex items-start justify-between gap-2">
        <div class="flex flex-col min-w-0">
            <span class="text-sm font-medium text-textcolor inline-flex items-center gap-1.5">
                <TypeIcon size={15} class="text-primary shrink-0" />
                {t('채팅 글꼴', 'Chat Font')}
            </span>
            <p class="text-xs text-textcolor2 mt-0.5">
                {t(
                    '채팅 본문에만 적용됩니다. 클래식·New UI 테마 모두 반영되며 코드 블록과 메뉴 UI는 유지됩니다. (이 기기에 저장)',
                    'Applies to chat messages across both Classic and New UI themes while keeping code blocks and app chrome intact. Saved per device.'
                )}
            </p>
        </div>
        {#if isCustomized}
            <button
                type="button"
                class="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-darkborderc bg-darkbg hover:border-primary/60 text-xs text-textcolor2 hover:text-textcolor cursor-pointer transition-colors"
                onclick={() => {
                    uploadError = ''
                    resetChatFont()
                }}
            >
                <RotateCcwIcon size={12} />
                {t('초기화', 'Reset')}
            </button>
        {/if}
    </div>

    <!-- Preset grid -->
    <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
        {#each CHAT_FONT_PRESETS as preset (preset.id)}
            {@const active = chatFont.preset === preset.id}
            <button
                type="button"
                aria-pressed={active}
                class="text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer flex flex-col gap-0.5 min-w-0 {active
                    ? 'border-primary bg-primary/15 text-textcolor'
                    : 'border-darkborderc bg-darkbg/50 hover:border-primary/50 text-textcolor'}"
                onclick={() => selectPreset(preset.id)}
            >
                <span class="text-xs font-semibold flex items-center justify-between gap-1 truncate">
                    <span class="truncate" style:font-family={preset.stack || undefined}>
                        {isKo ? preset.labelKo : preset.labelEn}
                    </span>
                    {#if active}<CheckIcon size={13} class="text-primary shrink-0" />{/if}
                </span>
                <span class="text-[11px] text-textcolor2 truncate">
                    {isKo ? preset.descKo : preset.descEn}
                </span>
            </button>
        {/each}

        <!-- System custom font option -->
        <button
            type="button"
            aria-pressed={chatFont.preset === 'system'}
            class="text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer flex flex-col gap-0.5 min-w-0 {chatFont.preset === 'system'
                ? 'border-primary bg-primary/15 text-textcolor'
                : 'border-darkborderc bg-darkbg/50 hover:border-primary/50 text-textcolor'}"
            onclick={() => selectPreset('system')}
        >
            <span class="text-xs font-semibold flex items-center justify-between gap-1 truncate">
                <span class="truncate">{t('시스템 글꼴 직접 입력', 'Installed Font')}</span>
                {#if chatFont.preset === 'system'}<CheckIcon size={13} class="text-primary shrink-0" />{/if}
            </span>
            <span class="text-[11px] text-textcolor2 truncate">
                {chatFont.customName || t('PC·기기 설치 폰트 이름', 'Type an installed font name')}
            </span>
        </button>

        <!-- Uploaded local font file option -->
        <button
            type="button"
            aria-pressed={chatFont.preset === 'upload'}
            class="text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer flex flex-col gap-0.5 min-w-0 {chatFont.preset === 'upload'
                ? 'border-primary bg-primary/15 text-textcolor'
                : 'border-darkborderc bg-darkbg/50 hover:border-primary/50 text-textcolor'}"
            onclick={() => {
                if (chatFont.uploadedName) selectPreset('upload')
                else fileInput?.click()
            }}
        >
            <span class="text-xs font-semibold flex items-center justify-between gap-1 truncate">
                <span class="truncate inline-flex items-center gap-1">
                    <UploadIcon size={12} class="shrink-0" />
                    {t('글꼴 파일 불러오기', 'Upload Font File')}
                </span>
                {#if chatFont.preset === 'upload'}<CheckIcon size={13} class="text-primary shrink-0" />{/if}
            </span>
            <span class="text-[11px] text-textcolor2 truncate">
                {chatFont.uploadedName || '.ttf · .otf · .woff2'}
            </span>
        </button>
    </div>

    <input
        bind:this={fileInput}
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        class="hidden"
        onchange={handleFileChange}
    />

    <!-- System font input & quick suggestions -->
    {#if chatFont.preset === 'system'}
        <div class="flex flex-col gap-2 p-3 rounded-xl border border-darkborderc bg-darkbg/40">
            <label class="flex flex-col gap-1">
                <span class="text-xs text-textcolor2">
                    {t('기기에 설치된 글꼴 이름 (쉼표로 보조 글꼴 지정 가능)', 'Installed font name(s), comma-separated')}
                </span>
                <input
                    type="text"
                    maxlength="180"
                    class="w-full rounded-lg border border-darkborderc bg-bgcolor px-3 py-1.5 text-sm text-textcolor focus:outline-hidden focus:border-primary"
                    placeholder={t('예: RIDIBatang, KoPubWorldBatang, 맑은 고딕', 'e.g. RIDIBatang, Georgia')}
                    value={chatFont.customName}
                    oninput={(e) => setChatCustomFontName((e.currentTarget as HTMLInputElement).value)}
                />
            </label>
            <div class="flex flex-wrap gap-1">
                {#each SYSTEM_FONT_SUGGESTIONS as suggestion (suggestion)}
                    <button
                        type="button"
                        class="px-2 py-0.5 rounded-md border text-[11px] cursor-pointer transition-colors {chatFont.customName === suggestion
                            ? 'border-primary bg-primary/15 text-primary font-semibold'
                            : 'border-darkborderc bg-bgcolor text-textcolor2 hover:text-textcolor'}"
                        onclick={() => setChatCustomFontName(suggestion)}
                    >
                        {suggestion}
                    </button>
                {/each}
            </div>
        </div>
    {/if}

    <!-- Uploaded font controls -->
    {#if chatFont.preset === 'upload' || chatFont.uploadedName}
        <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-darkborderc bg-darkbg/40 text-xs">
            <div class="min-w-0 flex flex-col">
                <span class="text-textcolor font-medium truncate">
                    {chatFont.uploadedName || t('불러온 글꼴 파일 없음', 'No font file loaded')}
                </span>
                <span class="text-[11px] text-textcolor2">
                    {t('오프라인에서도 동작하며 이 기기에만 보관됩니다.', 'Works offline and is stored on this device only.')}
                </span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
                <button
                    type="button"
                    disabled={uploading}
                    class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-darkborderc bg-bgcolor hover:border-primary/60 text-textcolor cursor-pointer disabled:opacity-50"
                    onclick={() => fileInput?.click()}
                >
                    <UploadIcon size={12} />
                    {uploading ? t('불러오는 중…', 'Loading…') : chatFont.uploadedName ? t('파일 교체', 'Replace') : t('파일 선택', 'Choose file')}
                </button>
                {#if chatFont.uploadedName}
                    <button
                        type="button"
                        class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-darkborderc bg-bgcolor hover:border-draculared text-textcolor2 hover:text-draculared cursor-pointer"
                        title={t('불러온 글꼴 삭제', 'Remove uploaded font')}
                        onclick={() => void removeUploadedChatFont()}
                    >
                        <Trash2Icon size={12} />
                        {t('삭제', 'Remove')}
                    </button>
                {/if}
            </div>
        </div>
    {/if}

    {#if uploadError}
        <p class="text-xs text-draculared" role="alert">{uploadError}</p>
    {/if}

    <!-- Weight control -->
    <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span class="text-xs text-textcolor2">{t('글꼴 굵기', 'Font Weight')}</span>
        <div class="flex flex-wrap gap-1">
            {#each weights as item (item.value)}
                <button
                    type="button"
                    aria-pressed={chatFont.weight === item.value}
                    class="px-2 py-1 rounded-lg border text-[11px] cursor-pointer transition-colors {chatFont.weight === item.value
                        ? 'border-primary bg-primary/15 text-primary font-semibold'
                        : 'border-darkborderc bg-darkbg/40 text-textcolor2 hover:text-textcolor'}"
                    onclick={() => setChatFontWeight(item.value)}
                >
                    {isKo ? item.labelKo : item.labelEn}
                </button>
            {/each}
        </div>
    </div>

    <!-- Live chat preview -->
    <div class="rounded-xl border border-darkborderc bg-darkbg/60 p-3.5 flex flex-col gap-1.5">
        <span class="text-[11px] text-textcolor2">{t('미리보기', 'Preview')}</span>
        <div
            class="chat-font-preview text-sm leading-relaxed text-textcolor flex flex-col gap-1.5"
            style:--preview-font={activeCss || 'var(--risu-font-family)'}
            style:font-weight={activeWeight}
        >
            <p class="m-0">
                {t(
                    '창문 너머로 저녁 노을이 길게 번졌다. 찻잔에서 올라오는 김이 조용히 흩어졌다.',
                    'The late afternoon glow stretched across the windowpane as steam curled softly from the cup.'
                )}
            </p>
            <p class="m-0">
                <span style:color="var(--FontColorQuote2, inherit)">
                    {t('“잠시만 기다려 줘. 곧 돌아올게.”', '"Wait just a moment. I will be right back."')}
                </span>
                <em class="ml-1" style:color="var(--FontColorItalic, inherit)">
                    {t('그녀는 옅게 웃으며 문을 닫았다.', 'She smiled faintly and closed the door.')}
                </em>
            </p>
            <p class="m-0 text-xs text-textcolor2">
                <strong>{t('강조 텍스트', 'Bold text')}</strong> ·
                <code class="px-1.5 py-0.5 rounded bg-bgcolor border border-darkborderc text-[11px]">code_block()</code>
            </p>
        </div>
    </div>
</div>

<style>
    .chat-font-preview,
    .chat-font-preview p,
    .chat-font-preview span,
    .chat-font-preview em,
    .chat-font-preview strong {
        font-family: var(--preview-font);
    }
    .chat-font-preview code {
        font-family: var(--rp-mono, ui-monospace, 'Cascadia Mono', Consolas, 'D2Coding', monospace);
    }
</style>
