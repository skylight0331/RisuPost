<script lang="ts">
    import { revealInPanel } from './revealInPanel'
    import { untrack } from 'svelte'
    import { ChevronLeftIcon, ChevronRightIcon } from '@lucide/svelte'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import { activeMessageRevision } from 'src/ts/storage/saveLoop.svelte'
    import { eventCoverage, eventLimit, eventLine, type Coverage } from 'src/ts/process/memory/memoryEvents'
    import type { ReviewBatch } from 'src/ts/process/memory/memoryReview'

    type Lines = ReviewBatch['lines']
    let { chat, ko, working, chosen = $bindable() }:
        { chat: Chat, ko: boolean, working: boolean, chosen: Lines } = $props()
    const t = (a: string,b: string) => ko ? a : b
    const size = 5
    let coverage = $state.raw<Coverage>()
    let page = $state(0)
    let all = $state(false)
    let number = $state<number>()
    let prompt = $state('')
    let failed = $state(false)
    const available = $derived((all ? coverage?.available : coverage?.gaps) ?? [])
    const pages = $derived(Math.ceil(available.length / size))
    const visible = $derived(available.slice(page * size, page * size + size)
        .map(row => eventLine(chat, row)).filter((r): r is Lines[number] => !!r))

    $effect(() => {
        void activeMessageRevision.value
        void chat.message.length
        void chat.postMemory
        void chat.postMemory?.viewpoint
        let live = true
        coverage = undefined
        chosen = []
        failed = false
        if (chat.isStreaming) return
        untrack(() => eventCoverage(chat, () => live)).then(result => {
            if (!live) return
            if (!result) { failed = true; return }
            all = !result.gaps.length
            number = undefined
            prompt = ''
            page = 0
            coverage = result
        }).catch(() => { if (live) failed = true })
        return () => { live = false }
    })

    function jump() {
        if (working || !Number.isSafeInteger(number) || number < 1) return
        const at = number - 1
        let low = 0, high = available.length
        while (low < high) {
            const mid = (low + high) >>> 1
            if (available[mid].at < at) low = mid + 1
            else high = mid
        }
        page = Math.min(pages - 1, Math.floor(low / size))
        prompt = available[low]?.at === at ? '' :
            t('해당 번호는 목록에 없어 가까운 답변을 표시합니다.', 'That reply is outside this list. Showing nearby replies.')
    }
    function toggle(line: Lines[number]) {
        if (working) return
        if (chosen.some(c => c.at === line.at)) chosen = chosen.filter(c => c.at !== line.at)
        else if (chosen.length < eventLimit) chosen = [...chosen, line].sort((a, b) => a.at - b.at)
    }
</script>

{#if chat.isStreaming}
    <p class="rp-muted">{t('응답이 끝나면 확인할 수 있어요.', 'Wait for the reply to finish.')}</p>
{:else if failed}
    <p class="rp-error">{t('대화가 바뀌었습니다. 사건 보충을 다시 열어 주세요.', 'The chat changed. Reopen this list.')}</p>
{:else if !coverage}
    <p role="status" class="rp-muted">{t('원문과 기록을 대조하는 중…', 'Checking citations…')}</p>
{:else}
    <div use:revealInPanel class="rp-row">
        <strong>{t('기억에 연결한 답변', 'Replies with notes')} {coverage.linked} / {coverage.total}</strong>
        {#if coverage.queued}<span class="rp-muted">{t('검토 중', 'In review')} {coverage.queued}</span>{/if}
    </div>
    {#if coverage.available.length}
        {#if coverage.gaps.length}
            <div class="rp-row">
                <button disabled={working} class:rp-picked={!all} aria-pressed={!all}
                    onclick={() => { all = false; page = 0 }}>{t('기록 사이', 'Between notes')} · {coverage.gaps.length}</button>
                <button disabled={working} class:rp-picked={all} aria-pressed={all}
                    onclick={() => { all = true; page = 0 }}>{t('미연결 전체', 'All unlinked')} · {coverage.available.length}</button>
            </div>
        {/if}
        <p class="rp-muted">{t('필요한 답변만 고르세요. 승인한 사건은 과거 기록으로 남고 현재 설정은 그대로예요.',
            'Pick only replies worth remembering. Approved events stay separate from current facts.')}</p>
        {#if pages > 1}
            <form class="rp-row jump" onsubmit={e => { e.preventDefault(); e.currentTarget.querySelector('input')?.blur(); jump() }}>
                <input class="rp-grow" type="number" min="1" max={chat.message.length} bind:value={number}
                    disabled={working} aria-label={t('답변 번호', 'Reply number')} placeholder={t('답변 번호', 'Reply number') + ' #'} />
                <button type="submit" disabled={working || !number}>{t('찾기', 'Go')}</button>
                <button type="button" disabled={working || page + 1 === pages}
                    onclick={() => { number = undefined; prompt = ''; page = pages - 1 }}>{t('끝으로', 'Last')}</button>
            </form>
            {#if prompt}<p class="rp-muted" role="status">{prompt}</p>{/if}
        {/if}
        <div class="entries">
            {#each visible as line (line.source.id)}
                {@const checked = chosen.some(c => c.at === line.at)}
                <label class:checked class:target={line.at+1 === number}>
                    <input type="checkbox" {checked} disabled={working || !checked && chosen.length >= eventLimit}
                        aria-label={t('사건 선택 #', 'Select reply #') + (line.at + 1)} onchange={() => toggle(line)} />
                    <span>#{line.at+1} · {line.text.slice(0,100)}{line.text.length > 100 ? '…' : ''}</span>
                </label>
            {/each}
        </div>
        <div class="rp-row">
            <strong class="rp-grow">{t('선택', 'Selected')} {chosen.length} / {eventLimit}</strong>
            {#if chosen.length}<button class="rp-link" disabled={working} onclick={() => chosen = []}>{t('해제', 'Clear')}</button>{/if}
            {#if pages > 1}
                <button class="rp-icon" aria-label={t('이전 쪽','Previous page')} disabled={working || !page} onclick={() => page--}><ChevronLeftIcon size={17}/></button>
                <span>{page+1} / {pages}</span>
                <button class="rp-icon" aria-label={t('다음 쪽','Next page')} disabled={working || page+1 >= pages} onclick={() => page++}><ChevronRightIcon size={17}/></button>
            {/if}
        </div>
        {#if chosen.some(c => c.continues)}
            <p class="rp-muted">{t('긴 답변은 앞 8,000자까지 사용해요. 나머지는 순서대로 정리에서 볼 수 있습니다.',
                'Long replies use the first 8,000 characters. Use Work forward for the rest.')}</p>
        {/if}
    {:else}
        <p class="rp-muted">{t('보충할 답변이 없어요.', 'No unlinked replies.')}</p>
    {/if}
{/if}

<style>
    .jump input.rp-grow {flex-basis: 6rem}
    .entries {display: grid; gap: .35rem; min-width: 0}
    .entries label {display: flex; gap: .55rem; align-items: center; padding: .55rem; border: 1px solid transparent; border-radius: .6rem; cursor: pointer; line-height: 1.45}
    .entries .checked {border-color: var(--accent-ink); color: var(--ink)}
    .entries .target {background: var(--hover)}
    .entries span {overflow-wrap: anywhere; display: -webkit-box; line-clamp: 2; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden}
    .entries input {flex: 0 0 auto}
</style>
