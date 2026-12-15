<script lang="ts">
    import { onDestroy } from 'svelte'
    import { SearchIcon, CornerUpRightIcon, PinIcon } from '@lucide/svelte'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import MemoryMeaning from './MemoryMeaning.svelte'
    import { semanticFor } from 'src/ts/process/memory/semantic/client'
    import { reasonName, recallIntent, intentName } from 'src/ts/process/memory/memoryStory'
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
    $effect(() => {
        void chat.postMemory
        void chat.postMemory?.viewpoint
        // Clear old results immediately when switching viewpoints.
        reset()
    })
    onDestroy(reset)
    async function preview() {
        reset()
        if (!query.trim()) return
        const id = request
        busy = true
        try {
            const next = await previewRecall(chat, query, () => id === request, semanticFor(chat, true))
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
    <p class="rp-muted">{t('이 기기에서 후보를 넓게 찾습니다. 외부로 보내지 않아요. 실제 채팅에는 최근 대화와 검색 범위, 토큰 한도에 맞춰 넣습니다.', 'Find candidates on this device. Nothing is sent. Live recall also considers the recent conversation, search scope and token budget.')}</p>
    <MemoryMeaning {chat} {ko} />
    {#if done && results.length}<div class="rp-muted">{intentName(recallIntent(query), ko)} · {results.length}{t('개 후보', ' candidates')}</div>{/if}
    {#if busy}<button onclick={reset}>{t('찾는 중 · 중지', 'Searching · Stop')}</button>{/if}
    {#if error}<p class="rp-error">{t('회상 후보를 불러오지 못했습니다.', 'Could not preview recall.')}</p>{/if}
    {#each results as row}
        {@const note = row.cardId && cards.find(c => c.id === row.cardId)}
        <article class="rp-stack rp-rule">
            <div class="rp-row">
                {#if row.marked}<PinIcon size={14} />{/if}
                <strong>{row.kind ? kindName(row.kind, ko) : '#' + (row.at + 1)}</strong>
                <span class="rp-muted rp-grow">{[reasonName(row.reason, ko), ...row.keys.slice(0,4)].join(' · ')}</span>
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
