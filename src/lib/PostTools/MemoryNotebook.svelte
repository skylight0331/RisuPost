<script lang="ts">
    import { revealInPanel } from './revealInPanel'
    import { yieldTask } from 'src/ts/gui/yieldTask'
    import { onDestroy, onMount, untrack } from 'svelte'
    import RecallPreview from './RecallPreview.svelte'
    import MemoryReceipt from './MemoryReceipt.svelte'
    import MemoryBoard from './MemoryBoard.svelte'
    import MemoryReview from './MemoryReview.svelte'
    import { reviewCurrent, type ReviewBatch } from 'src/ts/process/memory/memoryReview'
    import MemoryShell, { type MemoryPage } from './MemoryShell.svelte'
    import MemoryHome from './MemoryHome.svelte'
    import MemoryChapters from './MemoryChapters.svelte'
    import MemoryPeople from './MemoryPeople.svelte'
    import MemoryPreferences from './MemoryPreferences.svelte'
    import { storyBoard } from 'src/ts/process/memory/storyBoard'
    import { beatCurrent, outline, type Beat, type Outline } from 'src/ts/process/memory/storyOutline'
    import { beatCard } from 'src/ts/process/memory/storyChapter'
    import { signalOf, toMemoryKind } from 'src/ts/process/memory/sceneSignals'
    import { v4 } from 'uuid'
    import { ArchiveIcon, BookOpenIcon, CheckIcon, CornerUpRightIcon, HistoryIcon, PencilIcon, PinIcon, PlusIcon, SearchIcon, SparklesIcon, XIcon } from '@lucide/svelte'
    import { DBState, ScrollToMessageStore } from 'src/ts/stores.svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { closeWarning } from 'src/ts/postTools/activity'
    import { closePostPanel, memoryEditorDirty } from 'src/ts/postTools/panel'
    import { isShown } from 'src/ts/postTools/model'
    import { sourceLinks } from 'src/ts/process/memory/sourceLinks.svelte'
    import { activeMessageRevision, trackChatForSave } from 'src/ts/storage/saveLoop.svelte'
    import { kindName, memoryKinds, normalizeQuestions, memoryTimeline, putCard, readBook, recentScenes,
        sourcesCurrent, cleanMemory, type MemoryCard, type MemoryKind, type MemoryState } from 'src/ts/process/memory/memoryBook'
    import { createMemoryPreset, getResolvedMemoryPreset, setChatMemoryPreset, syncMemoryMirror } from 'src/ts/process/memory/memoryPresets'
    import { recallBlock, recallLabel, recallMode, type RecallMode } from 'src/ts/process/memory/recallProfiles'
    import { approveDrafts, citationExcerpt, matchingTopics, topicKey } from 'src/ts/process/memory/memorySuggestions'
    import { storyPhases, storyNames, storyLabel, phaseName, inView, maskedSources, visibleNote } from 'src/ts/process/memory/memoryStory'
    import { recallReceipts } from 'src/ts/process/memory/recallTrace'

    let { char, chat, ko, turn, visible, showReceipt = false }: { showReceipt?: boolean, char: character, chat: Chat, ko: boolean, turn?: number, visible: boolean } = $props()
    const t = (a: string, b: string) => ko ? a : b
    const preset = $derived(getResolvedMemoryPreset(DBState.db, char, chat))
    const mode = $derived(recallMode(preset))
    const book = $derived(readBook(chat.postMemory))
    const timeline = $derived(memoryTimeline(book.cards))
    const mutedSources = $derived(maskedSources(book))
    const topics = $derived(matchingTopics([...timeline.current.values()]))
    let sourceNumber = $state<number | undefined>()
    let replacing = $state('')
    const receipt = $derived($recallReceipts.get(chat.id))
    let view = $state<MemoryPage>(untrack(() => showReceipt ? 'receipt' : 'home'))
    let reviewMode = $state<'events' | 'sweep' | 'recent'>('recent')
    let showCollection = $state(false)
    let openMeaning = $state(false)
    let passage = $state.raw<Beat>()
    let historicalKind = $state<MemoryKind>()
    let historicalPhase: MemoryCard['phase']
    let chapters = $state.raw<Outline>()
    let chapterPage = $state<number>()
    let failed = $state(false)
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
    let questions = $state('')
    let people = $state('')
    let known = $state('')
    let initialEditor = $state('')
    let initialNote: string | undefined, initialParent: string | undefined
    let discard = $state(false)
    function editorValue() {
        return JSON.stringify([editing, tags, questions, people, known])
    }
    function storedNote(id: string) {
        return JSON.stringify(book.cards.find(c => c.id === id) ?? book.pending?.find(c => c.id === id))
    }
    $effect(() => {
        const dirty = !!editing && initialEditor !== editorValue()
        if (!dirty && untrack(() => $memoryEditorDirty)) closeWarning.set(false)
        memoryEditorDirty.set(dirty)
        if (!dirty) discard = false
    })
    let error = $state('')
    let status = $state('')
    let working = $state(false)
    let reviewed = $state.raw<ReviewBatch>()
    const proposals = $derived(book.pending ?? [])
    let confirmDismiss = $state(false)
    let approved = $state.raw<MemoryCard[]>([])
    const readLinks = sourceLinks(() => {
        if (!visible || (!editing && !['home','cards','story','chapters','people','review','receipt'].includes(view)) || chat.isStreaming) return
        // Track only the source list during an edit, not every keystroke in a note.
        const cards: Pick<MemoryCard, 'sources'>[] = editing ? [{ sources: editing.sources.slice() }] : [...book.cards, ...proposals]
        if (!editing && view === 'receipt' && receipt) {
            const sources = receipt.hits.filter(h => h.source && h.stamp).map(h => ({ id: h.source, hash: h.stamp }))
            cards.push({ sources })
        }
        return { rows: chat.message, cards, excluded: book.excluded, revision: activeMessageRevision.value }
    })
    const found = $derived(readLinks())
    const board = $derived(storyBoard(book, found, timeline))
    // The overview and chapter reader share one outline. Never subscribe
    // the UI to every character of every turn while streaming.
    $effect(() => {
        chapters = undefined
        failed = false
        if (!visible || editing || chat.isStreaming || (view !== 'home' && view !== 'chapters')) return
        const tail = view === 'home'
        const currentBook = book, links = found
        if (!links) return
        void activeMessageRevision.value
        void chat.message.length
        void chat.bookmarks?.length
        let live = true
        untrack(() => outline(chat, currentBook, links, () => live, tail)).then(result => {
            if (!live) return
            chapters = result
            failed = !result
        }).catch(() => { if (live) failed = true })
        return () => { live = false }
    })
    const bundle = $derived(view === 'review' && proposals.length && found && !editing ? approveDrafts(book, found, chat.message) : undefined)
    const filtered = $derived.by(() => {
        const needle = query.trim().toLocaleLowerCase()
        return book.cards.filter(c => {
            if (filter === 'archived' ? c.state !== 'archived' : c.state === 'archived') return false
            if (filter === 'previous' && !timeline.previous.has(c.id)) return false
            if (filter !== 'previous' && filter !== 'archived' && timeline.previous.has(c.id)) return false
            if (filter === 'pending' && (!found || sourcesCurrent(c, found))) return false
            if (!['pending', 'all', 'archived', 'previous'].includes(filter) && c.kind !== filter) return false
            return !needle || [c.title, c.text, c.storyTime ?? '', c.place ?? '', c.feeling ?? '', c.cause ?? '', c.chapter ?? '', ...c.keywords, ...c.recallQuestions ?? [], ...(c.people ?? []), ...(c.knownBy ?? [])].some(k => k.toLocaleLowerCase().includes(needle))
        }).sort((a,b) => Number(b.state === 'pinned') - Number(a.state === 'pinned') || b.updated - a.updated)
    })
    let removeId = $state('')
    function changed() {
        trackChatForSave(char.chaId, chat.id)
        status = t('이 대화에 반영했습니다.', 'Updated this chat.')
        error = ''
    }
    function queued() {
        // The queue's live count is the acknowledgement. Bring the cited
        // passage into view instead of inserting a second success banner.
        trackChatForSave(char.chaId, chat.id)
        status = error = ''
        showCollection = false
    }
    function go(next: MemoryPage, mode: typeof reviewMode = 'recent') {
        if (working || editing || !isShown(char, chat)) return
        request++
        openMeaning = view === 'settings' && next === 'preview'
        view = next
        reviewMode = mode
        showCollection = mode !== 'recent'
        query = status = error = removeId = ''
        confirmDismiss = false
        limit = 30
        if (next === 'search') { mutedOnly = false; searched = false; search() }
    }
    function apply(key: RecallMode) {
        const existing = DBState.db.memoryPresets?.find(p => recallMode(p) === key)
        selectMode(existing?.id ?? 'new:' + key)
    }
    function record(beat: Beat) {
        if (!isShown(char, chat) || working) return
        if (!beatCurrent(chat, beat)) {
            error = t('원문이 바뀌었습니다. 목록에서 다시 확인해 주세요.', 'The source changed. Check the list again.')
            return
        }
        edit(beatCard(beat, v4))
        passage = beat
        historicalKind = toMemoryKind(beat.kind)
    }
    function changePassage(scope: 'past' | 'current' | 'open' | 'resolved') {
        if (!historicalKind || !editing) return
        if (scope === 'past') {
            if (editing.pastEvent) return
            editing.kind = 'event'
            editing.pastEvent = true
            editing.phase = historicalPhase
            if (editing.state === 'pinned') editing.state = 'related'
        } else {
            delete editing.pastEvent
            editing.kind = historicalKind
            if (scope !== 'current') editing.phase = scope
        }
    }
    function createPerson(name?: string) {
        edit()
        if (!editing) return
        if (name) {
            people = name
            editing.kind = 'relationship'
        } else editing.kind = 'person'
    }
    function cancel() {
        if ($memoryEditorDirty && !discard) { discard = true; return }
        discard = false
        replacing = error = status = ''
        editing = null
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
        passage = undefined
        historicalKind = card?.pastEvent && card.sources.length === 1 ? toMemoryKind(signalOf(card.text)?.[0] ?? 'phrase') : undefined
        historicalPhase = card?.phase
        editing = card ? { ...card } : {
            id: v4(), kind: 'fact', state: 'related', title: '', text: line?.text.slice(0, 1600) ?? '',
            keywords: [], sources: line?.source ? [line.source] : [], updated: Date.now(),
        }
        replacing = ''
        sourceNumber = undefined
        questions = editing.recallQuestions?.join('\n') ?? ''
        tags = editing.keywords.join(', ')
        people = editing.people?.join(', ') ?? ''
        known = editing.knownBy?.join(', ') ?? ''
        initialNote = storedNote(editing.id)
        initialEditor = editorValue()
        discard = false
        removeId = ''
        error = status = ''
    }
    function linkQuestion(question: string, card?: MemoryCard, at?: number, excerpt?: string) {
        if (!isShown(char, chat) || chat.isStreaming) return
        const linked = normalizeQuestions([...(card?.recallQuestions ?? []), question])
        if (!linked) {
            error = t('질문은 한 줄에 200자, 기억마다 8개까지 연결할 수 있어요. 태그는 빼 주세요.', 'Use up to eight plain questions, at most 200 characters each.')
            return
        }
        edit(card, at)
        if (!editing) return
        if (!card && excerpt) editing.text = excerpt
        questions = linked.join('\n')
    }
    function revise(prior: MemoryCard, suggestion?: MemoryCard) {
        edit({
            ...(suggestion ?? { ...prior, id: v4(), text: '', sources: [] }),
            series: prior.series || prior.id, updated: Date.now(), state: prior.state,
            recallQuestions: prior.recallQuestions, knownBy: suggestion?.knownBy ?? prior.knownBy, people: suggestion?.people ?? prior.people,
            storyTime: suggestion?.storyTime, phase: suggestion ? suggestion.phase : prior.phase,
            feeling: suggestion?.feeling, cause: suggestion?.cause, place: suggestion?.place,
            chapter: suggestion?.chapter ?? prior.chapter,
        })
        initialParent = storedNote(prior.id)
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
    onDestroy(() => {
        request++
        if ($memoryEditorDirty) {
            memoryEditorDirty.set(false)
            closeWarning.set(false)
        }
    })
    function save(card: MemoryCard) {
        if (!isShown(char, chat)) return
        if (editing && storedNote(card.id) !== initialNote || replacing &&
            (timeline.current.get(card.series)?.id !== replacing || storedNote(replacing) !== initialParent)) {
            error = t('원래 기억이 바뀌었습니다. 목록에서 다시 확인해 주세요.', 'The original note changed. Review the current version again.')
            return
        }
        if (!putCard(chat, { ...card, updated: Date.now() })) {
            error = t('기억 내용을 확인해 주세요. 최대 1,600자입니다.', 'Check the note. The limit is 1,600 characters.')
            return
        }
        replacing = ''
        if (editing && !['review', 'people', 'story'].includes(view)) {
            view = 'cards'
            filter = 'all'
            query = ''
        }
        editing = null
        changed()
    }
    function submit() {
        if (!editing) return
        if (editing.sources.length && (!found || !sourcesCurrent(editing, found))) {
            error = !found ? t('원문을 확인하고 있어요. 잠시 후 다시 저장해 주세요.', 'Sources are still being checked. Please wait.')
                : t('연결한 원문이 바뀌었어요. 아래에서 확인 후 다시 연결해 주세요.', 'Check the changed sources and relink them below.')
            return
        }
        if (passage && !beatCurrent(chat, passage)) {
            error = t('선택한 장면이 바뀌었어요. 원문을 다시 골라 주세요.', 'The selected passage changed. Choose it again.')
            return
        }
        const names = (text: string) => storyNames(text.split(/[,，]/).map(n => n.trim()).filter(Boolean))
        const cast = names(people), allowed = names(known)
        if (!cast || !allowed || editing.storyTime?.trim() && !storyLabel(editing.storyTime, 100)) {
            error = t('이름은 64자 이내로 16명까지 입력하고 시간과 이름에는 태그를 빼 주세요.', 'Use up to 16 names of 64 characters each. Leave markup out of names and time.')
            return
        }
        if ([editing.place, editing.chapter, editing.feeling].some(s => s?.trim() && !storyLabel(s, 100)) ||
            editing.cause?.trim() && !storyLabel(editing.cause, 160)) {
            error = t('장면 정보에 태그나 특수 문자를 넣을 수 없어요.', 'Remove markup from scene details.')
            return
        }
        const recallQuestions = normalizeQuestions(questions.split(/\r?\n/).map(s => s.trim()).filter(Boolean))
        if (!recallQuestions) {
            error = t('질문은 한 줄에 200자, 기억마다 8개까지 연결할 수 있어요. 태그는 빼 주세요.', 'Use up to eight plain questions, at most 200 characters each.')
            return
        }
        save({ ...editing, recallQuestions: recallQuestions.length ? recallQuestions : undefined, keywords: tags.split(/[,，]/), people: cast, knownBy: allowed,
            storyTime: editing.storyTime?.trim(), place: editing.place?.trim(), feeling: editing.feeling?.trim(),
            chapter: editing.chapter?.trim(), cause: editing.cause?.trim() })
    }
    function dismiss(id?: string) {
        if (!isShown(char, chat) || working) return
        const pending = id ? proposals.filter(p => p.id !== id) : []
        chat.postMemory = { ...book, pending: pending.length ? pending : undefined }
        confirmDismiss = false
        changed()
    }
    function approve() {
        if (!isShown(char, chat) || working || !bundle?.accept.length) return
        const { accept, rest } = bundle
        confirmDismiss = false
        approved = accept
        chat.postMemory = { ...book, cards: [...book.cards, ...accept], pending: rest.length ? rest : undefined }
        changed()
        status = t('승인한 기억 ', 'Approved · ') + accept.length
    }
    function undoApproval() {
        if (!isShown(char, chat) || working || !approved.length) return
        const ids = new Set(approved.map(c => c.id))
        if (proposals.length + approved.length > 64 ||
            JSON.stringify(book.cards.filter(c => ids.has(c.id))) !== JSON.stringify(approved) ||
            book.cards.some(c => ids.has(c.series))) {
            error = t('승인한 기억이 바뀌었거나 검토함이 가득 찼습니다.', 'Approved notes changed or the review queue is full.')
            return
        }
        chat.postMemory = { ...book, cards: book.cards.filter(c => !ids.has(c.id)), pending: [...approved, ...proposals] }
        approved = []
        changed()
    }
    function chooseView(name: string) {
        if (!isShown(char, chat)) return
        const next = storyLabel(name)
        if (name.trim() && !next) { error = t('이름을 확인해 주세요.', 'Check the name.'); return }
        chat.postMemory = { ...book, viewpoint: next || undefined }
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
        changed()
        status = t('정리한 위치를 저장했습니다.', 'Saved your review position.')
    }
</script>

{#snippet storyTags(c: MemoryCard)}
    {#if c.pastEvent || c.phase || c.storyTime || c.people?.length || c.knownBy?.length || c.chapter || c.feeling || c.place || c.cause || c.recallQuestions?.length}
        <div class="story-tags">
            {#if c.pastEvent}<span>{t('과거 사건', 'Past event')}</span>{/if}
            {#if c.phase}<span>{phaseName(c.phase, ko)}</span>{/if}
            {#if c.chapter}<span>{c.chapter}</span>{/if}
            {#if c.feeling}<span>{c.feeling}</span>{/if}
            {#if c.place}<span>{c.place}</span>{/if}
            {#if c.recallQuestions?.length}<span>{t('연결 질문', 'Questions')} · {c.recallQuestions.length}</span>{/if}
            {#if c.storyTime}<span>{c.storyTime}</span>{/if}
            {#if c.people?.length}<span>{c.people.join(' · ')}</span>{/if}
            {#if c.knownBy?.length}<span>{t('아는 사람', 'Known to')} · {c.knownBy.join(', ')}</span>{/if}
        </div>
    {/if}
    {#if c.cause}<p class="rp-muted">{t('계기', 'Reason')} · {c.cause}</p>{/if}
    {#if !inView(c, book.viewpoint) || (visibleNote(c, book, mutedSources) === false && c.sources.some(s => !book.excluded?.includes(s.id) && mutedSources.has(s.id)))}
        <span class="rp-muted">{t('현재 시점에서는 회상하지 않아요.', 'Hidden from this viewpoint.')}</span>
    {/if}
{/snippet}


<MemoryShell {ko} {view} {go} {working} {mode} {cancel} {status} {error} pending={proposals.length} viewpoint={book.viewpoint}
    editing={!editing ? '' : replacing ? t('변경 기록', 'Record a change') : editing.pastEvent ? t('과거 사건 기록', 'Record a past event')
        : timeline.groups.has(editing.series || editing.id) ? t('기억 수정', 'Edit note') : t('기억 쓰기', 'New note')}>
    {#if editing}
        <form use:revealInPanel class="rp-stack pm-editor" onsubmit={e => { e.preventDefault(); submit() }}>
            {#if replacing}
                <div class="rp-stack rp-hint">
                    <strong>{t('변경 전', 'Before')}</strong>
                    <p class="rp-copy">{timeline.current.get(editing.series)?.text}</p>
                    <span>{t('수정 이력에 남기고 새 내용만 회상합니다. 새 기록을 보관하면 이전 기록이 다시 적용됩니다.', 'Only the new version will be recalled. Archive it to restore the earlier version.')}</span>
                </div>
            {/if}
            {#if historicalKind}
                <div class="rp-row pm-scope">
                    <button type="button" aria-pressed={!!editing.pastEvent} onclick={() => changePassage('past')}>{t('그때의 사건','Past event')}</button>
                    {#if historicalKind === 'promise'}
                        <button type="button" aria-pressed={!editing.pastEvent && editing.phase === 'open'} onclick={() => changePassage('open')}>{t('아직 남은 약속','Open promise')}</button>
                        <button type="button" aria-pressed={!editing.pastEvent && editing.phase === 'resolved'} onclick={() => changePassage('resolved')}>{t('끝난 약속','Closed promise')}</button>
                    {:else}
                        <button type="button" aria-pressed={!editing.pastEvent} onclick={() => changePassage('current')}>{t('지금도 유효한 기억','Still applies')}</button>
                    {/if}
                </div>
            {/if}
            <div class="rp-row">
                <select aria-label={t('분류', 'Category')} disabled={editing.pastEvent} bind:value={editing.kind}>
                    {#each memoryKinds as kind}<option value={kind}>{kindName(kind, ko)}</option>{/each}
                </select>
                <input class="rp-grow" maxlength="100" placeholder={t('제목', 'Title')} aria-label={t('제목', 'Title')} bind:value={editing.title} />
            </div>
            <label>{t('기억할 내용', 'What to remember')}<textarea rows="5" required maxlength="1600" bind:value={editing.text} placeholder={t('예: 유리 온실 열쇠는 은서가 보관한다.', 'Eunseo keeps the greenhouse key.')}></textarea></label>
            <label>{editing.kind === 'person' ? t('별명 · 쉼표로 구분, 다른 기억에서 본명도 검색', 'Aliases · comma separated, also match this name in other notes') : t('검색어 · 쉼표로 구분, 모델에 보내지 않음', 'Keywords · comma separated, kept local')}<input bind:value={tags} maxlength="1024" placeholder={t('은서, 정원사, 온실', 'Eunseo, gardener, greenhouse')} /></label>
            <details class="rp-hint" open={!!questions}>
                <summary>{t('이 기억에 질문 연결', 'Link questions to this note')}</summary>
                <label>{t('한 줄에 한 질문 · 최대 8개', 'One question per line · up to 8')}
                    <textarea bind:value={questions} rows="2" maxlength="1607" aria-label={t('연결할 질문', 'Linked questions')}></textarea>
                </label>
                <p class="rp-muted">{t('같은 질문을 하면 이 기억을 우선 찾아요. 질문 목록은 카드와 함께 저장하고 모델에 보내지 않아요.',
                    'Prioritize this note for the same question. Saved questions stay with the note and are omitted from model input.')}</p>
            </details>
            <details class="rp-hint" open={!!(editing.people?.length || editing.phase || editing.knownBy?.length || editing.storyTime)}>
                <summary>{t('등장인물 · 시간 · 진행 상태 · 아는 사람', 'People, time, status and who knows')}</summary>
                <div class="rp-stack">
                    <label>{t('관련 인물 · 쉼표로 구분', 'People · comma separated')}<input bind:value={people} maxlength="1056"/></label>
                    <div class="rp-row">
                        <label class="rp-grow">{t('이야기 속 시간', 'Story time')}<input maxlength="100" bind:value={editing.storyTime}/></label>
                        <label class="rp-grow">{t('진행 상태', 'Status')}
                            <select bind:value={editing.phase}>
                                <option value={undefined}>{t('지정 안 함', 'None')}</option>
                                {#each storyPhases as phase}<option value={phase} disabled={editing.pastEvent && phase === 'open'}>{phaseName(phase, ko)}</option>{/each}
                            </select>
                        </label>
                    </div>
                    <label>{t('이 사실을 아는 사람만 · 쉼표로 구분', 'Only known to · comma separated')}
                        <input bind:value={known} maxlength="1056" placeholder={t('비우면 모든 시점에서 회상', 'Leave empty for shared knowledge')} />
                    </label>
                    <p class="rp-muted">{t('이름을 적으면 흐름·시점에서 같은 이름을 선택할 때만 회상합니다. 일반 채팅 본문이나 HypaV3 요약은 가리지 않습니다.', 'Only matching viewpoints in Timeline will recall a restricted note. Regular dialogue and HypaV3 summaries remain visible.')}</p>
                </div>
            </details>
            <details class="rp-hint" open={!!(editing.chapter || editing.place || editing.feeling || editing.cause)}>
                <summary>{t('장 제목 · 장소 · 감정 · 계기', 'Chapter, place, feeling and cause')}</summary>
                <div class="pm-field-grid">
                    <label>{t('장 제목','Chapter')}<input bind:value={editing.chapter} maxlength="100"/></label>
                    <label>{t('장소','Place')}<input bind:value={editing.place} maxlength="100"/></label>
                    <label>{t('누구의 어떤 감정인지','Whose feeling')}<input bind:value={editing.feeling} maxlength="100"/></label>
                    <label>{t('직접 확인한 이유나 계기','Stated cause')}<input bind:value={editing.cause} maxlength="160"/></label>
                </div>
            </details>
            {#if editing.pastEvent}
                <p class="rp-hint">{t('과거 사건으로 기록합니다. 현재 설정이나 미해결 약속으로 쓰지 않아요.', 'Historical event only. It will not update a current fact or an open thread.')}</p>
            {/if}
            <label>{t('회상 방식', 'When to recall')}
                <select bind:value={editing.state}>
                    <option value="related">{t('관련 있을 때', 'When relevant')}</option>
                    <option value="pinned" disabled={editing.pastEvent}>{t('우선 포함 · 예산 안에서', 'Pinned · within budget')}</option>
                    <option value="archived">{t('보관만', 'Archive only')}</option>
                </select>
            </label>
            {#if !historicalKind && !editing.pastEvent && editing.sources.length < 24 && chat.message.length}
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
                            <span>#{link.at + 1} · {link.hash === s.hash ? citationExcerpt(chat.message[link.at], s) : cleanMemory(chat.message[link.at].data).slice(0, 160)}</span>
                        {:else}<span>{t('출처를 사용할 수 없습니다.', 'Source unavailable.')}</span>{/if}
                    {/each}
                    <div class="rp-row">
                        {#if links && !sourcesCurrent(editing, links) && editing.sources.every(s => links.has(s.id))}
                            <button type="button" onclick={() => editing.sources = editing.sources.map(s => ({ id: s.id, hash: links.get(s.id).hash }))}>{t('확인한 원문에 다시 연결', 'Relink reviewed sources')}</button>
                        {/if}
                        {#if !historicalKind && !editing.pastEvent}<button type="button" onclick={() => editing.sources = []}>{t('출처 연결 해제', 'Detach sources')}</button>{/if}
                    </div>
                </div>
            {/if}
            <div class="rp-row rp-spread pm-submit">
                {#if discard}
                    <span class="rp-grow" role="alert">{t('수정한 내용을 버릴까요?', 'Discard your changes?')}</span>
                    <button type="button" onclick={cancel}>{t('버리기', 'Discard')}</button>
                    <button type="button" class="rp-primary" onclick={() => discard = false}>{t('계속 쓰기', 'Keep editing')}</button>
                {:else}
                    <button type="button" onclick={cancel}>{t('취소', 'Cancel')}</button>
                    <button type="submit" class="rp-primary" disabled={!editing.text.trim()}><CheckIcon size={16} />{t('기억 저장', 'Save memory')}</button>
                {/if}
            </div>
        </form>

    {:else if view === 'home'}
        <MemoryHome {ko} {book} {board} sweep={() => go('review', 'sweep')} checking={!found} {chapters} {mode} {go} {edit} {record} {jump}
            receipt={receipt?.presetId === preset?.id ? receipt : undefined}
            turns={chat.message.length} scanning={!chapters && !failed} enable={() => apply('balanced')} shared={() => chooseView('')} />
    {:else if view === 'settings'}
        <MemoryPreferences {chat} {char} {ko} {book} {mode} {go} {apply} {selectMode} {changed} />
    {:else if view === 'chapters'}
        <MemoryChapters {char} {chat} {ko} data={chapters} bind:page={chapterPage} bind:working {record} {jump} {edit} {failed} review={() => go('review', 'events')}/>
    {:else if view === 'people'}
        <MemoryPeople {ko} {board} {chooseView} {jump} {edit} create={createPerson} viewpoint={book.viewpoint} pending={!found} />
    {:else if view === 'story'}
        <MemoryBoard {chat} {book} {timeline} {ko} {found} {chooseView} {jump} {edit} {revise}/>
    {:else if view === 'review'}
        {#if proposals.length && !working}
            <div class="rp-row rp-spread pm-queue-bar">
                <strong role="status">{t('검토 대기', 'Pending')} · {proposals.length}</strong>
                <button class="rp-link" aria-expanded={showCollection} onclick={() => showCollection = !showCollection}>
                    {#if showCollection}{t('후보로 돌아가기', 'Back to suggestions')}
                    {:else}<PlusIcon size={14}/>{t('후보 더 찾기', 'Find more')}{/if}
                </button>
            </div>
        {/if}
        {#if !proposals.length || working || showCollection}
            <MemoryReview {chat} {char} {ko} {turn} changed={queued} {reviewMode} keepOpen={() => showCollection = true} bind:reviewed bind:working />
        {/if}
        {#if !working && reviewed && !proposals.length}
            <div class="rp-row">
                <button onclick={markReviewed}>
                    #{reviewed.lines.at(-1).at+1}{reviewed.end.offset ? t(' 일부', ' (partial)') : ''} · {t('여기까지 확인', 'Mark reviewed')}
                </button>
                <button class="rp-link" onclick={() => reviewed = undefined}>{t('위치 유지', 'Keep old position')}</button>
            </div>
        {/if}
        {#if !found && (proposals.length || book.cards.length)}
            <p class="rp-muted" role="status">{chat.isStreaming ? t('응답이 끝나면 출처를 확인합니다.', 'Sources will be checked after the reply.') :
                t('연결한 원문을 확인하고 있어요.', 'Checking sources…')}</p>
        {/if}
        {#if approved.length && !working}
            <button class="rp-link" onclick={undoApproval}>{t('방금 승인한 항목 검토함으로 되돌리기', 'Return last approval to review')}</button>
        {/if}
        {#if proposals.length && !working && bundle?.accept.length}
            <div class="rp-row">
                <button onclick={approve}><CheckIcon size={15}/>{t('원문 일치 후보 일괄 승인', 'Approve eligible quotes')} · {bundle.accept.length}</button>
            </div>
        {/if}
        {#each (working ? [] : proposals) as c (c.id)}
            {@const valid = found && sourcesCurrent(c, found) && !c.sources.some(s => mutedSources.has(s.id))}
            {@const contrast = bundle?.contrasts.get(c.id)}
            {@const compare = bundle?.review.has(c.id)}
            {@const matches = topics.get(topicKey(c))}
            {@const related = matches?.length === 1 ? matches[0] : undefined}
            <div class="rp-rule rp-stack pm-proposal">
                <div class="rp-row rp-spread">
                    <h4>{c.title || kindName(c.kind, ko)}</h4>
                    {#if compare}<span class="pm-compare">{t('원문 대조 필요', 'Compare with source')}</span>
                    {:else if bundle?.accept.includes(c)}<span class="pm-exact">{t('일괄 승인 가능', 'Eligible quote')}</span>{/if}
                </div>
                <p class="rp-copy">{c.text}</p>
                {@render storyTags(c)}
                {#if contrast}
                    <div class="rp-hint">
                        <strong>{contrast.reason === 'number' ? t('숫자가 다른 기억이 있어요', 'Different numbers') : t('반대 표현을 확인해 주세요', 'Check opposite wording')}</strong>
                        <p class="rp-copy">{contrast.other.text}</p>
                        <p class="rp-muted">{t('일괄 승인에서 뺐어요. 두 문장과 인용 원문을 비교해 주세요.', 'Held from bulk approval. Compare both statements with the source.')}</p>
                    </div>
                {/if}
                {#if related && related.id !== contrast?.other.id}<p class="rp-muted">{t('같은 제목의 현재 기억', 'Current note with the same title')} · {related.text}</p>{/if}
                {#if valid}
                    {#each c.sources as source, i}
                        {@const at = found.get(source.id)?.at}
                        <details open={compare && i === 0} class="pm-quote"><summary>{t('인용 원문', 'Quoted passage')} · #{at+1}</summary>
                            <p class="rp-copy">{citationExcerpt(chat.message[at], source, 480, compare ? 70 : 0)}</p>
                            {#if compare && !i}<small class="rp-muted">{t('인물과 행동이 맞는지 확인해 주세요.', 'Check who did what to whom.')}</small>{/if}
                        </details>
                    {/each}
                {:else if found}
                    <p class="rp-error">{t('원문이 바뀌었거나 제외된 후보입니다.', 'The source changed or is excluded.')}</p>
                {/if}
                <div class="rp-row">
                    <button class="rp-primary" disabled={!valid} onclick={() => save(c)}>{compare ? t('확인 후 저장', 'Confirm and save') : t('저장', 'Save')}</button>
                    {#if related}<button class="rp-link" disabled={!valid} onclick={() => revise(related, c)}>{t('같은 제목의 기억 갱신', 'Update matching note')}</button>{/if}
                    <button class="rp-link" onclick={() => edit(c)}>{c.pastEvent ? t('시점·내용 수정', 'Edit status and text') : t('수정', 'Edit')}</button>
                    <button class="rp-icon" aria-label={t('제외', 'Dismiss')} onclick={() => dismiss(c.id)}><XIcon size={15} /></button>
                </div>
            </div>
        {/each}
        {#if proposals.length && !working}
            {#if reviewed}<p class="rp-muted">{t('남은 후보를 저장하거나 제외하면 정리한 위치를 기록할 수 있어요.', 'Save or dismiss suggestions before marking your place.')}</p>{/if}
            <div class="rp-row">
                {#if confirmDismiss}
                    <button onclick={() => confirmDismiss = false}>{t('취소', 'Cancel')}</button>
                    <button onclick={() => dismiss()}>{t('후보 전체 비우기 확인', 'Clear all suggestions')}</button>
                {:else}
                    <button class="rp-link" onclick={() => confirmDismiss = true}>{t('검토함 비우기', 'Clear queue')}</button>
                {/if}
            </div>
        {/if}

    {:else if view === 'cards'}
        <div class="rp-row">
            <button class="rp-primary" onclick={() => edit()}><PlusIcon size={16}/>{t('직접 쓰기', 'New note')}</button>
            <button onclick={() => go('review')}><SparklesIcon size={16}/>{t('기기·AI로 정리','Review dialogue')}{proposals.length ? ' · '+proposals.length : ''}</button>
        </div>
        {#if !found && book.cards.length}<p class="rp-muted" role="status">{t('출처를 확인하고 있어요.', 'Checking sources…')}</p>{/if}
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
        <div class="pm-note-list">
            {#each filtered.slice(0, limit) as c (c.id)}
                {@const revisions = timeline.groups.get(c.series || c.id)}
                <article class="rp-rule rp-stack">
                    <div class="rp-row rp-spread">
                        <strong>{c.title || kindName(c.kind, ko)}</strong>
                        <span class="rp-muted">{kindName(c.kind, ko)}{c.state === 'pinned' ? t(' · 고정', ' · Pinned') : ''}</span>
                    </div>
                    <p class="rp-copy">{c.text}</p>
                    {@render storyTags(c)}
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
                    {#if timeline.previous.has(c.id)}<p class="rp-muted">{t('지난 기록이나 변화를 물을 때 현재 내용과 함께 참조합니다.', 'Only consulted alongside the current note for past events or changes.')}</p>{/if}
                    {#if found && !sourcesCurrent(c, found)}<p class="rp-error">{t('원문 변경 또는 제외 · 회상 일시 중지', 'Source changed or excluded · not recalled')}</p>{/if}
                    <div class="rp-row">
                        {#each c.sources as s}
                            {@const link = found?.get(s.id)}
                            {#if link}<button class="rp-link" onclick={() => jump(link.at)}>#{link.at + 1}<CornerUpRightIcon size={14} /></button>{/if}
                        {/each}
                        <span class="spacer"></span>
                        {#if !c.pastEvent && c.state !== 'archived' && !timeline.previous.has(c.id)}
                            <button class="rp-link" onclick={() => revise(c)}><HistoryIcon size={16} />{t('변경 기록', 'New version')}</button>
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
        {#if book.viewpoint}
            <div class="rp-row rp-spread pm-lens">
                <span class="rp-muted">{book.viewpoint} · {t('시점 적용 중','Viewpoint')}</span>
                <button class="rp-link" onclick={() => chooseView('')}>{t('공유 기억만','Shared only')}</button>
            </div>
        {/if}
        <RecallPreview {char} {chat} {ko} {openMeaning} cards={book.cards} {jump} {edit} {linkQuestion} {changed} {visible} />
    {:else if receipt && receipt.presetId === preset?.id}
        <MemoryReceipt {char} {chat} {ko} {receipt} {book} {found} {timeline} blocked={mutedSources} {changed} {edit} {jump} />
    {:else}
        <p class="rp-muted">{t('PostMemory로 메시지를 보내면 선택한 기억과 토큰 사용량이 표시됩니다.', 'Send a message using PostMemory to see sources and token usage.')}</p>
    {/if}
</MemoryShell>
<style>
    .story-tags { display: flex; flex-wrap: wrap; gap: 5px; font-size: 12px; overflow-wrap: anywhere }
    .story-tags span { background: var(--tint); border-radius: 9px; padding: 3px 8px; color: var(--accent-ink) }
    .spacer { flex: 1 }
    .rp-row > select { max-width: min(100%, 300px) }
    article.rp-stack { gap: 6px }
    article strong { overflow-wrap: anywhere }
</style>
