<script lang="ts">
    import { Dialog } from 'bits-ui'
    import {
        ArrowLeftIcon,
        BookOpenIcon,
        BookOpenTextIcon,
        ChevronRightIcon,
        CircleCheckBigIcon,
        ClapperboardIcon,
        HistoryIcon,
        LibraryBigIcon,
        PanelsTopLeftIcon,
        SettingsIcon,
        XIcon
    } from '@lucide/svelte'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { leaveStory, openMode, storyBack, type StoryRoute } from 'src/ts/story/navigation'
    import { shelfFor } from 'src/ts/story/library.svelte'
    import { locate, storyLines, readEnd } from 'src/ts/story/passages'
    import { entryPoint, type Desk } from 'src/ts/story/desk'
    import PixelPreferences from './PixelPreferences.svelte'
    import './story.css'

    let { page }: { page: StoryRoute } = $props()
    const ko = $derived(DBState.db.language === 'ko')
    const char = $derived(DBState.db.characters[$selectedCharID])
    const chat = $derived(char?.chats?.[char.chatPage])
    const match = $derived(chat?.id === page.chatId && !!chat?.message && !chat._placeholder)
    const shelf = $derived(match ? shelfFor(char.chaId, chat) : null)
    const end = $derived(shelf ? readEnd(chat, shelf.mark) : -1)
    const members = $derived.by(() => {
        const map = new Map<string, string>()
        if (String(char?.type) === 'group')
            for (const member of DBState.db.characters) if (member?.chaId) map.set(member.chaId, member.name)
        return map
    })
    const lines = $derived(
        match && page.mode !== 'menu' && page.mode !== 'reader'
            ? storyLines(chat, { user: DBState.db.username || (ko ? '나' : 'You'), char: char.name, members })
            : []
    )
    const desk = $derived.by((): Desk => {
        const spot = page.spot ?? shelf?.mark.cursor
        const idx = locate(lines, spot)
        const focus = entryPoint(lines, page, idx, end)
        return { ko, chat, char, shelf, page, lines, end, focus, missing: !!spot && idx < 0 && page.at == null }
    })
    const options = $derived([
        {
            mode: 'reader',
            icon: BookOpenTextIcon,
            label: ko ? '이북으로 읽기' : 'Ebook reader',
            detail: ko ? '보던 문장에서 한 쪽씩' : 'Turn the page at your pace'
        },
        {
            mode: 'vn',
            icon: ClapperboardIcon,
            label: ko ? '비주얼노벨' : 'Visual novel',
            detail: ko ? '대사와 표정을 한 장면씩' : 'Follow the scene line by line'
        },
        {
            mode: 'brief',
            icon: HistoryIcon,
            label: ko ? '지난 이야기' : 'Catch up',
            detail: ko ? '읽은 곳까지만 돌아보기' : 'Recap up to your read marker'
        },
        {
            mode: 'wiki',
            icon: LibraryBigIcon,
            label: ko ? '세계관 위키' : 'World wiki',
            detail: ko ? '인물과 관계, 사건 연표' : 'People, relationships and timeline'
        },
        {
            mode: 'comic',
            icon: PanelsTopLeftIcon,
            label: ko ? '웹툰 · 망가' : 'Webtoon & manga',
            detail: ko ? '대목을 골라 만화로 만들기' : 'Adapt selected excerpts into a comic'
        },
        {
            mode: 'repair',
            icon: CircleCheckBigIcon,
            label: ko ? '답변 교정' : 'Review replies',
            detail: ko ? '보조 모델과 구절 확인하기' : 'Review a passage with your submodel'
        }
    ] as const)
    const menu = $derived(page.mode === 'menu')
    const reading = $derived(page.mode === 'reader' || page.mode === 'vn')
    const title = $derived(
        options.find((i) => i.mode === page.mode)?.label ?? (ko ? '읽기와 이야기 도구' : 'Reading & story tools')
    )
    function choose(mode: StoryRoute['mode']) {
        openMode({ mode, at: page.at, paragraph: page.paragraph, selection: page.selection })
    }
    function immersion() {
        leaveStory()
        window.dispatchEvent(new CustomEvent('risupost:toggle-reading-mode'))
    }
    $effect(() => {
        if (!match) leaveStory()
    })
</script>

<Dialog.Root
    open={true}
    onOpenChange={(open) => {
        if (!open) storyBack()
    }}
>
    <Dialog.Portal>
        <Dialog.Overlay class="story-shade" />
        <Dialog.Content
            class={'story-ui story-frame ' + (menu ? 'is-hub' : reading ? 'is-stage' : 'is-desk')}
            aria-describedby={undefined}
            interactOutsideBehavior={menu ? 'close' : 'ignore'}
            onEscapeKeydown={(e) => {
                e.preventDefault()
                storyBack()
            }}
        >
            <Dialog.Title class="sr-only">{title}</Dialog.Title>
            {#if !reading}
                <header class="st-head">
                    {#if page.back}<button class="st-icon" onclick={storyBack} aria-label={ko ? '돌아가기' : 'Back'}
                            ><ArrowLeftIcon size={19} /></button
                        >{/if}
                    <div>
                        <h2>{title}</h2>
                        <span>{char?.name} · {chat?.name}</span>
                    </div>
                    {#if menu}
                        <button
                            class="st-icon"
                            title={ko ? '이야기 설정' : 'Story settings'}
                            aria-label={ko ? '이야기 설정' : 'Story settings'}
                            onclick={() => {
                                leaveStory()
                                openSettings(SettingsRoute.Stories)
                            }}><SettingsIcon size={19} /></button
                        >
                    {/if}
                    <button class="st-icon" aria-label={ko ? '닫기' : 'Close'} onclick={leaveStory}
                        ><XIcon size={20} /></button
                    >
                </header>
            {/if}
            {#if menu}
                <div class="st-scroll hub">
                    <button class="immersion" onclick={immersion}
                        ><BookOpenIcon size={18} />{ko ? '몰입 읽기' : 'Immersive chat'}<ChevronRightIcon
                            size={15}
                        /></button
                    >
                    <div class="choices">
                        {#each options as item}
                            {@const Icon = item.icon}
                            <button onclick={() => choose(item.mode)} data-story={item.mode}>
                                <Icon size={21} /><span><strong>{item.label}</strong><small>{item.detail}</small></span>
                            </button>
                        {/each}
                    </div>
                    <PixelPreferences {ko} hub />
                    {#if page.at != null}
                        <div class="st-row">
                            <small>#{page.at + 1}{page.paragraph ? ' · ¶' + page.paragraph : ''}</small>
                            <button
                                class="st-push"
                                disabled={!shelf?.ready}
                                onclick={() => {
                                    shelf.confirm(page.at)
                                    leaveStory()
                                }}
                            >
                                <CircleCheckBigIcon size={15} />{ko ? '여기까지 읽음' : 'Mark read through here'}
                            </button>
                        </div>
                    {/if}
                </div>
            {:else if !match || !shelf?.ready}
                <p class="st-message" role="status">{ko ? '대화를 여는 중…' : 'Opening conversation…'}</p>
            {:else if !lines.length && (page.mode === 'vn' || page.mode === 'comic')}
                <div class="st-message">
                    {ko
                        ? '지금 읽을 수 있는 본문이 없어요. 숨긴 글과 작성 중인 답변은 제외해요.'
                        : 'No available text. Hidden and unfinished replies are excluded.'}
                    <button onclick={storyBack}>{ko ? '돌아가기' : 'Back'}</button>
                </div>
            {:else}
                {#if shelf.failed}<div class="st-warning" role="alert">
                        {ko
                            ? '이 기기에 읽기 기록을 저장하지 못했어요.'
                            : 'Reading history could not be saved on this device.'}
                    </div>{/if}
                {#key page}
                    {@const component =
                        page.mode === 'reader'
                            ? import('./ChapterReader.svelte')
                            : page.mode === 'vn'
                              ? import('./Novel.svelte')
                              : page.mode === 'wiki'
                                ? import('./Wiki.svelte')
                                : page.mode === 'comic'
                                  ? import('./Comics.svelte')
                                  : page.mode === 'brief'
                                    ? import('./Recap.svelte')
                                    : import('./Repair.svelte')}
                    {#await component}
                        <p class="st-message" role="status">{ko ? '불러오는 중…' : 'Loading…'}</p>
                    {:then view}
                        <view.default {desk} />
                    {:catch}
                        <div class="st-message">
                            {ko
                                ? '화면을 열지 못했어요. 연결을 확인하고 다시 열어 주세요.'
                                : 'Unable to load this view. Check your connection and reopen it.'}<button
                                onclick={leaveStory}>{ko ? '닫기' : 'Close'}</button
                            >
                        </div>
                    {/await}
                {/key}
            {/if}
        </Dialog.Content>
    </Dialog.Portal>
</Dialog.Root>

<style>
    .hub {
        display: flex;
        flex-direction: column;
        gap: 16px;
    }
    .hub button {
        justify-content: flex-start;
        flex-shrink: 0;
    }
    .immersion :global(svg:last-child) {
        margin-inline-start: auto;
    }
    .choices {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
    }
    .choices button {
        background: var(--st-raise);
        border: 1px solid var(--st-line);
        text-align: start;
        min-height: 86px;
        gap: 14px;
        padding: 14px;
    }
    .choices button:hover {
        border-color: var(--st-accent);
    }
    .choices :global(svg) {
        color: var(--st-tone);
    }
    .choices span {
        display: grid;
        gap: 4px;
    }
    .choices strong {
        font-size: 15px;
    }
    @media (max-width: 570px) {
        .choices {
            grid-template-columns: 1fr;
            gap: 6px;
        }
        .choices button {
            min-height: 60px;
            padding: 10px 14px;
        }
    }
</style>
