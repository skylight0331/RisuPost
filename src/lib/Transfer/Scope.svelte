<script lang="ts">
    import { ChevronRightIcon, EyeIcon, SearchIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { extraKinds, type Card, type Catalog, type ItemKind, type Room } from 'src/ts/transfer/catalog'
    import { groupKeys, selectedCard, toggleCard, type Choice } from 'src/ts/transfer/prepare'
    import { safeText } from 'src/ts/story/passages'

    let { book, choice = $bindable(), ko }: { book: Catalog; choice: Choice; ko: boolean } = $props()
    let selectedTab = $state<Exclude<ItemKind, 'chats'>>(),
        roomLimits = $state<Record<string, number>>({}),
        queries = $state<Record<string, string>>({}),
        expanded = $state('')
    let showArchive = $state(false),
        limit = $state(60)
    let peek = $state(''),
        preview = $state('')
    const t = (k: string, e: string) => (ko ? k : e)
    const categories = $derived(['characters', ...extraKinds] as const)
    const tab = $derived(
        selectedTab ?? (book.cards.some((c) => !c.archived) ? 'characters' : (book.extras[0]?.kind ?? 'characters'))
    )
    const groups = $derived(new Map(extraKinds.map((k) => [k, book.extras.filter((e) => e.kind === k)])))
    const titles = $derived({
        characters: t('캐릭터 · 대화', 'Characters'),
        personas: t('페르소나', 'Personas'),
        loreBook: t('로어북', 'Lorebooks'),
        modules: t('모듈', 'Modules'),
        botPresets: t('프롬프트', 'Prompts'),
        themePresets: t('테마', 'Themes')
    })
    const q = $derived((queries[tab] || '').trim().toLowerCase())
    const match = (v: string) => !q || v.toLowerCase().includes(q)
    const rooms = (c: Card) => (!q || match(c.name) ? c.rooms : c.rooms.filter((r) => match(r.name)))
    const cards = $derived(
        book.cards.filter((c) => (showArchive || !c.archived) && (match(c.name) || c.rooms.some((r) => match(r.name))))
    )
    const extras = $derived(tab === 'characters' ? [] : groups.get(tab).filter((e) => match(e.name)))
    const results = $derived(
        tab === 'characters'
            ? cards.flatMap((c) => [...(choice.attach.has(c.key) ? [] : [c.key]), ...rooms(c).map((r) => r.key)])
            : extras.map((e) => e.key)
    )
    const keys = $derived(choice.keys)
    function setKeys(next: Set<string>) {
        // A linked card means "add the chats to this existing character".
        // The source character itself must never become an extra selection.
        for (const key of choice.attach.keys()) next.delete(key)
        choice = { ...choice, keys: next }
    }
    function pickRoom(c: Card, r: Room) {
        const next = new Set(keys)
        if (next.has(r.key)) {
            next.delete(r.key)
            if (!c.rooms.some((a) => next.has(a.key))) next.delete(c.key)
        } else next.add(r.key)
        setKeys(next)
    }
    function archived(show: boolean) {
        showArchive = show
        if (!show)
            many(
                book.cards.filter((c) => c.archived).flatMap((c) => [c.key, ...c.rooms.map((r) => r.key)]),
                false
            )
    }
    function many(list: string[], active: boolean) {
        const next = new Set(keys)
        for (const key of list) active ? next.add(key) : next.delete(key)
        setKeys(next)
    }
    function single(key: string) {
        many([key], !keys.has(key))
    }
    function link(key: string, id: string) {
        const next = new Map(choice.attach)
        if (id) next.set(key, id)
        else next.delete(key)
        const selected = new Set(keys)
        if (id) selected.delete(key)
        choice = { ...choice, keys: selected, attach: next }
    }
    async function inspect(room: Room) {
        if (peek === room.key) {
            peek = ''
            return
        }
        peek = room.key
        preview = t('본문을 읽는 중…', 'Reading…')
        try {
            const chat = await room.load()
            if (peek === room.key)
                preview =
                    chat.message
                        .slice(-3)
                        .map((m: any) => safeText(m.data).trim().slice(0, 350))
                        .join('\n\n')
                        .trim() || t('표시할 문장이 없어요.', 'No text to preview.')
        } catch {
            if (peek === room.key) preview = t('이 대화의 본문을 열 수 없어요.', 'Cannot open this transcript.')
        }
    }
</script>

<div class="st-row">
    <button onclick={() => setKeys(groupKeys(book, showArchive))}>{t('전체 선택', 'Select all')}</button>
    <button onclick={() => setKeys(new Set())}>{t('전체 해제', 'Clear all')}</button>
    <small class="st-push">{t('선택', 'Selected')} {keys.size}</small>
</div>
<div class="categories">
    {#each categories as key}
        {@const items = key === 'characters' ? book.cards : groups.get(key)}
        {@const n =
            key === 'characters'
                ? book.cards.filter((c) => selectedCard(c, keys)).length
                : items.filter((e) => keys.has(e.key)).length}
        <button
            aria-pressed={tab === key}
            onclick={() => {
                selectedTab = key
                limit = 60
            }}>{titles[key]} <small>{n ? n + '/' : ''}{items.length}</small></button
        >
    {/each}
</div>
<div class="st-row">
    <label class="st-fill"
        ><SearchIcon size={16} /><input
            type="search"
            class="st-fill"
            placeholder={t('이름이나 대화 제목으로 검색', 'Name or chat title')}
            value={queries[tab] || ''}
            oninput={(e) => {
                roomLimits = {}
                queries[tab] = e.currentTarget.value
                limit = 60
            }}
        /></label
    >
    <button disabled={!results.length} onclick={() => many(results, !results.every((k) => keys.has(k)))}
        >{results.length && results.every((k) => keys.has(k))
            ? t('결과 해제', 'Clear results')
            : t('결과 선택', 'Select results')}</button
    >
</div>
{#if tab === 'characters' && book.cards.some((c) => c.archived)}
    <label
        ><input type="checkbox" checked={showArchive} onchange={(e) => archived(e.currentTarget.checked)} />{t(
            '휴지통 항목도 보기 · 선택하면 일반 캐릭터로 추가돼요.',
            'Show trashed characters. Selected copies will be active.'
        )}</label
    >
{/if}
{#if !results.length}
    <div class="st-card st-muted">{t('이 분류에 표시할 항목이 없어요.', 'No matching items here.')}</div>
{:else}
    <div class="scope-list">
        {#if tab === 'characters'}
            {#each cards.slice(0, limit) as card (card.key)}
                {@const open = expanded === card.key || (!!q && !match(card.name))}
                {@const picked = card.rooms.filter((r) => keys.has(r.key)).length}
                <div class="line">
                    <input
                        type="checkbox"
                        aria-label={card.name}
                        checked={card.rooms.length ? picked === card.rooms.length : keys.has(card.key)}
                        indeterminate={selectedCard(card, keys) && picked < card.rooms.length}
                        onchange={(e) => setKeys(toggleCard(card, keys, e.currentTarget.checked))}
                    />
                    <button
                        class="expand st-fill"
                        aria-expanded={open}
                        onclick={() => (expanded = open ? '' : card.key)}
                    >
                        <ChevronRightIcon size={15} style={open ? 'transform:rotate(90deg)' : ''} /><strong
                            >{card.name}</strong
                        >
                        <small class="st-push">{picked}/{card.rooms.length} {t('대화', 'chats')}</small>
                    </button>
                </div>
                {#if open}
                    {@const visibleRooms = rooms(card)}
                    {@const roomLimit = roomLimits[card.key] ?? 60}
                    <div class="rooms">
                        <div class="st-row">
                            <button
                                disabled={!!choice.attach.get(card.key)}
                                aria-pressed={keys.has(card.key) && !picked}
                                onclick={() => setKeys(new Set([...toggleCard(card, keys, false), card.key]))}
                                >{t('캐릭터만', 'Character only')}</button
                            >
                            {#if DBState.db.characters.length && card.rooms.length}
                                <label class="st-fill">
                                    <select
                                        class="st-fill"
                                        aria-label={t('대화 연결 대상', 'Destination character')}
                                        value={choice.attach.get(card.key) || ''}
                                        onchange={(e) => link(card.key, e.currentTarget.value)}
                                    >
                                        <option value=""
                                            >{t('원본 캐릭터와 함께 추가', 'Include source character')}</option
                                        >
                                        {#each DBState.db.characters as dest, i}
                                            {#if !dest.trashTime && String(dest.type) !== 'group'}<option
                                                    value={dest.chaId}
                                                    >{t('기존에 연결', 'Link to')} · {dest.name} (#{i + 1})</option
                                                >{/if}
                                        {/each}
                                    </select>
                                </label>
                            {/if}
                        </div>
                        <small
                            >{choice.attach.get(card.key)
                                ? t(
                                      '기존 설명과 설정을 유지하고 선택한 대화만 붙입니다.',
                                      'Keep the existing description and append chats.'
                                  )
                                : t(
                                      '대화를 선택하면 소속 캐릭터도 함께 가져와요.',
                                      'Selecting a chat includes its character.'
                                  )}</small
                        >
                        {#each visibleRooms.slice(0, roomLimit) as room (room.key)}
                            <div class="line room">
                                <label class="st-fill"
                                    ><input
                                        type="checkbox"
                                        checked={keys.has(room.key)}
                                        onchange={() => pickRoom(card, room)}
                                    />
                                    <span class="st-fill"
                                        >{room.name}
                                        {#if room.count != null}<small>
                                                · {room.count}{t('개 메시지', ' messages')}</small
                                            >{/if}</span
                                    >
                                </label>
                                {#if room.blocked}<small>{t('본문 없음', 'Missing')}</small>
                                {:else}<button
                                        class="st-icon"
                                        aria-label={room.name + ' ' + t('미리보기', 'Preview')}
                                        aria-expanded={peek === room.key}
                                        onclick={() => inspect(room)}><EyeIcon size={16} /></button
                                    >{/if}
                            </div>
                            {#if peek === room.key}<p class="st-quote">{preview}</p>{/if}
                        {/each}
                        {#if visibleRooms.length > roomLimit}
                            <button onclick={() => (roomLimits[card.key] = roomLimit + 60)}>
                                {t('대화 더 보기', 'More chats')} · {roomLimit}/{visibleRooms.length}
                            </button>
                        {/if}
                    </div>
                {/if}
            {/each}
        {:else}
            {#each extras.slice(0, limit) as item (item.key)}
                <label class="line"
                    ><input
                        type="checkbox"
                        checked={keys.has(item.key)}
                        onchange={() => single(item.key)}
                    />{item.name}</label
                >
            {/each}
        {/if}
    </div>
    {#if limit < (tab === 'characters' ? cards : extras).length}<button onclick={() => (limit += 60)}
            >{t('더 보기', 'Show more')}</button
        >{/if}
{/if}
<label
    ><input
        type="checkbox"
        checked={choice.copy}
        onchange={(e) => (choice = { ...choice, copy: e.currentTarget.checked })}
    />{t('전에 가져온 같은 항목도 새 사본으로 추가', 'Make new copies of previously imported items')}</label
>

<style>
    .categories {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
    }
    .categories button {
        font-size: 12px;
        padding: 6px 9px;
        min-height: 34px;
    }
    .categories small {
        font-variant-numeric: tabular-nums;
    }
    .scope-list {
        border: 1px solid var(--st-line);
        border-radius: 13px;
        overflow: auto;
        max-height: min(50vh, 510px);
        scrollbar-width: thin;
    }
    .line {
        min-height: 48px;
        display: flex;
        align-items: center;
        gap: 9px;
        padding-inline: 13px;
        border-top: 1px solid var(--st-line);
    }
    .line:first-child {
        border: 0;
    }
    .line small {
        font-weight: 450;
    }
    .line label {
        min-height: 42px;
        cursor: pointer;
    }
    button.expand {
        justify-content: flex-start;
        text-align: start;
        background: none;
        padding-inline: 0;
    }
    .expand small {
        flex: none;
    }
    .rooms {
        background: var(--st-raise);
        padding: 8px 14px 12px 28px;
    }
    .rooms > small {
        display: block;
        padding: 9px 0;
    }
    .room {
        padding: 0;
    }
    .st-quote {
        margin-block: 8px 15px;
    }
    .st-row,
    .st-fill {
        min-width: 0;
    }
    .rooms select {
        width: 100%;
    }
    @media (max-width: 500px) {
        .rooms {
            padding-left: 15px;
        }
        .rooms > .st-row {
            flex-direction: column;
            align-items: stretch;
        }
        .rooms > .st-row label {
            flex: auto;
        }
        .categories {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
        }
    }
</style>
