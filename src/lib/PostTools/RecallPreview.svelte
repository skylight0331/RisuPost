<script lang="ts">
    import { revealInPanel } from './revealInPanel'
    import { onDestroy, tick, untrack } from 'svelte'
    import { activeMessageRevision } from 'src/ts/storage/saveLoop.svelte'
    import { isShown } from 'src/ts/postTools/model'
    import { SearchIcon, CornerUpRightIcon, PinIcon } from '@lucide/svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import MemoryMeaning from './MemoryMeaning.svelte'
    import { meaningMode, semanticFor } from 'src/ts/process/memory/semantic/client'
    import { strongClues, type SemanticResult } from 'src/ts/process/memory/semantic/documents'
    import { reasonName, recallIntent, intentName, phaseName } from 'src/ts/process/memory/memoryStory'
    import { currentPreviewRow, excludePreviewRow, undoExclusion, previewRecall, type PreviewRow, type UndoExclusion } from 'src/ts/process/memory/previewRecall'
    import { cleanMemory, kindName, type MemoryCard } from 'src/ts/process/memory/memoryBook'

    let { char, chat, ko, cards, jump, edit, linkQuestion, visible, changed, openMeaning = false }: { openMeaning?: boolean, char: character, chat: Chat, ko: boolean,
        cards: MemoryCard[], visible: boolean, changed: () => void,
        linkQuestion: (question: string, card?: MemoryCard, at?: number, excerpt?: string) => void,
        jump: (at: number) => void, edit: (card?: MemoryCard, at?: number) => void } = $props()
    const t = (a: string, b: string) => ko ? a : b
    let query = $state('')
    let results = $state.raw<Awaited<ReturnType<typeof previewRecall>>>([])
    let form: HTMLFormElement
    let request = 0
    let expanded = $state(untrack(() => openMeaning))
    let strict = $state(false)
    let stale = $state(false)
    let last = $state.raw<UndoExclusion>()
    let meaning = $state<SemanticResult['state']>()
    let usedWide = $state(false)
    let busy = $state(false)
    let done = $state(false)
    let error = $state(false)

    function reset() {
        request++
        busy = done = error = stale = false
        meaning = undefined
        results = []
    }
    $effect(() => {
        void cards
        void activeMessageRevision.value
        void chat.message.length
        void visible
        // Invalidate results before a changed viewpoint, source or branch
        // can make a previous action target a different message.
        if (last && last.book !== chat.postMemory) last = undefined
        reset()
    })
    onDestroy(reset)
    async function preview() {
        reset()
        if (!query.trim() || !visible || !isShown(char, chat)) return
        expanded = false
        const id = request
        busy = true
        try {
            const search = semanticFor(chat, true)
            const careful = strict || meaningMode(chat) === 'careful'
            usedWide = !!search && !careful
            const next = await previewRecall(chat, query, () => id === request && visible && isShown(char, chat),
                !search || !careful ? search : async text => {
                    const result = await search(text)
                    return { ...result, hits: strongClues(result.hits), scope: 'careful' as const }
                }, state => meaning = state)
            if (id === request) {
                results = next
                done = true
                await tick()
                if (id === request && visible) revealInPanel(form)
            }
        } catch { if (id === request) error = true }
        finally { if (id === request) busy = false }
    }
    function open(row: PreviewRow, asNote: boolean) {
        if (!visible || !isShown(char, chat)) return
        if (!currentPreviewRow(chat, row)) { reset(); stale = true; return }
        if (asNote) edit(undefined, row.at)
        else jump(row.at)
    }
    function link(row?: PreviewRow, note?: MemoryCard) {
        if (!visible || !isShown(char, chat)) return
        if (row?.original && !currentPreviewRow(chat, row)) { reset(); stale = true; return }
        linkQuestion(query.replace(/\s+/gu, ' ').trim(), note, row?.original ? row.at : undefined, row?.text)
    }
    async function exclude(row?: PreviewRow) {
        if (busy || !visible || !isShown(char, chat)) return
        if (row) {
            const undo = excludePreviewRow(chat, row)
            if (!undo) { reset(); stale = true; return }
            last = undo
        } else {
            const ok = undoExclusion(chat, last)
            last = undefined
            if (!ok) { reset(); stale = true; return }
        }
        changed()
        await tick()
        await preview()
    }
</script>

<div class="rp-stack">
    <form bind:this={form} class="rp-row" onsubmit={e => {
        e.preventDefault()
        form.querySelector('input')?.blur()
        preview()
    }}>
        <input class="rp-grow" type="search" maxlength="1500" bind:value={query} oninput={reset}
            aria-label={t('회상 질문', 'Recall query')} placeholder={t('예) 은서가 맡긴 열쇠는 어디 있지?', 'Where did the gardener leave the key?')} />
        <button class="rp-primary" disabled={busy || !query.trim()}><SearchIcon size={16}/>{t('미리 보기', 'Preview')}</button>
    </form>
    {#if !done && !busy}
        <p class="rp-muted">{t('기기에서만 검색해요. 실제 채팅은 최근 대화와 토큰 한도에 따라 달라집니다.', 'Local search only. Recent context and token limits also affect live recall.')}</p>
    {/if}
    <MemoryMeaning {chat} {ko} bind:expanded />
    {#if last && last.book === chat.postMemory}
        <div class="rp-hint rp-row" role="status">
            <span class="rp-grow">#{last.row.at+1} · {t('회상에서 제외했어요. 원문은 대화에 남아요.', 'Excluded from recall. The message stays in the chat.')}</span>
            <button onclick={() => exclude()} disabled={busy || !!chat.isStreaming}>{t('실행 취소', 'Undo')}</button>
        </div>
    {/if}
    {#if stale}<p class="rp-error" role="alert">{t('원문이 바뀌었어요. 다시 검색해 주세요.', 'The source changed. Search again.')}</p>{/if}
    {#if done}
        <div class="rp-row">
            <span class="rp-muted rp-grow" role="status">{intentName(recallIntent(query), ko)} · {results.length}{t('개 후보', ' candidates')} · {meaning === 'ready' || meaning === 'building'
                ? usedWide ? t('의미 넓게', 'Broad meaning') : t('강한 단서', 'Strong clues')
                : t('기본 검색', 'Keyword search')}</span>
            {#if (meaning === 'ready' || meaning === 'building') && meaningMode(chat) !== 'careful'}
                <button class="rp-link" disabled={busy} onclick={() => { strict = !strict; preview() }}>
                    {strict ? t('넓게 보기', 'Show more') : t('강한 단서만', 'Strong clues only')}
                </button>
            {/if}
        </div>
        {#if meaning && meaning !== 'ready'}
            <p class="rp-muted">{meaning === 'building' ? t('색인 작업 중이라 일부 결과만 표시돼요.', 'Indexing in progress. Results are partial.') :
                t('의미 검색이 준비되지 않아 단어와 기억 카드로 찾았어요.', 'Meaning search unavailable. Showing matches from words and notes.')}</p>
        {/if}
    {/if}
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
                {/if}
            </div>
            {#if note}
                {@const first = row.first && cards.find(c => c.id === row.first)}
                {#if first}<p class="rp-muted">{t('처음', 'Earliest')} · {cleanMemory(first.text)}</p>{/if}
                {@const former = row.earlier && cards.find(c => c.id === row.earlier)}
                {#if former}
                    <p class="rp-muted">{t('이전', 'Earlier')} · {cleanMemory(former.text)}</p>
                {/if}
                <p class="rp-copy">{former ? t('현재', 'Current') + ' · ' : ''}{note.title ? cleanMemory(note.title) + ' — ' : ''}{cleanMemory(note.text)}</p>
                {#if note.phase || note.storyTime || note.people?.length || note.place || note.feeling || note.pastEvent || note.chapter}
                    <p class="rp-muted">{[note.pastEvent && t('과거 사건','Past event'), note.phase && phaseName(note.phase,ko),
                        note.chapter, note.storyTime, note.place, note.feeling, ...note.people ?? []].filter(Boolean).join(' · ')}</p>
                {/if}
                {#if note.cause}<p class="rp-muted">{t('계기', 'Reason')} · {note.cause}</p>{/if}
            {:else}
                <p class="rp-copy">{row.text}</p>
            {/if}
            <div class="rp-row">
                {#if row.original}
                    <button class="rp-link" disabled={!!chat.isStreaming} onclick={() => open(row, true)}>{t('기억으로 남기기', 'Make note')}</button>
                    <button class="rp-link" disabled={!!chat.isStreaming} onclick={() => open(row, false)}>{t('이동', 'Jump')}<CornerUpRightIcon size={14}/></button>
                    <button class="rp-link" disabled={!!chat.isStreaming} onclick={() => exclude(row)}>{t('회상 제외', 'Exclude')}</button>
                {/if}
                {#if row.reason !== 'question' && (note || row.original)}
                    <button class="rp-link" disabled={!!chat.isStreaming} onclick={() => link(row, note || undefined)}>
                        {t('이 질문에 연결', 'Link this question')}
                    </button>
                {/if}
            </div>
        </article>
    {:else}
        {#if done}
            <div class="rp-hint rp-stack">
                <p>{t('맞는 기억을 못 찾았어요. 질문과 답을 한 번 적어 두면 같은 질문에서 먼저 찾아요.', 'No matches. Link a note to this question for next time.')}</p>
                <button disabled={!!chat.isStreaming} onclick={() => link()}>{t('이 질문으로 기억 쓰기', 'Write a note for this question')}</button>
            </div>
        {/if}
    {/each}
</div>
