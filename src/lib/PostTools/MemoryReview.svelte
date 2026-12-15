<script lang="ts">
    import { onDestroy } from 'svelte'
    import { v4 } from 'uuid'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { beginTool } from 'src/ts/postTools/activity'
    import { askStudio, isShown, parseModelJson, studioModel } from 'src/ts/postTools/model'
    import { extractionPrompt, verifiedSuggestions, enqueueSuggestions, localSuggestions } from 'src/ts/process/memory/memorySuggestions'
    import { recentScenes } from 'src/ts/process/memory/memoryBook'
    import { planReview, reviewCurrent, reviewPosition, type ReviewBatch } from 'src/ts/process/memory/memoryReview'

    let { chat, char, ko, turn, changed, reviewed = $bindable(), working = $bindable() }:
        { chat: Chat, char: character, ko: boolean, turn?: number, changed: () => void,
            reviewed: ReviewBatch | undefined, working: boolean } = $props()
    const t = (a: string,b: string) => ko ? a : b
    let forward = $state(false)
    let range = $state(12)
    let from = $state<number>()
    let count = $state(1)
    let current = $state(0)
    let controller: AbortController | null = null
    let error = $state('')
    let result = $state('')
    const proposals = $derived(chat.postMemory?.pending ?? [])
    const cursor = $derived(reviewPosition(chat))
    const batches = $derived.by(() => {
        if (forward) return planReview(chat, from == null ? undefined : from - 1, count, range)
        const lines = recentScenes(chat, turn, range).filter(line => !!line.source)
        return lines.length ? [{ lines, end: undefined }] : []
    })
    const validStart = $derived(!forward || (from == null ? !cursor.changed :
        Number.isSafeInteger(from) && from > cursor.floor && from <= chat.message.length))
    onDestroy(() => { controller?.abort(); working = false })

    function collectLocally() {
        if (working || !isShown(char, chat) || !validStart || !batches.length) return
        const lines = batches.flatMap(b => b.lines)
        const notes = localSuggestions(lines, chat.bookmarks ?? [], v4, 12)
        const { added, full } = enqueueSuggestions(chat, notes)
        if (added) changed()
        error = full ? t('검토함이 가득 찼어요.', 'Review queue is full.') : ''
        result = added ? t('검토함에 추가한 문장 ', 'Passages added for review · ') + added :
            t('새로 제안할 문장을 찾지 못했어요.', 'No new sentences found.')
    }
    async function extract() {
        if (working || reviewed || proposals.length || !batches.length || !validStart || !isShown(char, chat)) return
        const run = controller = new AbortController()
        const release = beginTool('memory', run.signal)
        const plan = batches
        let added = 0, rejected = 0
        const done: ReviewBatch['lines'] = []
        working = true
        current = 0
        error = result = ''
        try {
            for (const batch of plan) {
                const scene = batch.lines
                current++
                if (chat.isStreaming || !reviewCurrent(chat, scene)) throw new Error(t('원문이 바뀌어 정리를 멈췄습니다.', 'A source changed. Review stopped.'))
                const raw = await askStudio(char, chat, extractionPrompt(scene, ko), run.signal)
                const extracted = verifiedSuggestions(parseModelJson(raw), scene, v4)
                if (run.signal.aborted || !isShown(char, chat)) return
                if (!reviewCurrent(chat, scene)) throw new Error(t('원문이 달라져 결과를 사용하지 않았습니다.', 'Source changed. Result discarded.'))
                const count = enqueueSuggestions(chat, extracted.notes)
                if (count.added) changed()
                added += count.added
                rejected += extracted.rejected
                if (count.full) throw new Error(t('검토함이 가득 차서 멈췄습니다.', 'Stopped because the review queue is full.'))
                if (batch.end) {
                    done.push(...scene)
                    reviewed = { lines: [...done], end: batch.end }
                }
            }
            if (rejected) result = t('인용이나 숫자를 확인할 수 없어 제외한 후보 ', 'Rejected for invalid quotations or numbers · ') + rejected
            else if (!added) result = t('새로 확인할 기억이 없습니다.', 'No new verified suggestions.')
        } catch (e) {
            if (!run.signal.aborted) error = e instanceof SyntaxError ?
                t('모델의 응답이나 출처를 확인할 수 없어 멈췄습니다.', 'Could not verify the response or its sources.') :
                e instanceof Error ? e.message : String(e)
        } finally { release(); working = false; controller = null }
    }
</script>

<div class="rp-hint rp-stack">
    <div class="rp-row">
        <button class:rp-picked={!forward} disabled={working} onclick={() => forward = false}>{t('최근 대화', 'Recent')}</button>
        <button class:rp-picked={forward} disabled={working} onclick={() => forward = true}>{t('순서대로 정리', 'Work forward')}</button>
        <select aria-label={t('한 번에 볼 메시지 수', 'Messages per call')} bind:value={range} disabled={working}>
            {#each [4, 8, 12, 24] as n}<option value={n}>{t('최대 ', 'Up to ')}{n}{t('개', ' turns')}</option>{/each}
        </select>
    </div>
    {#if forward}
        <div class="rp-row">
            <label class="rp-row">{t('시작 메시지', 'Start at')}
                <input type="number" min={cursor.floor+1} max={chat.message.length} disabled={working} bind:value={from} placeholder={'#' + (cursor.start+1)} />
            </label>
            <label class="rp-row">{t('요청 한도', 'Call limit')}
                <select aria-label={t('요청 한도', 'Call limit')} bind:value={count} disabled={working}>
                    {#each [1,2,3,4,5] as n}<option value={n}>{n}{t('회', ' calls')}</option>{/each}
                </select>
            </label>
        </div>
        {#if !validStart}
            <p class="rp-error">{t('저장한 위치가 바뀌었거나 범위를 벗어났습니다. 시작 번호를 선택해 주세요.', 'Choose a valid starting message. The saved position may have changed.')}</p>
        {:else if !batches.length}
            <p>{t('정리할 다음 메시지가 없습니다.', 'No more messages to review.')}</p>
        {:else}
            <p class="rp-muted">{t('긴 메시지는 다음 구간에 이어집니다. 확인한 곳까지 직접 표시하면 다른 기기에서도 이어서 볼 수 있어요.', 'Long messages continue into the next batch. Mark your place after reviewing to resume on another device.')}</p>
        {/if}
    {/if}
    {#if validStart}
        {#each batches as batch, i}
            <details><summary>{t('보낼 원문', 'Preview input')} · {i+1} / {batches.length} · #{batch.lines[0].at+1} – #{batch.lines.at(-1).at+1}</summary>
                {#each batch.lines as line}<p class="rp-rule rp-copy">#{line.at+1} {line.text}</p>{/each}
            </details>
        {/each}
    {/if}
    {#if !working && !reviewed && validStart && batches.length}
        <div class="rp-row">
            <button disabled={!!chat.isStreaming} onclick={collectLocally}>{t('기기에서 문장 찾기', 'Find passages locally')}</button>
            <span class="rp-muted rp-grow">{t('비용 없이 북마크와 약속·사건 문장을 찾습니다.', 'Find bookmarks, commitments and events without a paid call.')}</span>
        </div>
    {/if}
    {#if working}<button onclick={() => controller?.abort()}>{t('정리 중 · 취소', 'Working · Cancel')} {current} / {batches.length}</button>
    {:else if !reviewed && !proposals.length && validStart && batches.length}
        <p class="rp-muted"><strong>{studioModel(chat).label || t('모델 설정 필요', 'Set up a model')}</strong> · {t('위 원문을 보조 모델에 보냅니다. 비용이 들 수 있어요. 후보는 검토함에만 저장하고, 승인 후 회상합니다.', 'Send to the auxiliary model. Charges may apply. Suggestions stay in the review queue until approved.')}</p>
        <button disabled={!!chat.isStreaming} onclick={extract}>{t('기억 후보 찾기', 'Suggest notes')} · {batches.length}{t('회 요청', ' calls')}</button>
    {/if}
    {#if error}<p class="rp-error" role="alert">{error}</p>{/if}
    {#if result}<p role="status">{result}</p>{/if}
</div>

<style>
    input[type=number] { width: 98px }
    details[open] { max-height: 260px; overflow-y: auto }
</style>
