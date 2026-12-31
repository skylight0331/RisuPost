<script lang="ts">
    import { BookOpenIcon, Maximize2Icon, Minimize2Icon, RotateCcwIcon, UploadIcon, XIcon } from '@lucide/svelte'
    import { onMount } from 'svelte'
    import { alertStore, DBState } from 'src/ts/stores.svelte'
    import { isMenuOpen } from 'src/lib/UI/ContextMenu/contextMenu.svelte'
    import { readingMode, applyReadingMode, updateReadingMode, resetReadingMode, type ReadingProfilePreset } from 'src/ts/gui/readingMode.svelte'
    import {
        CHAT_FONT_PRESETS,
        applyChatFont,
        chatFont,
        setChatCustomFontName,
        setChatFontPreset,
        uploadChatFont,
        type ChatFontPresetId,
    } from 'src/ts/gui/chatFont.svelte'

    interface Props {
        open: boolean
    }
    let { open = $bindable(false) }: Props = $props()

    const isKo = $derived(DBState.db.language === 'ko')
    let fontFileInput = $state<HTMLInputElement>()
    let fontUploadError = $state('')

    onMount(() => {
        applyReadingMode()
        applyChatFont()
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return
            if (open) {
                e.preventDefault()
                open = false
                return
            }
            if (readingMode.immersion && !isMenuOpen() && !$alertStore?.type) {
                updateReadingMode({ immersion: false })
            }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    })

    async function onQuickFontUpload(e: Event) {
        const input = e.currentTarget as HTMLInputElement
        const file = input.files?.[0]
        input.value = ''
        if (!file) return
        fontUploadError = ''
        try {
            await uploadChatFont(file)
        } catch {
            fontUploadError = isKo ? 'ttf/otf/woff2 파일(24MB 이하)만 가능합니다.' : 'Use .ttf/.otf/.woff2 up to 24 MB.'
        }
    }

    const profiles: { id: ReadingProfilePreset; labelKo: string; labelEn: string }[] = [
        { id: 'classic', labelKo: '기본', labelEn: 'Classic' },
        { id: 'amoled', labelKo: 'AMOLED 블랙', labelEn: 'AMOLED' },
        { id: 'sepia', labelKo: '세피아 종이', labelEn: 'Sepia' },
    ]
</script>

{#if readingMode.immersion}
        <button
            type="button"
            class="fixed top-3 right-3 z-[110] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-darkborderc bg-bgcolor/95 text-xs text-textcolor shadow-lg hover:border-primary cursor-pointer transition-colors"
            onclick={() => updateReadingMode({ immersion: false })}
            title="Esc"
        >
            <Minimize2Icon size={14} class="text-primary" />
            <span>{isKo ? '몰입 모드 종료' : 'Exit immersion'}</span>
        </button>
    {/if}

    {#if open}
        <button
            type="button"
            aria-label="Close"
            class="fixed inset-0 z-40 bg-transparent cursor-default"
            onclick={() => { open = false }}
        ></button>
        <div role="dialog" aria-label={isKo ? '소설 읽기 · 몰입 프로필' : 'Novel Reader & Immersion'} class="absolute top-2 right-3 z-50 w-80 max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain rounded-2xl border border-darkborderc bg-bgcolor/98 shadow-2xl p-3.5 flex flex-col gap-3 text-xs text-textcolor">
            <div class="flex items-center justify-between">
                <span class="font-semibold inline-flex items-center gap-1.5">
                    <BookOpenIcon size={14} class="text-primary" />
                    {isKo ? '소설 읽기 · 몰입 프로필' : 'Novel Reader & Immersion'}
                </span>
                <div class="flex items-center gap-1">
                    <button type="button" class="p-1 rounded hover:bg-darkbg text-textcolor2 hover:text-textcolor cursor-pointer" title={isKo ? '초기화' : 'Reset'} onclick={resetReadingMode}>
                        <RotateCcwIcon size={13} />
                    </button>
                    <button type="button" class="p-1 rounded hover:bg-darkbg text-textcolor2 hover:text-textcolor cursor-pointer" onclick={() => { open = false }}>
                        <XIcon size={14} />
                    </button>
                </div>
            </div>

            <button
                type="button"
                class="w-full py-2 px-3 rounded-xl border flex items-center justify-center gap-1.5 font-semibold cursor-pointer transition-colors {readingMode.immersion ? 'border-primary bg-primary text-white' : 'border-darkborderc bg-darkbg hover:border-primary/60 text-textcolor'}"
                onclick={() => { updateReadingMode({ immersion: !readingMode.immersion }); open = false }}
            >
                {#if readingMode.immersion}
                    <Minimize2Icon size={14} /><span>{isKo ? '몰입 모드 끄기' : 'Exit Immersion Mode'}</span>
                {:else}
                    <Maximize2Icon size={14} /><span>{isKo ? '1클릭 몰입 읽기 모드 켜기' : '1-Click Immersion Mode'}</span>
                {/if}
            </button>

            <div class="flex flex-col gap-1">
                <span class="text-[11px] text-textcolor2">{isKo ? '읽기 테마 프로필' : 'Reading Profile'}</span>
                <div class="grid grid-cols-3 gap-1">
                    {#each profiles as p (p.id)}
                        <button
                            type="button"
                            class="py-1.5 px-1.5 rounded-lg border text-[11px] whitespace-nowrap cursor-pointer transition-colors {readingMode.profile === p.id ? 'border-primary bg-primary/15 text-primary font-semibold' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}"
                            onclick={() => updateReadingMode({ profile: p.id })}
                        >
                            {isKo ? p.labelKo : p.labelEn}
                        </button>
                    {/each}
                </div>
            </div>

            <div class="flex flex-col gap-1.5">
                <span class="text-[11px] text-textcolor2">{isKo ? '채팅 글꼴' : 'Chat font'}</span>
                <div class="flex items-center gap-1.5">
                    <select
                        aria-label={isKo ? '채팅 글꼴' : 'Chat font'}
                        class="flex-1 min-w-0 rounded-lg border border-darkborderc bg-darkbg px-2 py-1.5 text-xs text-textcolor focus:outline-hidden focus:border-primary"
                        value={chatFont.preset}
                        onchange={(e) => {
                            fontUploadError = ''
                            const sel = e.currentTarget as HTMLSelectElement
                            const next = sel.value as ChatFontPresetId
                            if (next === 'upload' && !chatFont.uploadedName) {
                                sel.value = chatFont.preset
                                fontFileInput?.click()
                            } else {
                                setChatFontPreset(next)
                            }
                        }}
                    >
                        {#each CHAT_FONT_PRESETS as preset (preset.id)}
                            <option value={preset.id}>{isKo ? preset.labelKo : preset.labelEn}</option>
                        {/each}
                        <option value="system">{isKo ? '시스템 글꼴 직접 입력' : 'Installed font…'}</option>
                        <option value="upload">
                            {chatFont.uploadedName
                                ? `${isKo ? '내 글꼴' : 'Uploaded'}: ${chatFont.uploadedName}`
                                : isKo
                                  ? '글꼴 파일 불러오기…'
                                  : 'Upload font file…'}
                        </option>
                    </select>
                    <button
                        type="button"
                        class="shrink-0 p-1.5 rounded-lg border border-darkborderc bg-darkbg hover:border-primary/60 text-textcolor2 hover:text-textcolor cursor-pointer"
                        title={isKo ? '글꼴 파일(.ttf/.otf/.woff2) 불러오기' : 'Upload font file (.ttf/.otf/.woff2)'}
                        onclick={() => fontFileInput?.click()}
                    >
                        <UploadIcon size={13} />
                    </button>
                </div>
                <input
                    bind:this={fontFileInput}
                    type="file"
                    accept=".ttf,.otf,.woff,.woff2"
                    class="hidden"
                    onchange={onQuickFontUpload}
                />
                {#if chatFont.preset === 'system'}
                    <input
                        type="text"
                        maxlength="180"
                        class="w-full rounded-lg border border-darkborderc bg-darkbg px-2 py-1 text-xs text-textcolor focus:outline-hidden focus:border-primary"
                        placeholder={isKo ? '예: RIDIBatang, 맑은 고딕' : 'e.g. RIDIBatang, Georgia'}
                        value={chatFont.customName}
                        oninput={(e) => setChatCustomFontName((e.currentTarget as HTMLInputElement).value)}
                    />
                {/if}
                {#if fontUploadError}
                    <span class="text-[11px] text-draculared">{fontUploadError}</span>
                {/if}
            </div>

            <label class="flex flex-col gap-1">
                <div class="flex justify-between text-[11px]">
                    <span class="text-textcolor2">{isKo ? '본문 글자 배율' : 'Font scale'}</span>
                    <span class="tabular-nums">{readingMode.fontScale}%</span>
                </div>
                <input type="range" min="85" max="135" step="5" value={readingMode.fontScale} oninput={(e) => updateReadingMode({ fontScale: Number((e.currentTarget as HTMLInputElement).value) })} />
            </label>

            <label class="flex flex-col gap-1">
                <div class="flex justify-between text-[11px]">
                    <span class="text-textcolor2">{isKo ? '줄 간격' : 'Line height'}</span>
                    <span class="tabular-nums">{readingMode.lineHeight.toFixed(2)}</span>
                </div>
                <input type="range" min="1.3" max="2.1" step="0.05" value={readingMode.lineHeight} oninput={(e) => updateReadingMode({ lineHeight: Number((e.currentTarget as HTMLInputElement).value) })} />
            </label>

            <label class="flex flex-col gap-1">
                <div class="flex justify-between text-[11px]">
                    <span class="text-textcolor2">{isKo ? '본문 최대 너비' : 'Reading width'}</span>
                    <span class="tabular-nums">{readingMode.maxWidthPx}px</span>
                </div>
                <input type="range" min="560" max="960" step="20" value={readingMode.maxWidthPx} oninput={(e) => updateReadingMode({ maxWidthPx: Number((e.currentTarget as HTMLInputElement).value) })} />
            </label>
        </div>
    {/if}
