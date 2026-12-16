<script lang="ts">
    import { ArrowUpDownIcon, EyeIcon, GitBranchIcon, PencilIcon } from '@lucide/svelte'
    import { storyBoard } from 'src/ts/process/memory/storyBoard'
    import { phaseName, storyKey } from 'src/ts/process/memory/memoryStory'
    import { kindName, type MemoryBook, type MemoryCard, type memoryTimeline, type locateSources } from 'src/ts/process/memory/memoryBook'
    import type { Chat } from 'src/ts/storage/databaseTypes'

    let { chat, book, timeline, ko, found, chooseView, jump, edit, revise }: {
        chat: Chat, book: MemoryBook, timeline: ReturnType<typeof memoryTimeline>, ko: boolean,
        found: ReturnType<typeof locateSources> | undefined, chooseView: (value: string) => void,
        jump: (at: number) => void, edit: (c: MemoryCard) => void, revise: (prior: MemoryCard, suggestion?: MemoryCard) => void
    } = $props()
    const t = (a: string, b: string) => ko ? a : b
    const board = $derived(storyBoard(book, found, timeline))
    const groups = $derived([
        { id: 'all', name: t('전체', 'All'), n: board.rows.length },
        { id: 'open', name: t('남은 일', 'Open'), n: board.open },
        { id: 'changes', name: t('변경 이력', 'Changes'), n: board.changes },
        { id: 'review', name: t('확인 필요', 'Check'), n: board.review },
        { id: 'hidden', name: t('시점 밖', 'Hidden'), n: board.hidden },
    ])
    let filter = $state('all')
    let person = $state('')
    let order = $state(false)
    let more = $state(25)
    const rows = $derived.by(() => {
        const result = board.rows.filter(r => {
            if (person && !r.names.has(storyKey(person))) return false
            if (filter === 'open') return r.card.phase === 'open' && !r.stale && !r.hidden
            if (filter === 'changes') return r.past.length > 1
            if (filter === 'review') return r.stale || r.overlap || r.card.phase === 'uncertain'
            if (filter === 'hidden') return r.hidden
            return true
        })
        return order ? result.reverse() : result
    })
    const viewpoints = $derived([...new Set([book.viewpoint, ...board.knowers, ...board.cast.map(p => p.name)].filter(Boolean))])
</script>

<div class="rp-stack">
    <div class="lens rp-stack">
        <div class="rp-row">
            <EyeIcon size={17} /><strong>{t('누구의 시점인가요?', 'Whose viewpoint?')}</strong>
            <select class="rp-grow" value={book.viewpoint ?? ''} aria-label={t('시점 선택', 'Viewpoint')} onchange={e => chooseView(e.currentTarget.value)}>
                <option value="">{t('공유 기억만', 'Shared notes only')}</option>
                {#each viewpoints as name}<option value={name}>{name}</option>{/each}
            </select>
        </div>
        <p class="rp-muted">{t('공유 기억에 더해 선택한 인물만 아는 사실도 회상합니다. 카드의 ‘아는 사람’에 이름을 적어 주세요. 일반 채팅 본문과 HypaV3 요약은 그대로입니다.',
            'Include shared notes plus facts this person knows. Add names to “Only known to” on a note. Regular messages and HypaV3 summaries stay unchanged.')}</p>
    </div>
    <div class="filters">
        {#each groups as group}
            <button class:rp-picked={group.id === filter} aria-pressed={group.id === filter} onclick={() => {filter = group.id; more = 25}}>
                {group.name} <strong>{group.n}</strong>
            </button>
        {/each}
    </div>
    <div class="rp-row rp-spread">
        {#if board.cast.length}
            <select class="rp-grow" aria-label={t('인물별 흐름', 'Filter by person')} bind:value={person} onchange={() => more = 25}>
                <option value="">{t('모든 인물', 'All people')}</option>
                {#each board.cast as item}<option value={item.name}>{item.name} · {item.count}</option>{/each}
            </select>
        {/if}
        <button class="rp-link" onclick={() => order = !order}>
            <ArrowUpDownIcon size={14}/>{order ? t('처음부터', 'Oldest first') : t('최근부터', 'Newest first')}
        </button>
    </div>
    <p class="rp-muted">{t('연결한 원문 순서로 표시합니다. 원문이 없는 기억은 등록 순서로 모아 놓습니다.', 'Sorted by linked messages. Unlinked entries are grouped by creation order.')}</p>
    {#if !found && book.cards.length}
        <p class="rp-muted" role="status">{chat.isStreaming ? t('응답이 끝나면 출처를 확인합니다.', 'Checking sources after generation.') : t('출처 확인 중…', 'Checking sources…')}</p>
    {/if}
    <div class="flow">
        {#each rows.slice(0, more) as r (r.card.id)}
            {@const c = r.card}
            <article class="rp-stack" class:open={c.phase === 'open'} class:warn={r.overlap || r.stale}>
                <div class="rp-row">
                    <strong class="rp-grow">{c.title || kindName(c.kind,ko)}</strong>
                    {#if c.pastEvent}<small class="rp-muted">{t('과거 사건','Past event')}</small>{/if}
                    {#if r.at >= 0}<button class="rp-link" onclick={() => jump(r.at)}>#{r.at + 1}</button>{/if}
                </div>
                {#if c.storyTime || c.phase || c.people?.length}
                    <p class="meta">{[c.storyTime, c.phase && phaseName(c.phase, ko), ...c.people ?? []].filter(Boolean).join(' · ')}</p>
                {/if}
                <p class="rp-copy">{c.text}</p>
                {#if r.hidden}<p class="rp-muted">{t('이 시점에서 회상하지 않음', 'Hidden from this viewpoint')}</p>{/if}
                {#if r.stale}<p class="rp-error">{t('출처가 달라졌어요. 원문을 확인하고 다시 연결하세요.', 'Source changed. Check it before relinking.')}</p>{/if}
                {#if r.overlap}<p class="rp-muted">{t('같은 제목에 다른 내용이 있어요. 두 기억이 모두 유효한지 확인하세요.', 'Another note has the same title. Check whether both still apply.')}</p>{/if}
                {#if r.past.length > 1}
                    <details><summary>{t('이전 기록 보기', 'Earlier versions')} · {r.past.length - 1}</summary>
                        {#each r.past as prior}
                            {#if prior.id !== c.id}
                                <p class="rp-rule rp-copy">{prior.storyTime ? prior.storyTime + ' · ' : ''}{prior.text}</p>
                            {/if}
                        {/each}
                    </details>
                {/if}
                <div class="rp-row">
                    <button class="rp-link" onclick={() => edit(c)}><PencilIcon size={14}/>{t('수정', 'Edit')}</button>
                    {#if !c.pastEvent}<button class="rp-link" onclick={() => revise(c)}><GitBranchIcon size={14}/>{t('변경 기록', 'Record change')}</button>{/if}
                </div>
            </article>
        {:else}
            <p class="rp-hint">{board.rows.length ? t('이 조건에 맞는 기억이 없습니다.', 'No notes in this view.') :
                t('기억 탭에서 먼저 대화를 정리해 보세요. 인물별로 사건과 변화를 모아 볼 수 있어요.', 'Add a note on the Notes tab to see events and changes by person.')}</p>
        {/each}
    </div>
    {#if rows.length > more}<button onclick={() => more += 25}>{t('더 보기', 'Show more')}</button>{/if}
</div>

<style>
    .lens { border: 1px solid var(--edge); background: var(--tint); border-radius: 14px; padding: 12px }
    .filters { display: flex; gap: 5px; flex-wrap: wrap }
    .filters button { font-size: 13px; padding: 6px 9px; flex: 1 0 auto }
    .flow { padding-left: 8px }
    .flow article { position: relative; padding: 0 0 16px 18px; gap: 5px; border-left: 1px solid var(--edge); overflow-wrap: anywhere }
    .flow article::before { content: ''; position: absolute; top: 12px; left: -5px; width: 9px; height: 9px; border-radius: 50%; background: var(--soft); box-shadow: 0 0 0 3px var(--tint) }
    .flow article.open::before { background: var(--accent) }
    .flow article.warn::before { background: var(--bad) }
    .meta { color: var(--accent-ink); font-size: 13px }
</style>
