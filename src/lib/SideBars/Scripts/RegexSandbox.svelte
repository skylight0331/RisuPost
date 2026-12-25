<script lang="ts">
    import { FlaskConicalIcon, ChevronDownIcon, ChevronRightIcon } from '@lucide/svelte'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { devDebugMode } from 'src/ts/devDebugMode.svelte'
    import type { customscript } from 'src/ts/storage/databaseTypes'

    interface Props {
        scripts: customscript[]
    }
    let { scripts }: Props = $props()

    const isKo = $derived(DBState.db.language === 'ko')
    let open = $state(false)
    let mode = $state<'editinput' | 'editoutput' | 'editdisplay' | 'editprocess'>('editoutput')
    let inputText = $state('')

    function loadLastMessage() {
        const chara = DBState.db.characters[$selectedCharID]
        const chat = chara?.chats?.[chara.chatPage]
        const last = chat?.message?.[chat.message.length - 1]
        if (last?.data) inputText = last.data
    }

    const trace = $derived.by(() => {
        if (!open || !devDebugMode.enabled) return { steps: [] as { idx: number; name: string; status: 'hit' | 'miss' | 'error'; before: string; after: string; error?: string }[], output: inputText }
        let current = inputText
        const steps: { idx: number; name: string; status: 'hit' | 'miss' | 'error'; before: string; after: string; error?: string }[] = []
        for (let i = 0; i < (scripts?.length ?? 0); i++) {
            const rule = scripts[i]
            if (!rule || rule.type !== mode || !rule.in) continue
            const before = current
            try {
                const rawFlags = rule.ableFlag && rule.flag ? rule.flag.replace(/[^dgimsuvy]/g, '') : 'g'
                const re = new RegExp(rule.in, rawFlags || 'g')
                const after = current.replace(re, (rule.out ?? '').replaceAll('$n', '\n'))
                const hit = after !== before
                current = after
                steps.push({
                    idx: i,
                    name: rule.comment || rule.in.slice(0, 32),
                    status: hit ? 'hit' : 'miss',
                    before,
                    after,
                })
            } catch (err) {
                steps.push({
                    idx: i,
                    name: rule.comment || rule.in.slice(0, 32),
                    status: 'error',
                    before,
                    after: before,
                    error: err instanceof Error ? err.message : String(err),
                })
            }
        }
        return { steps, output: current }
    })
</script>

{#if devDebugMode.enabled}
    <div class="mt-3 rounded-xl border border-darkborderc bg-darkbg/50 overflow-hidden text-xs">
        <button
            type="button"
            class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-darkbg cursor-pointer"
            onclick={() => {
                open = !open
                if (open && !inputText) loadLastMessage()
            }}
        >
            <span class="inline-flex items-center gap-1.5 font-semibold text-textcolor">
                <FlaskConicalIcon size={14} class="text-primary" />
                <span>{isKo ? '정규식 실시간 테스트 샌드박스' : 'Regex Live Sandbox'}</span>
            </span>
            {#if open}<ChevronDownIcon size={15} class="text-textcolor2" />{:else}<ChevronRightIcon size={15} class="text-textcolor2" />{/if}
        </button>

        {#if open}
            <div class="p-3 pt-1 flex flex-col gap-2 border-t border-darkborderc/60">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <select bind:value={mode} class="px-2 py-1 rounded-md border border-darkborderc bg-bgcolor text-xs outline-hidden">
                        <option value="editinput">editinput ({isKo ? '입력 수정' : 'Input'})</option>
                        <option value="editoutput">editoutput ({isKo ? '출력 수정' : 'Output'})</option>
                        <option value="editdisplay">editdisplay ({isKo ? '표시 수정' : 'Display'})</option>
                        <option value="editprocess">editprocess ({isKo ? '요청 수정' : 'Process'})</option>
                    </select>
                    <button
                        type="button"
                        class="px-2 py-0.5 rounded-md border border-darkborderc hover:border-primary/60 text-[11px] text-textcolor2 hover:text-textcolor cursor-pointer"
                        onclick={loadLastMessage}
                    >
                        {isKo ? '마지막 메시지 불러오기' : 'Load last message'}
                    </button>
                </div>

                <textarea
                    rows="3"
                    bind:value={inputText}
                    placeholder={isKo ? '정규식을 테스트할 원문을 입력하세요…' : 'Enter sample text to test regex rules…'}
                    class="w-full rounded-md border border-darkborderc bg-bgcolor p-2 text-xs text-textcolor resize-y outline-hidden focus:border-primary font-mono"
                ></textarea>

                <div class="flex flex-col gap-1 max-h-40 overflow-y-auto">
                    {#each trace.steps as step (step.idx)}
                        <div class="px-2 py-1 rounded-lg border border-darkborderc/70 bg-bgcolor/70 flex flex-col gap-0.5">
                            <div class="flex items-center justify-between gap-2">
                                <span class="truncate font-medium">#{step.idx + 1} {step.name}</span>
                                <span class="px-1.5 py-0.2 rounded text-[10px] font-semibold shrink-0 {step.status === 'hit' ? 'bg-emerald-500/20 text-emerald-400' : step.status === 'error' ? 'bg-red-500/20 text-red-400' : 'bg-darkbg text-textcolor2'}">
                                    {step.status.toUpperCase()}
                                </span>
                            </div>
                            {#if step.error}
                                <span class="text-[10px] text-red-400 font-mono">{step.error}</span>
                            {/if}
                        </div>
                    {:else}
                        <div class="text-center text-textcolor2 py-2">
                            {isKo ? `선택한 타입(${mode})에 해당하는 규칙이 없습니다.` : `No rules for mode ${mode}.`}
                        </div>
                    {/each}
                </div>

                <div class="flex flex-col gap-1">
                    <span class="text-[11px] font-semibold text-textcolor2">{isKo ? '최종 변환 결과' : 'Final output'}</span>
                    <pre class="rounded-md border border-darkborderc bg-bgcolor p-2 text-[11px] text-textcolor whitespace-pre-wrap break-words max-h-36 overflow-y-auto font-mono">{trace.output || (isKo ? '(비어 있음)' : '(Empty)')}</pre>
                </div>
            </div>
        {/if}
    </div>
{/if}
