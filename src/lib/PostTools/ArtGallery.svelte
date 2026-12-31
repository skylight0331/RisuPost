<script lang="ts">
    import { enterStory } from 'src/ts/story/navigation'
    import { closePostPanel } from 'src/ts/postTools/panel'
    import { untrack } from 'svelte'
    import { ArrowLeftIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, MessageSquareTextIcon, DownloadIcon, ImageIcon, ImagesIcon, LinkIcon,
        SearchIcon, StarIcon, Trash2Icon, UnlinkIcon, UploadIcon, ZoomInIcon, ZoomOutIcon } from '@lucide/svelte'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import { artId,artRequest, normalizeLook, providers, type Illustration } from 'src/ts/postTools/illustrations'
    import { findArt } from 'src/ts/postTools/artStudio'
    import { allowsScene, sceneParagraphs, sourceOf } from 'src/ts/postTools/sceneSources'
    import { comicPage, type ComicPage, type renderComic } from 'src/ts/postTools/comic'
    import ComicLettering from './ComicLettering.svelte'
    import ArtComparison from './ArtComparison.svelte'
    import ArtImage from './ArtImage.svelte'
    import ArtShare from './ArtShare.svelte'
    import ArtPrompt from './ArtPrompt.svelte'

    let { chat, ko, items, picked = $bindable(), target = $bindable(), locked, canReference,
        upload, revise, download, link, forget, reletter, useReference,redraw }: {
        chat: Chat, ko: boolean, items: Illustration[], picked: string, target: number, locked: boolean, canReference: boolean
        upload: () => void
        revise: (item: Illustration, change: Pick<Illustration,'favorite' | 'caption'>) => void
        download: (item: Illustration) => void, forget: (item: Illustration) => void
        link: (item: Illustration, on: boolean, paragraph?: number) => void
        reletter: (item: Illustration, page: ComicPage, image: Awaited<ReturnType<typeof renderComic>>) => Promise<boolean>
        redraw: (item:Illustration,at:number)=>void
        useReference: (item: Illustration) => void
    } = $props()

    const t = (a: string, b: string) => ko ? a : b
    let keyword = $state('')
    let filter = $state<'all' | 'fav' | 'attached' | 'loose'>('all')
    let shape = $state('')
    let oldest = $state(false)
    let limit = $state(24)
    let comparing=$state('')
    let zoom = $state(1)
    let caption = $state('')
    let removing = $state(false)
    let lettering = $state(false)
    let paragraph = $state<number>()
    let start: {x: number, y: number}
    const hits = $derived.by(() => {
        const list = findArt(items, keyword, filter).filter(i => !shape ||
            (shape === 'portrait' ? i.height > i.width : shape === 'landscape' ? i.width > i.height : i.width === i.height))
        return oldest ? list.reverse() : list
    })
    const item = $derived(items.find(i => i.ref === picked))
    const previous=$derived(item?.parentImage?items.find(img=>artId(img.ref)===item.parentImage):undefined)
    const sequence = $derived(hits.some(i => i.ref === picked) ? hits : items)
    const index = $derived(sequence.findIndex(i => i.ref === picked))
    const paragraphs = $derived(item ? sceneParagraphs(chat, target - 1) : [])
    const sourceAt = $derived(item?.source ? chat.message.findIndex(m => m.chatId === item.source.id && sourceOf(m).hash === item.source.hash) : -1)
    const valid = $derived(allowsScene(chat, target - 1))
    $effect(() => {
        if (!picked) return
        untrack(() => {
            zoom = 1
            caption = typeof item?.caption === 'string' ? item.caption : ''
            paragraph = sourceAt === target - 1 ? item?.paragraph : undefined
            removing = lettering = false
            if (sourceAt >= 0) { target = sourceAt + 1; paragraph = item.paragraph }
        })
    })
    const label = (i: Illustration) => i.provider === 'local' ? t('가져온 그림','Imported') :
        Object.hasOwn(providers, i.provider) ? providers[i.provider] : i.provider
    function step(n: number) {
        if (!locked && sequence[index+n]) picked = sequence[index+n].ref
    }
    function keydown(e: KeyboardEvent) {
        if (!item || locked || lettering || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey ||
            (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable=true]'))) return
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            step(e.key === 'ArrowLeft' ? -1 : 1)
        }
    }
    function touchStart(e: TouchEvent) {
        const finger = e.touches[0]
        start = comparing!==picked&&zoom === 1 && e.touches.length === 1 ? { x: finger.clientX, y: finger.clientY } : undefined
    }
    function touchEnd(e: TouchEvent) {
        if (!start || !e.changedTouches.length) return
        const x = e.changedTouches[0].clientX - start.x
        const y = e.changedTouches[0].clientY - start.y
        start = undefined
        if (Math.abs(x) > 55 && Math.abs(x) > Math.abs(y)*1.5) step(x > 0 ? -1 : 1)
    }
</script>

<svelte:window onkeydown={keydown}/>

{#if item && lettering && comicPage(item.comic)}
    <ComicLettering {ko} {locked} initial={item.comic} cancel={() => lettering = false}
        save={async (page, image) => { if (await reletter(item, page, image)) lettering = false }}/>
{:else if item}
    <div class="viewer scroll">
        <section class="photo">
            <div class="controls line spread">
                <button class="ghost" disabled={locked} onclick={() => picked = ''}><ArrowLeftIcon size={16}/>{t('보관함','Gallery')}</button>
                <div class="line">
                    <button class="ico" aria-label={t('축소','Zoom out')} disabled={zoom <= 1} onclick={() => zoom -= .5}><ZoomOutIcon size={17}/></button>
                    <button class="ghost" onclick={() => zoom = 1}>{Math.round(zoom*100)}%</button>
                    <button class="ico" aria-label={t('확대','Zoom in')} disabled={zoom >= 3} onclick={() => zoom += .5}><ZoomInIcon size={17}/></button>
                </div>
            </div>
            {#key picked}
                <div class="canvas scroll" role="group" aria-label={t('삽화 확대 보기','Image viewer')} ontouchstart={touchStart} ontouchend={touchEnd}>
                    {#if previous&&comparing===picked}
                        <div class="comparison"><ArtComparison {item} {previous} {ko}/></div>
                    {:else}
                    <button class="enlarge" class:zoomed={zoom > 1} aria-label={t('그림 확대 또는 맞춤','Toggle zoom')}
                        style:width={zoom*100 + '%'} style:height={zoom*100 + '%'} onclick={() => zoom = zoom === 1 ? 2 : 1}>
                        <ArtImage {item} {ko}/>
                    </button>
                    {/if}
                </div>
            {/key}
            <div class="controls line nav">
                <button class="ico" aria-label={t('이전 그림','Previous image')} disabled={locked || index <= 0} onclick={() => step(-1)}><ChevronLeftIcon size={19}/></button>
                <span class="num">{index+1} / {sequence.length}</span>
                <button class="ico" aria-label={t('다음 그림','Next image')} disabled={locked || index >= sequence.length - 1} onclick={() => step(1)}><ChevronRightIcon size={19}/></button>
            </div>
        </section>
        <section class="info scroll">
            <div class="vflow">
                <div class="line spread">
                    <h3>{item.caption || t('삽화 정보','Image details')}</h3>
                    <div class="line">
                        <button class="ico" aria-pressed={!!item.favorite} class:pick={item.favorite} disabled={locked} aria-label={t('즐겨찾기','Favorite')}
                            onclick={() => revise(item,{ favorite: !item.favorite })}>
                            <StarIcon size={17} fill={item.favorite ? 'currentColor' : 'none'}/>
                        </button>
                        <button class="ico" aria-label={t('원본 저장','Download')} title={t('원본 저장 · 생성 기록이 포함될 수 있어요','Download original · May include generation notes')} onclick={() => download(item)}><DownloadIcon size={17}/></button>
                    </div>
                </div>
                <div class="line">
                    <input class="flexible" maxlength="80" aria-label={t('그림 이름','Illustration name')} placeholder={t('그림 이름','Illustration name')} bind:value={caption}/>
                    <button disabled={locked || caption.trim() === (item.caption ?? '')} onclick={() => revise(item, { caption: caption.trim() })}>
                        <CheckIcon size={15}/>{t('이름 저장','Save name')}
                    </button>
                </div>
                {#key item.ref}<ArtShare {item} {ko} {locked}/>{/key}
                <dl>
                    <div><dt>{t('제공자','Provider')}</dt><dd>{label(item)}</dd></div>
                    <div><dt>{t('해상도','Size')}</dt><dd>{item.width} × {item.height}</dd></div>
                    {#if item.seed != null}<div><dt>{t('시드','Seed')}</dt><dd>{item.seed}</dd></div>{/if}
                    {#if Array.isArray(item.referenceLog)&&item.referenceLog.length}
                        <div><dt>{t('사용한 참조','References')}</dt>
                            <dd>{#each item.referenceLog as ref}
                                {#if ref&&typeof ref.type==='string'&&Number.isFinite(ref.strength)}
                                    <p>{ref.title||ref.type} · {ref.type} × {ref.strength}</p>
                                {/if}
                            {/each}</dd>
                        </div>
                    {:else if item.usedReference}
                        <div><dt>{t('사용한 참조','References')}</dt><dd>{t('원본 이미지','Source image')}</dd></div>
                    {/if}
                    {#if comicPage(item.comic)}<div><dt>{t('만화','Comic')}</dt><dd>{item.comic.frames.length}{t('컷',' panels')}</dd></div>{/if}
                    {#if item.source}<div><dt>{t('출처','Source')}</dt><dd>{sourceAt < 0 ? t('변경됨','Changed') : '#' + (sourceAt+1)}{item.paragraph ? ' · ' + item.paragraph + t('문단','¶') : ''}</dd></div>{/if}
                </dl>
                {#if comicPage(item.comic)}
                    <button class="solid" disabled={locked} onclick={() => lettering = true}><MessageSquareTextIcon size={16}/>{t('말풍선과 배치 편집','Edit balloons and layout')}</button>
                    <details class="fold">
                        <summary>{t('컷별 묘사','Panel prompts')}</summary>
                        {#each comicPage(item.comic).frames as f, i}
                            <h4>{i+1}{t('컷','')} {f.seed == null ? '' : ' · ' + f.seed}</h4>
                            <p class="description">{f.scene}</p>
                        {/each}
                    </details>
                {:else if item.scene}
                    <p class="description">{item.scene}</p>
                    <ArtPrompt {ko} request={artRequest(item.scene, normalizeLook(item), item.provider, item.model)}/>
                {/if}
                {#if previous}<button class:pick={comparing===picked} aria-pressed={comparing===picked} onclick={()=>{zoom=1;comparing=comparing===picked?'':picked}}>{t('이전 그림과 비교','Compare with previous image')}</button>{/if}
                {#if !item.comic&&!item.stageTarget&&item.scene&&sourceAt>=0&&allowsScene(chat,sourceAt)}
                    <button class="pick" disabled={locked} onclick={()=>redraw(item,sourceAt)}>{t('프롬프트 수정 · 다시 그리기','Edit prompt and redraw')}</button>
                {/if}
                {#if canReference}<button disabled={locked} onclick={() => useReference(item)}><ImageIcon size={15}/>{t('다음 삽화에 참조하기','Use for next illustration')}</button>{/if}
                {#if item.attached}
                    <button disabled={locked} onclick={() => link(item,false)}><UnlinkIcon size={15}/>{t('대화에서 숨기기','Hide from chat')}</button>
                {:else if chat.message.length}
                    <div class="compact-flow linking">
                        <div class="pair">
                            <label>{t('메시지','Message')}<input type="number" bind:value={target} min="1" max={chat.message.length} oninput={() => paragraph = undefined}/></label>
                            <label>{t('표시 위치','Placement')}
                                <select bind:value={paragraph}>
                                    <option value={undefined}>{t('맨 아래','Bottom')}</option>
                                    {#each paragraphs as p}<option value={p.paragraph}>{p.paragraph}{t('문단','¶')} · {p.text.slice(0,28)}</option>{/each}
                                </select>
                            </label>
                        </div>
                        <button disabled={locked || !valid} onclick={() => link(item,true,paragraph)}><LinkIcon size={15}/>{t('대화에 표시','Show in chat')}</button>
                    </div>
                {/if}
                {#if removing && Object.values(chat.postArt?.episodeRefs ?? {}).some(refs => Array.isArray(refs) && refs.includes(item.ref))}
                    <small>{t('웹툰이나 망가에서 사용 중인 원화는 남겨 둬요.', 'Episodes using this image will keep their artwork.')}</small>
                {/if}
                <div class="line spread">
                    <button class="ghost danger" disabled={locked} onclick={() => removing ? forget(item) : removing = true}>
                        <Trash2Icon size={15}/>{removing ? t('보관함에서 빼기 확인','Confirm removal') : t('보관함에서 빼기','Remove from gallery')}
                    </button>
                    {#if removing}<button class="ghost" onclick={() => removing = false}>{t('취소','Cancel')}</button>{/if}
                </div>
            </div>
        </section>
    </div>
{:else}
    <div class="library scroll">
        <div class="line filters">
            <label class="search flexible"><SearchIcon size={16}/><input type="search" aria-label={t('삽화 검색','Search illustrations')}
                placeholder={t('장면, 인물, 의상, 시드 검색','Search scene, cast, outfit or seed')} bind:value={keyword}/></label>
            <select aria-label={t('보관함 필터','Gallery filter')} bind:value={filter}>
                <option value="all">{t('전체', 'All')} · {items.length}</option>
                <option value="fav">{t('즐겨찾기', 'Favorites')}</option>
                <option value="attached">{t('대화에 표시', 'Linked')}</option>
                <option value="loose">{t('보관함에만', 'Unlinked')}</option>
            </select>
            <select aria-label={t('그림 방향','Image orientation')} bind:value={shape}>
                <option value="">{t('모든 비율','All shapes')}</option>
                <option value="portrait">{t('세로','Portrait')}</option>
                <option value="landscape">{t('가로','Landscape')}</option>
                <option value="square">{t('정사각형','Square')}</option>
            </select>
            <button disabled={locked} onclick={() => oldest = !oldest}>{oldest ? t('오래된순','Oldest') : t('최신순','Newest')}</button>
            <button disabled={locked} onclick={()=>{closePostPanel();enterStory(chat,'comic')}}><ImagesIcon size={15}/>{t('웹툰 · 망가','Webtoon & manga')}</button>
            <button disabled={locked} class="solid" onclick={upload}><UploadIcon size={15}/>{t('그림 가져오기','Import image')}</button>
        </div>
        {#if items.length}
            <div class="grid-art">
                {#each hits.slice(0,limit) as entry (entry.ref)}
                    <article>
                        <button class="tile" disabled={locked} onclick={() => picked = entry.ref}>
                            <ArtImage item={entry} {ko} compact/>
                            <span class="title">{entry.caption || entry.scene || t('제목 없음','Untitled')}</span>
                            <span class="sub line">
                                {#if entry.attached}<LinkIcon size={13}/>{/if}{label(entry)} · {entry.width} × {entry.height}
                            </span>
                        </button>
                        <button class="ico star" aria-label={t('즐겨찾기','Favorite')} disabled={locked} aria-pressed={!!entry.favorite}
                            onclick={() => revise(entry,{favorite: !entry.favorite})}><StarIcon size={16} fill={entry.favorite ? 'currentColor' : 'none'}/></button>
                    </article>
                {/each}
            </div>
            {#if limit < hits.length}<button class="more" onclick={() => limit += 24}>{t('더 보기','Show more')} · {hits.length - limit}</button>{/if}
            {#if !hits.length}<div class="empty"><SearchIcon size={28}/>{t('조건에 맞는 그림이 없습니다.','No matching illustrations.')}
                <button onclick={() => { keyword = shape = ''; filter = 'all' }}>{t('필터 초기화','Reset filters')}</button>
            </div>{/if}
        {:else}
            <div class="empty"><ImagesIcon size={42}/><h3>{t('이 채팅에 저장한 그림이 없습니다','No illustrations in this chat')}</h3>
                <p class="sub">{t('채팅 메시지 아래의 그림 아이콘을 누르거나 여기에서 그림을 가져오세요.','Press the picture icon below a chat message or import images here.')}</p>
            </div>
        {/if}
    </div>
{/if}

<style>
    .comparison {width:100%;align-self:center}
    .library { padding:20px 26px 26px; flex:1 }
    .filters { margin-bottom:20px }
    .filters .search { flex:1 1 210px; position:relative }
    .filters .search :global(svg) { position:absolute; left:12px; top:50%; transform:translateY(-50%) }
    .filters .search input { padding-left:36px }
    .grid-art { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(218px,100%),1fr)); gap:20px 15px }
    article { position:relative; min-width:0 }
    .tile { display:flex; flex-direction:column; padding:0; border:0; width:100%; gap:5px; align-items:flex-start; background:transparent }
    .tile .title { display:block; margin-top:5px; max-width:100%; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:14px }
    article .star.ico { position:absolute; top:7px; right:7px; border-radius:50%; background:#15141bb8; color:#fff; min-height:32px }
    article .star.ico:hover { background:#15141b }
    article .star.ico[aria-pressed=true] { color:var(--accent) }
    .more { margin:24px auto 0; display:flex }
    .viewer { flex:1; display:grid; grid-template-columns:minmax(0,1fr) minmax(330px,35%); grid-template-rows:minmax(0,1fr) }
    .photo { background:var(--base); min-width:0; min-height:0; display:flex; flex-direction:column }
    .photo .controls { flex:none; padding:10px 16px; gap:2px }
    .photo .nav { justify-content:center; gap:20px }
    .canvas { flex:1; padding:0 12px }
    .canvas button.enlarge { display:block; border:0; border-radius:0; padding:0; cursor:zoom-in; background:transparent; max-width:none }
    .canvas button.enlarge.zoomed { cursor:zoom-out }
    .canvas :global(.frame), .canvas :global(.frame img) { background:transparent; width:100%; height:100%; max-height:none; border-radius:4px }
    .info { padding:20px; border-left:1px solid var(--edge) }
    .info .vflow { gap:12px }
    .info dl { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin:0; padding:12px 0; border-block:1px solid var(--edge) }
    .info dt { font-size:12px; color:var(--soft) }
    .info dd { margin:0; font-size:13px; font-variant-numeric:tabular-nums }
    .description { font-size:13px; line-height:1.75; white-space:pre-wrap; user-select:text }
    .linking { border-top:1px solid var(--edge); padding-top:14px }
    @media(max-width:780px) {
        .viewer { display:flex; flex-direction:column }
        .photo { height:54dvh; min-height:300px; flex:none }
        .photo .controls { padding:6px 10px }
        .info { flex:none; border:0; border-top:1px solid var(--edge); padding:16px }
        .library { padding:15px }
        .grid-art { grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px 10px }
        .grid-art .sub { font-size:11px; gap:4px }
        .filters .search { flex:1 0 100% }
        .filters select { flex:1; padding:7px; max-width:100% }
        .filters button { flex:1 0 auto }
    }
</style>
