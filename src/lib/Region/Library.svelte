<script lang="ts">
    import { Bookmark, Edit3, X, History, Search, ArrowUpRight, Trash2, MessageCircle, Download, Link2, ChevronRight, BookMarked, BookOpen, EyeOff, Settings, Heart, LayoutGrid, List } from './icons'
    import { sameQuery, mergeCollection, exportCollection, folderCounts, type Library, type Reference, type Bookmark as Mark, type Card } from './library'
    import BookmarkImage from './BookmarkImage.svelte'
    import { cardUrl, type Query } from './search'
    import type { RegionHost } from './host'
    import { postBase, postKey, defaultPost } from './handoff'
    import { realmImage, webHub } from '../../ts/realmClient'
    import { defaultSidecar, sidecarBase, sidecarKey, syncCodeKey, publishCollection, pushCloudSync, pullCloudSync } from './sidecar'
    import { untrack } from 'svelte'

    let { ko, host, page, filter = '', order = 'recent', library = $bindable(), post = $bindable(), sidecarUrl = $bindable(''), cardCache = {}, visit, go, label, add, copy, bookmark, inspect, notify }: {
        filter?: string, order?: 'recent' | 'oldest' | 'name',
        post: string, sidecarUrl?: string, cardCache?: Record<string, Card>,
        ko: boolean, host?: RegionHost, page: string, library: Library, visit: (ref: Reference) => void,
        go: (q: Query) => void, label: (q: Query) => string, add: (ref?: Mark) => void, copy: (text: string) => void,
        bookmark: (ref: Reference) => void, inspect: (ref: Reference) => void, notify?: (s: string) => void
    } = $props()

    let folder = $state('')
    let bookmarkView = $state<'cards' | 'list'>('cards')
    const gridSize = untrack(() => {
        try {
            const size = Number(localStorage.getItem('risuregion.gridSize.v1'))
            if (size >= 130 && size <= 340) return size
        } catch {}
        return 200
    })
    let confirm = $state(false)
    let comparing = $state(false)
    let selection = $state<string[]>([])
    let preview = $state<string[]>([])
    const chosen = $derived(library.bookmarks.filter(b => selection.includes(b.id)))
    const comparingItems = $derived(library.bookmarks.filter(b => preview.includes(b.id)))
    let status = $state('')
    let address = $state(untrack(() => post))
    let sidecarInput = $state(untrack(() => sidecarUrl))
    let syncCode = $state((() => { try { return localStorage.getItem(syncCodeKey) ?? '' } catch { return '' } })())
    let syncStatus = $state('')
    let shareBusy = $state(false)
    function updateAddress() {
        const next = postBase(address)
        if (!next) {
            status = ko ? '유효한 https:// 또는 localhost 주소를 입력해 주세요.' : 'Enter a valid https:// or localhost URL.'
            return
        }
        post = next
        address = next
        try {
            localStorage.setItem(postKey, post)
            status = ko ? 'RisuPost 주소를 저장했어요.' : 'RisuPost URL saved.'
        } catch { status = ko ? '이 탭에서만 적용돼요.' : 'Only changed for this tab.' }
    }
    function resetAddress() {
        address = defaultPost
        updateAddress()
    }
    function updateSidecar() {
        const raw = sidecarInput.trim()
        const next = raw ? sidecarBase(raw) : ''
        if (raw && !next) {
            syncStatus = ko ? '유효한 https:// 또는 localhost 사이드카 주소를 입력해 주세요.' : 'Enter a valid https:// or localhost sidecar URL.'
            return
        }
        sidecarUrl = next
        sidecarInput = next
        try {
            localStorage.setItem(sidecarKey, next)
            syncStatus = next ? (ko ? '사이드카 서버를 연결했어요.' : 'Sidecar server connected.') : (ko ? '사이드카 서버 연결을 해제했어요.' : 'Sidecar server disconnected.')
        } catch { syncStatus = ko ? '이 탭에서만 적용돼요.' : 'Only changed for this tab.' }
    }
    function generateSyncCode() {
        const bytes = new Uint8Array(12)
        crypto.getRandomValues(bytes)
        syncCode = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
        try { localStorage.setItem(syncCodeKey, syncCode) } catch {}
    }
    async function cloudPush() {
        if (!sidecarBase(sidecarUrl) || syncCode.trim().length < 8) return
        try {
            localStorage.setItem(syncCodeKey, syncCode.trim())
            await pushCloudSync(sidecarUrl, syncCode.trim(), exportCollection(library))
            syncStatus = ko ? '클라우드에 북마크를 백업했어요.' : 'Backed up bookmarks to cloud.'
        } catch {
            syncStatus = ko ? '클라우드 업로드에 실패했어요.' : 'Cloud push failed.'
        }
    }
    async function cloudPull() {
        if (!sidecarBase(sidecarUrl) || syncCode.trim().length < 8) return
        try {
            localStorage.setItem(syncCodeKey, syncCode.trim())
            const raw = await pullCloudSync(sidecarUrl, syncCode.trim())
            if (!raw) {
                syncStatus = ko ? '해당 동기화 코드로 저장된 데이터가 없어요.' : 'No backup found for this sync key.'
                return
            }
            const before = library.bookmarks.length + library.saved.length
            library = mergeCollection(library, raw, !!host)
            const added = library.bookmarks.length + library.saved.length - before
            syncStatus = ko ? `클라우드에서 ${added}개를 불러와 합쳤어요.` : `Merged ${added} items from cloud.`
        } catch {
            syncStatus = ko ? '클라우드 불러오기에 실패했어요.' : 'Cloud pull failed.'
        }
    }
    async function shareBookmarksAsCollection() {
        const items = (folder ? library.bookmarks.filter(b => b.folder === folder) : library.bookmarks).slice(0, 40)
        if (!items.length || !sidecarBase(sidecarUrl) || shareBusy) return
        shareBusy = true
        try {
            const col = await publishCollection(sidecarUrl, {
                title: folder || (ko ? '내 추천 봇 컬렉션' : 'My curated collection'),
                description: '',
                tags: [],
                items: items.map(b => ({ id: b.id, name: b.name })),
            })
            const shareHref = host
                ? `https://skylight0331.github.io/RisuPost/risuregion/?collection=${col.slug}`
                : location.protocol === 'file:'
                    ? `${location.href.split('#')[0]}#collection=${col.slug}`
                    : `${location.origin}${location.pathname}?collection=${col.slug}`
            copy(shareHref)
            notify?.(ko ? '공유 컬렉션 링크를 복사했어요!' : 'Shared collection link copied!')
        } catch {
            notify?.(ko ? '컬렉션 공유에 실패했어요.' : 'Could not publish collection.')
        } finally {
            shareBusy = false
        }
    }
    let fileInput = $state<HTMLInputElement>()
    let quickImportInput = $state<HTMLInputElement>()
    function downloadCollection(folderFilter?: string) {
        const json = exportCollection(library, folderFilter)
        const file = new Blob([json], {type: 'application/json'})
        const link = document.createElement('a')
        link.href = URL.createObjectURL(file)
        const safeName = folderFilter ? folderFilter.replace(/[^\w가-힣-]+/g, '_').slice(0, 40) : ''
        link.download = safeName ? `RisuRegion-${safeName}.json` : 'RisuRegion.json'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 1000)
        notify?.(ko
            ? (folderFilter ? `"${folderFilter}" 컬렉션 JSON을 저장했어요.` : '전체 북마크 JSON을 저장했어요.')
            : (folderFilter ? `Saved "${folderFilter}" collection JSON.` : 'Saved bookmarks JSON.'))
    }
    async function importCollectionFromInput(el?: HTMLInputElement) {
        const file = el?.files?.[0]
        if (!file) return
        el.value = ''
        try {
            if (file.size > 5 * 1024 * 1024) throw Error('Too large')
            const raw = await file.text()
            const before = library.bookmarks.length + library.saved.length
            const merged = mergeCollection(library, raw, !!host)
            const count = merged.bookmarks.length + merged.saved.length - before
            library = merged
            status = ko ? `${count}개를 추가했어요.` : `Added ${count} items.`
            notify?.(status)
        } catch {
            status = ko ? '5MB 이하의 RisuRegion JSON 파일을 선택해 주세요.' : 'Choose a RisuRegion JSON file up to 5 MB.'
            notify?.(status)
        }
    }
    async function importCollection() {
        await importCollectionFromInput(fileInput)
    }
    const folderList = $derived(folderCounts(library))
    const folders = $derived(folderList.map(x => x.folder))
    $effect(() => { if (folder && !folders.includes(folder)) folder = '' })
    const marked = $derived(new Map(library.bookmarks.map(b => [b.id, b])))
    const history = $derived(page === 'recent')
    const needle = $derived(filter.trim().toLowerCase())
    function sorted<T>(items: T[], title: (item: T) => string) {
        if (order === 'oldest') return items.reverse()
        if (order === 'name') return items.sort((a,b) => title(a).localeCompare(title(b), ko ? 'ko' : 'en'))
        return items
    }
    const queries = $derived(sorted((history ? library.searches : library.saved)
        .filter(entry => (entry.q + ' ' + label(entry)).toLowerCase().includes(needle)), entry => entry.q || label(entry)))
    const list = $derived(sorted((history ? library.recent : library.bookmarks).filter((r: Mark) => {
        const m = history ? marked.get(r.id) : r
        return (history || !folder || folder === r.folder)
            && [r.name, r.id, m?.name, m?.note, m?.folder].filter(Boolean).join(' ').toLowerCase().includes(needle)
    }), r => marked.get(r.id)?.name || r.name))
</script>

{#if page === 'settings'}
    <h2><Settings size={20}/>{ko ? '설정' : 'Settings'}</h2>
    <div class="rr-sheet">
        <label class="rr-row"><input type="checkbox" bind:checked={library.remember}/> {ko ? '이 기기에 검색과 열람 기록 남기기' : 'Keep activity on this device'}</label>
        <small>{ko ? '검색 20개와 RisuRegion에서 직접 연 캐릭터 100개까지 저장해요. 캐릭터 파일은 저장하지 않아요.' : 'Up to 20 searches and 100 links opened in RisuRegion. No card files are stored.'}</small>
        {#if !confirm}
            <button class="rr-button" disabled={!library.recent.length && !library.searches.length} onclick={() => confirm = true}><Trash2 size={15}/>{ko ? '기록 지우기' : 'Clear history'}</button>
        {:else}
            <div class="rr-row">{ko ? '검색과 열람 기록을 모두 지울까요?' : 'Clear all activity?' }
                <button class="rr-primary" onclick={() => { library.recent = []; library.searches = []; confirm = false }}>{ko ? '지우기' : 'Clear'}</button>
                <button class="rr-button" onclick={() => confirm = false}>{ko ? '취소' : 'Cancel'}</button>
            </div>
        {/if}
        {#if !host}
            <h3>{ko ? 'RisuPost 연결' : 'Connect to RisuPost'}</h3>
            <small>{ko ? '목록이나 상세 화면에서 RisuPost를 누르면 아래 웹앱에서 같은 검색이나 카드를 열어요.' : 'The RisuPost button opens this search or card in the linked web app.'}</small>
            <label>{ko ? '웹앱 주소' : 'Web app URL'}<input type="text" bind:value={address} /></label>
            <div class="rr-row">
                <button class="rr-button" disabled={!postBase(address) || post === address} onclick={updateAddress}>{ko ? '주소 저장' : 'Save URL'}</button>
                <button class="rr-button" disabled={post === defaultPost} onclick={resetAddress}>{ko ? '기본값 복원' : 'Reset default'}</button>
            </div>
        {/if}
        <h3>{ko ? '커뮤니티 사이드카 서버 (선택)' : 'Community Sidecar Server (Optional)'}</h3>
        <small>{ko ? '연결하면 카드 ID와 기기별 투표 식별자를 서버로 보내 추천과 태그를 조회합니다. 연결을 해제하면 이후 투표는 이 기기에만 저장됩니다.' : 'Card IDs and a device voting identifier are sent to the server to retrieve votes and tags. Disconnect to save new votes locally.'}</small>
        <label>{ko ? '사이드카 서버 주소' : 'Sidecar server URL'}<input type="text" bind:value={sidecarInput} placeholder="https://risuregion-api.example.workers.dev" /></label>
        <div class="rr-row">
            <button class="rr-button" onclick={updateSidecar}>{ko ? '연결 저장' : 'Save server'}</button>
            {#if sidecarUrl !== defaultSidecar}<button class="rr-button" onclick={() => { sidecarInput = defaultSidecar; updateSidecar() }}>{ko ? '기본 서버 사용' : 'Use default server'}</button>{/if}
            {#if sidecarUrl}<button class="rr-button" onclick={() => { sidecarInput = ''; updateSidecar() }}>{ko ? '연결 해제' : 'Disconnect'}</button>{/if}
        </div>
        {#if sidecarBase(sidecarUrl)}
            <label>{ko ? '클라우드 동기화 비밀 키 (8자 이상)' : 'Cloud sync secret key (8+ chars)'}
                <input type="text" maxlength="64" bind:value={syncCode} placeholder={ko ? '직접 입력하거나 생성 버튼 클릭' : 'Enter or generate a secret key'} />
            </label>
            <div class="rr-row">
                <button class="rr-button" onclick={generateSyncCode}>{ko ? '키 생성' : 'Generate key'}</button>
                <button class="rr-button" disabled={syncCode.trim().length < 8} onclick={cloudPush}>{ko ? '클라우드 백업' : 'Push'}</button>
                <button class="rr-button" disabled={syncCode.trim().length < 8} onclick={cloudPull}>{ko ? '클라우드 복원' : 'Pull'}</button>
            </div>
        {/if}
        {#if syncStatus}<small role="status">{syncStatus}</small>{/if}
        <h3>{ko ? 'RisuPost와 북마크 옮기기' : 'Transfer bookmarks'}</h3>
        <small>{ko ? '북마크, 폴더, 메모와 저장한 검색만 옮겨요. 가져올 때 기존 항목은 유지해요.' : 'Includes bookmarks, folders, notes and saved searches. Existing entries are kept.'}</small>
        <div class="rr-row">
            <button class="rr-button" onclick={() => downloadCollection()}><Download size={15}/>{ko ? '내보내기' : 'Export'}</button>
            <input type="file" accept=".json,application/json" bind:this={fileInput} hidden onchange={importCollection} />
            <button class="rr-button" onclick={() => fileInput.click()}>{ko ? '가져오기' : 'Import'}</button>
            {#if status}<small role="status">{status}</small>{/if}
        </div>
        <h3>{ko ? '목록에서 숨기기' : 'Hide from results'}</h3>
            <label>{ko ? '제목·설명·제작자·태그에 포함된 단어 (쉼표로 구분)' : 'Muted words in name, description, creator or tags (comma-separated)'}
                <input type="text" maxlength="500" bind:value={library.muted} placeholder="horror, drama" />
            </label>
            {#if host}<button class="rr-button" onclick={host.manageBlocks}><EyeOff size={15}/>{ko ? '차단한 제작자 관리' : 'Blocked creators'} ({host.blocked.size})</button>{/if}
            {#each library.hidden as item}
                <div class="rr-row">{item.name}<button class="rr-button" onclick={() => library.hidden = library.hidden.filter(r => r.id !== item.id)}>{ko ? '숨김 해제' : 'Unhide'}</button></div>
            {/each}
    </div>
{:else}
    {#if history || page === 'saved'}
        <div class="rr-row rr-tools rr-library-head">
            <h2>{#if history}<History size={20}/>{ko ? '최근 검색' : 'Recent searches'}{:else}<BookMarked size={20}/>{ko ? '저장한 검색' : 'Saved searches'}{/if}</h2>
            <small>{queries.length}</small>
        </div>
        <div class="rr-list">
            {#each queries as entry}
                <div class="rr-entry">
                    <button class="rr-item" onclick={() => go(entry)}>
                        <Search size={17}/><span>{entry.q || label(entry)}{#if entry.q}<small>{label(entry)}</small>{/if}</span><ChevronRight size={16}/>
                    </button>
                    <button class="rr-icon" title={ko ? '삭제' : 'Remove'} onclick={() => {
                        const key = history ? 'searches' : 'saved'
                        library[key] = library[key].filter(r => !sameQuery(r, entry))
                    }}><X size={16}/></button>
                </div>
            {:else}
                <div class="rr-empty">{needle ? (ko ? '일치하는 검색어가 없어요.' : 'No matching searches.') : history ? (ko ? '아직 검색 기록이 없어요.' : 'No recent searches.') : (ko ? '검색한 뒤 ‘검색 저장’을 눌러 자주 쓰는 조건을 모아보세요.' : 'Use Save search to keep your favorite queries here.')}</div>
            {/each}
        </div>
    {/if}
    {#if page !== 'saved'}
        <div class="rr-row rr-tools rr-library-head">
            <h2><Bookmark size={20}/>{history ? (ko ? '최근 본 캐릭터' : 'Recently viewed') : (ko ? '북마크' : 'Bookmarks')}</h2>
            <small>{list.length}</small>
            {#if !history}
                <button class="rr-button" onclick={() => add()}><Link2 size={15}/>{ko ? '링크 추가' : 'Add link'}</button>
            {/if}
            {#if !history && library.bookmarks.length}
                <button class="rr-button" aria-pressed={comparing} onclick={() => { comparing = !comparing; preview = []; selection = [] }}>
                    {comparing ? (ko ? '비교 닫기' : 'Close') : (ko ? '카드 비교' : 'Compare')}
                </button>
                <button class="rr-button" onclick={() => downloadCollection(folder || undefined)} title={ko ? '선택한 폴더(또는 전체)를 JSON으로 저장' : 'Export selected folder or all bookmarks as JSON'}>
                    <Download size={14}/>{ko ? (folder ? `"${folder}" 내보내기` : 'JSON 내보내기') : (folder ? `Export "${folder}"` : 'Export JSON')}
                </button>
                {#if sidecarBase(sidecarUrl)}
                    <button class="rr-button" disabled={shareBusy} onclick={shareBookmarksAsCollection}>
                        {ko ? (folder ? `"${folder}" 링크 공유` : '컬렉션 공유') : 'Share link'}
                    </button>
                {/if}
            {/if}
            {#if !history}
                <input type="file" accept=".json,application/json" bind:this={quickImportInput} hidden onchange={() => importCollectionFromInput(quickImportInput)} />
                <button class="rr-button" onclick={() => quickImportInput?.click()}>{ko ? '컬렉션 가져오기' : 'Import JSON'}</button>
            {/if}
            <div class="rr-spacer"></div>
            {#if !history && folders.length && !(host?.devDebug && folderList.length > 0)}
                <select aria-label={ko ? '폴더' : 'Folder'} bind:value={folder}>
                    <option value="">{ko ? '모든 폴더' : 'All folders'} ({library.bookmarks.length})</option>
                    {#each folderList as f}<option value={f.folder}>{f.folder} ({f.count})</option>{/each}
                </select>
            {/if}
            {#if !history}
                <button class="rr-icon" title={bookmarkView === 'cards' ? (ko ? '목록 보기' : 'List view') : (ko ? '카드 보기' : 'Card view')}
                    aria-label={bookmarkView === 'cards' ? (ko ? '목록 보기' : 'List view') : (ko ? '카드 보기' : 'Card view')}
                    onclick={() => bookmarkView = bookmarkView === 'cards' ? 'list' : 'cards'}>
                    {#if bookmarkView === 'cards'}<List size={17}/>{:else}<LayoutGrid size={17}/>{/if}
                </button>
            {/if}
        </div>
        {#if !history && folderList.length > 0}
            <div class="rr-inline" style="margin-bottom:8px" role="tablist" aria-label={ko ? '큐레이션 컬렉션 폴더' : 'Curated collection folders'}>
                <button type="button" role="tab" aria-selected={!folder} class:rr-primary={!folder} onclick={() => folder = ''}>
                    {ko ? '전체' : 'All'} · {library.bookmarks.length}
                </button>
                {#each folderList as f (f.folder)}
                    <button type="button" role="tab" aria-selected={folder === f.folder} class:rr-primary={folder === f.folder} onclick={() => folder = f.folder}>
                        {f.folder} · {f.count}
                    </button>
                {/each}
            </div>
        {/if}
        {#if comparing && !history}
            <div class="rr-row">
                <small>{ko ? '최대 3개까지 선택하세요. 공개 JSON을 내려받아 이 화면에서만 비교해요.' : 'Select up to 3 cards. Public JSON is downloaded for this view only.'}</small>
                <button class="rr-primary" disabled={!chosen.length || chosen.every(b => preview.includes(b.id)) && chosen.length === preview.length}
                    onclick={() => preview = chosen.map(b => b.id)}>{ko ? '정보 불러오기' : 'Load details'} ({chosen.length}/3)</button>
            </div>
            <div class="rr-compare">
                {#if comparingItems.length}
                    {#await import('./CardOverview.svelte') then mod}
                        {@const Overview = mod.default}
                        {#each comparingItems as item (item.id)}
                            <Overview {item} {ko} {host} {sidecarUrl}
                                preview={cardCache[item.id] ?? null}
                                bookmarked={marked.has(item.id)}
                                coverId={item.coverId}
                                localCover={item.localCover}
                                onBookmark={() => bookmark(item)}
                                onOpenCard={ref => visit(ref)}
                                tag={word => go({ sort:'trending', q: 'tag:' + word })}/>
                        {/each}
                    {:catch}
                        <p class="rr-error">{ko ? '비교 화면을 열 수 없어요. 새로고침해 주세요.' : 'Reload to open the comparison view.'}</p>
                    {/await}
                {/if}
            </div>
        {/if}
        {#if !history && bookmarkView === 'cards'}
            {#if list.length}
                <div class="rr-cards" data-layout="grid" style:--card-w="{gridSize}px">
                    {#each list as item, position (item.id)}
                        {@const mark = marked.get(item.id)}
                        {@const cached = cardCache[item.id]}
                        {@const src = cached?.img || mark?.coverId}
                        {@const img = src ? (host ? host.image({img:src}) : realmImage(webHub, src)) : undefined}
                        {@const index = host?.installed.get(item.id)}
                        <article class="rr-card" style:--i={position}>
                            <div class="rr-cover-wrap" style="position:relative">
                                <button class="rr-cover" onclick={() => visit(item)} aria-label={mark?.name || item.name}>
                                    <span class="rr-fallback" aria-hidden="true">{Array.from(mark?.name || item.name)[0]}</span>
                                    <BookmarkImage localKey={host?.hideImages ? undefined : mark?.localCover} fallback={img}/>
                                </button>
                                <button class="rr-heart" aria-pressed={!!mark} title={ko ? '좋아요(북마크)' : 'Favorite'} aria-label={ko ? '좋아요' : 'Favorite'} onclick={() => bookmark(item)}>
                                    <Heart size={15}/>
                                </button>
                            </div>
                            {#if comparing}
                                <div class="rr-card-actions">
                                    <input type="checkbox" aria-label={item.name} value={item.id} bind:group={selection} disabled={!selection.includes(item.id) && chosen.length >= 3}/>
                                </div>
                            {/if}
                            <div class="rr-body">
                                <button class="rr-card-title" title={mark?.name || item.name} onclick={() => visit(item)}>{mark?.name || item.name}</button>
                                {#if cached?.authorname || cached?.creatorName}
                                    <small class="rr-author">@{cached.authorname || cached.creatorName}</small>
                                {/if}
                                {#if mark?.folder || mark?.note}
                                    <p>{[mark?.folder ? `[${mark.folder}]` : '', mark?.note].filter(Boolean).join(' ')}</p>
                                {:else if cached?.desc}
                                    <p>{host ? host.description(cached) : cached.desc}</p>
                                {/if}
                                <div class="rr-meta">
                                    {#if index !== undefined}
                                        <button onclick={() => host.openChat(index)}><MessageCircle size={13}/>{ko ? '채팅' : 'Chat'}</button>
                                    {/if}
                                    <button class="rr-icon" title={ko ? '카드 요약' : 'Card summary'} onclick={() => inspect(item)}><BookOpen size={14}/></button>
                                    {#if mark}
                                        <button class="rr-icon" title={ko ? '북마크 편집' : 'Edit bookmark'} onclick={() => add(mark)}><Edit3 size={14}/></button>
                                    {/if}
                                    <button class="rr-icon" title={ko ? '링크 복사' : 'Copy link'} onclick={() => copy(cardUrl(item.id))}><Link2 size={14}/></button>
                                </div>
                            </div>
                        </article>
                    {/each}
                </div>
            {:else}
                <div class="rr-empty">
                    {filter || folder ? (ko ? '표시할 캐릭터가 없어요.' : 'No matching characters.') : (ko ? '다시 보고 싶은 캐릭터의 하트를 눌러 보관하세요.' : 'Tap the heart on characters to save them here.')}
                </div>
            {/if}
        {:else}
        <div class="rr-list">
            {#each list as item (item.id)}
                {@const mark = marked.get(item.id)}
                {@const index = host?.installed.get(item.id)}
                <div class="rr-entry">
                    {#if comparing && !history}
                        <input type="checkbox" aria-label={item.name} value={item.id} bind:group={selection} disabled={!selection.includes(item.id) && chosen.length >= 3}/>
                    {/if}
                    <button class="rr-item" onclick={() => visit(item)}>
                        <span class="rr-initial">{(mark?.name || item.name).slice(0, 1)}</span>
                        <span>{mark?.name || item.name}<small>{[mark?.folder, mark?.note].filter(Boolean).join(' · ') || item.id}</small></span><ArrowUpRight size={15}/>
                    </button>
                    <div class="rr-row">
                        {#if index !== undefined}
                            <button class="rr-button" onclick={() => host.openChat(index)}><MessageCircle size={15}/>{ko ? '채팅' : 'Chat'}</button>
                        {/if}
                        <button class="rr-icon" title={ko ? '카드 요약' : 'Card summary'} onclick={() => inspect(item)}><BookOpen size={16}/></button>
                        {#if !host}
                            <a class="rr-icon" title={ko ? '원본 열기' : 'Open original'} href={cardUrl(item.id)} target="_blank" rel="noreferrer"><ArrowUpRight size={16}/></a>
                        {/if}
                        <button class="rr-icon" title={ko ? '링크 복사' : 'Copy link'} onclick={() => copy(cardUrl(item.id))}><Link2 size={16}/></button>
                        {#if mark}<button class="rr-icon" title={ko ? '북마크 편집' : 'Edit bookmark'} onclick={() => add(mark)}><Edit3 size={15}/></button>{/if}
                        <button class="rr-icon" title={ko ? '북마크' : 'Bookmark'} aria-pressed={!!mark} onclick={() => bookmark(item)}><Bookmark size={16} fill={mark ? 'currentColor' : 'none'}/></button>
                        {#if history}<button class="rr-icon" title={ko ? '기록 삭제' : 'Remove from history'} onclick={() => library.recent = library.recent.filter(r => r.id !== item.id)}><X size={16}/></button>{/if}
                    </div>
                </div>
            {:else}
                <div class="rr-empty">
                    {history || filter || folder ? (ko ? '표시할 캐릭터가 없어요.' : 'No matching characters.') : (ko ? '다시 보고 싶은 캐릭터의 링크를 보관하세요.' : 'Keep links to your favorite characters here.')}
                </div>
            {/each}
        </div>
        {/if}
    {/if}
{/if}
