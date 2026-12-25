<script lang="ts">
    import { FlaskConicalIcon, ChevronDownIcon, ChevronRightIcon, SparklesIcon } from '@lucide/svelte'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { devDebugMode } from 'src/ts/devDebugMode.svelte'
    import type { loreBook } from 'src/ts/storage/databaseTypes'

    interface Props {
        lorebooks: loreBook[]
    }
    let { lorebooks }: Props = $props()

    const isKo = $derived(DBState.db.language === 'ko')
    let open = $state(false)
    let sampleText = $state('')

    function loadRecentChat() {
        const chara = DBState.db.characters[$selectedCharID]
        const chat = chara?.chats?.[chara.chatPage]
        if (!chat?.message) return
        const depth = chara?.loreSettings?.scanDepth ?? DBState.db.loreBookDepth ?? 5
        const slice = chat.message.slice(-Math.max(1, depth))
        sampleText = slice.map(m => m.data ?? '').join('\n\n')
    }

    function matchKeywords(haystack: string, rawKeys: string, useRegex: boolean): string[] {
        const keys = (rawKeys ?? '').split(',').map(k => k.trim()).filter(Boolean)
        if (keys.length === 0) return []
        const hits: string[] = []
        const lowerHay = haystack.toLocaleLowerCase()
        for (const key of keys) {
            if (useRegex) {
                const parsed = key.match(/^\/([\s\S]*)\/([dgimsuvy]*)$/)
                if (!parsed) continue
                try {
                    const re = new RegExp(parsed[1], parsed[2])
                    if (re.test(haystack)) hits.push(key)
                } catch {}
            } else if (lowerHay.includes(key.toLocaleLowerCase())) {
                hits.push(key)
            }
        }
        return hits
    }

    const evaluation = $derived.by(() => {
        if (!open || !devDebugMode.enabled) return { active: [] as { book: loreBook; reason: string; tokens: number }[], totalTokens: 0 }
        const text = sampleText
        const active: { book: loreBook; reason: string; tokens: number }[] = []
        for (const book of lorebooks ?? []) {
            if (!book || book.mode === 'folder' || book.mode === 'child' || book.disabled) continue
            const estTokens = Math.max(0, Math.ceil((book.content ?? '').length / 3.2))
            if (book.alwaysActive) {
                active.push({ book, reason: isKo ? '항상 활성' : 'Always active', tokens: estTokens })
                continue
            }
            if (!text.trim()) continue
            const primaryHits = matchKeywords(text, book.key, !!book.useRegex)
            if (primaryHits.length === 0) continue
            if (book.selective && !book.useRegex && book.secondkey?.trim()) {
                const secHits = matchKeywords(text, book.secondkey, false)
                if (secHits.length === 0) continue
                active.push({ book, reason: `${primaryHits[0]} + ${secHits[0]}`, tokens: estTokens })
            } else {
                active.push({ book, reason: primaryHits.slice(0, 3).join(', '), tokens: estTokens })
            }
        }
        active.sort((a, b) => (b.book.insertorder ?? 100) - (a.book.insertorder ?? 100))
        const totalTokens = active.reduce((acc, x) => acc + x.tokens, 0)
        return { active, totalTokens }
    })

    const budget = $derived(DBState.db.characters[$selectedCharID]?.loreSettings?.tokenBudget ?? DBState.db.loreBookToken ?? 800)
</script>

{#if devDebugMode.enabled}
    <div class="mt-3 rounded-xl border border-darkborderc bg-darkbg/50 overflow-hidden text-xs">
        <button
            type="button"
            class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-darkbg cursor-pointer"
            onclick={() => {
                open = !open
                if (open && !sampleText) loadRecentChat()
            }}
        >
            <span class="inline-flex items-center gap-1.5 font-semibold text-textcolor">
                <FlaskConicalIcon size={14} class="text-primary" />
                <span>{isKo ? '로어북 실시간 테스트 샌드박스' : 'Lorebook Live Sandbox'}</span>
            </span>
            {#if open}<ChevronDownIcon size={15} class="text-textcolor2" />{:else}<ChevronRightIcon size={15} class="text-textcolor2" />{/if}
        </button>

        {#if open}
            <div class="p-3 pt-1 flex flex-col gap-2 border-t border-darkborderc/60">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-[11px] text-textcolor2">{isKo ? '입력 문장에 어떤 로어북이 발동하는지 즉시 시뮬레이션합니다.' : 'Simulate which lorebook entries trigger on sample text.'}</span>
                    <button
                        type="button"
                        class="px-2 py-0.5 rounded-md border border-darkborderc hover:border-primary/60 text-[11px] text-textcolor2 hover:text-textcolor shrink-0 cursor-pointer"
                        onclick={loadRecentChat}
                    >
                        {isKo ? '최근 대화 불러오기' : 'Load recent chat'}
                    </button>
                </div>
                <textarea
                    rows="3"
                    bind:value={sampleText}
                    placeholder={isKo ? '테스트할 문장을 입력하세요…' : 'Enter test text…'}
                    class="w-full rounded-md border border-darkborderc bg-bgcolor p-2 text-xs text-textcolor resize-y outline-hidden focus:border-primary"
                ></textarea>

                <div class="flex items-center justify-between text-[11px]">
                    <span class="font-semibold text-textcolor">
                        {isKo ? `발동 항목: ${evaluation.active.length}개` : `Triggered: ${evaluation.active.length}`}
                    </span>
                    <span class="tabular-nums {evaluation.totalTokens > budget ? 'text-amber-400 font-semibold' : 'text-textcolor2'}">
                        ~{evaluation.totalTokens.toLocaleString()} / {budget.toLocaleString()} tok
                    </span>
                </div>

                <div class="max-h-48 overflow-y-auto flex flex-col gap-1">
                    {#each evaluation.active as item, idx (idx)}
                        <div class="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border border-darkborderc/70 bg-bgcolor/70">
                            <div class="min-w-0 flex items-center gap-1.5">
                                <SparklesIcon size={12} class="text-primary shrink-0" />
                                <span class="font-medium truncate">{item.book.comment || item.book.key || 'Unnamed'}</span>
                                <span class="px-1.5 py-0.2 rounded bg-primary/15 text-primary text-[10px] shrink-0">{item.reason}</span>
                            </div>
                            <span class="text-[10px] text-textcolor2 tabular-nums shrink-0">
                                ord {item.book.insertorder ?? 100} · ~{item.tokens}t
                            </span>
                        </div>
                    {:else}
                        <div class="text-center text-textcolor2 py-3">
                            {isKo ? '발동되는 로어북 항목이 없습니다.' : 'No lorebook entries triggered.'}
                        </div>
                    {/each}
                </div>
            </div>
        {/if}
    </div>
{/if}
