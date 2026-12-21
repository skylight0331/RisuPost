<script lang="ts">
    import { onMount } from 'svelte'
    import { localThumbnail } from './thumbnail.svelte'
    import { Image, ArrowUpRight, Check, Heart, RefreshCw, ShieldAlert, ThumbsUp, Wrench } from './icons'
    import { loadOverview, type summarizeCard } from './overview'
    import { renderMarkdown } from './markdown'
        import { cardUrl, externalLinks } from './search'
    import type { RegionHost } from './host'
    import { stripHtmlEntities, type Card, type Reference } from './library'
    import { realmImage, webHub } from '../../ts/realmClient'
    import {
        COMPAT_MODELS,
        MAX_USER_TAGS_PER_CARD,
        fetchBatchMeta,
        fetchRecommendations,
        isCommunityBroken,
        isCommunityNsfw,
        readLocalMeta,
        sidecarBase,
        voteCompat,
        voteFlag,
        voteRecommend,
        voteTag,
        writeLocalCardMeta,
        type CompatModel,
        type CompatRating,
        type SidecarCardMeta,
    } from './sidecar'

    let { item, ko, host, tag, onName, onOpenCard, onMetaChange, onBookmark, onEditCover, localCover, coverId, bookmarked = false, expanded = false, preview = null, sidecarUrl = '', beta = true }: {
        item: Reference, ko: boolean, host?: RegionHost, tag: (word: string) => void, onName?: (id: string, name: string) => void,
        onOpenCard?: (ref: Reference) => void, onMetaChange?: (id: string, meta: SidecarCardMeta) => void,
        onBookmark?: () => void, onEditCover?: () => void, localCover?: string, coverId?: string, bookmarked?: boolean,
        expanded?: boolean, preview?: Card, sidecarUrl?: string, beta?: boolean
    } = $props()
    const local = localThumbnail(() => localCover)
    let broken = $state<string>()
    const coverImgId = $derived(coverId || preview?.img || '')
    const cover = $derived(
        host?.hideImages
            ? undefined
            : (local.src || (coverImgId ? (host ? host.image({ img: coverImgId }) : realmImage(webHub, coverImgId)) : undefined))
    )
    let info = $state.raw<ReturnType<typeof summarizeCard>>()
    const creator = $derived(preview?.authorname || preview?.creatorName || info?.creator)
    let error = $state('')
    let request: AbortController
    const emptyMeta = (): SidecarCardMeta => ({ tags: [], flags: { nsfw_unflagged: 0, broken_link: 0 }, myFlags: [], compat: [], recommends: 0, myRecommend: false })
    let meta = $state<SidecarCardMeta>(emptyMeta())
    let recIds = $state<string[]>([])
    let newTag = $state('')
    let sidecarBusy = $state(false)
    let sidecarNotice = $state('')

    const t = (kr: string, en: string) => ko ? kr : en
    const hasSidecar = $derived(!!sidecarBase(sidecarUrl))
    const myTagCount = $derived(meta.tags.filter(tg => tg.mine === 1).length)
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
    // Merge links from BOTH card.json creator_notes AND RisuRealm list description (e.g. image module links)
    const mergedLinks = $derived.by(() => {
        const seen = new Map<string, { href: string, host: string }>()
        for (const l of [...(info?.links ?? []), ...previewLinks]) {
            if (!seen.has(l.href)) seen.set(l.href, l)
        }
        return Array.from(seen.values())
    })
    const botTypeLabel = $derived.by(() => {
        const bt = info?.analysis?.botType
        if (bt === 'simulation') return t('시뮬레이션봇', 'Simulation')
        if (bt === 'multi') return t('다인봇', 'Multi-char')
        return t('단일봇', 'Single')
    })
    const heavinessLabel = $derived.by(() => {
        const h = info?.techProfile?.heaviness
        if (h === 'heavy') return t('무거움', 'Heavy')
        if (h === 'medium') return t('보통', 'Medium')
        return t('가벼움', 'Light')
    })
    function warningLabel(code: string) {
        if (code === 'lowLevelAccess') return t('고급 접근(Low-Level) 요구', 'Requires Low-Level Access')
        if (code === 'heavyAssets') return t('대량 에셋 (모바일 메모리 주의)', 'Many assets (mobile memory)')
        if (code === 'heavyTokens') return t('초기 프롬프트 토큰 큼', 'High base token load')
        if (code === 'luaScript') return t('Lua 스크립트 포함', 'Includes Lua scripts')
        return code
    }

    function commitMeta(id: string, next: SidecarCardMeta) {
        if (item.id === id) meta = next
        if (!hasSidecar) {
            writeLocalCardMeta(id, next)
        }
        onMetaChange?.(id, next)
    }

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
        if (!hasSidecar) {
            meta = { ...emptyMeta(), ...readLocalMeta()[item.id] }
            return
        }
        sidecarBusy = true
        void fetchRecommendations(sidecarUrl, item.id, signal).then(ids => {
            if (!signal?.aborted) recIds = ids
        }).catch(() => {})
        try {
            const batch = await fetchBatchMeta(sidecarUrl, [item.id], signal)
            if (!signal?.aborted) {
                meta = { ...emptyMeta(), ...(batch[item.id] ?? {}) }
            }
        } catch {
            if (!signal?.aborted) sidecarNotice = t('추천과 태그를 불러오지 못했어요.', 'Could not load recommendations and tags.')
        } finally {
            sidecarBusy = false
        }
    }

    async function toggleRecommend() {
        const id = item.id
        if (sidecarBusy) return
        const baseMeta = $state.snapshot(meta)
        const nextActive = !baseMeta.myRecommend
        sidecarBusy = true
        sidecarNotice = ''
        try {
            if (hasSidecar) {
                const res = await voteRecommend(sidecarUrl, id, nextActive)
                commitMeta(id, { ...baseMeta, recommends: res.recommends, myRecommend: res.myRecommend })
            } else {
                const count = Math.max(0, (baseMeta.recommends ?? 0) + (nextActive ? 1 : -1))
                commitMeta(id, { ...baseMeta, recommends: count, myRecommend: nextActive })
            }
        } catch {
            if (item.id === id) sidecarNotice = t('추천 반영에 실패했어요.', 'Could not save recommendation.')
        } finally {
            sidecarBusy = false
        }
    }

    function applyLocalTagVote(tagsIn: SidecarCardMeta['tags'], cleaned: string, nextVote: 1 | 0) {
        const tags = tagsIn.map(x => ({ ...x }))
        const idx = tags.findIndex(x => x.tag.toLowerCase() === cleaned)
        if (idx >= 0) {
            tags[idx].up = Math.max(0, tags[idx].up + (nextVote === 1 ? 1 : -1))
            tags[idx].mine = nextVote
            if (tags[idx].up === 0) tags.splice(idx, 1)
        } else if (nextVote === 1) {
            tags.push({ tag: cleaned, up: 1, down: 0, mine: 1 })
        }
        tags.sort((a, b) => b.up - a.up)
        return tags
    }

    async function addOrAgreeTag(rawTag: string, forceAdd = false) {
        const id = item.id
        const cleaned = rawTag.trim().replace(/^#+/, '').toLowerCase().slice(0, 32)
        if (!cleaned || sidecarBusy) return
        const baseMeta = $state.snapshot(meta)
        const existing = baseMeta.tags.find(x => x.tag.toLowerCase() === cleaned)
        const currentMine = existing?.mine === 1
        const nextVote: 1 | 0 = (forceAdd && !currentMine) ? 1 : (currentMine ? 0 : 1)
        if (nextVote === 1 && !currentMine && baseMeta.tags.filter(tg => tg.mine === 1).length >= MAX_USER_TAGS_PER_CARD) {
            sidecarNotice = t(`한 봇당 최대 ${MAX_USER_TAGS_PER_CARD}개까지만 태그를 달 수 있어요.`, `You can add up to ${MAX_USER_TAGS_PER_CARD} tags per bot.`)
            return
        }
        sidecarBusy = true
        sidecarNotice = ''
        try {
            if (hasSidecar) {
                const tags = await voteTag(sidecarUrl, id, cleaned, nextVote)
                commitMeta(id, { ...baseMeta, tags })
            } else {
                const tags = applyLocalTagVote(baseMeta.tags, cleaned, nextVote)
                commitMeta(id, { ...baseMeta, tags })
            }
            if (forceAdd && item.id === id) newTag = ''
        } catch {
            if (item.id === id) sidecarNotice = t('태그 반영에 실패했어요. (최대 5개 제한)', 'Could not save tag (max 5 per card).')
        } finally {
            sidecarBusy = false
        }
    }

    async function toggleFlagWithTag(tagName: string, flag: 'nsfw_unflagged' | 'broken_link') {
        const id = item.id
        if (sidecarBusy) return
        const baseMeta = $state.snapshot(meta)
        const cleaned = tagName.trim().toLowerCase()
        const tagMine = baseMeta.tags.some(tg => tg.tag.toLowerCase() === cleaned && tg.mine === 1)
        const flagMine = (baseMeta.myFlags ?? []).includes(flag)
        const nextActive = !(tagMine || flagMine)
        const nextVote: 1 | 0 = nextActive ? 1 : 0
        const currentMineCount = baseMeta.tags.filter(tg => tg.mine === 1).length
        const shouldVoteTag = (nextActive && !tagMine && currentMineCount < MAX_USER_TAGS_PER_CARD) || (!nextActive && tagMine)
        sidecarBusy = true
        sidecarNotice = ''
        try {
            let nextTags = baseMeta.tags
            let nextFlags = baseMeta.flags
            if (hasSidecar) {
                if (shouldVoteTag) {
                    nextTags = await voteTag(sidecarUrl, id, cleaned, nextVote)
                }
                nextFlags = await voteFlag(sidecarUrl, id, flag, nextActive)
            } else {
                if (shouldVoteTag) {
                    nextTags = applyLocalTagVote(baseMeta.tags, cleaned, nextVote)
                }
                nextFlags = { ...baseMeta.flags, [flag]: Math.max(0, (baseMeta.flags[flag] ?? 0) + (nextActive ? 1 : -1)) }
            }
            const myFlags = nextActive
                ? [...new Set([...(baseMeta.myFlags ?? []), flag])]
                : (baseMeta.myFlags ?? []).filter(f => f !== flag)
            commitMeta(id, { ...baseMeta, tags: nextTags, flags: nextFlags, myFlags })
        } catch {
            if (item.id === id) sidecarNotice = t('신고 반영에 실패했어요.', 'Could not update flag.')
        } finally {
            sidecarBusy = false
        }
    }

    async function rateCompat(model: CompatModel, rating: CompatRating) {
        const id = item.id
        if (!hasSidecar || sidecarBusy) return
        const baseMeta = $state.snapshot(meta)
        sidecarBusy = true
        try {
            const compat = await voteCompat(sidecarUrl, id, model, rating)
            commitMeta(id, { ...baseMeta, compat })
        } catch {
            if (item.id === id) sidecarNotice = t('모델 궁합 투표에 실패했어요.', 'Could not save compatibility vote.')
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
        {#if cover || onBookmark}
            <div class="cover-wrap">
                {#if cover && broken !== cover}
                <a class="cover-zoom" href={cover} target="_blank" rel="noreferrer" title={t('원본 썸네일 보기', 'View full thumbnail')}>
                    <img src={cover} alt="" decoding="async" referrerpolicy="no-referrer" onerror={() => broken = cover}/>
                </a>
                {:else}
                    <div class="cover-placeholder" aria-hidden="true">{Array.from(info?.name || item.name)[0]}</div>
                {/if}
                {#if bookmarked && onEditCover}
                    <button type="button" class="rr-button change-cover" onclick={onEditCover}><Image size={14}/>{t('썸네일 변경', 'Thumbnail')}</button>
                {/if}
                {#if onBookmark}
                    <button type="button" class="rr-heart" aria-pressed={bookmarked} title={t('좋아요(북마크)', 'Favorite')} aria-label={t('좋아요', 'Favorite')} onclick={onBookmark}>
                        <Heart size={16}/>
                    </button>
                {/if}
            </div>
        {/if}
        <div class="headline-info">
            <h3><a href={cardUrl(item.id)} target="_blank" rel="noreferrer">{info?.name || item.name}<ArrowUpRight size={15}/></a></h3>
            {#if creator || info?.version || preview?.download}
                <small>{creator || '—'}{info?.version ? ' · ' + info.version : ''}
                    {#if preview?.download} · {t('다운로드', 'Downloads')} {preview.download}{/if}
                </small>
            {/if}
            {#if beta}
                <div class="rr-row" style="margin-top:8px">
                    <button type="button" class="rr-button rec-btn" aria-pressed={!!meta.myRecommend} onclick={toggleRecommend} disabled={sidecarBusy}>
                        <ThumbsUp size={14}/>{t('유저 추천', 'Recommend')} · {meta.recommends ?? 0}
                    </button>
                    {#if isCommunityNsfw(meta)}<span class="rr-warn">NSFW</span>{/if}
                    {#if isCommunityBroken(meta)}<span class="rr-warn">{t('고장난 봇', 'Broken')}</span>{/if}
                </div>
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
                <details open={expanded}><summary>{t('제작자 설명 (목록 요약)', 'Creator notes (list preview)')}</summary><div class="rr-md">{@html renderMarkdown(previewDesc)}</div></details>
            {/if}
        {/if}
    {:else if info}
        <dl>
            <div><dt>{t('첫 메시지', 'Greetings')}</dt><dd>{info.greetings}</dd></div>
            <div><dt>{t('에셋', 'Assets')}</dt><dd>{info.assets}</dd></div>
            <div><dt>{t('로어북 항목', 'Lore entries')}</dt><dd>{info.lore}</dd></div>
        </dl>
        {#if info.analysis}
            <div class="analysis-bar">
                <span class="analysis-pill">{botTypeLabel}</span>
                <span class="analysis-pill">{t(`인물 약 ${info.analysis.characterCount}명`, `~${info.analysis.characterCount} char(s)`)}</span>
                {#if info.analysis.emotionsPerChar > 0}
                    <span class="analysis-pill">{t(`인당 감정 약 ${info.analysis.emotionsPerChar}개`, `~${info.analysis.emotionsPerChar} emotions/char`)}</span>
                {/if}
                {#if info.analysis.outfitsPerChar > 0}
                    <span class="analysis-pill">{t(`인당 복장 약 ${info.analysis.outfitsPerChar}종`, `~${info.analysis.outfitsPerChar} outfits/char`)}</span>
                {/if}
                {#if info.techProfile}
                    <span class="analysis-pill tech-weight" data-weight={info.techProfile.heaviness}>
                        {heavinessLabel} · ~{info.techProfile.estimatedTokens.toLocaleString()} tok
                    </span>
                    {#if info.techProfile.regexCount > 0}
                        <span class="analysis-pill tech-chip">Regex {info.techProfile.regexCount}</span>
                    {/if}
                    {#if info.techProfile.hasLua}
                        <span class="analysis-pill tech-chip">Lua</span>
                    {:else if info.techProfile.triggerCount > 0}
                        <span class="analysis-pill tech-chip">Trigger {info.techProfile.triggerCount}</span>
                    {/if}
                    {#if info.techProfile.hasBackgroundHtml}
                        <span class="analysis-pill tech-chip">{t('배경 HTML', 'BG HTML')}</span>
                    {/if}
                    {#if info.techProfile.hasCbs}
                        <span class="analysis-pill tech-chip">CBS</span>
                    {/if}
                {/if}
            </div>
            {#if info.techProfile?.warnings.length}
                <div class="tech-warnings">
                    {#each info.techProfile.warnings as w}
                        <span class="rr-warn">{warningLabel(w)}</span>
                    {/each}
                </div>
            {/if}
            {#if info.analysis.detectedOutfits.length || info.analysis.detectedEmotions.length || info.analysis.detectedNames.length}
                <details class="analysis-sub"><summary>{t('인물·감정·복장 상세', 'Characters, emotions and outfits')}</summary>
                    {#if info.analysis.detectedNames.length}
                        <small>{t('감지된 인물', 'Detected characters')}: {info.analysis.detectedNames.join(', ')}</small>
                    {/if}
                    {#if info.analysis.detectedEmotions.length}
                        <small>{t('감지된 감정', 'Detected emotions')} · {info.analysis.detectedEmotions.join(', ')}</small>
                    {/if}
                    {#if info.analysis.detectedOutfits.length}
                        <small>{t('감지된 복장', 'Detected outfits')}: {info.analysis.detectedOutfits.join(', ')}</small>
                    {/if}
                </details>
            {/if}
        {/if}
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
        {#if mergedLinks.length}
            <div class="rr-row">
                <small>{t('외부 링크', 'Links')}</small>
                {#each mergedLinks as link}
                    <a class="rr-button" href={link.href} target="_blank" rel="noreferrer" title={link.href}>{link.host}<ArrowUpRight size={14}/></a>
                {/each}
            </div>
        {/if}
        {#if info.notes}
            <details open={expanded}><summary>{t('제작자 설명', 'Creator notes')}</summary><div class="rr-md">{@html renderMarkdown(info.notes)}</div></details>
        {/if}
        {#if previewDesc && (!info.notes || (previewLinks.length > 0 && !info.links.some(l => l.href === previewLinks[0].href)))}
            <details open={!info.notes}><summary>{t('RisuRealm 게시 설명', 'RisuRealm page description')}</summary><div class="rr-md">{@html renderMarkdown(previewDesc)}</div></details>
        {/if}
    {:else}
        <small role="status">{t('공개 카드 정보 읽는 중…', 'Loading public card details…')}</small>
    {/if}

    {#if beta}
        <section class="sidecar-box" aria-label={t('유저 태그 및 커뮤니티', 'User tags & community')}>
            <div class="rr-row">
                <strong>{t('유저 태그', 'User tags')} <small>({myTagCount}/{MAX_USER_TAGS_PER_CARD})</small></strong>
                <div class="rr-spacer"></div>
                <button type="button" class="rr-button flag-btn" disabled={sidecarBusy} aria-pressed={meta.tags.some(tg => /^nsfw$/i.test(tg.tag) && tg.mine === 1) || (meta.myFlags ?? []).includes('nsfw_unflagged')}
                    onclick={() => void toggleFlagWithTag('nsfw', 'nsfw_unflagged')}>
                    <ShieldAlert size={13}/>NSFW ({Math.max(meta.flags.nsfw_unflagged, meta.tags.find(tg => /^nsfw$/i.test(tg.tag))?.up ?? 0)})
                </button>
                <button type="button" class="rr-button flag-btn" disabled={sidecarBusy} aria-pressed={meta.tags.some(tg => /^(?:고장|broken)$/i.test(tg.tag) && tg.mine === 1) || (meta.myFlags ?? []).includes('broken_link')}
                    onclick={() => void toggleFlagWithTag('고장', 'broken_link')}>
                    <Wrench size={13}/>{t('고장', 'Broken')} ({Math.max(meta.flags.broken_link, meta.tags.find(tg => /^(?:고장|broken)$/i.test(tg.tag))?.up ?? 0)})
                </button>
            </div>
            <div class="vote-tags">
                {#each meta.tags as tg}
                    <span class="vote-pill">
                        <button type="button" class="tag-jump" onclick={() => tag(tg.tag)}>#{tg.tag}</button>
                        <button type="button" class="agree-btn" disabled={sidecarBusy} aria-pressed={tg.mine === 1} onclick={() => addOrAgreeTag(tg.tag)}>
                            <Check size={12}/>{t('동의', 'Agree')} {tg.up}
                        </button>
                    </span>
                {:else}
                    <small>{t('아직 유저 태그가 없어요. 봇당 최대 5개까지 직접 달 수 있어요!', 'No user tags yet. Add up to 5 tags per bot!')}</small>
                {/each}
            </div>
            <form class="rr-row" onsubmit={e => { e.preventDefault(); void addOrAgreeTag(newTag, true) }}>
                <input type="text" maxlength="32" bind:value={newTag} disabled={myTagCount >= MAX_USER_TAGS_PER_CARD}
                    placeholder={myTagCount >= MAX_USER_TAGS_PER_CARD ? t('이 봇에는 최대 5개까지 등록했어요', 'Reached 5 tags limit') : t('태그 입력 (예: 순애, 시뮬, 상태창)', 'Add tag (e.g. romance, sim)')} />
                <button class="rr-button" disabled={!newTag.trim() || sidecarBusy || myTagCount >= MAX_USER_TAGS_PER_CARD}>{t('태그 추가', 'Add tag')}</button>
            </form>

            {#if hasSidecar}
                <details>
                    <summary>{t('모델별 궁합 투표 (ProtonDB 스타일)', 'Model compatibility votes')}</summary>
                    <div class="compat-list">
                        {#each COMPAT_MODELS as model}
                            {@const row = meta.compat.find(c => c.model === model) ?? { model, great: 0, ok: 0, poor: 0 }}
                            <div class="compat-row">
                                <span class="compat-model">{model.toUpperCase()}</span>
                                <button type="button" disabled={sidecarBusy} aria-pressed={row.mine === 'great'} onclick={() => rateCompat(model, 'great')}>{t('최고', 'Great')} {row.great}</button>
                                <button type="button" disabled={sidecarBusy} aria-pressed={row.mine === 'ok'} onclick={() => rateCompat(model, 'ok')}>{t('무난', 'OK')} {row.ok}</button>
                                <button type="button" disabled={sidecarBusy} aria-pressed={row.mine === 'poor'} onclick={() => rateCompat(model, 'poor')}>{t('아쉬움', 'Poor')} {row.poor}</button>
                            </div>
                        {/each}
                    </div>
                </details>
            {/if}

            {#if recIds.length}
                <div class="rec-row">
                    <small>{t('이 봇을 찜한 사람들이 함께 고른 봇', 'Also favorited by readers')}</small>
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
    .headline { display:flex; align-items:flex-start; gap:18px; flex-wrap:wrap }
    .cover-wrap .change-cover { position:absolute; left:8px; bottom:8px; padding:0 7px; gap:4px; height:32px; font-size:11px; border-radius:16px; background:var(--panel) }
    .cover-wrap { position:relative; flex:none }
    .cover-placeholder { width:clamp(158px,28vw,228px); aspect-ratio:1/1.2; border-radius:14px; background:var(--cover-bg); color:var(--accent); display:grid; place-items:center; font-size:36px }
    .rr-md :global(pre) { overflow:auto; padding:10px; background:var(--panel-2); border-radius:8px }
    .rr-md :global(ul) { list-style:disc }
    .rr-md :global(ol) { list-style:decimal }
    .rr-md :global(table) { display:block; overflow:auto; border-collapse:collapse }
    .rr-md :global(:is(th,td)) { padding:4px 8px; border:1px solid var(--line) }
    .cover-zoom { flex:none; display:block }
    .rr-md { padding-top:8px; line-height:1.7; color:var(--text-2); font-size:13.5px; overflow-wrap:anywhere }
    .rr-md :global(h4), .rr-md :global(h5), .rr-md :global(h6) { margin:12px 0 6px; color:var(--text); font-weight:700; line-height:1.35 }
    .rr-md :global(h4) { font-size:16px }
    .rr-md :global(h5) { font-size:14.5px }
    .rr-md :global(p) { margin:6px 0 }
    .rr-md :global(ul), .rr-md :global(ol) { margin:6px 0; padding-left:20px }
    .rr-md :global(li) { margin:3px 0 }
    .rr-md :global(blockquote) { margin:8px 0; padding:6px 12px; border-left:3px solid var(--accent); background:var(--panel-2); border-radius:0 8px 8px 0 }
    .rr-md :global(code) { padding:1px 5px; border-radius:5px; background:var(--panel-2); font-size:12px }
    .rr-md :global(hr) { border:0; border-top:1px solid var(--line); margin:10px 0 }
    .rr-md :global(a) { color:var(--accent); text-decoration:underline; display:inline }
    .headline img { width:clamp(158px,28vw,228px); aspect-ratio:1/1.2; object-fit:cover; object-position:center 22%; border-radius:14px; display:block; border:1px solid var(--line); box-shadow:var(--shadow-sm); transition:transform 0.25s var(--ease) }
    .cover-zoom:hover img { transform:scale(1.025) }
    .headline-info { flex:1; min-width:180px }
    .headline h3 { margin:0 0 4px; font-size:20px; color:var(--text) }
    .headline a { text-align:left }
    .rec-btn[aria-pressed="true"] { background:var(--accent); border-color:var(--accent); color:#fff }
    dl { display:grid; grid-template-columns:repeat(3,1fr); margin:6px 0; border-block:1px solid var(--line); text-align:center; padding:9px 0 }
    dt { color:var(--dim); font-size:12px }
    dd { margin:0; font-size:17px; color:var(--accent); font-weight:750 }
    .analysis-bar { display:flex; flex-wrap:wrap; gap:6px; margin-top:6px }
    .analysis-pill { font-size:12px; padding:3px 10px; border-radius:999px; background:var(--accent-soft); border:1px solid var(--accent-border); color:var(--on); font-weight:580 }
    .analysis-pill.tech-chip { background:var(--panel-2); border-color:var(--line); color:var(--text-2) }
    .analysis-pill.tech-weight[data-weight="light"] { background:rgba(16,185,129,0.12); border-color:rgba(16,185,129,0.35); color:#10b981 }
    .analysis-pill.tech-weight[data-weight="medium"] { background:rgba(245,158,11,0.14); border-color:rgba(245,158,11,0.35); color:#d97706 }
    .analysis-pill.tech-weight[data-weight="heavy"] { background:rgba(239,68,68,0.14); border-color:rgba(239,68,68,0.38); color:#ef4444 }
    .tech-warnings { display:flex; flex-wrap:wrap; gap:5px; margin-top:4px }
    .analysis-sub small { display:block; margin-top:8px }
    summary { cursor:pointer; color:var(--accent); font-weight:600 }
    .assets-box { margin-top:4px }
    .asset-chips { display:flex; flex-wrap:wrap; gap:5px; padding-top:8px }
    .asset-chips span { font-size:12px; padding:2px 9px; border-radius:999px; background:var(--panel-2); border:1px solid var(--line); color:var(--text-2) }
    .sidecar-box { margin-top:10px; padding-top:12px; border-top:1px solid var(--line); display:flex; flex-direction:column; gap:9px }
    .vote-tags { display:flex; flex-wrap:wrap; gap:6px }
    .vote-pill { display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:999px; border:1px solid var(--line); font-size:12px; background:var(--panel-2); color:var(--text) }
    .vote-pill button { background:none; border:0; color:inherit; cursor:pointer; padding:1px 4px; font-size:12px }
    .vote-pill .agree-btn { border-left:1px solid var(--line); padding-left:6px; color:var(--dim) }
    .vote-pill .agree-btn[aria-pressed="true"] { color:var(--accent); font-weight:700 }
    .flag-btn { font-size:12px; padding:3px 8px }
    .compat-list { display:flex; flex-direction:column; gap:6px; padding-top:8px }
    .compat-row { display:flex; align-items:center; gap:6px; flex-wrap:wrap }
    .compat-model { min-width:74px; font-size:12px; font-weight:700; color:var(--dim) }
    .compat-row button { font-size:12px; padding:3px 9px; border-radius:8px; border:1px solid var(--line); background:var(--panel); color:var(--text-2); cursor:pointer }
    .compat-row button[aria-pressed="true"] { border-color:var(--accent); background:var(--accent-soft); color:var(--on); font-weight:650 }
    .rec-row { display:flex; flex-direction:column; gap:4px }
</style>
