<script lang="ts">
    import {
        ArrowRightIcon,
        BookOpenIcon,
        ClapperboardIcon,
        HistoryIcon,
        LibraryBigIcon,
        PanelsTopLeftIcon,
        ScanTextIcon,
        Settings2Icon
    } from '@lucide/svelte'
    import { DBState, selectedCharID, settingsOpen, SettingsMenuIndex } from 'src/ts/stores.svelte'
    import { prefs, preferences, stages, books, paperNames, preferenceError } from 'src/ts/story/preferences'
    import { enterStory, type StoryMode } from 'src/ts/story/navigation'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { shelfFor } from 'src/ts/story/library.svelte'
    import {
        artFloating,
        resetArtFloatingPos,
        setArtChatButtonEnabled,
        setArtFloatingEnabled
    } from 'src/ts/postTools/artFloating.svelte'
    import PixelPreferences from './PixelPreferences.svelte'
    import './story.css'
    const ko = $derived(DBState.db.language === 'ko')
    const char = $derived(DBState.db.characters[$selectedCharID])
    const chat = $derived(char?.chats?.[char.chatPage])
    const shelf = $derived(shelfFor(char?.chaId, chat))
    let resetFor = $state('')
    const shortcuts = $derived([
        ['reader', BookOpenIcon, ko ? '이북 리더' : 'Reader'],
        ['vn', ClapperboardIcon, ko ? '비주얼노벨' : 'Visual novel'],
        ['comic', PanelsTopLeftIcon, ko ? '웹툰 · 망가' : 'Comics'],
        ['wiki', LibraryBigIcon, ko ? '세계관 위키' : 'World wiki'],
        ['brief', HistoryIcon, ko ? '지난 이야기' : 'Catch up'],
        ['repair', ScanTextIcon, ko ? '답변 교정' : 'Review replies']
    ] as const)
    function open(mode: StoryMode) {
        if (!chat?.id || chat._placeholder) return
        $settingsOpen = false
        $SettingsMenuIndex = -1
        enterStory(chat, mode)
    }
</script>

<div class="story-ui st-stack options">
    <h2>{ko ? '읽기와 이야기 도구' : 'Reading & story tools'}</h2>
    <p class="st-muted">
        {ko
            ? '채팅 상단의 책 아이콘이나 더보기 메뉴에서 열 수 있어요. 특정 대목은 메시지 메뉴에서 시작하세요.'
            : 'Open the book or the More menu in a chat header, or start from a message menu.'}
    </p>
    {#if $preferenceError}<p class="st-warning" role="alert">
            {ko ? '이 기기에 설정을 저장할 수 없습니다.' : 'Unable to save these preferences.'}
        </p>{/if}
    <section class="st-stack st-card">
        <h3>
            {ko ? '현재 대화' : 'Current chat'}
            <small>{chat?.name || (ko ? '먼저 채팅을 열어 주세요.' : 'Open a chat first.')}</small>
        </h3>
        <div class="shortcuts">
            {#each shortcuts as [id, Icon, label]}
                <button disabled={!chat?.id || chat._placeholder} onclick={() => open(id)}
                    ><Icon size={17} />{label}<ArrowRightIcon size={14} /></button
                >
            {/each}
        </div>
        <p class="st-muted">
            {ko
                ? '자동 위키와 교정은 처음에는 꺼져 있어요. 각 대화의 도구에서 모델과 전송 범위를 확인하고 켜세요.'
                : 'Automatic indexing and review start off. Confirm the model and scope in each conversation.'}
        </p>
    </section>
    <PixelPreferences {ko} />
    <section class="st-stack st-card">
        <h3>{ko ? '채팅 화면 버튼' : 'Chat screen buttons'}</h3>
        <label class="option"
            >{ko ? '채팅 답변에 VN 버튼 표시' : 'Show VN button on chat replies'}<input
                type="checkbox"
                checked={$prefs.vnChatButton}
                onchange={(e) => preferences({ vnChatButton: e.currentTarget.checked })}
            /></label
        >
        {#if $prefs.vnChatButton}
            <label class="option"
                >{ko ? '답변 위에도 VN 버튼 표시' : 'Also show VN button above replies'}<input
                    type="checkbox"
                    checked={$prefs.vnTop}
                    onchange={(e) => preferences({ vnTop: e.currentTarget.checked })}
                /></label
            >
            <label class="option"
                >{ko ? '보던 곳부터 버튼 표시' : 'Show resume button on replies'}<input
                    type="checkbox"
                    checked={$prefs.vnResume}
                    onchange={(e) => preferences({ vnResume: e.currentTarget.checked })}
                /></label
            >
        {/if}
        <label class="option"
            >{ko ? '채팅 답변에 삽화 버튼 표시' : 'Show illustration button on chat replies'}<input
                type="checkbox"
                checked={artFloating.chatButton}
                onchange={(e) => setArtChatButtonEnabled(e.currentTarget.checked)}
            /></label
        >
        <div class="option">
            <label class="st-row"
                ><input
                    type="checkbox"
                    checked={artFloating.enabled}
                    onchange={(e) => setArtFloatingEnabled(e.currentTarget.checked)}
                />{ko ? '채팅 화면에 삽화 플로팅 버튼 표시' : 'Show floating illustration button in chat'}</label
            >
            {#if artFloating.enabled}
                <button type="button" onclick={resetArtFloatingPos}>{ko ? '위치 초기화' : 'Reset position'}</button>
            {/if}
        </div>
        <small
            >{ko
                ? '버튼을 숨겨도 채팅 상단 메뉴나 메시지 메뉴(⋯)에서 비주얼노벨과 삽화를 언제든 열 수 있어요.'
                : 'Even when hidden, you can still open visual novel and illustration tools from the chat or message menu.'}</small
        >
    </section>
    <section class="st-stack st-card">
        <h3>{ko ? '읽기와 복귀' : 'Reading & returning'}</h3>
        <div class="option">
            <span>{ko ? '이북 기본 모양' : 'Default reader style'}</span>
            <div class="st-row">
                {#each books as look, i}<button
                        aria-pressed={JSON.stringify($prefs.reader) === JSON.stringify(look)}
                        onclick={() => preferences({ reader: look })}>{paperNames[i][ko ? 0 : 1]}</button
                    >{/each}
            </div>
        </div>
        <label class="option"
            >{ko ? '비주얼노벨 기본 화면' : 'Visual novel style'}
            <select value={$prefs.stage} onchange={(e) => preferences({ stage: +e.currentTarget.value })}
                >{#each stages as pair, i}<option value={i}>{pair[ko ? 0 : 1]}</option>{/each}</select
            >
        </label>
        <label class="option"
            >{ko ? '지난 이야기 제안' : 'Offer a recap'}
            <select value={$prefs.briefDays} onchange={(e) => preferences({ briefDays: +e.currentTarget.value })}
                >{#each [0, 1, 3, 7, 14, 30] as d}<option value={d}
                        >{d
                            ? ko
                                ? d + '일 후'
                                : 'After ' + d + ' days'
                            : ko
                              ? '직접 열기'
                              : 'Only on request'}</option
                    >{/each}</select
            >
        </label>
        <label class="option"
            >{ko ? '이 기기에서 읽던 위치 기억' : 'Remember my place on this device'}<input
                type="checkbox"
                checked={$prefs.remember}
                onchange={(e) => preferences({ remember: e.currentTarget.checked })}
            /></label
        >
        {#if !$prefs.remember}
            <small
                >{ko
                    ? '읽는 동안 새 위치와 시간을 기록하지 않아요. 위키 자동 정리와 복귀 제안도 멈춰요. 기존 기록은 남아요.'
                    : 'New positions and times are not recorded while reading. Automatic indexing and reminders pause. Existing progress stays.'}</small
            >
        {/if}
        {#if shelf?.ready}
            <label class="option"
                >{ko ? '이 채팅의 위치와 책갈피 공유' : 'Share progress and bookmarks for this chat'}
                <input
                    type="checkbox"
                    checked={shelf.data.share ?? $prefs.shareProgress}
                    onchange={(e) => {
                        const share = e.currentTarget.checked
                        const mark = shelf.mark
                        shelf.change({
                            share,
                            mark:
                                share && chat.readingMark && (chat.readingMark.updated ?? 0) > (mark.updated ?? 0)
                                    ? chat.readingMark
                                    : mark
                        })
                        if (!share) delete chat.readingMark
                    }}
                />
            </label>
            <small
                >{ko
                    ? '켜면 연결된 기기로 대화와 함께 저장돼요. 끄면 대화의 공유 기록만 지우고 이 기기의 위치는 남겨요.'
                    : 'Includes position in chat sync. Turning it off removes the shared record and keeps this device’s copy.'}</small
            >
            {#if shelf.mark.cursor || shelf.mark.through || shelf.mark.partial}
                {#if resetFor === shelf.key}
                    <div class="st-note st-stack">
                        <p>
                            {ko
                                ? '책갈피는 남기고 이 채팅의 읽은 위치를 지워요. 공유 중이면 대화의 공유 위치에도 반영돼요.'
                                : 'Clear progress for this chat and keep bookmarks. This also updates the progress shared with this chat, if enabled.'}
                        </p>
                        <div class="st-row">
                            <button onclick={() => (resetFor = '')}>{ko ? '취소' : 'Cancel'}</button>
                            <button
                                onclick={() => {
                                    shelf.change({
                                        mark: { bookmarks: shelf.mark.bookmarks, updated: Date.now() },
                                        visitedAt: undefined,
                                        introduced: true,
                                        dismissed: undefined
                                    })
                                    resetFor = ''
                                }}>{ko ? '읽은 위치 지우기' : 'Clear progress'}</button
                            >
                        </div>
                    </div>
                {:else}
                    <div>
                        <button onclick={() => (resetFor = shelf.key)}
                            >{ko ? '이 채팅의 읽은 위치 초기화' : 'Reset this chat’s progress'}</button
                        >
                    </div>
                {/if}
            {/if}
        {/if}
    </section>
    <section class="st-stack st-card">
        <h3>{ko ? '문단 수정' : 'Paragraph editing'}</h3>
        <label class="option"
            >{ko ? 'AI 답변의 연필' : 'Pencil on replies'}
            <select
                value={$prefs.pencil}
                onchange={(e) => preferences({ pencil: e.currentTarget.value as typeof $prefs.pencil })}
            >
                <option value="follow">{ko ? '기존 블록 설정 따르기' : 'Follow block editing'}</option>
                <option value="hover">{ko ? '가리키거나 탭할 때' : 'On hover or tap'}</option>
                <option value="fixed">{ko ? '읽는 줄 옆에 고정' : 'Keep beside the text'}</option>
                <option value="menu">{ko ? '메뉴에서만' : 'Menu only'}</option>
            </select>
        </label>
        <small
            >{ko
                ? '연필을 숨겨도 메시지의 ‘문단 골라 수정’은 그대로 쓸 수 있어요.'
                : 'Pick a paragraph from the message menu even with the pencil hidden.'}</small
        >
        <div>
            <button onclick={() => openSettings(SettingsRoute.Accessibility)}
                ><Settings2Icon size={16} />{ko ? '드래그와 키보드 설정' : 'Selection and keyboard preferences'}</button
            >
        </div>
    </section>
</div>

<style>
    .options {
        padding-top: 10px;
    }
    .options h2 {
        font-size: 24px;
    }
    .options .option {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 12px;
        align-items: center;
        border-top: 1px solid var(--st-line);
        padding-top: 14px;
        font-size: 14px;
    }
    .shortcuts {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(155px, 100%), 1fr));
        gap: 7px;
    }
    .shortcuts button {
        justify-content: start;
        text-align: start;
    }
    .shortcuts button :global(svg:first-child) {
        color: var(--st-tone);
    }
    .shortcuts button :global(svg:last-child) {
        margin-inline-start: auto;
        color: var(--st-muted);
    }
</style>
