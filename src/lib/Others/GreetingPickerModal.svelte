<script lang="ts">
    import { XIcon, SparklesIcon, CheckIcon, UserIcon } from '@lucide/svelte'
    import { v4 } from 'uuid'
    import { DBState, ReloadGUIPointer } from 'src/ts/stores.svelte'
    import { newChatModelDefaults } from 'src/ts/storage/database.svelte'
    import { changeChatTo, requestImmediateSave } from 'src/ts/globalApi.svelte'
    import { devDebugMode } from 'src/ts/devDebugMode.svelte'
    import { greetingPickerState, closeGreetingPicker } from 'src/ts/chatTools/greetingPicker.svelte'
    import { language } from 'src/lang'

    const isKo = $derived(DBState.db.language === 'ko')
    const chara = $derived(greetingPickerState.charIndex >= 0 ? DBState.db.characters[greetingPickerState.charIndex] : undefined)
    const greetings = $derived.by(() => {
        if (!chara) return []
        const list: { fmIndex: number; title: string; text: string }[] = [
            {
                fmIndex: -1,
                title: isKo ? '기본 첫 메시지 (#1)' : 'Default Greeting (#1)',
                text: chara.firstMessage ?? '',
            },
        ]
        const alts = chara.alternateGreetings ?? []
        for (let i = 0; i < alts.length; i++) {
            list.push({
                fmIndex: i,
                title: isKo ? `대체 시나리오 #${i + 2}` : `Alternate Greeting #${i + 2}`,
                text: alts[i] ?? '',
            })
        }
        return list
    })

    let selectedFm = $state(-1)
    let chatTitle = $state('')
    let selectedPersonaId = $state('')
    let expandedFm = $state<number | null>(null)

    $effect(() => {
        if (greetingPickerState.open && chara) {
            selectedFm = -1
            chatTitle = `New Chat ${(chara.chats?.length ?? 0) + 1}`
            const curPersona = DBState.db.personas?.[DBState.db.selectedPersona]
            selectedPersonaId = curPersona?.id ?? ''
            expandedFm = null
        }
    })

    function approxTokens(text: string): number {
        return Math.max(0, Math.ceil((text ?? '').length / 3.2))
    }

    function previewText(text: string): string {
        return (text ?? '').replace(/\s+/g, ' ').trim()
    }

    function startChat() {
        if (!chara) return
        const chats = chara.chats
        const created: any = {
            message: [],
            note: '',
            name: chatTitle.trim() || `New Chat ${chats.length + 1}`,
            localLore: [],
            fmIndex: selectedFm,
            id: v4(),
            ...newChatModelDefaults(),
        }
        if (selectedPersonaId) {
            created.bindedPersona = selectedPersonaId
        }
        chats.unshift(created)
        chara.chats = chats
        changeChatTo(0)
        void requestImmediateSave()
        $ReloadGUIPointer += 1
        const cb = greetingPickerState.onCreated
        closeGreetingPicker()
        cb?.()
    }
</script>

<svelte:window onkeydown={(e) => { if (devDebugMode.enabled && greetingPickerState.open && e.key === 'Escape') { e.preventDefault(); closeGreetingPicker() } }} />

{#if devDebugMode.enabled && greetingPickerState.open && chara}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
        onkeydown={(e) => { if (e.key === 'Escape') closeGreetingPicker() }}
        onclick={(e) => { if (e.target === e.currentTarget) closeGreetingPicker() }}
    >
        <div class="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border border-darkborderc bg-bgcolor text-textcolor shadow-2xl overflow-hidden" role="dialog" aria-modal="true" aria-label={isKo ? '새 채팅 시나리오 선택' : 'Choose Starting Greeting'}>
            <div class="flex items-center justify-between gap-2 px-4 py-3 border-b border-darkborderc bg-darkbg/60">
                <div class="flex items-center gap-2 min-w-0">
                    <SparklesIcon size={17} class="text-primary shrink-0" />
                    <div class="min-w-0">
                        <h3 class="text-sm font-semibold truncate">
                            {isKo ? `${chara.name} · 시작 시나리오 선택` : `${chara.name} · Choose Scenario`}
                        </h3>
                        <p class="text-[11px] text-textcolor2">
                            {isKo ? `총 ${greetings.length}개의 첫 메시지 중 원하는 시작점을 골라 새 채팅을 엽니다.` : `Pick one of ${greetings.length} greetings for your new chat.`}
                        </p>
                    </div>
                </div>
                <button type="button" class="p-1.5 rounded-lg text-textcolor2 hover:text-textcolor hover:bg-darkbg cursor-pointer" onclick={closeGreetingPicker} aria-label={language.close}>
                    <XIcon size={18} />
                </button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 px-4 py-2.5 border-b border-darkborderc/60 bg-darkbg/30 text-xs">
                <label class="flex flex-col gap-1">
                    <span class="text-textcolor2 text-[11px]">{isKo ? '채팅 이름' : 'Chat title'}</span>
                    <input type="text" bind:value={chatTitle} class="px-2.5 py-1.5 rounded-md border border-darkborderc bg-darkbg text-textcolor outline-hidden focus:border-primary" />
                </label>
                <label class="flex flex-col gap-1">
                    <span class="text-textcolor2 text-[11px] inline-flex items-center gap-1"><UserIcon size={11} />{isKo ? '시작 페르소나' : 'Starting persona'}</span>
                    <select bind:value={selectedPersonaId} class="px-2.5 py-1.5 rounded-md border border-darkborderc bg-darkbg text-textcolor outline-hidden focus:border-primary">
                        <option value="">{isKo ? '현재 기본 페르소나 사용' : 'Use current global persona'}</option>
                        {#each DBState.db.personas ?? [] as persona (persona.id)}
                            <option value={persona.id}>{persona.name || 'Unnamed'}</option>
                        {/each}
                    </select>
                </label>
            </div>

            <div class="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
                {#each greetings as g (g.fmIndex)}
                    {@const active = selectedFm === g.fmIndex}
                    {@const expanded = expandedFm === g.fmIndex}
                    <div
                        class="rounded-xl border p-3 transition-colors cursor-pointer {active ? 'border-primary bg-primary/10' : 'border-darkborderc bg-darkbg/40 hover:border-textcolor2/60'}"
                        role="button"
                        tabindex="0"
                        onclick={() => { selectedFm = g.fmIndex }}
                        onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectedFm = g.fmIndex } }}
                    >
                        <div class="flex items-center justify-between gap-2 mb-1.5">
                            <div class="flex items-center gap-1.5 min-w-0">
                                <span class="w-4 h-4 rounded-full border flex items-center justify-center shrink-0 {active ? 'border-primary bg-primary text-white' : 'border-darkborderc'}">
                                    {#if active}<CheckIcon size={11} />{/if}
                                </span>
                                <span class="text-xs font-semibold truncate">{g.title}</span>
                            </div>
                            <div class="flex items-center gap-2 shrink-0 text-[11px] text-textcolor2 tabular-nums">
                                <span>{g.text.length.toLocaleString()}{isKo ? '자' : 'ch'} · ~{approxTokens(g.text)} tok</span>
                                {#if g.text.length > 220}
                                    <button
                                        type="button"
                                        class="text-primary hover:underline cursor-pointer"
                                        onclick={(e) => { e.stopPropagation(); expandedFm = expanded ? null : g.fmIndex }}
                                    >
                                        {expanded ? (isKo ? '접기' : 'Less') : (isKo ? '전문 보기' : 'Expand')}
                                    </button>
                                {/if}
                            </div>
                        </div>
                        {#if expanded}
                            <div class="text-xs text-textcolor/90 whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto rounded-md bg-bgcolor/70 p-2 border border-darkborderc/50">
                                {g.text || (isKo ? '(비어 있음)' : '(Empty)')}
                            </div>
                        {:else}
                            <p class="text-xs text-textcolor2 line-clamp-3 leading-relaxed">
                                {previewText(g.text) || (isKo ? '(비어 있음)' : '(Empty)')}
                            </p>
                        {/if}
                    </div>
                {/each}
            </div>

            <div class="flex items-center justify-end gap-2 px-4 py-3 border-t border-darkborderc bg-darkbg/60">
                <button type="button" class="px-3 py-1.5 rounded-lg border border-darkborderc text-xs text-textcolor2 hover:text-textcolor cursor-pointer" onclick={closeGreetingPicker}>
                    {language.cancel}
                </button>
                <button type="button" class="px-4 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:opacity-90 cursor-pointer" onclick={startChat}>
                    {isKo ? '이 시나리오로 시작' : 'Start with selected'}
                </button>
            </div>
        </div>
    </div>
{/if}
