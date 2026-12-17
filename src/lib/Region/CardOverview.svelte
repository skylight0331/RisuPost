<script lang="ts">
    import { onMount } from 'svelte'
    import { ArrowUpRight, RefreshCw } from './icons'
    import { loadOverview, type summarizeCard } from './overview'
    import { cardUrl, externalLinks } from './search'
    import { stripHtmlEntities, type Card, type Reference } from './library'
    import { realmImage, webHub } from '../../ts/realmClient'
    import {
        COMPAT_MODELS,
        fetchBatchMeta,
        fetchRecommendations,
        sidecarBase,
        voteCompat,
        voteFlag,
        voteTag,
        type CompatModel,
        type CompatRating,
        type SidecarCardMeta,
    } from './sidecar'

    let { item, ko, tag, onName, onOpenCard, expanded = false, preview = null, sidecarUrl = '' }: {
        item: Reference, ko: boolean, tag: (word: string) => void, onName?: (id: string, name: string) => void,
        onOpenCard?: (ref: Reference) => void, expanded?: boolean, preview?: Card, sidecarUrl?: string
    } = $props()
    const cover = $derived(preview && realmImage(webHub, preview.img))
    let info = $state.raw<ReturnType<typeof summarizeCard>>()
    const creator = $derived(preview?.authorname || preview?.creatorName || info?.creator)
    let error = $state('')
    let request: AbortController
    let meta = $state<SidecarCardMeta | null>(null)
    let recIds = $state<string[]>([])
    let newTag = $state('')
    let sidecarBusy = $state(false)
    let sidecarNotice = $state('')

    const t = (kr: string, en: string) => ko ? kr : en
    const hasSidecar = $derived(!!sidecarBase(sidecarUrl))
    const assetSummary = $derived.by(() => {
        if (!info) return ''
        const b = info.assetBreakdown
        const parts: string[] = []
        if (b.image) parts.push(`${t('이미지', 'Images')} ${b.image}`)
        if (b.audio) parts.push(`${t('오디오', 'Audio')} ${b.audio}`)
        if (b.video) parts.push(`${t('비디오', 'Video')} ${b.video}`)
        if (b.other) parts.push(`${t('기타', 'Other')} ${b.other}`)
        return parts.join(' · ')
    })

    const previewDesc = $derived.by(() => {
        if (!preview?.desc) return ''
        const sections = [...preview.desc.matchAll(/# `(.+?)`\r?\n([\s\S]+?)(?=\r?\n# `|$)/g)]
        const lang = ko ? 'ko' : 'en'
        const raw = sections.find(s => s[1] === lang)?.[2] ?? sections.find(s => s[1] === 'en')?.[2] ?? sections[0]?.[2] ?? preview.desc
        return stripHtmlEntities(raw)
    })
    const previewLinks = $derived(preview?.desc ? externalLinks(preview.desc) : [])

    async function load() {
        error = ''
        let timedOut = false
        const controller = new AbortController()
        request = controller
        const timer = setTimeout(() => { timedOut = true; controller.abort() }, 25000)
        try {
            const id = item.id
            info = await loadOverview(id, controller.signal)
            if (!controller.signal.aborted && info.name) onName?.(id, info.name)
        } catch (cause) {
            error = timedOut ? 'timeout' : (cause instanceof Error ? cause.message : 'error')
        } finally {
            clearTimeout(timer)
        }
    }

    async function loadSidecar(signal?: AbortSignal) {
        if (!hasSidecar) return
        try {
            const [batch, recs] = await Promise.all([
                fetchBatchMeta(sidecarUrl, [item.id], signal),
                fetchRecommendations(sidecarUrl, item.id, signal),
            ])
            if (!signal?.aborted) {
                meta = batch[item.id] ?? { tags: [], flags: { nsfw_unflagged: 0, broken_link: 0 }, myFlags: [], compat: [] }
                recIds = recs
            }
        } catch { /* sidecar is optional */ }
    }

    async function submitTag() {
        const cleaned = newTag.trim().replace(/^#+/, '').slice(0, 32)
        if (!cleaned || !hasSidecar || sidecarBusy) return
        sidecarBusy = true
        sidecarNotice = ''
        try {
            const tags = await voteTag(sidecarUrl, item.id, cleaned, 1)
            meta = { ...(meta ?? { tags: [], flags: { nsfw_unflagged: 0, broken_link: 0 }, compat: [] }), tags }
            newTag = ''
        } catch {
            sidecarNotice = t('태그 투표에 실패했어요.', 'Tag vote failed.')
        } finally {
            sidecarBusy = false
        }
    }

    async function toggleTagVote(tagName: string, vote: 1 | -1) {
        if (!hasSidecar || sidecarBusy) return
        const current = meta?.tags.find(x => x.tag === tagName)?.mine ?? 0
        const next: 1 | -1 | 0 = current === vote ? 0 : vote
        sidecarBusy = true
        try {
            const tags = await voteTag(sidecarUrl, item.id, tagName, next)
            meta = { ...(meta ?? { tags: [], flags: { nsfw_unflagged: 0, broken_link: 0 }, compat: [] }), tags }
        } catch {
            sidecarNotice = t('투표를 반영하지 못했어요.', 'Could not save vote.')
        } finally {
            sidecarBusy = false
        }
    }

    async function toggleFlag(flag: 'nsfw_unflagged' | 'broken_link') {
        if (!hasSidecar || sidecarBusy) return
        const active = !(meta?.myFlags ?? []).includes(flag)
        sidecarBusy = true
        try {
            const flags = await voteFlag(sidecarUrl, item.id, flag, active)
            const myFlags = active
                ? [...new Set([...(meta?.myFlags ?? []), flag])]
                : (meta?.myFlags ?? []).filter(f => f !== flag)
            meta = { ...(meta ?? { tags: [], flags, compat: [] }), flags, myFlags }
        } catch {
            sidecarNotice = t('신고 반영에 실패했어요.', 'Could not update flag.')
        } finally {
            sidecarBusy = false
        }
    }

    async function rateCompat(model: CompatModel, rating: CompatRating) {
        if (!hasSidecar || sidecarBusy) return
        sidecarBusy = true
        try {
            const compat = await voteCompat(sidecarUrl, item.id, model, rating)
            meta = { ...(meta ?? { tags: [], flags: { nsfw_unflagged: 0, broken_link: 0 }, compat: [] }), compat }
        } catch {
            sidecarNotice = t('모델 궁합 투표에 실패했어요.', 'Could not save compatibility vote.')
        } finally {
            sidecarBusy = false
        }
    }

    onMount(() => {
        void load()
        const sc = new AbortController()
        void loadSidecar(sc.signal)
        return () => { request?.abort(); sc.abort() }
    })
</script>

<article class="rr-sheet">
    <div class="headline">
        {#if cover}<img src={cover} alt="" decoding="async" referrerpolicy="no-referrer" onerror={e => e.currentTarget.setAttribute('hidden', '')}/>{/if}
        <div>
            <h3><a href={cardUrl(item.id)} target="_blank" rel="noreferrer">{info?.name || item.name}<ArrowUpRight size={15}/></a></h3>
            {#if creator || info?.version || preview?.download}
                <small>{creator || '—'} {info?.version && ' · ' + info.version}
                    {#if preview?.download} · {t('다운로드', 'Downloads')} {preview.download}{/if}
                </small>
            {/if}
        </div>
    </div>
    {#if error}
        <p role="status">
            {#if error === '403' || error === '404'}
                {t('이 카드는 공개 JSON으로 제공되지 않아요.', 'Public JSON unavailable for this card.')}
            {:else if error === 'size'}
                {t('8MB를 넘는 대용량 카드라 상세 JSON 대신 기본 정보만 표시해요. 전체 내용은 원본에서 확인해 주세요.', 'Card JSON exceeds 8 MB — showing basic info. Open the original for full details.')}
            {:else if error === 'timeout'}
                {t('카드 JSON 응답이 느려 시간 초과됐어요.', 'Timed out loading card JSON.')}
            {:else if error === '429'}
                {t('요청이 많아 잠시 제한됐어요. 잠시 후 다시 시도해 주세요.', 'Rate limited. Please retry shortly.')}
            {:else if /^5\d\d$/.test(error)}
                {t(`RisuRealm 서버 오류(HTTP ${error})로 상세 JSON을 불러오지 못했어요.`, `RisuRealm server error (HTTP ${error}) while loading card JSON.`)}
            {:else}
                {t('카드 정보를 불러오지 못했어요.', 'Could not load the card.')}
            {/if}
        </p>
        {#if !['403','404','size'].includes(error)}<button class="rr-button" onclick={load}><RefreshCw size={14}/>{t('재시도', 'Retry')}</button>{/if}
        {#if preview}
            {#if preview.tags?.length}
                <div class="rr-inline">
                    {#each preview.tags as word}
                        <button onclick={() => tag(word)}>#{word}</button>
                    {/each}
                </div>
            {/if}
            {#if previewLinks.length}
                <div class="rr-row">
                    {#each previewLinks as link}
                        <a class="rr-button" href={link.href} target="_blank" rel="noreferrer" title={link.href}>{link.host}<ArrowUpRight size={14}/></a>
                    {/each}
                </div>
            {/if}
            {#if previewDesc}
                <details open={expanded}><summary>{t('제작자 설명 (목록 요약)', 'Creator notes (list preview)')}</summary><p>{previewDesc}</p></details>
            {/if}
        {/if}
    {:else if info}
        <dl>
            <div><dt>{t('첫 메시지', 'Greetings')}</dt><dd>{info.greetings}</dd></div>
            <div><dt>{t('에셋', 'Assets')}</dt><dd>{info.assets}</dd></div>
            <div><dt>{t('로어북 항목', 'Lore entries')}</dt><dd>{info.lore}</dd></div>
        </dl>
        {#if info.assets > 0}
            <details class="assets-box">
                <summary>{t('에셋 구성 미리보기', 'Asset breakdown')} ({assetSummary || `${info.assets}`})</summary>
                {#if info.assetNames.length}
                    <div class="asset-chips">
                        {#each info.assetNames as name}<span>{name}</span>{/each}
                        {#if info.assets > info.assetNames.length}<small>+{info.assets - info.assetNames.length} {t('개 더', 'more')}</small>{/if}
                    </div>
                {:else}
                    <small>{t('이름 메타데이터가 없는 에셋이에요.', 'No asset names in card metadata.')}</small>
                {/if}
            </details>
        {/if}
        {#if info.tags.length}
            <div class="rr-inline">
                {#each info.tags as word}
                    <button onclick={() => tag(word)}>#{word}</button>
                {/each}
            </div>
        {/if}
        {#if info.links.length}
            <div class="rr-row">
                {#each info.links as link}
                    <a class="rr-button" href={link.href} target="_blank" rel="noreferrer" title={link.href}>{link.host}<ArrowUpRight size={14}/></a>
                {/each}
            </div>
        {/if}
        {#if info.notes}
            <details open={expanded}><summary>{t('제작자 설명', 'Creator notes')}</summary><p>{info.notes}</p></details>
        {/if}
    {:else}
        <small role="status">{t('공개 카드 정보 읽는 중…', 'Loading public card details…')}</small>
    {/if}

    {#if hasSidecar && meta}
        <section class="sidecar-box" aria-label={t('커뮤니티 메타데이터', 'Community metadata')}>
            <div class="rr-row">
                <strong>{t('유저 추천 태그', 'Community tags')}</strong>
                <div class="rr-spacer"></div>
                <button class="rr-button flag-btn" aria-pressed={(meta.myFlags ?? []).includes('nsfw_unflagged')} onclick={() => toggleFlag('nsfw_unflagged')}>
                    {t('NSFW 미표기', 'Unflagged NSFW')} ({meta.flags.nsfw_unflagged})
                </button>
                <button class="rr-button flag-btn" aria-pressed={(meta.myFlags ?? []).includes('broken_link')} onclick={() => toggleFlag('broken_link')}>
                    {t('다운로드 오류', 'Broken')} ({meta.flags.broken_link})
                </button>
            </div>
            <div class="vote-tags">
                {#each meta.tags as tg}
                    <span class="vote-pill">
                        <button type="button" class="tag-jump" onclick={() => tag(tg.tag)}>#{tg.tag}</button>
                        <button type="button" aria-label="Upvote" aria-pressed={tg.mine === 1} onclick={() => toggleTagVote(tg.tag, 1)}>▲ {tg.up}</button>
                        <button type="button" aria-label="Downvote" aria-pressed={tg.mine === -1} onclick={() => toggleTagVote(tg.tag, -1)}>▼ {tg.down}</button>
                    </span>
                {:else}
                    <small>{t('아직 유저 추천 태그가 없어요. 첫 태그를 추가해 보세요!', 'No community tags yet. Suggest the first one!')}</small>
                {/each}
            </div>
            <form class="rr-row" onsubmit={e => { e.preventDefault(); void submitTag() }}>
                <input type="text" maxlength="32" bind:value={newTag} placeholder={t('태그 추천 (예: 순애, 아카데미, 상태창)', 'Suggest a tag (e.g. romance, rpg)')} />
                <button class="rr-button" disabled={!newTag.trim() || sidecarBusy}>{t('태그 추가', 'Add tag')}</button>
            </form>

            <details>
                <summary>{t('모델별 궁합 투표 (ProtonDB 스타일)', 'Model compatibility votes')}</summary>
                <div class="compat-list">
                    {#each COMPAT_MODELS as model}
                        {@const row = meta.compat.find(c => c.model === model) ?? { model, great: 0, ok: 0, poor: 0 }}
                        <div class="compat-row">
                            <span class="compat-model">{model.toUpperCase()}</span>
                            <button type="button" aria-pressed={row.mine === 'great'} onclick={() => rateCompat(model, 'great')}>{t('최고', 'Great')} {row.great}</button>
                            <button type="button" aria-pressed={row.mine === 'ok'} onclick={() => rateCompat(model, 'ok')}>{t('무난', 'OK')} {row.ok}</button>
                            <button type="button" aria-pressed={row.mine === 'poor'} onclick={() => rateCompat(model, 'poor')}>{t('아쉬움', 'Poor')} {row.poor}</button>
                        </div>
                    {/each}
                </div>
            </details>

            {#if recIds.length}
                <div class="rec-row">
                    <small>{t('이 봇을 북마크한 사람들이 함께 고른 봇', 'Also bookmarked by readers')}</small>
                    <div class="rr-inline">
                        {#each recIds.slice(0, 6) as rid}
                            <button type="button" onclick={() => onOpenCard ? onOpenCard({ id: rid, name: rid }) : window.open(cardUrl(rid), '_blank', 'noreferrer')}>
                                {rid.slice(0, 12)}…
                            </button>
                        {/each}
                    </div>
                </div>
            {/if}
            {#if sidecarNotice}<small role="status">{sidecarNotice}</small>{/if}
        </section>
    {/if}
</article>

<style>
    article { min-width:0; overflow-wrap:anywhere }
    .headline { display:flex; align-items:center; gap:16px }
    .headline img { width:clamp(76px,20%,125px); aspect-ratio:1/1.2; object-fit:cover; object-position:center 25%; border-radius:11px; flex:none }
    .headline h3 { margin:0 0 4px }
    .headline a { text-align:left }
    dl { display:grid; grid-template-columns:repeat(3,1fr); margin:0; border-block:1px solid var(--line); text-align:center; padding:10px 0 }
    dt { color:var(--dim); font-size:12px }
    dd { margin:0; font-size:18px; color:var(--mint) }
    summary { cursor:pointer; color:var(--accent) }
    details p { white-space:pre-wrap; max-height:280px; overflow:auto; padding-top:10px }
    .assets-box { margin-top:6px }
    .asset-chips { display:flex; flex-wrap:wrap; gap:6px; padding-top:8px }
    .asset-chips span { font-size:12px; padding:2px 8px; border-radius:999px; background:var(--panel-2, rgba(255,255,255,0.06)); color:var(--text) }
    .sidecar-box { margin-top:12px; padding-top:12px; border-top:1px solid var(--line); display:flex; flex-direction:column; gap:10px }
    .vote-tags { display:flex; flex-wrap:wrap; gap:6px }
    .vote-pill { display:inline-flex; align-items:center; gap:4px; padding:2px 6px; border-radius:999px; border:1px solid var(--line); font-size:12px }
    .vote-pill button { background:none; border:0; color:inherit; cursor:pointer; padding:1px 4px; font-size:12px }
    .vote-pill button[aria-pressed="true"] { color:var(--mint); font-weight:700 }
    .flag-btn { font-size:12px; padding:3px 8px }
    .compat-list { display:flex; flex-direction:column; gap:6px; padding-top:8px }
    .compat-row { display:flex; align-items:center; gap:6px; flex-wrap:wrap }
    .compat-model { min-width:74px; font-size:12px; font-weight:700; color:var(--dim) }
    .compat-row button { font-size:12px; padding:3px 8px; border-radius:8px; border:1px solid var(--line); background:transparent; color:var(--text); cursor:pointer }
    .compat-row button[aria-pressed="true"] { border-color:var(--mint); color:var(--mint) }
    .rec-row { display:flex; flex-direction:column; gap:4px }
</style>
