<script lang="ts">
    import { onDestroy, onMount, tick } from 'svelte'
    import { GaugeIcon, BotIcon, ArrowUpIcon, BookOpenIcon, CornerUpRightIcon, ImageIcon, Undo2Icon, SearchIcon,
        CheckIcon, ChevronLeftIcon, ChevronRightIcon, SlidersHorizontalIcon, SquareIcon, CopyIcon, RefreshCwIcon, XIcon, SparklesIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { flushSaves, trackCharacterForSave, trackChatForSave } from 'src/ts/storage/saveLoop.svelte'
    import { isAnyGenerating, preparingGenerations } from 'src/ts/process/generationState'
    import { createBlankChar } from 'src/ts/characterBasics'
    import { getModelInfo } from 'src/ts/model/modellist'
    import { updateGuisize } from 'src/ts/gui/guisize'
    import { navigateToSearchResult, searchSettings, type SettingSearchResult } from 'src/ts/setting/searchIndex'
    import { deviceSyncState, summarizeDeviceSync } from 'src/ts/sync/deviceSyncStatus.svelte'
    import { screenRest } from 'src/ts/sync/screenRest.svelte'
    import { appendPostDraft, closePostPanel, type PostTab } from 'src/ts/postTools/panel'
    import { beginTool } from 'src/ts/postTools/activity'
    import { askStudio, isShown, studioModel } from 'src/ts/postTools/model'
    import { runAssistant, type AssistantAnswer } from 'src/ts/postTools/assistant'
    import { assistantSnapshot, prepareChanges, commitChanges, conflictingSource, noAccess,
        type Access, type AssistantSnapshot, type AssistantChange } from 'src/ts/postTools/assistantActions'
    import { updateAnimationSpeed } from 'src/ts/gui/animation'
    import { getModules } from 'src/ts/process/modules'
    import { summarizeLoad, performancePlan } from 'src/ts/postTools/performance'
    import LocalLoad from './LocalLoad.svelte'
    import { findGuides, queryTerms } from 'src/ts/postTools/guide'
    import { RP_PRESETS, type RpPreset } from 'src/ts/postTools/rpPresets'

    let { char, chat, ko, pick, prompt }: { char?: character, chat?: Chat, ko: boolean,
        pick: (next: PostTab, illustration?: string) => void, prompt?: string } = $props()
    const t = (a: string, b: string) => ko ? a : b
    type HistoryRow = { role: 'user' | 'assistant', content: string }
    type Batch = { s: AssistantSnapshot, ops: AssistantChange[] }
    type ReplyVariant = {
        content: string
        answer?: AssistantAnswer
        plan?: Batch
        chosen: string[]
        skipped: number
        results: SettingSearchResult[]
        guides: Awaited<ReturnType<typeof findGuides>>
        looked: string[]
    }
    let history = $state.raw<HistoryRow[]>([])
    let lastPrompt = $state('')
    let lastBaseHistory = $state.raw<HistoryRow[]>([])
    let variants = $state.raw<ReplyVariant[]>([])
    let variantIndex = $state(0)
    let rerolling = $state(false)
    let allow = $state({ ...noAccess })
    let slot = $state<'model' | 'submodel'>('submodel')
    const selectedModel = $derived(studioModel(chat, slot))
    let multi = $state(true)
    let showScope = $state(false)
    let input = $state('')
    let local = $state(false)
    let report = $state.raw<ReturnType<typeof summarizeLoad>>()
    let phone = $state(false)
    const recommendations = $derived(report ? performancePlan(DBState.db, phone) : [])
    let review = $state<HTMLElement>()
    let results = $state.raw<SettingSearchResult[]>([])
    let guides = $state.raw<Awaited<ReturnType<typeof findGuides>>>([])
    let answer = $state.raw<AssistantAnswer>()
    let plan = $state.raw<Batch>()
    let chosen = $state<string[]>([])
    const conflict = $derived(plan && conflictingSource(plan.ops.filter(op => chosen.includes(op.key))))
    let undoStack = $state.raw<Batch[]>([])
    let skipped = $state(0)
    let waiting = $state.raw<AbortController>()
    let saving = $state(false)
    let progress = $state('')
    let error = $state('')
    let looked = $state<string[]>([])
    let typing = $state<HTMLTextAreaElement>()
    let stream = $state<HTMLDivElement>()
    function showLatest() {
        if (!stream || !stream.clientHeight) return
        if (local) {
            stream.scrollTop = 0
            return
        }
        const last = stream.querySelector<HTMLElement>('[data-current-reply]')
        if (last && !error && !waiting) {
            if (getComputedStyle(stream).overflowY === 'visible') {
                last.scrollIntoView({ block: 'start' })
                return
            }
            const y = last.getBoundingClientRect().top - stream.getBoundingClientRect().top
            stream.scrollTop = Math.max(0, stream.scrollTop + y - 6)
        } else {
            stream.scrollTop = stream.scrollHeight
        }
    }
    let accessKey = ''
    let previous = $state('')
    const scope = $derived([
        { key: 'settings', label: t('화면·모델 설정값과 동기화 상태', 'Display, model parameters and sync status') },
        ...(chat ? [
            { key: 'character', label: t('캐릭터 설정·인사말·로어북', 'Character profile, greetings and lore') },
            { key: 'history', label: t('현재 대화·노트·기억·채팅 로어', 'Current messages, note, memories and chat lore') },
        ] : []),
        { key: 'library', label: t('봇·모듈·플러그인·페르소나 목록과 개수', 'Bot, module, plugin and persona lists and counts') },
    ] as { key: keyof Access, label: string }[])
    const samples = $derived([
        t('긴 대화가 더 부드럽게 보이도록 설정해 줘', 'Tune my settings for long chats'),
        t('폰으로 이어 하려면 어떻게 해?', 'How can I continue on my phone?'),
        chat ? t('최근 대화에서 중요한 약속을 찾아 기억으로 제안해 줘', 'Find promises in this conversation to remember') :
            t('비밀을 간직한 도서관 사서 캐릭터를 만들어 줘', 'Create a librarian character with a secret'),
        ...(chat ? [t('다음에 보낼 답장을 써 줘', 'Draft my next reply')] : []),
    ])
    const count = $derived(scope.filter(x => allow[x.key]).length)
    const busy = $derived(!!waiting || saving)
    const unavailable = $derived(screenRest.resting || $isAnyGenerating || $preparingGenerations.size > 0)

    onMount(() => { if (prompt) input = prompt })
    onDestroy(() => waiting?.abort())
    function find(query: string) {
        const db = DBState.db
        const ctx = { db, modelInfo: getModelInfo(db.aiModel), subModelInfo: getModelInfo(db.subModel) }
        const seen = new Map<string, SettingSearchResult>()
        const direct = searchSettings(query.trim(), ctx).slice(0, 8)
        for (const hit of direct) seen.set(hit.key, hit)
        for (const word of queryTerms(query).slice(0, 5)) {
            for (const hit of searchSettings(word, ctx).slice(0, 5)) if (!seen.has(hit.key)) seen.set(hit.key, hit)
            if (seen.size >= 8) break
        }
        return [...direct, ...[...seen.values()].slice(direct.length).sort((a,b) => a.rank - b.rank)].slice(0, 8)
    }
    function chooseExample(q: string, i: number) {
        input = q
        if (chat && i >= 2) showScope = true
        typing?.focus()
    }
    async function triggerRpPreset(preset: RpPreset) {
        if (busy) return
        local = false
        report = undefined
        for (const [k, v] of Object.entries(preset.recommendedAccess)) {
            if (typeof v === 'boolean') allow[k as keyof Access] = v
        }
        const currentDraft = input.trim()
        if (preset.needsDraftInput && !currentDraft) {
            input = preset.draftTemplate(ko)
            await tick()
            typing?.focus()
            if (typing) typing.selectionStart = typing.selectionEnd = typing.value.length
            return
        }
        const promptText = preset.buildPrompt(ko, currentDraft)
        await runTurn(promptText, false)
    }
    function inspect() {
        local = true
        resetPlan()
        phone = window.matchMedia('(max-width: 680px)').matches
        report = summarizeLoad(DBState.db, char, chat, char ? getModules('shown') : undefined, true)
    }
    async function tune() {
        const s = assistantSnapshot({ db: DBState.db, char, chat, ko }, noAccess)
        const ops = prepareChanges(s, recommendations).changes
        if (!ops.length) return
        progress = error = ''
        chosen = ops.map(op => op.key)
        plan = { s, ops }
        await tick()
        review?.scrollIntoView({ block: 'nearest' })
    }
    function resetPlan() {
        if (stream) stream.scrollTop = 0
        report = undefined
        plan = undefined
        skipped = 0
        chosen = []
        results = []
        guides = []
        looked = []
        progress = error = ''
        answer = undefined
    }
    function clearConversation() {
        history = []
        lastPrompt = ''
        lastBaseHistory = []
        variants = []
        variantIndex = 0
        input = ''
        resetPlan()
    }
    function applyVariant(index: number) {
        const v = variants[index]
        if (!v) return
        variantIndex = index
        answer = v.answer
        plan = v.plan
        chosen = [...v.chosen]
        skipped = v.skipped
        results = v.results
        guides = v.guides
        looked = [...v.looked]
        if (history.length >= 2 && history[history.length - 1].role === 'assistant') {
            history = [...history.slice(0, -1), { role: 'assistant', content: v.content }]
        }
    }
    async function runTurn(question: string, isReroll: boolean) {
        if (!question || busy || !isShown(char, chat)) return
        const snapshot = isReroll ? {
            history, answer, plan, chosen: [...chosen], skipped, results, guides, looked: [...looked], accessKey
        } : null
        if (!isReroll) {
            resetPlan()
            previous = question
        } else {
            plan = undefined
            skipped = 0
            chosen = []
            results = []
            guides = []
            looked = []
            progress = error = ''
            answer = undefined
        }
        rerolling = isReroll
        const ctrl = waiting = new AbortController()
        const release = local ? () => {} : beginTool('assistant', ctrl.signal)
        const matches = new Map<string, SettingSearchResult>()
        const sources = new Map<string, { from: string, text: string }>()
        const settings = (query: string) => {
            const hit = find(query)
            for (const row of hit) matches.set(row.key, row)
            return hit
        }
        try {
            if (local) {
                results = find(question)
                guides = await findGuides(question, ko, 5)
                if (!results.length && !guides.length) progress = t('검색 결과가 없습니다. 짧은 단어로 검색해 보세요.', 'No matches. Try a shorter keyword.')
                return
            }
            const key = JSON.stringify([allow, slot, selectedModel.id, selectedModel.label])
            let baseHistory: HistoryRow[]
            if (isReroll) {
                baseHistory = accessKey === key ? lastBaseHistory : []
            } else {
                if (accessKey !== key) history = []
                baseHistory = history
            }
            accessKey = key
            const s = assistantSnapshot({ db: DBState.db, char, chat, ko }, allow)
            const model = slot
            const names: Record<string,string> = {
                guide: t('사용 설명서', 'Guides'), findSetting: t('설정 검색', 'Setting search'),
                messages: t('대화', 'Messages'), settings: t('설정값', 'Preferences'),
                character: t('캐릭터', 'Character'), lore: t('로어북', 'Lore'),
                memories: t('기억', 'Memories'), library: t('내 목록', 'Library'),
                load: t('사용량', 'Usage'), chat: t('채팅 노트', 'Note'), localLore: t('채팅 로어', 'Chat lore'), greetings: t('추가 인사말', 'Greetings'),
            }
            if (!isReroll) input = ''
            showScope = false
            void tick().then(showLatest)
            const reply = await runAssistant(s, question, baseHistory, {
                settings, status: () => summarizeDeviceSync(deviceSyncState.status, deviceSyncState.unreachable),
                onGuides: rows => {
                    for (const row of rows) sources.set(row.from + '\n' + row.text, row)
                },
            }, rows => askStudio(char, chat, rows, ctrl.signal, 2600, model), ctrl.signal,
            (step, n) => {
                if (names[step] && !looked.includes(names[step])) looked.push(names[step])
                progress = step === 'model' ? t(isReroll ? '다시 작성 중' : '답변 작성 중', isReroll ? 'Regenerating' : 'Thinking') + ' · ' + n + (multi ? '/3' : '/1') : t('자료 확인 중…', 'Reading…')
            }, multi)
            if (ctrl.signal.aborted || !isShown(char, chat) || s.db !== DBState.db) {
                if (snapshot) {
                    history = snapshot.history
                    answer = snapshot.answer
                    plan = snapshot.plan
                    chosen = snapshot.chosen
                    skipped = snapshot.skipped
                    results = snapshot.results
                    guides = snapshot.guides
                    looked = snapshot.looked
                    accessKey = snapshot.accessKey
                }
                return
            }
            const batch = prepareChanges(s, reply.changes, createBlankChar)
            const nextPlan = batch.changes.length ? { s, ops: batch.changes } : undefined
            const nextChosen = batch.changes.map(op => op.key)
            const nextResults = [...matches.values()].slice(0, 5)
            const nextGuides = [...sources.values()]
            const nextContent = reply.answer || t('수정안을 확인해 주세요.', 'Review the suggested edits.')
            const variant: ReplyVariant = {
                content: nextContent,
                answer: reply,
                plan: nextPlan,
                chosen: nextChosen,
                skipped: batch.skipped,
                results: nextResults,
                guides: nextGuides,
                looked: [...looked],
            }
            skipped = batch.skipped
            plan = nextPlan
            chosen = nextChosen
            answer = reply
            results = nextResults
            guides = nextGuides
            lastPrompt = question
            lastBaseHistory = baseHistory
            if (isReroll) {
                variants = [...variants, variant]
                variantIndex = variants.length - 1
            } else {
                variants = [variant]
                variantIndex = 0
            }
            history = [...baseHistory, { role: 'user' as const, content: question }, {
                role: 'assistant' as const, content: nextContent
            }].slice(-12)
            progress = ''
        } catch (e) {
            progress = ''
            if (snapshot) {
                history = snapshot.history
                answer = snapshot.answer
                plan = snapshot.plan
                chosen = snapshot.chosen
                skipped = snapshot.skipped
                results = snapshot.results
                guides = snapshot.guides
                looked = snapshot.looked
                accessKey = snapshot.accessKey
            } else if (!input) {
                input = question
            }
            if (!ctrl.signal.aborted) error = e instanceof Error ? e.message : String(e)
        } finally {
            release()
            rerolling = false
            waiting = undefined
            await tick()
            showLatest()
        }
    }
    async function send() {
        await runTurn(input.trim(), false)
    }
    async function reroll() {
        if (!lastPrompt || local) return
        await runTurn(lastPrompt, true)
    }
    async function apply(undo = false) {
        if (busy || unavailable) return
        const batch = undo ? undoStack.at(-1) : plan
        if (!batch) return
        const ops = undo ? batch.ops : batch.ops.filter(op => chosen.includes(op.key))
        if (batch.s.db !== DBState.db || !isShown(batch.s.char, batch.s.chat) || !commitChanges(batch.s, ops, undo)) {
            error = t('원본이나 설정 범위가 달라져 적용할 수 없습니다. 다시 요청해 주세요.', 'The original changed or a setting conflicts. Request a fresh proposal.')
            return
        }
        error = ''
        saving = true
        const release = beginTool('assistant')
        undoStack = undo ? undoStack.slice(0,-1) : [...undoStack.slice(-7), { s: batch.s, ops }]
        if (!undo) {
            plan = undefined
            if (variants[variantIndex]) {
                variants[variantIndex] = { ...variants[variantIndex], plan: undefined, chosen: [] }
            }
        }
        try {
            for (const op of ops) {
                if (op.addedCharacter && !undo) {
                    trackCharacterForSave(op.addedCharacter.chaId)
                    trackChatForSave(op.addedCharacter.chaId, op.addedCharacter.chats[0].id)
                }
            }
            if (char?.chaId) trackCharacterForSave(char.chaId)
            if (chat?.id) trackChatForSave(char.chaId, chat.id)
            if (ops.some(c => c.key.startsWith('setting.textArea'))) updateGuisize()
            if (ops.some(c => c.key === 'setting.animationSpeed')) updateAnimationSpeed()
            progress = t('저장 중…', 'Saving…')
            await tick()
            if (!await flushSaves()) throw new Error()
            progress = undo ? t('되돌렸습니다.', 'Undone.') : t(ops.length + '건을 저장했습니다.', 'Saved ' + ops.length + ' changes.')
        } catch {
            progress = ''
            error = t('변경을 반영했지만 아직 저장을 확인하지 못했습니다.', 'Applied locally. Save has not been confirmed yet.')
        } finally { release(); saving = false }
    }
    function displayValue(key: string, value: string) {
        if (!key.startsWith('setting.')) return value
        const labels: Record<string, string> = {
            true: t('켜기', 'On'), false: t('끄기', 'Off'), off: t('끄기', 'Off'),
            balanced: t('균형', 'Balanced'), strong: t('강하게', 'Strong'), button: t('버튼만', 'Button only'),
            standard: t('기본 너비', 'Standard'), wide: t('넓게', 'Wide'), full: t('전체 너비', 'Full width'),
            four: t('네 방향', 'Four buttons'), two: t('두 방향', 'Two buttons'),
            'bottom-center': t('아래 가운데', 'Bottom center'), 'bottom-left': t('왼쪽 아래', 'Bottom left'),
            'bottom-right': t('오른쪽 아래', 'Bottom right'), 'floating-circle': t('원형 버튼', 'Floating button'),
            'right-center': t('오른쪽 가운데', 'Center right'), 'top-bar': t('상단 바', 'Top bar'),
            enter: 'Enter', 'ctrl-enter': 'Ctrl + Enter', 'shift-enter': 'Shift + Enter'
        }
        return Object.hasOwn(labels, value) ? labels[value] : value
    }
    async function copy(text: string) {
        try { await navigator.clipboard.writeText(text); progress = t('복사했습니다.', 'Copied.') }
        catch { error = t('텍스트를 선택해 직접 복사해 주세요.', 'Select the text and copy it manually.') }
    }
    function insert(text: string) {
        if (isShown(char, chat) && appendPostDraft(chat.id, text)) closePostPanel()
        else error = t('입력창을 사용할 수 없습니다. 아래 복사를 이용해 주세요.', 'The composer is busy. You can still copy the text.')
    }
</script>

<div class="rp-stack assistant">
    <div class="rp-row rp-spread">
        <div class="modes" role="group" aria-label={t('사용 방식', 'Mode')}>
            <button aria-pressed={!local} disabled={busy} onclick={() => { local = false; resetPlan(); if (variants.length > 0) applyVariant(variantIndex) }}><BotIcon size={16} />{t('대화', 'Ask AI')}</button>
            <button aria-pressed={local && !report} disabled={busy} onclick={() => { local = true; resetPlan() }}><SearchIcon size={15} />{t('앱에서 찾기', 'Search app')}</button>
            <button aria-pressed={!!report} disabled={busy} onclick={inspect}><GaugeIcon size={15} />{t('성능 점검', 'Performance')}</button>
        </div>
        {#if undoStack.length}
            <button title={undoStack.at(-1).ops.map(c => c.label).join(', ')} disabled={busy || unavailable} onclick={() => apply(true)}>
                <Undo2Icon size={15} />{t('되돌리기', 'Undo')} · {undoStack.at(-1).ops.length}
            </button>
        {/if}
    </div>
    <div class="stream rp-stack" bind:this={stream}>
    {#if report}
        <LocalLoad {report} {ko} canTune={!!recommendations.length} onTune={tune} disabled={busy || !!plan}/>
    {/if}
    {#if !local && !history.length && !busy && !error}
        <section class="intro rp-stack">
            <BotIcon size={30} strokeWidth={1.6} />
            <h3>{t('무엇을 도와드릴까요?', 'What would you like to do?')}</h3>
            <p class="rp-muted">{t('설정부터 캐릭터 만들기까지 편하게 물어보세요. 바꿀 내용은 먼저 보여드릴게요.', 'Ask about settings or create a character. You’ll see a preview before any changes.')}</p>
            <div class="samples">
                {#each samples as q, i}
                    <button onclick={() => chooseExample(q, i)}>{q}<ChevronRightIcon size={14} /></button>
                {/each}
            </div>
        </section>
    {/if}
    {#if !local && history.length}
        <section class="thread rp-stack">
            {#each history as row, i}
                {#if row.role === 'user'}
                    <div class="question rp-copy">{row.content}</div>
                {:else}
                    <div class="rp-copy" data-current-reply={i === history.length - 1 ? '' : undefined}>{row.content}</div>
                    {#if i === history.length - 1 && !busy}
                        <div class="rp-row rp-muted reply-actions">
                            <button class="rp-link" onclick={() => copy(row.content)}><CopyIcon size={14}/>{t('복사', 'Copy')}</button>
                            {#if lastPrompt}
                                <button class="rp-link" onclick={reroll} disabled={busy}><RefreshCwIcon size={14}/>{t('다시 생성', 'Regenerate')}</button>
                            {/if}
                            {#if variants.length > 1}
                                <span class="variant-nav" role="group" aria-label={t('답변 버전 전환', 'Switch response version')}>
                                    <button class="rp-link" disabled={variantIndex <= 0} aria-label={t('이전 답변', 'Previous reply')} onclick={() => applyVariant(variantIndex - 1)}><ChevronLeftIcon size={14}/></button>
                                    <span>{variantIndex + 1}/{variants.length}</span>
                                    <button class="rp-link" disabled={variantIndex >= variants.length - 1} aria-label={t('다음 답변', 'Next reply')} onclick={() => applyVariant(variantIndex + 1)}><ChevronRightIcon size={14}/></button>
                                </span>
                            {/if}
                            {#if looked.length}<span>{looked.join(' · ')}</span>{/if}
                        </div>
                    {/if}
                {/if}
            {/each}
        </section>
    {/if}
    {#if !local && waiting && !rerolling}<div class="question rp-copy">{previous}</div>{/if}
    <div class="rp-stack results">
        {#if answer?.draft}
            <div class="rp-hint rp-stack">
                <p class="rp-copy">{answer.draft}</p>
                <div class="rp-row">
                    <button onclick={() => insert(answer.draft)}><CornerUpRightIcon size={15}/>{t('입력창에 추가', 'Append to draft')}</button>
                    <button onclick={() => copy(answer.draft)}>{t('복사', 'Copy')}</button>
                </div>
            </div>
        {/if}
        {#if answer?.open === 'memory'}
            <button onclick={() => pick('memory')}><BookOpenIcon size={16} />{t('PostMemory 열기', 'Open PostMemory')}</button>
        {/if}
        {#if answer?.illustration || answer?.open === 'illustration'}
            <button onclick={() => pick('illustration', answer.illustration)}><ImageIcon size={16} />{t('삽화 편집기로', 'Open illustration editor')}</button>
        {/if}
        {#if plan}
            <section class="changes" bind:this={review}>
                <h3>{t('수정안 검토', 'Review changes')}</h3>
                {#each plan.ops as op (op.key)}
                    <div class="rp-rule">
                        <label class="rp-row"><input type="checkbox" value={op.key} bind:group={chosen}/><strong>{op.label}</strong></label>
                        <div class="diff" class:single={!op.before}>
                            {#if op.before}<div><span class="rp-muted">{t('현재', 'Before')}</span><p class="rp-copy">{displayValue(op.key, op.before)}</p></div>{/if}
                            <div><span class="rp-muted">{t('제안', 'Proposed')}</span><p class="rp-copy">{displayValue(op.key, op.after)}</p></div>
                        </div>
                    </div>
                {/each}
                {#if conflict}
                    <p role="alert">{t('#' + conflict + ' 메시지를 고치면 기억의 근거가 바뀝니다. 메시지 수정과 기억 추가 중 하나만 선택해 주세요.',
                        'Editing message #' + conflict + ' would change a memory source. Choose either the edit or the memory.')}</p>
                {/if}
                <div class="rp-row actions">
                    <button class="rp-primary" disabled={!chosen.length || !!conflict || busy || unavailable} onclick={() => apply()}>
                        <CheckIcon size={16}/>{t(chosen.length + '건 적용', 'Apply ' + chosen.length)}
                    </button>
                    <button disabled={busy} onclick={() => {
                        plan = undefined; skipped = 0
                        if (variants[variantIndex]) {
                            variants[variantIndex] = { ...variants[variantIndex], plan: undefined, chosen: [], skipped: 0 }
                        }
                    }}>{t('취소', 'Dismiss')}</button>
                </div>
                <p class="rp-muted">{unavailable ? t('생성이 끝나거나 이 화면이 활성화되면 적용할 수 있습니다.', 'Wait for generation to finish and activate this screen.') :
                    t('이 창을 닫기 전까지 최근 변경을 되돌릴 수 있어요.', 'You can undo recent edits until you close this panel.')}</p>
            </section>
        {/if}
        {#if skipped}
            <p class="rp-muted">{t('바뀐 내용이 없거나 검사를 통과하지 못한 항목', 'Unchanged or rejected proposals')} · {skipped}</p>
        {/if}
        {#if results.length}
            <section>
                <h4>{t('설정 바로가기', 'Settings shortcuts')}</h4>
                {#each results as row (row.key)}
                    <button class="result" onclick={() => { if (closePostPanel()) navigateToSearchResult(row) }}>
                        <span>{row.label} <small>{row.location}</small></span><CornerUpRightIcon size={15}/>
                    </button>
                {/each}
            </section>
        {/if}
        {#if guides.length}
            {#if answer}
                <details>
                    <summary>{t('모델에 보낸 도움말', 'Guides shared with the model')} · {guides.length}</summary>
                    {#each guides as g}
                        <h4>{g.from}</h4><p class="rp-copy">{g.text}</p>
                    {/each}
                </details>
            {:else}
                {#each guides as g}
                    <details><summary>{g.from}</summary><p class="rp-copy">{g.text}</p></details>
                {/each}
            {/if}
        {/if}
    </div>
    </div>
    {#if error}<p class="rp-error feedback" role="alert">{error}</p>
    {:else if progress}<p class="rp-muted feedback" role="status">{progress}</p>{/if}
    {#if !report}
    <div class="composer rp-stack">
        {#if !local && chat}
            <div class="rp-presets" role="group" aria-label={t('RP 도우미 빠른 프리셋', 'Quick RP presets')}>
                <span class="rp-presets-label"><SparklesIcon size={13} />{t('RP 프리셋', 'RP Presets')}</span>
                {#each RP_PRESETS as preset (preset.id)}
                    <button type="button" class="rp-preset-chip" disabled={busy} title={preset.description(ko)} onclick={() => triggerRpPreset(preset)}>
                        {preset.label(ko)}
                    </button>
                {/each}
            </div>
        {/if}
        {#if !local}
            <div class="rp-row">
                <button aria-expanded={showScope} class:rp-picked={showScope} disabled={busy} onclick={() => showScope = !showScope}>
                    <SlidersHorizontalIcon size={15} />{count ? t('자료', 'Sources') + ' · ' + count : t('앱 설명만', 'Guides only')}
                </button>
                <select aria-label={t('모델', 'Model')} bind:value={slot} disabled={busy}>
                    <option value="submodel">{t('보조 모델', 'Auxiliary model')}</option>
                    <option value="model">{t('주 모델', 'Main model')}</option>
                </select>
                {#if history.length}
                    <button class="rp-link" disabled={busy} onclick={clearConversation}><XIcon size={14} />{t('새 대화', 'New chat')}</button>
                {/if}
            </div>
            {#if showScope}
                <div class="sources rp-stack">
                    <h4>{t('모델이 참고할 자료', 'Let the model read')}</h4>
                    {#each scope as item}
                        <label class="rp-row"><input type="checkbox" disabled={busy} bind:checked={allow[item.key]} />{item.label}</label>
                    {/each}
                    <label class="rp-row"><input type="checkbox" disabled={busy} bind:checked={multi} />{t('필요하면 자료 더 찾기 · 최대 3회 요청', 'Allow follow-up lookups · up to 3 calls')}</label>
                    <p class="rp-muted">{t('질문과 앞선 문답 3쌍, 선택한 자료 일부를 설정된 모델에 전송합니다. 자료나 모델을 바꾸면 이전 문답은 이어 보내지 않습니다. 키·플러그인 코드·요청 로그를 조회하는 도구는 없습니다.', 'Sends the question, up to three prior exchanges and excerpts from selected sources. Changing sources or model starts a fresh conversation. Tools cannot read credentials, plugin code or request logs.')}</p>
                </div>
            {/if}
        {/if}
        <div class="input">
            <textarea bind:this={typing} rows="2" maxlength="4000" bind:value={input}
                aria-label={t('질문', 'Question')} disabled={!!waiting}
                placeholder={local ? t('동기화, 글자 크기, 기억…', 'Sync, font, memory…') : t('질문하거나 원하는 작업을 적어 주세요.', 'Ask a question or describe a task.')}
                onkeydown={e => { if (e.key === 'Enter' && !e.isComposing && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send() } }}></textarea>
            {#if waiting}
                <button aria-label={t('중지', 'Stop')} onclick={() => { waiting.abort(); progress = ''; if (!rerolling) input = previous }}><SquareIcon size={16} /></button>
            {:else}
                <button class="rp-primary" disabled={busy || !input.trim()} onclick={send} aria-label={local ? t('검색', 'Search') : t('질문 보내기', 'Ask')}>
                    {#if local}<SearchIcon size={18} />{:else}<ArrowUpIcon size={19} />{/if}
                </button>
            {/if}
        </div>
        <p class="rp-muted">
            {#if local}
                {t('모델 호출 없이 설정과 내장 설명서를 검색합니다.', 'Search settings and guides offline.')}
            {:else}
                <span class="model-name" title={selectedModel.label}>{selectedModel.label || t('모델 설정 필요', 'Set up a model')}</span>
                {multi ? t(' · 최대 3회', ' · Up to 3 calls') : t(' · 1회', ' · 1 call')}{t(' · 비용이 들 수 있어요.', ' · Charges may apply.')}
            {/if}</p>
    </div>
    {/if}
</div>

<style>
    .assistant { height: 100%; min-height: 0; gap: 12px }
    .assistant > :not(.stream) { flex-shrink: 0 }
    .stream {
        flex: 1 1 auto; min-height: 100px; overflow-y: auto; overflow-x: hidden;
        overscroll-behavior: contain; overflow-anchor: none; padding: 3px 5px;
        margin-inline: -5px; scrollbar-width: thin; scrollbar-gutter: stable;
    }
    .stream > * { flex-shrink: 0 }
    .results:empty { display: none }
    .feedback { max-height: min(14dvh, 6rem); overflow-y: auto; padding-block: 2px }
    .composer { border-top: 1px solid var(--edge); padding-top: 10px }
    .composer .sources { max-height: min(32dvh, 270px); overflow: auto }
    @media (min-height: 521px) and (max-height: 620px) {
        .assistant .stream { min-height: 60px }
        .assistant .composer { gap: 6px; padding-top: 6px }
        .assistant .intro { padding-top: 0 }
    }
    @media (max-height: 520px) {
        .assistant { height: auto; min-height: 100% }
        .stream { flex: none; overflow: visible; min-height: 0 }
        .composer .sources { overflow: visible; max-height: none }
    }
    .intro { align-items: center; text-align: center; padding: 20px 0 4px; gap: 8px; margin: auto 0 }
    .intro :global(svg) { color: var(--accent-ink) }
    .intro h3 { font-size: 19px; line-height: 1.5 }
    .modes { display: inline-flex; flex-wrap: wrap; max-width: 100%; border-radius: 10px; background: var(--base); padding: 3px }
    .modes button { border: 0; color: var(--soft); min-height: 32px; font-size: 13px }
    .modes button[aria-pressed=true] { background: var(--surface); color: var(--ink); box-shadow: 0 1px 3px #0002 }
    .samples { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 14px; width: min(100%, 610px) }
    .samples button, .result { text-align: left; justify-content: space-between; line-height: 1.55; font-size: 13px; min-height: 54px }
    .result { width: 100%; padding: 8px 4px; border-radius: 0; min-height: 42px; border: 0; border-bottom: 1px solid var(--edge) }
    .result small { color: var(--soft); font-size: 12px; margin-left: 6px }
    .question { margin-left: auto; padding: 10px 15px; max-width: 92%; background: var(--tint); border-radius: 14px 14px 3px 14px }
    .thread { line-height: 1.75 }
    .reply-actions { flex-wrap: wrap; gap: 10px }
    .variant-nav { display: inline-flex; align-items: center; gap: 2px; font-variant-numeric: tabular-nums; font-size: 12px }
    .variant-nav button { padding: 2px; min-height: 24px }
    .variant-nav button:disabled { opacity: 0.35; pointer-events: none }
    .composer { margin-top: auto; gap: 9px }
    .rp-presets { display: flex; flex-wrap: wrap; align-items: center; gap: 6px }
    .rp-presets-label { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; font-weight: 600; color: var(--soft); margin-right: 2px }
    .rp-preset-chip { font-size: 12px; padding: 4px 10px; min-height: 28px; border-radius: 999px; border: 1px solid var(--edge); background: var(--base); color: var(--ink); transition: background 0.15s ease, border-color 0.15s ease }
    .rp-preset-chip:hover:not(:disabled) { border-color: var(--accent-ink); background: var(--tint) }
    .input textarea { max-height: min(24dvh, 160px) }
    .model-name { display: inline-block; max-width: min(100%, 24rem); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom }
    .input { position: relative }
    .input textarea { padding: 12px 62px 12px 14px; min-height: 70px; border-radius: 12px }
    .input button { position: absolute; right: 8px; bottom: 9px; padding: 0; width: 42px; height: 42px; border-radius: 50% }
    .diff { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 8px; margin-top: 6px }
    .diff > div { border-radius: 6px; padding: 10px; background: var(--base); max-height: 230px; overflow: auto }
    .diff > div:last-child { background: var(--tint) }
    .diff.single { grid-template-columns: minmax(0,1fr) }
    .actions { margin: 12px 0 6px }
    .sources { padding: 12px; background: var(--base); border-radius: 10px; gap: 8px }
    .sources label, .changes label { cursor: pointer; font-size: 14px; color: var(--ink) }
    @media(max-width: 540px) {
        .modes { width: 100% }
        .modes button { flex: 1 0 auto; padding-inline: 6px; min-height: 38px; font-size: 12px; gap: 4px }
        .samples, .diff { grid-template-columns: minmax(0,1fr) }
        .samples button { min-height: 44px }
        .intro { padding-top: 6px }
        .sources label { min-height: 36px }
    }
</style>
