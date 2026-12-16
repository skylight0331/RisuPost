<script lang="ts">
    import { onDestroy } from 'svelte'
    import { v4 } from 'uuid'
    import { BookOpenIcon, ChevronLeftIcon, ChevronRightIcon, PenLineIcon, SparklesIcon, PlusIcon, ArrowUpRightIcon } from '@lucide/svelte'
    import { beginTool } from 'src/ts/postTools/activity'
    import { askStudio, isShown, parseModelJson, studioModel } from 'src/ts/postTools/model'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import type { Outline, Beat } from 'src/ts/process/memory/storyOutline'
    import type { MemoryCard } from 'src/ts/process/memory/memoryBook'
    import { sceneLabel } from 'src/ts/process/memory/sceneSignals'
    import { chapterInput, digestDraft, digestPrompt, checkedDigest, selectedChapter } from 'src/ts/process/memory/storyChapter'
    import { storyLabel } from 'src/ts/process/memory/memoryStory'
    import { reviewCurrent, type ReviewBatch } from 'src/ts/process/memory/memoryReview'
    let { char, chat, ko, data, working = $bindable(), record, jump, edit, review, failed, page = $bindable() }: {
        char: character, chat: Chat, ko: boolean, data?: Outline, working: boolean, failed: boolean, page?: number,
        record: (beat: Beat) => void, jump: (at: number) => void, edit: (c: MemoryCard) => void, review: () => void
    } = $props()
    const t = (a: string,b: string) => ko ? a : b
    let name = $state('')
    let error = $state('')
    let lines = $state.raw<ReviewBatch['lines']>()
    let omitted = $state.raw<number[]>([])
    let controller: AbortController
    let top = $state<HTMLDivElement>()
    const total = $derived(data?.chapters.length ?? 0)
    const index = $derived(Math.min(page ?? (total - 1), total - 1))
    const chapter = $derived(data?.chapters[index])
    const candidates = $derived(chapter ? selectedChapter(chapter) : undefined)
    const selected = $derived(candidates && selectedChapter(candidates, omitted))
    const samples = $derived(candidates?.scenes.flatMap(scene => scene.beats) ?? [])
    const amount = $derived(samples.length - omitted.length)
    function toggle(at: number) {
        if (working) return
        omitted = omitted.includes(at) ? omitted.filter(i => i !== at) : [...omitted, at]
        lines = undefined
        error = ''
    }
    const fallback = $derived(chapter?.title || (ko ? (index + 1) + '장' : 'Chapter ' + (index + 1)))
    const title = $derived(storyLabel(name.trim() || fallback, 100))
    const stale = $derived(t('원문이 달라졌어요. 장면을 다시 확인해 주세요.', 'The sources changed. Check the scenes again.'))
    $effect(() => {
        void data
        omitted = []
        lines = undefined
        name = ''
    })
    function select(n: number) {
        if (working || n < 0 || n >= total) return
        page = n
        omitted = []
        lines = undefined
        name = error = ''
        const pane = top?.closest<HTMLElement>('.pm-body')
        if (pane) pane.scrollTop = 0
    }
    function draft() {
        if (!isShown(char, chat) || working) return
        const c = digestDraft(chat, selected, title, v4)
        if (c) edit(c)
        else error = stale
    }
    function prepare() {
        if (working) return
        lines = lines ? undefined : chapterInput(chat, selected)
        error = lines && !lines.length ? stale : ''
    }
    async function summarize() {
        if (!isShown(char, chat) || !lines?.length || !title || working) return
        const input = lines, group = selected, label = title, viewpoint = chat.postMemory?.viewpoint
        if (chat.isStreaming || !reviewCurrent(chat, input)) { error = stale; return }
        controller = new AbortController()
        const signal = controller.signal
        const release = beginTool('memory', signal)
        working = true
        error = ''
        try {
            const body = await askStudio(char, chat, digestPrompt(input, ko), signal)
            if (signal.aborted || !isShown(char, chat)) return
            if (group !== selected || input !== lines || chat.postMemory?.viewpoint !== viewpoint ||
                chat.isStreaming || !reviewCurrent(chat, input)) { error = stale; return }
            const card = checkedDigest(chat, input, label, parseModelJson(body), v4)
            if (card) edit(card)
            else error = t('인용으로 확인할 수 있는 줄거리가 없어요.', 'No supported recap returned.')
        } catch (e) {
            if (!signal.aborted) error = e instanceof SyntaxError ? t('응답의 인용과 내용을 확인할 수 없어요.', 'Invalid response or citations.')
                : e instanceof Error ? e.message : String(e)
        } finally { working = false; release() }
    }
    onDestroy(() => { controller?.abort(); working = false })
</script>

{#if failed}
    <p class="rp-error" role="alert">{t('이야기를 열지 못했어요. 대화가 끝난 뒤 다시 열어 주세요.', 'Could not open this outline. Retry when the conversation is idle.')}</p>
{:else if !data}
    <p class="rp-muted" role="status">{chat.isStreaming ? t('답변이 끝나면 장면을 확인합니다.', 'Waiting for the reply to finish.') : t('기기에서 장면을 나누고 있어요…', 'Organizing scenes on this device…')}</p>
{:else if !chapter}
    <div class="rp-stack rp-empty">
        <BookOpenIcon size={32}/>
        <h3>{t('여기에서 이야기가 시작돼요','This is where your story begins')}</h3>
        <p class="rp-muted">{t('이 시점에 볼 수 있는 대화를 장면별로 정리합니다. 추가 호출은 없어요.', 'Visible dialogue becomes scenes on your device, with no extra calls.')}</p>
    </div>
{:else}
    <div class="chapter-nav rp-row" bind:this={top}>
        <button class="rp-icon" aria-label={t('이전 장', 'Previous chapter')} disabled={working || !index} onclick={() => select(index - 1)}><ChevronLeftIcon size={18}/></button>
        <select value={index} class="rp-grow" aria-label={t('장 선택','Choose chapter')} onchange={e => select(Number(e.currentTarget.value))} disabled={working}>
            {#each data.chapters as item, i}
                <option value={i}>{ko ? (i + 1) + '장' : 'Chapter ' + (i + 1)} · {item.title || '#' + (item.scenes[0].from + 1) + ' – #' + (item.scenes.at(-1).through + 1)}</option>
            {/each}
        </select>
        <button class="rp-icon" aria-label={t('다음 장','Next chapter')} disabled={working || index >= total-1} onclick={() => select(index + 1)}><ChevronRightIcon size={18}/></button>
    </div>
    <div class="rp-row rp-spread">
        <span class="rp-muted">{total}{t('개 장', ' chapters')} · {data.count}{t('개 장면', ' scenes')} · {data.turns.toLocaleString()}{t('개 메시지',' messages')}</span>
        <button class="rp-link" disabled={working} onclick={review}>{t('과거 사건 보충','Backfill events')}<ChevronRightIcon size={14}/></button>
    </div>
    <details class="rp-hint binder">
        <summary>{t('이 장을 줄거리로 저장','Save a chapter recap')}</summary>
        <div class="pm-fields">
            <label>{t('장 제목', 'Chapter title')}<input maxlength="100" bind:value={name} placeholder={fallback} disabled={working}/></label>
            <p class="rp-muted">{t('대표 문장을 묶어 과거 사건으로 남겨요. 원문과 현재 설정은 바뀌지 않아요.', 'Keep highlights as history. Messages and current facts stay intact.')}</p>
            {#if samples.length}
                <details class="selection">
                    <summary>{t('포함할 문장 고르기', 'Choose passages')} · {amount} / {samples.length}</summary>
                    {#each samples as b}
                        <label>
                            <input type="checkbox" checked={!omitted.includes(b.at)} disabled={working} onchange={() => toggle(b.at)}/>
                            <span>#{b.at + 1} · {b.text}</span>
                        </label>
                    {/each}
                </details>
            {:else}
                <p class="rp-muted">{t('이 장에는 요약할 수 있는 문장이 없어요.', 'No passages to summarize in this chapter.')}</p>
            {/if}
            <div class="pm-buttons">
                <button disabled={working || !amount || !title || !!chat.isStreaming} onclick={draft}><PenLineIcon size={15}/>{t('원문으로 초안 만들기','Draft from excerpts')}</button>
                <button disabled={working || !amount || !title || !!chat.isStreaming} aria-expanded={!!lines} onclick={prepare}><SparklesIcon size={15}/>{t('AI 요약 준비','Prepare AI recap')}</button>
            </div>
            {#if lines?.length}
                <div class="samples">
                    {#each lines as line}<p class="rp-copy">#{line.at+1} · {line.text}</p>{/each}
                </div>
                <p class="rp-muted">{studioModel(chat).label} · {t('위 문장만 보조 모델로 보내요. 1회 비용이 들 수 있고, 초안을 저장하기 전에는 회상하지 않아요.',
                    'Only these excerpts go to the auxiliary model. One call may incur charges. Drafts stay out of recall until saved.')}</p>
                {#if working}
                    <button onclick={() => controller?.abort()}>{t('요약 중 · 중지','Summarizing · Cancel')}</button>
                {:else}
                    <button class="rp-primary" disabled={!title || !!chat.isStreaming} onclick={summarize}>{t('이 문장으로 요약 요청','Request this recap')}</button>
                {/if}
            {/if}
            {#if error}<p class="rp-error" role="alert">{error}</p>{/if}
        </div>
    </details>
    <div class="spine">
        {#each chapter.scenes as scene, i}
            <article class="pm-box">
                <header class="rp-row">
                    <span>{t('장면', 'Scene')} {String(i+1).padStart(2,'0')}</span>
                    <strong class="rp-grow">{[scene.time,scene.place].filter(Boolean).join(' · ')}</strong>
                    <button class="rp-link" disabled={working} onclick={() => jump(scene.from)}>
                        #{scene.from+1}{scene.through !== scene.from ? ' – #' + (scene.through+1) : ''}<ArrowUpRightIcon size={14}/>
                    </button>
                </header>
                {#each scene.beats as b}
                    <div class="passage">
                        <button class="number" disabled={working} onclick={() => jump(b.at)}>#{b.at + 1} · {sceneLabel(b.kind,ko)}</button>
                        <p class="rp-copy">{b.text}</p>
                        <button class="rp-icon" disabled={working} aria-label={t('기억으로 남기기', 'Save passage') + ' #' + (b.at + 1)} onclick={() => record(b)}><PlusIcon size={17}/></button>
                    </div>
                {:else}
                    <p class="rp-muted">{t('대표 문장을 고르기 어려운 구간이에요. 번호를 눌러 직접 볼 수 있어요.', 'No representative passage. Open the original using its number.')}</p>
                {/each}
                {#if scene.notes.length}
                    <details>
                        <summary>{t('연결한 기억', 'Linked notes')} · {scene.notes.length}</summary>
                        {#each scene.notes as card}
                            <button class="linked" disabled={working} onclick={() => edit(card)}><PenLineIcon size={14}/>{card.title || card.text.slice(0,120)}</button>
                        {/each}
                    </details>
                {/if}
            </article>
        {/each}
    </div>
    <div class="rp-row rp-spread">
        <button disabled={working || !index} onclick={() => select(index - 1)}><ChevronLeftIcon size={15}/>{t('이전 장','Previous')}</button>
        <span class="rp-muted">{index+1} / {total}</span>
        <button disabled={working || index >= total-1} onclick={() => select(index + 1)}>{t('다음 장','Next')}<ChevronRightIcon size={15}/></button>
    </div>
    <p class="rp-muted">{t('장면 전환과 장소, 대화 길이에 맞춰 나눠요. 장 번호는 원문을 바꾸면 달라질 수 있어요.', 'Scene boundaries, locations and length determine the outline. Chapter numbers can shift as you edit.')}</p>
{/if}

<style>
    .selection { background: var(--inset); border-radius: 12px; padding: 11px 14px }
    .selection summary { color: var(--ink); cursor: pointer }
    .pm-fields .selection label { display: flex; flex-direction: row; gap: 12px; align-items: flex-start; color: var(--ink); padding-block: 10px; border-top: 1px solid var(--edge); line-height: 1.6; overflow-wrap: anywhere; cursor: pointer }
    .selection input { flex: none; margin-top: 3px; accent-color: var(--accent) }
    .selection label:has(input:not(:checked)) { color: var(--soft) }
    .selection summary + label { margin-top: 10px }
    .binder summary { color: var(--accent-ink) }
    .binder .pm-fields { margin-top: 12px }
    .samples { padding: 12px 14px; background: var(--inset); max-height: 220px; overflow-y: auto; border-radius: 12px }
    .samples p + p { margin-top: 10px }
    .spine { display: grid; gap: 16px; grid-template-columns: minmax(0,1fr); padding-left: 20px; margin-left: 4px; border-left: 1px solid var(--line) }
    .spine article { position: relative; gap: 10px }
    .spine article::before { content: ""; position:absolute; top: 28px; left: -26px; width: 9px; height: 9px; border-radius: 50%; background: var(--accent-ink); box-shadow:0 0 0 5px var(--base) }
    .spine header span { color: var(--accent-ink); font-size: 13px; font-weight: 650 }
    .spine header strong { flex-basis: 50px }
    .passage { position:relative; padding: 8px 36px 0 0; border-top: 1px solid var(--edge) }
    .passage .rp-icon { position:absolute; top:12px; right:-6px; color:var(--accent-ink) }
    .passage .number, .spine .linked { text-align:left; padding:4px 0; background:none; justify-content:flex-start; border:0; min-height:30px; color:var(--soft); font-size:12px }
    .spine .linked { width:100%; color:var(--accent-ink); font-size:13px }
    @media (max-width:540px) {
        .spine {padding-left:11px}
        .spine article::before {left:-17px}
        .chapter-nav .rp-grow {flex-basis: 90px}
    }
</style>
