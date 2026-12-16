<script lang="ts">
    import { ChevronRightIcon, ArrowUpRightIcon, CircleCheckIcon, InboxIcon, PenLineIcon, BookmarkIcon, FlagIcon,
        ScanSearchIcon, BookOpenIcon, SparklesIcon, PlusIcon, EyeIcon, HistoryIcon, UsersIcon } from '@lucide/svelte'
    import type { MemoryPage } from './MemoryShell.svelte'
    import MemorySky from './MemorySky.svelte'
    import type { MemoryBook, MemoryCard } from 'src/ts/process/memory/memoryBook'
    import type { storyBoard } from 'src/ts/process/memory/storyBoard'
    import type { Outline, Beat } from 'src/ts/process/memory/storyOutline'
    import { sceneLabel } from 'src/ts/process/memory/sceneSignals'
    import type { RecallReceipt } from 'src/ts/process/memory/recallTrace'
    import { recallLabel, type RecallMode } from 'src/ts/process/memory/recallProfiles'

    let { ko, book, board, chapters, turns, mode, receipt, go, edit, enable, record, jump, scanning, checking, shared, sweep }: {
        ko: boolean, book: MemoryBook, board: ReturnType<typeof storyBoard>, chapters?: Outline, turns: number,
        mode?: RecallMode, receipt?: RecallReceipt, go: (v: MemoryPage) => void, edit: (c?: MemoryCard) => void,
        enable: () => void, record: (beat: Beat) => void, jump: (at: number) => void,
        scanning: boolean, checking: boolean, sweep: () => void, shared: () => void
    } = $props()
    const t = (a: string, b: string) => ko ? a : b
    const queue = $derived(book.pending?.length ?? 0)
    const scene = $derived(chapters?.latest)
    const active = $derived(board.rows.filter(r => !r.stale && !r.hidden && (!checking || !r.card.sources.length)))
    const open = $derived(active.filter(r => r.card.phase === 'open').slice(0, 3))
    const recent = $derived(active.slice(0, 3))
    const stats = $derived([
        { id:'cards' as const, icon: BookOpenIcon, text: t('저장한 기억', 'Saved notes'), n: board.rows.length },
        { id:'story' as const, icon: FlagIcon, text: t('남은 일', 'Open threads'), n: board.open },
        { id:'review' as const, icon: InboxIcon, text: t('검토 대기', 'In review'), n: queue },
    ])
</script>

<section class="cover" class:enabled={!!mode}>
    <MemorySky/>
    <div class="intro">
        <div class="kicker"><i></i>{mode ? recallLabel(mode, ko) : t('이 채팅에서 꺼짐', 'Off in this chat')}<span>·</span>{turns.toLocaleString()}{t('개 메시지',' messages')}</div>
        <h3>{mode ? t('이어지는 이야기','Your story so far') : t('기억을 시작해 볼까요?', 'Start remembering')}</h3>
        <p>{mode ? t('이전 장면을 찾고 중요한 변화를 기록하세요.', 'Look back on scenes and save what changed.') :
            t('균형 모드로 지난 대화를 자동으로 찾아요. 추가 모델 호출은 없어요.', 'Balanced finds past dialogue automatically, with no extra model calls.')}</p>
        {#if mode}
            <button onclick={() => go('chapters')}><BookOpenIcon size={16}/>{t('장면 펼치기','Read chapters')}</button>
        {:else}
            <button onclick={enable}><SparklesIcon size={16}/>{t('이 채팅에 균형 적용','Use Balanced')}</button>
        {/if}
    </div>
</section>

<div class="summary-strip">
    {#each stats as item}
        <button onclick={() => go(item.id)}>
            <span class="metric-label"><item.icon size={16}/>{item.text}</span>
            <strong>{item.n.toLocaleString()}</strong>
            <ChevronRightIcon size={15}/>
        </button>
    {/each}
</div>
{#if book.viewpoint}
    <div class="rp-row pm-box focus-row">
        <EyeIcon size={16}/>
        <strong class="rp-grow">{book.viewpoint} · {t('시점 적용 중', 'Viewpoint')}</strong>
        <button class="rp-link" onclick={shared}>{t('공유 기억만','Shared only')}</button>
    </div>
{/if}
<div class="lower">
    <div class="column">
        <section class="pm-box">
            <div class="rp-row rp-spread">
                <h4>{t('최근 장면','Latest scene')}</h4>
                <button class="rp-link" onclick={() => go('chapters')}>{t('전체 이야기','All chapters')}<ChevronRightIcon size={14}/></button>
            </div>
            {#if scene?.beats.length}
                <div class="moments">
                    {#each scene.beats as beat}
                        <article>
                            <div class="moment-label">
                                {#if beat.starred}<BookmarkIcon size={13}/>{/if}
                                <span>{sceneLabel(beat.kind, ko)}</span>
                                <button onclick={() => jump(beat.at)}>#{beat.at + 1}<ArrowUpRightIcon size={12}/></button>
                            </div>
                            <p class="rp-copy">{beat.text}</p>
                            <button class="record" aria-label={t('기억으로 남기기','Save passage') + ' #' + (beat.at + 1)}
                                onclick={() => record(beat)}><PlusIcon size={16}/></button>
                        </article>
                    {/each}
                </div>
                <p class="rp-muted foot">{t('기기에서 고른 원문이에요. +로 기억장에 남길 수 있어요.', 'On-device excerpts. Use + to save a note.')}</p>
            {:else if scanning}
                <p class="rp-muted" role="status">{t('대화가 정리되는 중…','Preparing the story…')}</p>
            {:else}
                <p class="rp-muted">{turns ? t('이 구간에 표시할 장면이 없어요. 원문에서 직접 골라 보세요.', 'No excerpts for this scene. Browse the original messages.') : t('대화를 시작하면 이곳에 최근 장면이 보여요.', 'Your recent scene will appear here after you chat.')}</p>
                <button onclick={() => go('search')}>{t('원문 찾기','Browse sources')}</button>
            {/if}
        </section>
        {#if open.length || recent.length}
            <section class="pm-box">
                <div class="rp-row rp-spread">
                    <h4>{open.length ? t('아직 남은 약속과 단서','Unfinished threads') : t('최근 기억','Recent notes')}</h4>
                    <button class="rp-link" onclick={() => go('story')}>{t('흐름·시점','Timeline')}<ChevronRightIcon size={14}/></button>
                </div>
                {#each open.length ? open : recent as row}
                    <button class="line" onclick={() => edit(row.card)}>
                        <CircleCheckIcon size={15}/><span>{row.card.title || row.card.text}</span><ChevronRightIcon size={14}/>
                    </button>
                {/each}
            </section>
        {/if}
    </div>
    <div class="column">
        <section class="pm-box actions">
            <h4>{t('바로 하기','Quick actions')}</h4>
            <button onclick={() => edit()}><PenLineIcon size={17}/><span>{t('직접 쓰기','New note')}</span><ChevronRightIcon size={15}/></button>
            {#if turns >= 24}
                <button onclick={sweep}><HistoryIcon size={17}/><span>{t('긴 대화 한 번에 정리','Review the whole chat')}</span><ChevronRightIcon size={15}/></button>
            {/if}
            <button onclick={() => go('review')}><SparklesIcon size={17}/><span>{t('기기·AI로 정리','Review dialogue')}</span><ChevronRightIcon size={15}/></button>
            <button onclick={() => go('people')}><UsersIcon size={17}/><span>{t('인물·관계','People and bonds')}</span><ChevronRightIcon size={15}/></button>
            <button onclick={() => go('preview')}><ScanSearchIcon size={17}/><span>{t('회상 연습','Try recall')}</span><ChevronRightIcon size={15}/></button>
        </section>
        <section class="pm-box">
            <div class="rp-row rp-spread">
                <h4>{t('직전 회상','Last recall')}</h4><HistoryIcon size={16}/>
            </div>
            {#if receipt}
                <div class="rp-row"><strong>{receipt.hits.length}{t('개 선택', ' selected')}</strong>
                    <span class="rp-muted">{receipt.tokens} / {receipt.budget ?? receipt.cap} {t('토큰','tokens')}</span></div>
                <meter aria-label={t('회상 토큰 사용량','Recall token usage')} min={0} max={Math.max(1, receipt.budget ?? receipt.cap)} value={receipt.tokens}></meter>
                <button class="rp-link" onclick={() => go('receipt')}>{t('선택 이유 보기','Why these matches?')}<ChevronRightIcon size={13}/></button>
            {:else}
                <p class="rp-muted">{t('PostMemory로 채팅을 보내면 선택한 기억과 사용한 토큰이 보여요.', 'After a send, check the selected memories and token use here.')}</p>
            {/if}
        </section>
    </div>
</div>

<style>
    .cover { position: relative; background: radial-gradient(ellipse at 75% 90%, #8b2a55, transparent 57%),
        linear-gradient(112deg,#421834 0%,#5a1d3b 43%,#35152d 100%); color: #fff6f4; border-radius: 19px;
        isolation: isolate; overflow: hidden; display: flex; flex-direction: column; justify-content: center; min-height: 222px }
    .intro { position:relative; width: 58%; padding: 28px 0 28px 30px; text-shadow: 0 1px 10px #34122599 }
    .intro h3 { font-size: clamp(22px,2.6vw,31px); font-weight: 710; color: inherit; letter-spacing: -.055em; line-height: 1.28; margin: 12px 0 8px }
    .intro p { max-width: 310px; font-size: 14px; line-height: 1.65; color: #f4cfd9; text-wrap: pretty }
    .kicker { font-size: 12px; font-weight: 550; display: flex; align-items: center; gap: 7px; color:#ffe7ec; flex-wrap:wrap }
    .kicker i { border-radius: 50%; height: 7px; width: 7px; background: #d5a8b8 }
    .enabled .kicker i { background: #89ebc4; box-shadow: 0 0 0 4px #77efb921 }
    .intro button { background: #fff3f3; color:#881c41; border: 0; margin-top: 19px; font-weight: 700; box-shadow: 0 3px 16px #16021530 }
    .intro button:not(:disabled):hover { background: #ffdee8 }
    .summary-strip { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); background: var(--paper); border: 1px solid var(--edge); border-radius: 15px; padding: 10px }
    .summary-strip button { border: 0; display: grid; grid-template-columns: minmax(0,1fr) auto auto; padding: 8px 16px; gap: 10px; justify-items: start; position: relative }
    .summary-strip button + button::before { content:""; width: 1px; background: var(--edge); height: 24px; position: absolute; left: 0; top: calc(50% - 12px) }
    .summary-strip strong { font-size: 22px; font-weight: 650; letter-spacing: -.035em; font-variant-numeric: tabular-nums }
    .summary-strip .metric-label { display: flex; gap: 8px; align-items:center; color:var(--soft) }
    .metric-label :global(svg) { color: var(--accent-ink) }
    button:nth-child(2) .metric-label :global(svg) { color:var(--gold) }
    button:nth-child(3) .metric-label :global(svg) { color:var(--iris) }
    .summary-strip button > :global(svg) { color: var(--soft) }
    .lower { display: grid; grid-template-columns: minmax(0,1.65fr) minmax(240px,1fr); gap: 16px; align-items: start }
    .column { min-width: 0; display: grid; gap: 16px; grid-template-columns: minmax(0,1fr) }
    .pm-box > .rp-row .rp-link { margin-right: -6px; font-size: 12px; min-height: 29px; padding-block: 0 }
    .moments { display: grid; gap: 18px; padding-left: 14px; margin-left: 5px; border-left: 1px solid var(--line) }
    .moments article { position:relative; padding-right: 35px }
    .moments article::before { content: ""; position:absolute; top:8px; left:-18px; height:7px; width:7px; background:var(--accent-ink); border-radius: 100%; box-shadow:0 0 0 4px var(--paper) }
    .moments article:last-child::before { background: var(--good) }
    .moment-label { display:flex; gap: 7px; color:var(--accent-ink); align-items: center; font-size:12px; font-weight:600; margin-bottom: 3px }
    .moment-label button { padding: 2px 5px; border: none; color: var(--soft); min-height: 23px; font-size:12px; gap:2px }
    .record { padding: 0; min-height: 32px; width: 32px; border-radius: 50%; position:absolute; top: 50%; right: 0; transform: translateY(-50%); color:var(--accent-ink) }
    .moments .rp-copy { display:-webkit-box; -webkit-line-clamp:3; line-clamp:3; -webkit-box-orient:vertical; overflow:hidden }
    .foot { padding-top:12px; border-top:1px solid var(--edge); font-size:12px }
    .actions { gap: 2px }
    .actions h4 { margin-bottom: 8px }
    .actions button, .pm-box .line { justify-content:flex-start; gap:11px; border: none; padding: 8px 4px; color:var(--ink); min-height: 41px; font-size: 14px; text-align:left }
    .actions button > span, .line > span { flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
    .actions button :global(svg:first-child), .line :global(svg:first-child) { color:var(--accent-ink) }
    .actions button :global(svg:last-child), .line :global(svg:last-child) { color:var(--soft) }
    .pm-box.focus-row { flex-direction:row; padding-block: 6px }
    .pm-box meter { width: 100%; accent-color: var(--accent); height:10px }
    @media(max-width:945px) {
        .summary-strip button { padding: 6px 8px }
        .lower { grid-template-columns: minmax(0,1fr) minmax(200px,.8fr); gap: 12px }
        .intro p { max-width: 235px }
        .intro { padding-left: 22px }
    }
    @media(max-width:805px) {
        .summary-strip { padding: 5px }
        .summary-strip button { display:flex; flex-direction:column; gap: 5px; padding:8px 0 }
        .summary-strip button > :global(svg) { display:none }
        .lower { grid-template-columns: minmax(0,1fr) }
        .actions { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) }
        .actions h4 { grid-column:1/-1 }
    }
    @media(max-width:550px) {
        .intro { width:100%; padding: 19px 17px }
        .intro h3 { font-size: 22px; margin-top: 10px }
        .intro p { max-width: 56%; font-size: 13px }
        .intro button { min-height: 39px; padding-inline: 10px; font-size: 12px; margin-top: 15px }
        .cover { min-height: 198px }
        .summary-strip .metric-label { font-size: 12px; gap: 5px }
        .summary-strip strong { font-size: 20px }
        .moments .record { min-height: 36px; width: 36px }
        .actions button { font-size:13px; gap:6px }
        .actions button :global(svg:last-child) { display:none }
    }
    @media(max-width:390px) {
        .summary-strip .metric-label :global(svg) {display: none}
        .actions {grid-template-columns:minmax(0,1fr)}
        .actions button :global(svg:last-child) {display:block}
        .intro h3 {font-size:20px}
        .intro p {max-width: 58%}
    }
</style>
