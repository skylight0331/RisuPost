<script lang="ts">
    import { ArrowUpRightIcon, BanIcon, PencilIcon, CheckIcon, HistoryIcon, Undo2Icon } from '@lucide/svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { cleanMemory, type MemoryBook, type MemoryCard, type locateSources, type memoryTimeline } from 'src/ts/process/memory/memoryBook'
    import type { RecallReceipt } from 'src/ts/process/memory/recallTrace'
    import { intentName, reasonName } from 'src/ts/process/memory/memoryStory'
    import { receiptRows } from 'src/ts/process/memory/receiptEvidence'
    import { excludePreviewRow, undoExclusion, type UndoExclusion } from 'src/ts/process/memory/previewRecall'
    import { isShown } from 'src/ts/postTools/model'

    let { char, chat, ko, receipt, book, found, timeline, blocked, changed, edit, jump }: {
        char: character, chat: Chat, ko: boolean, receipt: RecallReceipt, book: MemoryBook,
        found?: ReturnType<typeof locateSources>, timeline: ReturnType<typeof memoryTimeline>, blocked: Set<string>,
        changed: () => void, edit: (c: MemoryCard) => void, jump: (at: number) => void
    } = $props()
    const t = (a: string,b: string) => ko ? a : b
    const rows = $derived(found ? receiptRows(receipt.hits, book, found, timeline, blocked) : [])
    const budget = $derived(receipt.budget ?? receipt.cap)
    let last = $state.raw<UndoExclusion>()
    let stale = $state(false)
    function exclude(at: number, id: string, hash: string) {
        if (!isShown(char, chat) || chat.isStreaming) return
        last = excludePreviewRow(chat, { at, original: { id, hash } })
        stale = !last
        if (last) changed()
    }
    function undo() {
        if (!isShown(char, chat) || chat.isStreaming) return
        stale = !undoExclusion(chat, last)
        last = undefined
        if (!stale) changed()
    }
</script>

<section class="pm-box ledger">
    <div class="rp-row">
        <strong class="rp-grow">{receipt.tokens.toLocaleString()} / {budget.toLocaleString()} {t('토큰','tokens')}</strong>
        <span>{receipt.model} · {receipt.elapsed} ms</span>
    </div>
    <meter min="0" max={Math.max(1,budget)} value={receipt.tokens} aria-label={t('회상 토큰 사용량','Recall token usage')}></meter>
    <div class="rp-row">
        {#if receipt.intent}<span class="intent">{intentName(receipt.intent, ko)}</span>{/if}
        <span>{t('후보','Candidates')} {receipt.candidates}</span>
        <span>{t('선택','Selected')} {receipt.hits.length}</span>
        {#if receipt.extra}<span>{t('추가로 줄인 대화','Extra turns trimmed')} {receipt.extra}</span>{/if}
    </div>
    {#if receipt.paused || receipt.outside || receipt.archived}
        <p class="rp-muted">{t('출처 확인 필요', 'Source changed')} {receipt.paused} · {t('시점 밖', 'Out of view')} {receipt.outside} · {t('이전·보관', 'Older or archived')} {receipt.archived}</p>
    {/if}
    {#if receipt.meaning}
        <p class="rp-muted">{t('의미 검색', 'Meaning search')} · {({
            ready: t('완료', 'Ready'), building: t('완성된 구간만 확인', 'Indexed passages only'),
            timeout: t('시간 제한으로 기본 검색 사용', 'Timed out · keyword search'),
            unavailable: t('준비 중이거나 사용할 수 없어 기본 검색 사용', 'Not ready · keyword search'),
        })[receipt.meaning]}</p>
    {/if}
</section>

{#if stale}
    <p role="alert" class="rp-error">{t('기억이나 대화가 바뀌었어요. 원문을 다시 확인해 주세요.', 'The source or notebook changed. Check again.')}</p>
{/if}
{#if !receipt.hits.length}
    <p class="rp-muted">{budget < 64 ? t('회상에 쓸 남은 문맥이 부족했습니다.', 'Not enough context remained for recall.') :
        receipt.candidates ? t('토큰 예산이나 출처 확인 때문에 후보를 보내지 않았어요.', 'Candidates exceeded the budget or did not pass the source check.') :
        t('추가할 기억이 없습니다. 이미 포함된 원문은 반복하지 않아요.', 'No extra matches. Dialogue already in context is not repeated.')}</p>
{:else if !found}
    <p class="rp-muted" role="status">{chat.isStreaming ? t('답변이 끝나면 원문을 확인해요.','Waiting for the reply to finish.') : t('출처를 확인하고 있어요.','Checking sources…')}</p>
{:else}
    <p class="rp-muted">{t('이 대화에서 마지막으로 고른 자료예요. 원문 미리보기와 실제 프롬프트의 표현은 다를 수 있어요.', 'Last selection for this chat. Source previews can differ from the formatted prompt.')}</p>
    {#each rows as item, i}
        {@const hit = receipt.hits[i]}
        <article class="pm-box">
            {#if last?.book === chat.postMemory && last && last.row.original.id === hit.source}
                <div class="rp-row" role="status">
                    <span class="rp-grow">#{last.row.at+1} · {t('다음 회상에서 제외했어요.', 'Excluded from future recall.')}</span>
                    <button onclick={undo} disabled={!!chat.isStreaming}><Undo2Icon size={15}/>{t('실행 취소', 'Undo')}</button>
                </div>
            {:else if item}
                <div class="rp-row">
                    <strong class="rp-grow">{reasonName(hit.reason,ko)}</strong>
                    {#if item.at >= 0}
                        <button class="rp-link" onclick={() => jump(item.at)}>#{item.at+1}<ArrowUpRightIcon size={14}/></button>
                    {:else if item.notes.length}
                        <button class="rp-link" onclick={() => edit(item.notes.at(-1))}><PencilIcon size={14}/>{t('기억 수정','Edit note')}</button>
                    {/if}
                </div>
                {#if hit.keys.length}<p class="rp-muted">{hit.keys.join(' · ')}</p>{/if}
                {#if item.at >= 0}
                    <p class="rp-copy">{cleanMemory(chat.message[item.at].data).slice(0, 340)}</p>
                    <div class="rp-row">
                        <button class="rp-link" onclick={() => jump(item.at)}>{t('원문으로', 'Jump to source')}</button>
                        <button class="rp-link" disabled={!!chat.isStreaming} onclick={() => exclude(item.at, hit.source, hit.stamp)}>
                            <BanIcon size={14}/>{t('회상 제외', 'Exclude from recall')}
                        </button>
                    </div>
                {:else}
                    {#each item.notes as note, n}
                        {@const now = n === item.notes.length - 1}
                        <div class="rp-stack">
                            {#if item.notes.length > 1}
                                <span class="rp-row" class:now>
                                    {#if now}<CheckIcon size={15}/>{t('현재','Current')}
                                    {:else}<HistoryIcon size={15}/>{n || item.notes.length < 3 ? t('이전','Earlier') : t('처음','Earliest')}{/if}
                                </span>
                            {/if}
                            <p class="rp-copy">{note.title ? note.title + ' · ' : ''}{note.text}</p>
                        </div>
                    {/each}
                {/if}
            {:else}
                <p class="rp-muted">{t('원문이나 기록이 달라졌거나 현재 시점에서 볼 수 없어요.', 'This source changed or is outside the current viewpoint.')}</p>
            {/if}
        </article>
    {/each}
{/if}

<style>
    .ledger strong { font-size: 18px }
    .ledger meter { width: 100%; height: 12px; accent-color: var(--accent) }
    .intent { padding: 4px 9px; border-radius: 8px; background: var(--tint); color: var(--accent-ink) }
    .now { color: var(--good) }
    article .rp-stack { gap: 6px }
    article .rp-stack + .rp-stack { border-top: 1px solid var(--edge); padding-top: 12px }
</style>
