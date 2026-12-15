<script lang="ts">
    import { yieldTask } from 'src/ts/gui/yieldTask'
    import { onDestroy, onMount } from 'svelte'
    import RecallPreview from './RecallPreview.svelte'
    import MemoryReview from './MemoryReview.svelte'
    import { reviewCurrent, type ReviewBatch } from 'src/ts/process/memory/memoryReview'
    import MemoryTransfer from './MemoryTransfer.svelte'
    import { v4 } from 'uuid'
    import { ArchiveIcon, BookOpenIcon, CheckIcon, CornerUpRightIcon, HistoryIcon, PencilIcon, PinIcon, PlusIcon, SearchIcon, SparklesIcon, XIcon } from '@lucide/svelte'
    import { DBState, ScrollToMessageStore } from 'src/ts/stores.svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { closePostPanel } from 'src/ts/postTools/panel'
    import { isShown } from 'src/ts/postTools/model'
    import { sourceLinks } from 'src/ts/process/memory/sourceLinks.svelte'
    import { activeMessageRevision, trackChatForSave } from 'src/ts/storage/saveLoop.svelte'
    import { kindName, memoryKinds, memoryTimeline, putCard, readBook, recentScenes,
        sourcesCurrent, cleanMemory, type MemoryCard, type MemoryKind, type MemoryState } from 'src/ts/process/memory/memoryBook'
    import { createMemoryPreset, getResolvedMemoryPreset, setChatMemoryPreset, syncMemoryMirror } from 'src/ts/process/memory/memoryPresets'
    import { ceilings, recallBlock, recallLabel, recallMode, recallModes, type RecallMode } from 'src/ts/process/memory/recallProfiles'
    import { recallReceipts } from 'src/ts/process/memory/recallTrace'

    let { char, chat, ko, turn, visible }: { char: character, chat: Chat, ko: boolean, turn?: number, visible: boolean } = $props()
    const t = (a: string, b: string) => ko ? a : b
    const preset = $derived(getResolvedMemoryPreset(DBState.db, char, chat))
    const inherited = $derived(getResolvedMemoryPreset(DBState.db, char, { memoryPresetId: 'default' }))
    const mode = $derived(recallMode(preset))
    const book = $derived(readBook(chat.postMemory))
    const timeline = $derived(memoryTimeline(book.cards))
    let sourceNumber = $state<number | undefined>()
    let replacing = $state('')
    const receipt = $derived($recallReceipts.get(chat.id))
    let view = $state<'cards' | 'search' | 'receipt' | 'preview'>('cards')
    let filter = $state<MemoryKind | 'all' | 'archived' | 'pending' | 'previous'>('all')
    let query = $state('')
    let results = $state<number[]>([])
    let searched = $state(false)
    let mutedOnly = $state(false)
    let searching = $state(false)
    let more = $state(-1)
    let searchedFor = $state('')
    let request = 0
    let limit = $state(30)
    let editing = $state<MemoryCard | null>(null)
    let tags = $state('')
    let error = $state('')
    let status = $state('')
    let inspecting = $state(false)
    let working = $state(false)
    let reviewed = $state.raw<ReviewBatch>()
    let proposals = $state<MemoryCard[]>([])
    const readLinks = sourceLinks(() => {
        if (!visible || view !== 'cards' || chat.isStreaming) return
        // Track only the source list during an edit, not every keystroke in a note.
        const cards = editing ? [{ sources: editing.sources.slice() }] : [...book.cards, ...proposals]
        return { rows: chat.message, cards, excluded: book.excluded, revision: activeMessageRevision.value }
    })
    const found = $derived(readLinks())
    const filtered = $derived.by(() => {
        const needle = query.trim().toLocaleLowerCase()
        return book.cards.filter(c => {
            if (filter === 'archived' ? c.state !== 'archived' : c.state === 'archived') return false
            if (filter === 'previous' && !timeline.previous.has(c.id)) return false
            if (filter !== 'previous' && filter !== 'archived' && timeline.previous.has(c.id)) return false
            if (filter === 'pending' && (!found || sourcesCurrent(c, found))) return false
            if (!['pending', 'all', 'archived', 'previous'].includes(filter) && c.kind !== filter) return false
            return !needle || [c.title, c.text, ...c.keywords].some(k => k.toLocaleLowerCase().includes(needle))
        }).sort((a,b) => Number(b.state === 'pinned') - Number(a.state === 'pinned') || b.updated - a.updated)
    })
    let removeId = $state('')
    function changed() {
        trackChatForSave(char.chaId, chat.id)
        status = t('이 대화에 반영했습니다.', 'Updated this chat.')
        error = ''
    }
    function selectMode(value: string) {
        if (!isShown(char, chat)) return
        if (value.startsWith('new:')) {
            const next = value.slice(4) as RecallMode
            const p = createMemoryPreset('PostMemory · ' + recallLabel(next, ko), v4())
            if (next !== 'hybrid') delete p.canon
            p.blocks = [recallBlock(next)]
            DBState.db.memoryPresets = [...(DBState.db.memoryPresets ?? []), p]
            syncMemoryMirror(DBState.db)
            value = p.id
        }
        setChatMemoryPreset(DBState.db, char, chat, value)
        changed()
    }
    function edit(card?: MemoryCard, at?: number) {
        const line = at != null ? recentScenes(chat, at, 1).find(x => x.at === at) : null
        if (at != null && !line) {
            error = t('비활성화했거나 제외한 메시지입니다.', 'This message is disabled or excluded.')
            return
        }
        editing = card ? { ...card } : {
            id: v4(), kind: 'fact', state: 'related', title: '', text: line?.text.slice(0, 1600) ?? '',
            keywords: [], sources: line?.source ? [line.source] : [], updated: Date.now(),
        }
        replacing = ''
        sourceNumber = undefined
        tags = editing.keywords.join(', ')
        removeId = ''
        error = status = ''
        view = 'cards'
        inspecting = false
    }
    function revise(prior: MemoryCard, suggestion?: MemoryCard) {
        edit({
            ...(suggestion ?? { ...prior, id: v4(), text: '', sources: [] }),
            series: prior.series || prior.id, updated: Date.now(), state: prior.state,
        })
        replacing = prior.id
        filter = 'all'
        query = ''
    }
    function attach() {
        const at = Number(sourceNumber) - 1
        if (!editing || !Number.isSafeInteger(at) || at < 0 || at >= chat.message.length) return
        const line = recentScenes(chat, at, 1).find(r => r.at === at)
        if (!line?.source) {
            error = t('이 원문을 연결할 수 없습니다.', 'This source cannot be linked.')
            return
        }
        if (!editing.sources.some(s => s.id === line.source.id)) editing.sources = [...editing.sources, line.source]
        error = ''
        sourceNumber = undefined
    }
    onMount(() => { if (turn != null) edit(undefined, turn) })
    onDestroy(() => { request++ })
    function save(card: MemoryCard) {
        if (!isShown(char, chat)) return
        if (replacing && timeline.current.get(card.series)?.id !== replacing) {
            error = t('원래 기억이 바뀌었습니다. 목록에서 다시 확인해 주세요.', 'The original note changed. Review the current version again.')
            return
        }
        if (!putCard(chat, { ...card, updated: Date.now() })) {
            error = t('기억 내용을 확인해 주세요. 최대 1,600자입니다.', 'Check the note. The limit is 1,600 characters.')
            return
        }
        replacing = ''
        proposals = proposals.filter(p => p.id !== card.id)
        editing = null
        changed()
    }
    function setState(card: MemoryCard, state: MemoryState) { save({ ...card, state }) }
    function remove(card: MemoryCard) {
        if (!isShown(char, chat)) return
        chat.postMemory = { ...book, cards: book.cards.filter(c => c.id !== card.id) }
        removeId = ''
        changed()
    }
    function jump(index: number) {
        if (index < 0 || !isShown(char, chat)) return
        if (!closePostPanel()) return
        ScrollToMessageStore.value = index
    }
    function mute(id: string) {
        if (!id || !isShown(char, chat)) return
        const muted = new Set(book.excluded)
        if (muted.has(id)) muted.delete(id)
        else muted.add(id)
        chat.postMemory = { ...book, excluded: [...muted] }
        changed()
        if (mutedOnly) search()
    }
    async function search(append = false) {
        const key = ++request
        const needle = query.trim().toLowerCase()
        const muted = mutedOnly ? new Set(book.excluded) : null
        if (!append || needle !== searchedFor) { results = []; more = chat.message.length - 1 }
        searchedFor = needle
        searching = true
        const matches: number[] = []
        let until = performance.now() + 8
        let i = more
        for (; i >= 0 && matches.length < 50; i--) {
            if ((i & 63) === 0 && performance.now() >= until) {
                await yieldTask()
                if (key !== request) return
                until = performance.now() + 8
            }
            const m = chat.message[i]
            if (!m || m.disabled === 'allBefore') { i = -1; break }
            if (m.disabled || m.isComment || (muted && !muted.has(m.chatId))) continue
            if (!needle || m.data.toLowerCase().includes(needle)) matches.push(i)
        }
        more = i
        results = [...results, ...matches]
        searched = true
        searching = false
    }
    function excerpt(data: string) {
        const text = cleanMemory(data)
        const start = Math.max(0, text.toLowerCase().indexOf(searchedFor) - 90)
        return (start ? '…' : '') + text.slice(start, start + 280)
    }
    function markReviewed() {
        if (!reviewed || proposals.length || working || !isShown(char, chat)) return
        if (!reviewCurrent(chat, reviewed.lines)) {
            error = t('원문이 바뀌었습니다. 구간을 다시 확인해 주세요.', 'Review the range again. A message changed.')
            return
        }
        chat.postMemory = { ...book, reviewed: reviewed.end }
        reviewed = undefined
        inspecting = false
        changed()
        status = t('정리한 위치를 저장했습니다.', 'Saved your review position.')
    }
</script>

<div class="rp-stack">
    <div class="rp-row rp-spread">
        <div>
            <h3>{t('이 대화의 기억', 'Chat memories')}</h3>
            <div class="rp-muted">{mode ? t('회상 상한 ', 'Recall limit ') + Math.min(ceilings[mode], book.budget ?? Infinity) + t(' 토큰', ' tokens') : t('저장한 기억은 PostMemory를 선택하면 사용합니다.', 'Select PostMemory to use these notes.')}</div>
        </div>
        <select aria-label={t('기억 프리셋', 'Memory preset')} value={chat.memoryPresetId ?? 'default'}
            onchange={e => selectMode(e.currentTarget.value)}>
            <option value="default">{t('기본값 따르기', 'Inherit')} · {inherited?.name ?? t('꺼짐', 'Off')}</option>
            <option value="off">{t('장기기억 끄기', 'Memory off')}</option>
            {#each DBState.db.memoryPresets ?? [] as p}<option value={p.id}>{p.name}</option>{/each}
            <optgroup label={t('새 프리셋 만들고 적용', 'Create and apply')}>
                {#each recallModes as key}<option value={'new:' + key}>＋ {recallLabel(key, ko)}</option>{/each}
            </optgroup>
        </select>
    </div>
    {#if !mode}
        <div class="rp-hint rp-row rp-spread">
            <span class="rp-grow">{t('균형 모드는 추가 모델 호출 없이 관련 원문과 기억을 찾습니다.', 'Balanced retrieves related quotes and notes without extra model calls.')}</span>
            <button class="rp-primary" onclick={() => selectMode(DBState.db.memoryPresets?.find(p => recallMode(p) === 'balanced')?.id ?? 'new:balanced')}>{t('이 채팅에 균형 적용', 'Use Balanced')}</button>
        </div>
    {:else}
        <details>
            <summary>{t('회상 예산과 비용', 'Budget and cost')} · {recallLabel(mode, ko)}</summary>
            <div class="rp-row">
                <select aria-label={t('회상 상한', 'Recall cap')} value={book.budget ?? 0} onchange={e => {
                    chat.postMemory = { ...book, budget: Number(e.currentTarget.value) || undefined }
                    changed()
                }}>
                    <option value={0}>{t('모델에 맞춤', 'Auto')}</option>
                    {#each [128,256,384,512,768,1024].filter(n => n < ceilings[mode]) as n}<option value={n}>{n} {t('토큰', 'tokens')}</option>{/each}
                </select>
                <span class="rp-muted rp-grow">{mode === 'hybrid' ? t('HypaV3 요약과 임베딩 비용이 발생할 수 있습니다.', 'HypaV3 summaries and embeddings can cost extra.') : t('별도 호출 없음. 회상한 내용은 채팅 모델의 입력 토큰에 포함됩니다.', 'No extra requests. Recalled content counts toward model input.')}</span>
            </div>
        </details>
    {/if}
    {#if error}<p class="rp-error" role="alert">{error}</p>{:else if status}<p class="rp-muted" role="status">{status}</p>{/if}
    {#if editing}
        <form class="rp-stack" onsubmit={e => { e.preventDefault(); save({ ...editing, keywords: tags.split(/[,，]/) }) }}>
            {#if replacing}
                <div class="rp-stack rp-hint">
                    <strong>{t('변경 전', 'Before')}</strong>
                    <p class="rp-copy">{timeline.current.get(editing.series)?.text}</p>
                    <span>{t('수정 이력에 남기고 새 내용만 회상합니다. 새 기록을 보관하면 이전 기록이 다시 적용됩니다.', 'Only the new version will be recalled. Archive it to restore the earlier version.')}</span>
                </div>
            {/if}
            <div class="rp-row">
                <select aria-label={t('분류', 'Category')} bind:value={editing.kind}>
                    {#each memoryKinds as kind}<option value={kind}>{kindName(kind, ko)}</option>{/each}
                </select>
                <input class="rp-grow" maxlength="100" placeholder={t('제목', 'Title')} aria-label={t('제목', 'Title')} bind:value={editing.title} />
            </div>
            <label>{t('기억할 내용', 'What to remember')}<textarea rows="5" required maxlength="1600" bind:value={editing.text} placeholder={t('예: 유리 온실 열쇠는 은서가 보관한다.', 'Eunseo keeps the greenhouse key.')}></textarea></label>
            <label>{editing.kind === 'person' ? t('별명 · 쉼표로 구분, 다른 기억에서 본명도 검색', 'Aliases · comma separated, also match this name in other notes') : t('검색어 · 쉼표로 구분, 모델에 보내지 않음', 'Keywords · comma separated, kept local')}<input bind:value={tags} maxlength="1024" placeholder={t('은서, 정원사, 온실', 'Eunseo, gardener, greenhouse')} /></label>
            <label>{t('회상 방식', 'When to recall')}
                <select bind:value={editing.state}>
                    <option value="related">{t('관련 있을 때', 'When relevant')}</option>
                    <option value="pinned">{t('우선 포함 · 예산 안에서', 'Pinned · within budget')}</option>
                    <option value="archived">{t('보관만', 'Archive only')}</option>
                </select>
            </label>
            {#if editing.sources.length < 24 && chat.message.length}
                <div class="rp-row">
                    <input type="number" min="1" max={chat.message.length} bind:value={sourceNumber} class="rp-grow"
                        aria-label={t('원문 번호', 'Source number')} placeholder={t('원문 번호', 'Source number') + ' · 1–' + chat.message.length} />
                    <button type="button" onclick={attach} disabled={!sourceNumber || sourceNumber > chat.message.length}>{t('출처 연결', 'Link source')}</button>
                </div>
            {/if}
            {#if editing.sources.length}
                {@const links = found}
                <div class="rp-hint rp-stack">
                    <span>{t('연결한 원문이 바뀌거나 사라지면 회상을 멈춥니다.', 'Recall pauses when a source changes or disappears.')}</span>
                    {#each editing.sources as s}
                        {@const link = links?.get(s.id)}
                        {#if !links}
                            <span class="rp-muted">{t('출처 확인 중…', 'Checking sources…')}</span>
                        {:else if link && chat.message[link.at]?.chatId === s.id}
                            <span>#{link.at + 1} · {cleanMemory(chat.message[link.at].data).slice(0, 160)}</span>
                        {:else}<span>{t('출처를 사용할 수 없습니다.', 'Source unavailable.')}</span>{/if}
                    {/each}
                    <div class="rp-row">
                        {#if links && !sourcesCurrent(editing, links) && editing.sources.every(s => links.has(s.id))}
                            <button type="button" onclick={() => editing.sources = editing.sources.map(s => ({ id: s.id, hash: links.get(s.id).hash }))}>{t('확인한 원문에 다시 연결', 'Relink reviewed sources')}</button>
                        {/if}
                        <button type="button" onclick={() => editing.sources = []}>{t('출처 연결 해제', 'Detach sources')}</button>
                    </div>
                </div>
            {/if}
            <div class="rp-row rp-spread">
                <button type="button" onclick={() => { replacing = ''; editing = null }}>{t('취소', 'Cancel')}</button>
                <button type="submit" class="rp-primary" disabled={!editing.text.trim()}><CheckIcon size={16} />{t('기억 저장', 'Save memory')}</button>
            </div>
        </form>
    {:else}
        <div class="rp-row">
            <button class:rp-picked={view === 'cards'} onclick={() => { view = 'cards'; query = '' }}>{t('기억', 'Notes')} {book.cards.length}</button>
            <button class:rp-picked={view === 'search'} onclick={() => { view = 'search'; query = ''; search() }}>{t('원문 찾기', 'Sources')}</button>
            <button class:rp-picked={view === 'preview'} onclick={() => view = 'preview'}>{t('회상 연습', 'Try recall')}</button>
            <button class:rp-picked={view === 'receipt'} onclick={() => view = 'receipt'}>{t('직전 회상', 'Last recall')}</button>
        </div>
        {#if view === 'cards'}
            <div class="rp-row">
                <button class="rp-primary" disabled={working} onclick={() => edit()}><PlusIcon size={16} />{t('직접 쓰기', 'New note')}</button>
                <button disabled={working} onclick={() => inspecting = !inspecting}><SparklesIcon size={16} />{t('AI로 정리', 'Extract with AI')}</button>
            </div>
            {#if inspecting}
                <MemoryReview {chat} {char} {ko} {turn} bind:proposals bind:reviewed bind:working />
            {/if}
            {#if !working && reviewed}
                <div class="rp-row">
                    <button disabled={!!proposals.length} onclick={markReviewed}>
                        #{reviewed.lines.at(-1).at+1}{reviewed.end.offset ? t(' 일부', ' (partial)') : ''} · {t('여기까지 확인', 'Mark reviewed')}
                    </button>
                    <button class="rp-link" onclick={() => reviewed = undefined}>{t('위치 유지', 'Keep old position')}</button>
                    {#if proposals.length}<span class="rp-muted">{t('남은 후보를 저장하거나 제외하면 위치를 기록할 수 있습니다.', 'Save or dismiss suggestions before marking your place.')}</span>{/if}
                </div>
            {/if}
            {#if !found && (proposals.length || book.cards.length)}
                <p class="rp-muted" role="status">{chat.isStreaming ? t('응답이 끝나면 출처를 확인합니다.', 'Sources will be checked after the reply.') :
                    t('연결한 원문을 확인하고 있어요.', 'Checking sources…')}</p>
            {/if}
            {#each (working ? [] : proposals) as c (c.id)}
                {@const valid = found && sourcesCurrent(c, found)}
                {@const related = c.title && [...timeline.current.values()].find(v => v.kind === c.kind && v.title.toLowerCase() === c.title.toLowerCase())}
                <div class="rp-rule">
                    <h4>{t('후보', 'Suggestion')} · {c.title}</h4><p>{c.text}</p>
                    <div class="rp-row">
                        <button class="rp-link" disabled={!valid} onclick={() => save(c)}>{t('저장', 'Save')}</button>
                        {#if related}<button class="rp-link" disabled={!valid} onclick={() => revise(related, c)}>{t('같은 제목의 기억 갱신', 'Update matching note')}</button>{/if}
                        <button class="rp-link" onclick={() => edit(c)}>{t('원문 확인·수정', 'Review and edit')}</button>
                        <button class="rp-icon" aria-label={t('제외', 'Dismiss')} onclick={() => proposals = proposals.filter(p => p !== c)}><XIcon size={15} /></button>
                    </div>
                </div>
            {/each}
            {#if book.cards.length}
                <div class="rp-row">
                    <input type="search" class="rp-grow" placeholder={t('제목, 내용, 별명 검색', 'Search notes and aliases')} bind:value={query} />
                    <select aria-label={t('필터', 'Filter')} bind:value={filter}>
                        <option value="all">{t('전체', 'All')}</option>
                        {#each memoryKinds as k}<option value={k}>{kindName(k, ko)}</option>{/each}
                        <option value="pending">{t('출처 확인 필요', 'Review sources')}</option>
                        <option value="previous">{t('이전 기록', 'Earlier versions')} · {timeline.previous.size}</option>
                        <option value="archived">{t('보관함', 'Archive')}</option>
                    </select>
                </div>
            {/if}
            <div>
                {#each filtered.slice(0, limit) as c (c.id)}
                    {@const revisions = timeline.groups.get(c.series || c.id)}
                    <article class="rp-rule rp-stack">
                        <div class="rp-row rp-spread">
                            <strong>{c.title || kindName(c.kind, ko)}</strong>
                            <span class="rp-muted">{kindName(c.kind, ko)}{c.state === 'pinned' ? t(' · 고정', ' · Pinned') : ''}</span>
                        </div>
                        <p class="rp-copy">{c.text}</p>
                        {#if revisions.length > 1}
                            <details class="rp-hint">
                                <summary>{t('변경 이력', 'Version history')} · {revisions.length}</summary>
                                {#each revisions as v (v.id)}
                                    <div class="rp-rule">
                                        <span class="rp-muted">{v.state === 'archived' ? t('보관함', 'Archived') : timeline.previous.has(v.id) ? t('이전', 'Earlier') : t('현재', 'Current')}</span>
                                        <p class="rp-copy">{v.text}</p>
                                        {#each v.sources as s}
                                            {@const link = found?.get(s.id)}
                                            {#if link}<button class="rp-link" onclick={() => jump(link.at)}>#{link.at + 1}</button>{/if}
                                        {/each}
                                    </div>
                                {/each}
                            </details>
                        {/if}
                        {#if timeline.previous.has(c.id)}<p class="rp-muted">{t('다음 기록으로 대체되어 회상하지 않습니다.', 'A later version supersedes this note.')}</p>{/if}
                        {#if found && !sourcesCurrent(c, found)}<p class="rp-error">{t('원문 변경 또는 제외 · 회상 일시 중지', 'Source changed or excluded · not recalled')}</p>{/if}
                        <div class="rp-row">
                            {#each c.sources as s}
                                {@const link = found?.get(s.id)}
                                {#if link}<button class="rp-link" onclick={() => jump(link.at)}>#{link.at + 1}<CornerUpRightIcon size={14} /></button>{/if}
                            {/each}
                            <span class="spacer"></span>
                            {#if c.state !== 'archived' && !timeline.previous.has(c.id)}
                                <button class="rp-link" onclick={() => revise(c)}><HistoryIcon size={16} />{t('변경 기록', 'New version')}</button>
                            {/if}
                            {#if !timeline.previous.has(c.id) && c.state !== 'archived'}
                            <button class="rp-icon" class:rp-picked={c.state === 'pinned'} aria-label={t('고정 전환', 'Toggle pin')} aria-pressed={c.state === 'pinned'} onclick={() => setState(c, c.state === 'pinned' ? 'related' : 'pinned')}><PinIcon size={16} /></button>
                            {/if}
                            <button class="rp-icon" aria-label={t('수정', 'Edit')} onclick={() => edit(c)}><PencilIcon size={16} /></button>
                            <button class="rp-link" onclick={() => setState(c, c.state === 'archived' ? 'related' : 'archived')}><ArchiveIcon size={16} />{c.state === 'archived' ? t('복원', 'Restore') : t('보관', 'Archive')}</button>
                            {#if c.state === 'archived'}
                                <button class="rp-error rp-link" onclick={() => removeId === c.id ? remove(c) : removeId = c.id}>{removeId === c.id ? t('삭제 확인', 'Confirm deletion') : t('삭제', 'Delete')}</button>
                            {/if}
                        </div>
                    </article>
                {:else}
                    {#if filter !== 'pending' || found}
                    <div class="rp-empty rp-stack">
                        <BookOpenIcon size={30} />
                        <h3>{book.cards.length ? t('조건에 맞는 기억이 없습니다.', 'No matching notes.') : t('어떤 이야기를 남길까요?', 'What should stay in the story?')}</h3>
                        <p class="rp-muted">{t('메시지 메뉴에서 원문을 연결하거나 인물, 약속, 장면을 직접 기록하세요.', 'Link a message from its menu, or add a person, promise or scene.')}</p>
                    </div>
                    {/if}
                {/each}
                {#if filtered.length > limit}<button class="rp-link" onclick={() => limit += 30}>{t('더 보기', 'More')}</button>{/if}
            </div>
            <MemoryTransfer {book} {chat} {char} {ko} {changed} />
        {:else if view === 'search'}
            <form class="rp-row" onsubmit={e => { e.preventDefault(); search() }}>
                <input type="search" class="rp-grow" placeholder={t('대화 원문 검색', 'Search messages')} bind:value={query} />
                <button type="submit" aria-label={t('검색', 'Search')}><SearchIcon size={17} /></button>
                <button type="button" class:rp-picked={mutedOnly} aria-pressed={mutedOnly} onclick={() => { mutedOnly = !mutedOnly; search() }}>{t('제외 목록', 'Excluded')} · {book.excluded.length}</button>
            </form>
            <p class="rp-muted">{t('최신순으로 표시합니다. 회상에서 제외해도 일반 대화 문맥에는 남습니다.', 'Newest first. Exclusions only affect recall. Messages stay in ordinary chat context.')}</p>
            {#each results as at}
                {@const m = chat.message[at]}
                {#if m}
                    <div class="rp-rule">
                        <p>#{at+1} · {excerpt(m.data)}</p>
                        <div class="rp-row">
                            <button class="rp-link" onclick={() => jump(at)}>{t('이동', 'Jump')}</button>
                            <button class="rp-link" onclick={() => edit(undefined, at)}>{t('기억으로 남기기', 'Create note')}</button>
                            {#if m.chatId}<button class="rp-link" onclick={() => mute(m.chatId)}>{book.excluded.includes(m.chatId) ? t('회상 허용', 'Allow recall') : t('회상 제외', 'Exclude')}</button>{/if}
                        </div>
                    </div>
                {/if}
            {:else}
                {#if searched && !searching}<p class="rp-muted">{t('표시할 원문이 없습니다.', 'No matching messages.')}</p>{/if}
            {/each}
            {#if searching}<p role="status">{t('찾는 중…', 'Searching…')}</p>
            {:else if more >= 0}<button onclick={() => search(true)}>{t('더 보기', 'Load more')}</button>{/if}
        {:else if view === 'preview'}
            <RecallPreview {chat} {ko} cards={book.cards} {jump} {edit} />
        {:else if receipt && receipt.presetId === preset?.id}
            <div class="rp-hint">
                <strong>{receipt.tokens} / {receipt.cap} {t('토큰', 'tokens')}</strong> · {receipt.model} · {receipt.elapsed} ms
                <p>{t('후보', 'Candidates')} {receipt.candidates} · {t('선택', 'Selected')} {receipt.hits.length} · {t('추가로 줄인 대화', 'Extra turns trimmed')} {receipt.extra}</p>
            </div>
            {#each receipt.hits as hit}
                {@const at = hit.source ? chat.message.findIndex(m => m.chatId === hit.source) : -1}
                {@const note = hit.card && book.cards.find(c => c.id === hit.card)}
                <div class="rp-rule">
                    <p>{note ? note.title + ' · ' + note.text : at >= 0 ? '#' + (at+1) + ' ' + cleanMemory(chat.message[at].data).slice(0, 260) : t('출처 없음', 'Source unavailable')}</p>
                    <span class="rp-muted">{hit.marked ? t('고정·북마크 ', 'Pinned or bookmarked ') : ''}{hit.keys.join(' · ') || t('연결된 근거', 'Linked evidence')}</span>
                    {#if at >= 0}<button class="rp-link" onclick={() => jump(at)}>{t('원문으로', 'Jump')}</button>{/if}
                </div>
            {:else}<p>{t('추가한 기억이 없습니다.', 'Nothing was added.')}</p>{/each}
        {:else}
            <p class="rp-muted">{t('PostMemory로 메시지를 보내면 선택한 기억과 토큰 사용량이 표시됩니다.', 'Send a message using PostMemory to see sources and token usage.')}</p>
        {/if}
    {/if}
</div>
<style>
    .spacer { flex: 1 }
    .rp-row > select { max-width: min(100%, 300px) }
    article.rp-stack { gap: 6px }
    article strong { overflow-wrap: anywhere }
</style>
