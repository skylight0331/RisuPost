<script lang="ts">
    import { onDestroy } from 'svelte'
    import { SearchIcon, CornerUpRightIcon, PinIcon } from '@lucide/svelte'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import { previewRecall } from 'src/ts/process/memory/previewRecall'
    import { kindName, type MemoryCard } from 'src/ts/process/memory/memoryBook'

    let { chat, ko, cards, jump, edit }: { chat: Chat, ko: boolean, cards: MemoryCard[],
        jump: (at: number) => void, edit: (card?: MemoryCard, at?: number) => void } = $props()
    const t = (a: string, b: string) => ko ? a : b
    let query = $state('')
    let results = $state.raw<Awaited<ReturnType<typeof previewRecall>>>([])
    let request = 0
    let busy = $state(false)
    let done = $state(false)
    let error = $state(false)

    function reset() {
        request++
        busy = done = error = false
        results = []
    }
    onDestroy(reset)
    async function preview() {
        reset()
        if (!query.trim()) return
        const id = request
        busy = true
        try {
            const next = await previewRecall(chat, query, () => id === request)
            if (id === request) { results = next; done = true }
        } catch { if (id === request) error = true }
        finally { if (id === request) busy = false }
    }
</script>

<div class="rp-stack">
    <form class="rp-row" onsubmit={e => { e.preventDefault(); preview() }}>
        <input class="rp-grow" type="search" maxlength="1500" bind:value={query} oninput={reset}
            aria-label={t('회상 질문', 'Recall query')} placeholder={t('예) 은서가 맡긴 열쇠는 어디 있지?', 'Where did the gardener leave the key?')} />
        <button class="rp-primary" disabled={busy || !query.trim()}><SearchIcon size={16}/>{t('미리 보기', 'Preview')}</button>
    </form>
    <p class="rp-muted">{t('질문 한 줄로 기억과 과거 대사를 찾습니다. 모델에 보내지 않습니다. 실제 회상은 최근 대화와 토큰 한도에 따라 달라져요.', 'Search notes and past messages locally without a model. Actual recall also considers recent dialogue and the token budget.')}</p>
    {#if busy}<button onclick={reset}>{t('찾는 중 · 중지', 'Searching · Stop')}</button>{/if}
    {#if error}<p class="rp-error">{t('회상 후보를 불러오지 못했습니다.', 'Could not preview recall.')}</p>{/if}
    {#each results as row}
        {@const note = row.cardId && cards.find(c => c.id === row.cardId)}
        <article class="rp-stack rp-rule">
            <div class="rp-row">
                {#if row.marked}<PinIcon size={14} />{/if}
                <strong>{row.kind ? kindName(row.kind, ko) : '#' + (row.at + 1)}</strong>
                <span class="rp-muted rp-grow">{row.keys.join(' · ') || (row.marked ? t('고정', 'Pinned') : t('이어지는 답변', 'Following reply'))}</span>
                {#if note}
                    <button class="rp-link" onclick={() => edit(note)}>{t('기억 수정', 'Edit note')}</button>
                {:else if row.at >= 0}
                    <button class="rp-link" onclick={() => edit(undefined, row.at)}>{t('기억으로 남기기', 'Make note')}</button>
                    <button class="rp-link" onclick={() => jump(row.at)}>{t('이동', 'Jump')}<CornerUpRightIcon size={14}/></button>
                {/if}
            </div>
            <p class="rp-copy">{row.text}</p>
        </article>
    {:else}
        {#if done}<p class="rp-hint">{t('일치하는 기억이 없어요. 인물 카드에 별명을 등록하거나 구체적인 사건을 적어 보세요.', 'No matches. Try adding an alias to a person or naming a specific event.')}</p>{/if}
    {/each}
</div>
