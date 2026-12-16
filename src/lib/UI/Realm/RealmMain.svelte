<script lang="ts">
    import { downloadRisuHub, getRisuHub, hubAdditionalHTML, type hubType } from "src/ts/characterCards";
    import { ArrowLeft, ArrowRight, BanIcon, DownloadIcon, LoaderCircleIcon, MenuIcon, SearchIcon, XIcon } from "@lucide/svelte";
    import { alertInput } from "src/ts/alert";
    import { language } from "src/lang";
    import RisuHubIcon from "./RealmHubIcon.svelte";
    import { DBState, RealmInitialOpenChar } from "src/ts/stores.svelte";
    import RealmPopUp from "./RealmPopUp.svelte";
    import RealmBlockedCreators from "./RealmBlockedCreators.svelte";

    const ko = $derived(DBState.db.language === 'ko')

    let openedData: null | hubType = $state(null)
    let charas: hubType[] = $state([])
    let loading = $state(true)
    let page = $state(0)
    let sort = $state('recommended')
    let search = $state('')
    let menuOpen = $state(false)
    let blockedCreatorsOpen = $state(false)
    let nsfw = $state(false)

    const sortOptions = $derived([
        { key: 'recommended', label: language.recommended || (ko ? '추천' : 'Recommended') },
        { key: '', label: language.recent || (ko ? '최신' : 'Recent') },
        { key: 'trending', label: language.trending || (ko ? '인기' : 'Trending') },
        { key: 'downloads', label: language.downloads || (ko ? '다운로드' : 'Downloads') },
        { key: 'random', label: language.random || (ko ? '무작위' : 'Random') },
    ])

    let reqSeq = 0
    async function getHub() {
        const seq = ++reqSeq
        loading = true
        try {
            const list = await getRisuHub({ search, page, nsfw, sort })
            if (seq === reqSeq) charas = list
        } finally {
            if (seq === reqSeq) loading = false
        }
    }

    function runSearch() {
        if (sort === 'random' || sort === 'recommended') {
            sort = ''
        }
        page = 0
        void getHub()
    }

    function selectSort(type: string) {
        sort = type
        page = 0
        void getHub()
    }

    async function importByUrlOrId() {
        menuOpen = false
        const input = (await alertInput(ko ? 'RisuRealm URL 또는 캐릭터 ID 입력' : 'Enter RisuRealm URL or Character ID'))?.trim()
        if (!input) return
        if (input.startsWith('http')) {
            try {
                const url = new URL(input)
                const id = url.searchParams.get('realm') ?? url.searchParams.get('code') ?? url.pathname.split('/').filter(Boolean).at(-1)
                if (id) {
                    void downloadRisuHub(id)
                    return
                }
            } catch { /* fall through */ }
        }
        const id = input.split('?').at(-1)
        if (id) void downloadRisuHub(id)
    }

    void getHub()

    $effect(() => {
        if ($RealmInitialOpenChar) {
            openedData = $RealmInitialOpenChar
            $RealmInitialOpenChar = null
        }
    })
</script>

<div class="realm-shell">
    <div class="realm-head">
        <div class="realm-search-row">
            <div class="realm-search-box">
                <SearchIcon size={16} class="realm-search-ico" />
                <input
                    bind:value={search}
                    type="search"
                    class="realm-search-input"
                    placeholder={ko ? '캐릭터 이름, 태그 검색…' : 'Search characters or tags…'}
                    onkeydown={(e) => { if (e.key === 'Enter') runSearch() }}
                />
                {#if search}
                    <button
                        type="button"
                        class="realm-clear-btn"
                        aria-label={ko ? '검색어 지우기' : 'Clear search'}
                        onclick={() => { search = ''; page = 0; void getHub() }}
                    >
                        <XIcon size={14} />
                    </button>
                {/if}
            </div>
            <button type="button" class="realm-action-btn realm-search-submit" onclick={runSearch}>
                {ko ? '검색' : 'Search'}
            </button>
            <button
                type="button"
                class="realm-action-btn realm-icon-btn"
                aria-label={ko ? '렐름 메뉴' : 'Realm menu'}
                title={ko ? '렐름 메뉴' : 'Realm menu'}
                onclick={() => { menuOpen = true }}
            >
                <MenuIcon size={18} />
            </button>
        </div>

        <div class="realm-filters" role="toolbar" aria-label={ko ? '정렬 및 필터' : 'Sort and filter'}>
            <div class="realm-sort-group">
                {#each sortOptions as opt (opt.key)}
                    <button
                        type="button"
                        class="realm-pill"
                        class:is-active={sort === opt.key}
                        aria-pressed={sort === opt.key}
                        onclick={() => selectSort(opt.key)}
                    >
                        {opt.label}
                    </button>
                {/each}
            </div>
            <button
                type="button"
                class="realm-pill realm-nsfw-pill"
                class:is-nsfw={nsfw}
                aria-pressed={nsfw}
                onclick={() => { nsfw = !nsfw; page = 0; void getHub() }}
            >
                {nsfw ? 'NSFW ON' : 'NSFW'}
            </button>
        </div>
    </div>

    {#if hubAdditionalHTML}
        <div class="realm-extra">{@html hubAdditionalHTML}</div>
    {/if}

    {#if loading && charas.length === 0}
        <div class="realm-state">
            <LoaderCircleIcon size={24} class="realm-spin" />
            <span>{ko ? 'RisuRealm 불러오는 중…' : 'Loading RisuRealm…'}</span>
        </div>
    {:else if charas.length === 0}
        <div class="realm-state">
            <span>{ko ? '표시할 캐릭터가 없습니다.' : 'No characters found.'}</span>
        </div>
    {:else}
        <div class="realm-grid" class:is-loading={loading}>
            {#each charas as chara (chara.id)}
                <RisuHubIcon onClick={() => { openedData = chara }} {chara} />
            {/each}
        </div>
    {/if}

    {#if sort !== 'random' && sort !== 'recommended' && (charas.length > 0 || page > 0)}
        <div class="realm-pager">
            <button
                type="button"
                class="realm-page-btn"
                disabled={page === 0 || loading}
                aria-label={ko ? '이전 페이지' : 'Previous page'}
                onclick={() => { if (page > 0) { page -= 1; void getHub() } }}
            >
                <ArrowLeft size={16} />
                <span>{ko ? '이전' : 'Prev'}</span>
            </button>
            <span class="realm-page-num">{page + 1}</span>
            <button
                type="button"
                class="realm-page-btn"
                disabled={loading || charas.length === 0}
                aria-label={ko ? '다음 페이지' : 'Next page'}
                onclick={() => { page += 1; void getHub() }}
            >
                <span>{ko ? '다음' : 'Next'}</span>
                <ArrowRight size={16} />
            </button>
        </div>
    {/if}
</div>

{#if openedData}
    <RealmPopUp bind:openedData={openedData} onBlock={(creatorId) => {
        charas = charas.filter((card) => card.creator !== creatorId)
    }} />
{/if}

{#if blockedCreatorsOpen}
    <RealmBlockedCreators onClose={() => { blockedCreatorsOpen = false }} onUnblock={getHub} />
{/if}

{#if menuOpen}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="realm-modal-backdrop" role="button" tabindex="0" onclick={() => { menuOpen = false }}>
        <div class="realm-modal" role="dialog" aria-modal="true" tabindex="-1" aria-label={ko ? '렐름 메뉴' : 'Realm menu'} onclick={(e) => e.stopPropagation()}>
            <div class="realm-modal-head">
                <h2>{ko ? 'RisuRealm 메뉴' : 'RisuRealm Menu'}</h2>
                <button type="button" class="realm-modal-close" aria-label={ko ? '닫기' : 'Close'} onclick={() => { menuOpen = false }}>
                    <XIcon size={18} />
                </button>
            </div>
            <div class="realm-modal-list">
                <button
                    type="button"
                    class="realm-modal-item"
                    onclick={() => { menuOpen = false; blockedCreatorsOpen = true }}
                >
                    <BanIcon size={16} />
                    <span>{language.manageBlockedRealmCreators || (ko ? '차단한 제작자 관리' : 'Manage blocked creators')}</span>
                </button>
                <button
                    type="button"
                    class="realm-modal-item"
                    onclick={() => { void importByUrlOrId() }}
                >
                    <DownloadIcon size={16} />
                    <span>{ko ? 'URL 또는 ID로 캐릭터 가져오기' : 'Import character by URL or ID'}</span>
                </button>
            </div>
        </div>
    </div>
{/if}

<style>
    .realm-shell {
        width: 100%;
        max-width: 1120px;
        margin: 0 auto;
        padding: 12px 14px 28px;
        display: flex;
        flex-direction: column;
        gap: 14px;
        box-sizing: border-box;
    }
    .realm-head {
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    .realm-search-row {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
    }
    .realm-search-box {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 8px;
        height: 40px;
        padding: 0 12px;
        border-radius: 10px;
        border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc));
        background: var(--nu-bg-2, var(--risu-theme-darkbg));
        transition: border-color 120ms ease;
    }
    .realm-search-box:focus-within {
        border-color: var(--nu-accent, var(--risu-theme-primary));
    }
    .realm-search-box :global(.realm-search-ico) {
        flex-shrink: 0;
        color: var(--nu-text-3, var(--risu-theme-textcolor2));
    }
    .realm-search-input {
        flex: 1;
        min-width: 0;
        border: 0;
        outline: none;
        background: transparent;
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        font-size: 14px;
        line-height: 1.4;
    }
    .realm-search-input::placeholder {
        color: var(--nu-text-3, var(--risu-theme-textcolor2));
    }
    .realm-clear-btn {
        flex-shrink: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        border-radius: 999px;
        border: 0;
        background: transparent;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
        cursor: pointer;
    }
    .realm-clear-btn:hover {
        background: var(--nu-bg-3, var(--risu-theme-selected));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
    }
    .realm-action-btn {
        flex-shrink: 0;
        height: 40px;
        padding: 0 14px;
        border-radius: 10px;
        border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc));
        background: var(--nu-bg-2, var(--risu-theme-darkbg));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        font-size: 13px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background 120ms ease, border-color 120ms ease;
    }
    .realm-action-btn:hover {
        background: var(--nu-bg-3, var(--risu-theme-selected));
        border-color: var(--nu-accent, var(--risu-theme-primary));
    }
    .realm-icon-btn {
        width: 40px;
        padding: 0;
    }
    .realm-filters {
        flex-shrink: 0;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .realm-sort-group {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
    }
    .realm-pill {
        height: 32px;
        padding: 0 12px;
        border-radius: 999px;
        border: 1px solid var(--nu-line, var(--risu-theme-darkborderc));
        background: var(--nu-bg-0, var(--risu-theme-darkbg));
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
        font-size: 12.5px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
    }
    .realm-pill:hover {
        background: var(--nu-bg-2, var(--risu-theme-selected));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
    }
    .realm-pill.is-active {
        background: var(--nu-accent-soft, color-mix(in srgb, var(--risu-theme-primary) 20%, transparent));
        border-color: var(--nu-accent, var(--risu-theme-primary));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
    }
    .realm-nsfw-pill.is-nsfw {
        background: color-mix(in srgb, #e11d48 22%, transparent);
        border-color: #fb7185;
        color: #ffe4e6;
    }
    .realm-extra {
        flex-shrink: 0;
    }
    .realm-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
        gap: 12px;
        transition: opacity 120ms ease;
    }
    .realm-grid.is-loading {
        opacity: 0.6;
        pointer-events: none;
    }
    .realm-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
        padding: 56px 16px;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
        font-size: 14px;
    }
    .realm-state :global(.realm-spin) {
        animation: realmSpin 0.9s linear infinite;
    }
    @keyframes realmSpin {
        to { transform: rotate(360deg); }
    }
    .realm-pager {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        padding-top: 6px;
    }
    .realm-page-btn {
        height: 36px;
        padding: 0 14px;
        border-radius: 10px;
        border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc));
        background: var(--nu-bg-0, var(--risu-theme-darkbg));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        font-size: 13px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
    }
    .realm-page-btn:hover:not(:disabled) {
        background: var(--nu-bg-2, var(--risu-theme-selected));
        border-color: var(--nu-accent, var(--risu-theme-primary));
    }
    .realm-page-btn:disabled {
        opacity: 0.4;
        cursor: default;
    }
    .realm-page-num {
        min-width: 36px;
        text-align: center;
        font-size: 13px;
        font-weight: 700;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
        font-variant-numeric: tabular-nums;
    }
    .realm-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 60;
        background: rgba(0, 0, 0, 0.58);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
    }
    .realm-modal {
        width: 100%;
        max-width: 360px;
        border-radius: 14px;
        border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc));
        background: var(--nu-bg-0, var(--risu-theme-darkbg));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        box-shadow: 0 18px 42px rgba(0, 0, 0, 0.45);
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 12px;
    }
    .realm-modal-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 10px;
        border-bottom: 1px solid var(--nu-line, var(--risu-theme-darkborderc));
    }
    .realm-modal-head h2 {
        margin: 0;
        font-size: 16px;
        font-weight: 700;
    }
    .realm-modal-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 30px;
        height: 30px;
        border-radius: 8px;
        border: 0;
        background: transparent;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
        cursor: pointer;
    }
    .realm-modal-close:hover {
        background: var(--nu-bg-2, var(--risu-theme-selected));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
    }
    .realm-modal-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .realm-modal-item {
        width: 100%;
        padding: 11px 12px;
        border-radius: 10px;
        border: 1px solid var(--nu-line, var(--risu-theme-darkborderc));
        background: var(--nu-bg-2, var(--risu-theme-bgcolor));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        font-size: 13.5px;
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 10px;
        text-align: left;
        cursor: pointer;
        transition: background 120ms ease, border-color 120ms ease;
    }
    .realm-modal-item:hover {
        background: var(--nu-bg-3, var(--risu-theme-selected));
        border-color: var(--nu-accent, var(--risu-theme-primary));
    }
</style>
