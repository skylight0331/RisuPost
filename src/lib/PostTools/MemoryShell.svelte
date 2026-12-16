<script module lang="ts">
    export type MemoryPage = 'home' | 'cards' | 'review' | 'search' | 'chapters' | 'people' | 'story' | 'preview' | 'receipt' | 'settings'
</script>
<script lang="ts">
    import { tick, type Snippet } from 'svelte'
    import { HouseIcon, NotebookPenIcon, InboxIcon, SearchIcon, BookOpenTextIcon, UsersIcon,
        GitBranchIcon, ScanSearchIcon, HistoryIcon, Settings2Icon, PenLineIcon, ArrowLeftIcon, EyeIcon } from '@lucide/svelte'
    import type { RecallMode } from 'src/ts/process/memory/recallProfiles'
    import { recallLabel } from 'src/ts/process/memory/recallProfiles'
    import './postMemory.css'

    let { ko, view, go, working, editing, cancel, mode, pending, viewpoint, status, error, children }: {
        ko: boolean, view: MemoryPage, go: (next: MemoryPage) => void, working: boolean, editing: string,
        cancel: () => void, mode?: RecallMode, pending: number, viewpoint?: string,
        status: string, error: string, children: Snippet
    } = $props()
    const t = (a: string, b: string) => ko ? a : b
    const pages = $derived({
        home: { label: t('한눈에', 'Overview'), icon: HouseIcon },
        cards: { label: t('기억장', 'Notes'), icon: NotebookPenIcon },
        review: { label: t('검토함', 'Review'), icon: InboxIcon },
        search: { label: t('원문 찾기', 'Sources'), icon: SearchIcon },
        chapters: { label: t('이야기', 'Chapters'), icon: BookOpenTextIcon },
        people: { label: t('인물·관계', 'People'), icon: UsersIcon },
        story: { label: t('흐름·시점', 'Timeline'), icon: GitBranchIcon },
        preview: { label: t('회상 연습', 'Try recall'), icon: ScanSearchIcon },
        receipt: { label: t('직전 회상', 'Last recall'), icon: HistoryIcon },
        settings: { label: t('설정', 'Settings'), icon: Settings2Icon },
    })
    const sections: MemoryPage[][] = [['home'], ['cards', 'review', 'search'], ['chapters', 'people', 'story'],
        ['preview', 'receipt'], ['settings']]
    const current = $derived(sections.find(group => group.includes(view)))
    let pane: HTMLDivElement
    $effect(() => {
        void view
        void editing
        if (pane) pane.scrollTop = 0
    })
    $effect(() => {
        if (error && pane) void tick().then(() => { if (pane) pane.scrollTop = 0 })
    })
</script>

{#snippet link(key: MemoryPage, dock = false)}
    {@const item = pages[key]}
    {@const here = dock ? current.includes(key) : key === view}
    <button type="button" data-page={key} aria-current={here && !editing ? 'page' : undefined}
        disabled={working || !!editing} onclick={() => go(key)}>
        <item.icon size={dock ? 20 : 17} strokeWidth={here ? 2 : 1.7}/>
        <span>{dock && key === 'preview' ? t('회상','Recall') : item.label}</span>
        {#if pending && (key === 'review' || dock && key === 'cards')}
            <small>{pending}</small>
        {/if}
    </button>
{/snippet}

<div class="pm-frame">
    <nav class="pm-rail" aria-label={t('기억 메뉴','Memory navigation')}>
        {#each sections as group, i}
            <div>
                {#if i > 0 && i < 4}
                    <p>{[ '', t('기록', 'LIBRARY'), t('세계관','STORY'), t('회상', 'RECALL') ][i]}</p>
                {/if}
                {#each group as key}{@render link(key)}{/each}
            </div>
        {/each}
        <button class="pm-state" disabled={working || !!editing} onclick={() => go('settings')}>
            <i class:active={!!mode}></i>
            <span>{mode ? recallLabel(mode, ko) : t('PostMemory 꺼짐', 'PostMemory off')}</span>
        </button>
    </nav>
    <div class="pm-body" bind:this={pane} data-page={view}>
        <div class="pm-content">
            {#if editing}
                <div class="pm-section-head">
                    <button class="rp-icon" type="button" onclick={cancel} aria-label={t('돌아가기','Go back')}><ArrowLeftIcon size={19}/></button>
                    <h3>{editing}</h3><PenLineIcon size={17}/>
                </div>
            {:else}
                {#if current.length > 1}
                    <nav class="pm-segments" aria-label={t('세부 메뉴','Subpages')}>
                        {#each current as key}{@render link(key)}{/each}
                    </nav>
                {/if}
                {#if view !== 'home'}
                    <div class="pm-section-head">
                        <h3>{pages[view].label}</h3>
                        {#if viewpoint && view !== 'story'}
                            <button class="pm-view" disabled={working} onclick={() => go('story')}><EyeIcon size={15}/>{viewpoint}</button>
                        {/if}
                    </div>
                {/if}
            {/if}
            {#if error}<p class="pm-alert rp-error" role="alert">{error}</p>
            {:else if status}<p class="pm-notice" role="status">{status}</p>{/if}
            {@render children()}
        </div>
    </div>
    {#if !editing}
        <nav class="pm-dock" aria-label={t('기억 메뉴', 'Memory navigation')}>
            {#each sections as group}{@render link(group[0], true)}{/each}
        </nav>
    {/if}
</div>
