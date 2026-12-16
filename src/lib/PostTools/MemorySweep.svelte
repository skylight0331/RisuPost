<script lang="ts">
    import { onDestroy } from 'svelte'
    import { v4 } from 'uuid'
    import { BookOpenCheckIcon, ClipboardListIcon, BookmarkIcon, ScanTextIcon } from '@lucide/svelte'
    import { activeMessageRevision } from 'src/ts/storage/saveLoop.svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { isShown } from 'src/ts/postTools/model'
    import { queueSweep, sweepArchive, type Sweep } from 'src/ts/process/memory/storySweep'
    import { pendingLimit } from 'src/ts/process/memory/memorySuggestions'
    import { sceneLabel } from 'src/ts/process/memory/sceneSignals'
    let { chat, char, ko, changed }: { chat: Chat, char: character, ko: boolean, changed: () => void } = $props()
    const t = (a:string,b:string) => ko ? a : b
    const space = $derived(pendingLimit - (chat.postMemory?.pending?.length ?? 0))
    let n = $state(12)
    let selected = $state.raw<number[]>([])
    let result = $state.raw<Sweep>()
    let checked = $state(0)
    let total = $state(0)
    let busy = $state(false)
    let error = $state('')
    let added = $state<number>()
    let run = 0
    let revision: symbol
    let original: Chat['postMemory']
    function current() {
        return isShown(char, chat) && !chat.isStreaming && original === chat.postMemory && revision === activeMessageRevision.value
    }
    function stop() {
        run++
        busy = false
    }
    onDestroy(stop)
    function stale() {
        error = t('원문이나 검토함이 바뀌었어요. 다시 찾아 주세요.', 'The dialogue or the review queue changed. Scan again.')
        result = undefined
    }
    async function scan() {
        if (busy || !isShown(char, chat) || chat.isStreaming || space < 1) return
        const id = ++run
        original = chat.postMemory
        revision = activeMessageRevision.value
        checked = total = 0
        result = added = undefined
        error = ''
        busy = true
        try {
            const next = await sweepArchive(chat,n,() => id === run && current(),(done, count) => {
                if (id === run) { checked = done; total = count }
            })
            if (id !== run) return
            if (!next || !current()) { stale(); return }
            result = next
            selected = next.passages.map(p => p.at)
        } catch {
            if (id === run) error = t('장면을 찾지 못했어요. 대화가 끝난 뒤 다시 시도하세요.', 'Scan failed. Try again after the reply finishes.')
        } finally { if (id === run) busy = false }
    }
    function queue() {
        if (busy || !result || !selected.length) return
        if (!current()) { stale(); return }
        const count = queueSweep(chat, result.passages.filter(b => selected.includes(b.at)), v4)
        if (!count) { stale(); return }
        added = count.added
        if (added) changed()
        result = undefined
    }
</script>

<section class="sweep">
    <h4 class="rp-row"><BookOpenCheckIcon size={19}/>{t('긴 대화에서 골고루 찾기','Review the whole chat')}</h4>
    <p class="rp-muted">{t('아직 기록하지 않은 답변에서 북마크, 약속, 관계와 사건을 골라요. 기기에서만 읽고, 고른 문장은 검토함에 과거 사건으로 넣어요.',
        'Find bookmarks and turning points across unlinked replies on this device. Queue chosen passages as past events.')}</p>
    {#if space < 1}
        <p>{t('검토함이 가득 찼어요. 아래 후보를 먼저 확인하세요.', 'Review the queued suggestions below to make room.')}</p>
    {:else if busy}
        <p class="rp-muted" role="status">{total ? t('장면 고르는 중', 'Reading scenes') + ' · ' + checked.toLocaleString() + ' / ' + total.toLocaleString() : t('기록이 없는 답변 찾는 중…','Checking coverage…')}</p>
        <progress max={Math.max(1,total)} value={checked}></progress>
        <button onclick={stop}>{t('중지','Stop')}</button>
    {:else}
        <div class="rp-row">
            <select aria-label={t('고를 문장 수', 'Number of passages')} class="rp-grow" bind:value={n} onchange={() => { result = undefined; added = undefined }}>
                {#each [6, 12, 24] as count}<option value={count}>{t('최대 ', 'Up to ')}{count}{t('개', ' passages')}</option>{/each}
            </select>
            <button class:rp-primary={!result} disabled={!!chat.isStreaming} onclick={scan}><ScanTextIcon size={16}/>{result ? t('다시 찾기','Scan again') : t('전체에서 찾기','Scan chat')}</button>
        </div>
        {#if space < n}<p class="rp-muted">{t('검토함에 남은 자리', 'Spaces left in review')} · {space}</p>{/if}
    {/if}
    {#if error}<p class="rp-error" role="alert">{error}</p>{/if}
    {#if result}
        <p class="rp-muted">{t('확인한 답변', 'Replies checked')} {result.checked.toLocaleString()} · {t('미연결', 'Unlinked')} {result.unlinked.toLocaleString()}
            {#if result.skipped} · {t('긴 답변 건너뜀', 'Oversized replies skipped')} {result.skipped}{/if}</p>
        {#if result.passages.length}
            <div class="rp-row rp-spread">
                <strong>{selected.length} / {result.passages.length} {t('선택', 'selected')}</strong>
                <button class="rp-link" onclick={() => selected = selected.length ? [] : result.passages.map(b => b.at)}>{selected.length ? t('선택 해제','Clear') : t('전체 선택', 'Select all')}</button>
            </div>
            <div class="passages" role="group" aria-label={t('정리할 장면','Passages to queue')}>
                {#each result.passages as b}
                    <label class:chosen={selected.includes(b.at)}>
                        <input type="checkbox" checked={selected.includes(b.at)} onchange={e => selected = e.currentTarget.checked ? [...selected,b.at] : selected.filter(at => at !== b.at)} />
                        <span>
                            <small>#{b.at+1} · {sceneLabel(b.kind,ko)} {#if b.starred}<BookmarkIcon size={12}/>{/if}</small>
                            {b.text}
                        </span>
                    </label>
                {/each}
            </div>
            <button class="rp-primary" onclick={queue} disabled={!!chat.isStreaming || !selected.length}>
                <ClipboardListIcon size={17}/>{t('검토함에 담기', 'Queue for review')} · {selected.length}
            </button>
        {:else}
            <p>{t('더 고를 장면이 없어요. 과거 사건 보충에서 답변을 직접 고를 수 있어요.',
                'No more highlights. Pick individual replies in Backfill events.')}</p>
        {/if}
    {/if}
    {#if added != null}
        <p role="status">{t('검토함에 추가한 사건', 'Events added to review')} · {added} {t('개. 아래에서 확인 후 저장해 주세요.', '· Review and save them below.')}</p>
    {/if}
</section>

<style>
    .sweep { display: flex; flex-direction: column; gap: 12px }
    .sweep .rp-grow { flex-basis: 85px }
    .sweep progress { width: 100%; accent-color: var(--accent) }
    .sweep .passages { max-height: min(42dvh, 390px); overflow: auto; padding-right: 4px; scrollbar-width: thin }
    .sweep .passages label { display: flex; flex-direction: row; align-items: flex-start; gap: 10px; background: var(--base); border: 1px solid var(--edge); padding: 13px; border-radius: 13px; cursor: pointer; line-height: 1.6; color: var(--ink); overflow-wrap: anywhere }
    .passages label + label { margin-top: 7px }
    .sweep .passages .chosen { background: var(--tint) }
    .sweep .passages input { margin-top: 3px; flex: none; accent-color: var(--accent) }
    .passages small { display: flex; align-items: center; gap: 6px; color: var(--accent-ink); font-size: 12px; margin-bottom: 5px }
</style>
