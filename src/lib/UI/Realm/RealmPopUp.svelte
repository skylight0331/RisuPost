<script lang="ts">
    import BanIcon from '@lucide/svelte/icons/ban'
    import BookIcon from '@lucide/svelte/icons/book'
    import FlagIcon from '@lucide/svelte/icons/flag'
    import PaperclipIcon from '@lucide/svelte/icons/paperclip'
    import { ArrowLeft, ArrowRight, Heart, Bookmark, Check, Download as DownloadIcon, ExternalLink, Image as ImageIcon, MessageCircle, RefreshCw, ShieldAlert, Smile as SmileIcon, ThumbsUp, Trash2 as TrashIcon, Wrench, X as XIcon } from '../../Region/icons'
    import { language } from "src/lang";
    import { alertConfirm, alertInput, alertNormal, notifyInfo } from "src/ts/alert";
    import { hubURL, type hubType, downloadRisuHub, getRealmInfo, updateInstalledFromRisuHub } from "src/ts/characterCards";
    import { DBState, alertStore } from 'src/ts/stores.svelte';
    import RealmLicense from "./RealmLicense.svelte";
    import MultiLangDisplay from "../GUI/MultiLangDisplay.svelte";
    import { tooltip } from "src/ts/gui/tooltip";
    import { addBlockedRealmCreator } from "src/ts/realmBlocking";
    import { changeChar } from 'src/ts/characters'
    import { cardUrl, externalLinks } from '../../Region/search'
    import { realmImage } from 'src/ts/realmClient'
    import { loadOverview, type summarizeCard } from '../../Region/overview'
    import { renderMarkdown } from '../../Region/markdown'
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
    } from '../../Region/sidecar'

    interface Props {
        openedData: hubType;
        onBlock?: (creatorId: string) => void;
        onMove?: (direction: number) => void
        onTag?: (name: string) => void
        localCover?: string
        favorite?: boolean
        onFavorite?: (item: hubType) => void
        onBookmark?: (item: hubType) => void
        sidecarUrl?: string
        onMetaChange?: (id: string, meta: SidecarCardMeta) => void
        installedAt?: number
    }

    let { openedData = $bindable(), onBlock = () => {}, onMove, onTag, onBookmark, onFavorite, localCover, favorite = false, sidecarUrl = '', onMetaChange, installedAt }: Props = $props();
    const ko = $derived(DBState.db.language === 'ko')
    const t = (kr: string, en: string) => ko ? kr : en
    import { localThumbnail } from '../../Region/thumbnail.svelte'
    const custom = localThumbnail(() => localCover)
    const thumbnail = $derived(custom.src || realmImage(hubURL, openedData?.img))

    let info = $state.raw<ReturnType<typeof summarizeCard> | null>(null)
    let infoLoading = $state(false)
    const emptyMeta = (): SidecarCardMeta => ({ tags: [], flags: { nsfw_unflagged: 0, broken_link: 0 }, myFlags: [], compat: [], recommends: 0, myRecommend: false })
    let meta = $state<SidecarCardMeta>(emptyMeta())
    let recIds = $state<string[]>([])
    let newTag = $state('')
    let sidecarBusy = $state(false)
    let sidecarNotice = $state('')

    const hasSidecar = $derived(!!sidecarBase(sidecarUrl))
    const myTagCount = $derived(meta.tags.filter(tg => tg.mine === 1).length)
    const links = $derived.by(() => {
        const seen = new Map<string, { href: string, host: string }>()
        for (const l of [...externalLinks(openedData?.desc || ''), ...(info?.links ?? [])]) {
            if (!seen.has(l.href)) seen.set(l.href, l)
        }
        return Array.from(seen.values())
    })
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
    const installedChar = $derived(installedAt !== undefined ? DBState.db.characters[installedAt] : undefined)
    const installedVersion = $derived(
        installedChar && installedChar.type === 'character'
            ? String(installedChar.characterVersion || (installedChar.extentions as Record<string, unknown> | undefined)?.risuRealmVersion || '').trim()
            : ''
    )
    const remoteVersion = $derived(String(info?.version || '').trim())
    const hasNewVersion = $derived(
        installedAt !== undefined && !!remoteVersion && !!installedVersion && remoteVersion !== installedVersion
    )
    let updatingBot = $state(false)

    async function handleUpdateInstalledBot() {
        if (installedAt === undefined || updatingBot) return
        const card = openedData
        const idx = installedAt
        const versionNote = hasNewVersion
            ? t(`\n버전 변경: ${installedVersion} → ${remoteVersion}`, `\nVersion: ${installedVersion} → ${remoteVersion}`)
            : ''
        const msg = t(
            `설치된 봇을 RisuRealm 최신 버전으로 업데이트할까요?${versionNote}\n대화 기록·기억·채팅 폴더·모듈 연결은 모두 그대로 유지됩니다.`,
            `Update this installed bot from RisuRealm?${versionNote}\nYour chats, memories, folders, and module links stay untouched.`
        )
        if (!await alertConfirm(msg)) return
        if (openedData !== card) return
        updatingBot = true
        try {
            const ok = await updateInstalledFromRisuHub(card.id, idx, {
                creator: card.creator,
                remoteVersion: remoteVersion || undefined,
            })
            if (ok && openedData === card) openedData = null
        } finally {
            updatingBot = false
        }
    }

    function commitMeta(id: string, next: SidecarCardMeta) {
        if (openedData?.id === id) meta = next
        if (!hasSidecar) writeLocalCardMeta(id, next)
        onMetaChange?.(id, next)
    }

    $effect(() => {
        const id = openedData?.id
        if (!id) return
        info = null
        infoLoading = true
        recIds = []
        sidecarNotice = ''
        newTag = ''
        const ac = new AbortController()
        const timer = setTimeout(() => ac.abort(), 18000)
        void loadOverview(id, ac.signal).then(res => {
            if (!ac.signal.aborted && openedData?.id === id) info = res
        }).catch(() => {}).finally(() => {
            clearTimeout(timer)
            if (!ac.signal.aborted) infoLoading = false
        })

        const base = sidecarBase(sidecarUrl)
        if (!base) {
            meta = { ...emptyMeta(), ...readLocalMeta()[id] }
        } else {
            meta = emptyMeta()
            void fetchBatchMeta(base, [id], ac.signal).then(batch => {
                if (!ac.signal.aborted && openedData?.id === id) {
                    meta = { ...emptyMeta(), ...(batch[id] ?? {}) }
                }
            }).catch(() => {})
            void fetchRecommendations(base, id, ac.signal).then(ids => {
                if (!ac.signal.aborted && openedData?.id === id) recIds = ids
            }).catch(() => {})
        }
        return () => { clearTimeout(timer); ac.abort() }
    })

    async function toggleRecommend() {
        const id = openedData?.id
        if (!id || sidecarBusy) return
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
            if (openedData?.id === id) sidecarNotice = t('추천 반영에 실패했어요.', 'Could not save recommendation.')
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
        const id = openedData?.id
        const cleaned = rawTag.trim().replace(/^#+/, '').toLowerCase().slice(0, 32)
        if (!id || !cleaned || sidecarBusy) return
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
            if (forceAdd && openedData?.id === id) newTag = ''
        } catch {
            if (openedData?.id === id) sidecarNotice = t('태그 반영에 실패했어요. (최대 5개 제한)', 'Could not save tag (max 5 per card).')
        } finally {
            sidecarBusy = false
        }
    }

    async function toggleFlagWithTag(tagName: string, flag: 'nsfw_unflagged' | 'broken_link') {
        const id = openedData?.id
        if (!id || sidecarBusy) return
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
            if (openedData?.id === id) sidecarNotice = t('신고 반영에 실패했어요.', 'Could not update flag.')
        } finally {
            sidecarBusy = false
        }
    }

    async function rateCompat(model: CompatModel, rating: CompatRating) {
        const id = openedData?.id
        if (!id || !hasSidecar || sidecarBusy) return
        const baseMeta = $state.snapshot(meta)
        sidecarBusy = true
        try {
            const compat = await voteCompat(sidecarUrl, id, model, rating)
            commitMeta(id, { ...baseMeta, compat })
        } catch {
            if (openedData?.id === id) sidecarNotice = t('모델 궁합 투표에 실패했어요.', 'Could not save compatibility vote.')
        } finally {
            sidecarBusy = false
        }
    }
    function key(e: KeyboardEvent) {
        if ($alertStore.type !== 'none' || document.querySelector('dialog[open]')) return
        if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement)?.closest?.('input,textarea,[contenteditable]')) return
        if (e.key === 'Escape') openedData = null
        if (e.key === 'ArrowLeft') onMove?.(-1)
        if (e.key === 'ArrowRight') onMove?.(1)
    }
</script>

<svelte:window onkeydown={key}/>
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div class="rp-backdrop" role="button" tabindex="0" onclick={() => { openedData = null }}>
    <div class="rp-dialog" role="dialog" aria-modal="true" tabindex="-1" aria-label={openedData.name} onclick={(e) => e.stopPropagation()}>
        <div class="rp-head">
            <div class="rp-title-wrap">
                <h2 class="rp-title">{openedData.name}</h2>
                <div class="rp-sub">
                    {#if openedData.authorname}
                        <span>{ko ? `제작: ${openedData.authorname}` : `Made by ${openedData.authorname}`}</span>
                    {/if}
                    {#if info?.version}
                        <span>· {info.version}</span>
                    {/if}
                    {#if hasNewVersion}
                        <span class="rp-update-badge">{t(`새 버전 감지 (${installedVersion} → ${remoteVersion})`, `Update available (${installedVersion} → ${remoteVersion})`)}</span>
                    {/if}
                    {#if openedData.original}
                        <button type="button" class="rp-fork" onclick={() => {
                            const original = openedData.original
                            openedData = null
                            if (original) void getRealmInfo(original)
                        }}>{ko ? '원본 보기' : 'Forked'}</button>
                    {/if}
                </div>
                <div class="rp-rec-row">
                    <button type="button" class="rp-rec-btn" aria-pressed={!!meta.myRecommend} disabled={sidecarBusy} onclick={toggleRecommend}>
                        <ThumbsUp size={13}/>{t('유저 추천', 'Recommend')} · {meta.recommends ?? 0}
                    </button>
                    {#if isCommunityNsfw(meta)}<span class="rp-warn">NSFW</span>{/if}
                    {#if isCommunityBroken(meta)}<span class="rp-warn">{t('고장난 봇', 'Broken')}</span>{/if}
                </div>
            </div>
            {#if onMove}
                <button class="rp-close" aria-label={ko ? '이전 캐릭터' : 'Previous character'} onclick={() => onMove(-1)}><ArrowLeft size={17}/></button>
                <button class="rp-close" aria-label={ko ? '다음 캐릭터' : 'Next character'} onclick={() => onMove(1)}><ArrowRight size={17}/></button>
            {/if}
            <button type="button" class="rp-close" aria-label={ko ? '닫기' : 'Close'} onclick={() => { openedData = null }}>
                <XIcon size={18} />
            </button>
        </div>

        <div class="rp-content">
            <div class="rp-thumb-box">
                {#if DBState.db.hideAllImages || !thumbnail}
                    <div class="rp-thumb-fallback">?</div>
                {:else}
                    <a class="rp-thumb-zoom" href={thumbnail} target="_blank" rel="noreferrer" title={t('원본 썸네일 보기', 'View full thumbnail')}>
                        <img class="rp-thumb" alt={openedData.name} src={thumbnail} referrerpolicy="no-referrer" />
                    </a>
                {/if}
                {#if onFavorite}
                    <button type="button" class="rp-heart" aria-label={ko ? '좋아요' : 'Favorite'} aria-pressed={favorite} onclick={() => onFavorite(openedData)}>
                        <Heart size={16} fill={favorite ? 'currentColor' : 'none'}/>
                    </button>
                {/if}
            </div>
            <div class="rp-desc">
                <MultiLangDisplay value={openedData.desc} markdown={true} />
            </div>
        </div>

        {#if info}
            <div class="rp-stats">
                <div><span>{t('첫 메시지', 'Greetings')}</span><strong>{info.greetings}</strong></div>
                <div><span>{t('에셋', 'Assets')}</span><strong>{info.assets}</strong></div>
                <div><span>{t('로어북 항목', 'Lore entries')}</span><strong>{info.lore}</strong></div>
            </div>
            {#if info.analysis}
                <div class="rp-analysis">
                    <span class="rp-pill">{botTypeLabel}</span>
                    <span class="rp-pill">{t(`인물 약 ${info.analysis.characterCount}명`, `~${info.analysis.characterCount} char(s)`)}</span>
                    {#if info.analysis.emotionsPerChar > 0}
                        <span class="rp-pill">{t(`인당 감정 약 ${info.analysis.emotionsPerChar}개`, `~${info.analysis.emotionsPerChar} emotions/char`)}</span>
                    {/if}
                    {#if info.analysis.outfitsPerChar > 0}
                        <span class="rp-pill">{t(`인당 복장 약 ${info.analysis.outfitsPerChar}종`, `~${info.analysis.outfitsPerChar} outfits/char`)}</span>
                    {/if}
                    {#if info.techProfile}
                        <span class="rp-pill rp-weight" data-weight={info.techProfile.heaviness}>
                            {heavinessLabel} · ~{info.techProfile.estimatedTokens.toLocaleString()} tok
                        </span>
                        {#if info.techProfile.regexCount > 0}
                            <span class="rp-pill rp-tech">Regex {info.techProfile.regexCount}</span>
                        {/if}
                        {#if info.techProfile.hasLua}
                            <span class="rp-pill rp-tech">Lua</span>
                        {:else if info.techProfile.triggerCount > 0}
                            <span class="rp-pill rp-tech">Trigger {info.techProfile.triggerCount}</span>
                        {/if}
                        {#if info.techProfile.hasBackgroundHtml}
                            <span class="rp-pill rp-tech">{t('배경 HTML', 'BG HTML')}</span>
                        {/if}
                        {#if info.techProfile.hasCbs}
                            <span class="rp-pill rp-tech">CBS</span>
                        {/if}
                    {/if}
                </div>
                {#if info.techProfile?.warnings.length}
                    <div class="rp-tech-warnings">
                        {#each info.techProfile.warnings as w}
                            <span class="rp-warn">{warningLabel(w)}</span>
                        {/each}
                    </div>
                {/if}
                {#if info.analysis.detectedNames.length || info.analysis.detectedEmotions.length || info.analysis.detectedOutfits.length}
                    <details class="rp-details">
                        <summary>{t('인물·감정·복장 상세', 'Characters, emotions and outfits')}</summary>
                        {#if info.analysis.detectedNames.length}<small>{t('감지된 인물', 'Detected characters')}: {info.analysis.detectedNames.join(', ')}</small>{/if}
                        {#if info.analysis.detectedEmotions.length}<small>{t('감지된 감정', 'Detected emotions')}: {info.analysis.detectedEmotions.join(', ')}</small>{/if}
                        {#if info.analysis.detectedOutfits.length}<small>{t('감지된 복장', 'Detected outfits')}: {info.analysis.detectedOutfits.join(', ')}</small>{/if}
                    </details>
                {/if}
            {/if}
            {#if info.assets > 0}
                <details class="rp-details">
                    <summary>{t('에셋 구성 미리보기', 'Asset breakdown')} ({assetSummary || `${info.assets}`})</summary>
                    {#if info.assetNames.length}
                        <div class="rp-asset-chips">
                            {#each info.assetNames as name}<span>{name}</span>{/each}
                            {#if info.assets > info.assetNames.length}<small>+{info.assets - info.assetNames.length} {t('개 더', 'more')}</small>{/if}
                        </div>
                    {:else}
                        <small>{t('이름 메타데이터가 없는 에셋이에요.', 'No asset names in card metadata.')}</small>
                    {/if}
                </details>
            {/if}
            {#if info.notes && info.notes.trim() && info.notes.trim() !== (openedData.desc || '').trim()}
                <details class="rp-details">
                    <summary>{t('카드 내 제작자 노트', 'Embedded creator notes')}</summary>
                    <div class="rp-md">{@html renderMarkdown(info.notes)}</div>
                </details>
            {/if}
        {:else if infoLoading}
            <small class="rp-loading">{t('카드 상세 구성 분석 중…', 'Analyzing card details…')}</small>
        {/if}

        <section class="rp-community" aria-label={t('유저 태그 및 커뮤니티', 'User tags & community')}>
            <div class="rp-community-head">
                <strong>{t('유저 태그', 'User tags')} <small>({myTagCount}/{MAX_USER_TAGS_PER_CARD})</small></strong>
                <div class="rp-community-flags">
                    <button type="button" class="rp-flag-btn" disabled={sidecarBusy} aria-pressed={meta.tags.some(tg => /^nsfw$/i.test(tg.tag) && tg.mine === 1) || (meta.myFlags ?? []).includes('nsfw_unflagged')}
                        onclick={() => void toggleFlagWithTag('nsfw', 'nsfw_unflagged')}>
                        <ShieldAlert size={12}/>NSFW ({Math.max(meta.flags.nsfw_unflagged, meta.tags.find(tg => /^nsfw$/i.test(tg.tag))?.up ?? 0)})
                    </button>
                    <button type="button" class="rp-flag-btn" disabled={sidecarBusy} aria-pressed={meta.tags.some(tg => /^(?:고장|broken)$/i.test(tg.tag) && tg.mine === 1) || (meta.myFlags ?? []).includes('broken_link')}
                        onclick={() => void toggleFlagWithTag('고장', 'broken_link')}>
                        <Wrench size={12}/>{t('고장', 'Broken')} ({Math.max(meta.flags.broken_link, meta.tags.find(tg => /^(?:고장|broken)$/i.test(tg.tag))?.up ?? 0)})
                    </button>
                </div>
            </div>
            <div class="rp-vote-tags">
                {#each meta.tags as tg}
                    <span class="rp-vote-pill">
                        {#if onTag}
                            <button type="button" class="rp-vote-jump" onclick={() => { onTag(tg.tag); openedData = null }}>#{tg.tag}</button>
                        {:else}
                            <span class="rp-vote-jump">#{tg.tag}</span>
                        {/if}
                        <button type="button" class="rp-agree-btn" disabled={sidecarBusy} aria-pressed={tg.mine === 1} onclick={() => addOrAgreeTag(tg.tag)}>
                            <Check size={11}/>{t('동의', 'Agree')} {tg.up}
                        </button>
                    </span>
                {:else}
                    <small class="rp-muted-note">{t('아직 유저 태그가 없어요. 봇당 최대 5개까지 직접 달 수 있어요!', 'No user tags yet. Add up to 5 tags per bot!')}</small>
                {/each}
            </div>
            <form class="rp-tag-form" onsubmit={e => { e.preventDefault(); void addOrAgreeTag(newTag, true) }}>
                <input type="text" maxlength="32" bind:value={newTag} disabled={myTagCount >= MAX_USER_TAGS_PER_CARD}
                    placeholder={myTagCount >= MAX_USER_TAGS_PER_CARD ? t('이 봇에는 최대 5개까지 등록했어요', 'Reached 5 tags limit') : t('태그 입력 (예: 순애, 시뮬, 상태창)', 'Add tag (e.g. romance, sim)')} />
                <button type="submit" class="rp-add-tag" disabled={!newTag.trim() || sidecarBusy || myTagCount >= MAX_USER_TAGS_PER_CARD}>{t('태그 추가', 'Add')}</button>
            </form>
            {#if hasSidecar}
                <details class="rp-details">
                    <summary>{t('모델별 궁합 투표 (ProtonDB 스타일)', 'Model compatibility votes')}</summary>
                    <div class="rp-compat-list">
                        {#each COMPAT_MODELS as model}
                            {@const row = meta.compat.find(c => c.model === model) ?? { model, great: 0, ok: 0, poor: 0 }}
                            <div class="rp-compat-row">
                                <span class="rp-compat-model">{model.toUpperCase()}</span>
                                <button type="button" disabled={sidecarBusy} aria-pressed={row.mine === 'great'} onclick={() => rateCompat(model, 'great')}>{t('최고', 'Great')} {row.great}</button>
                                <button type="button" disabled={sidecarBusy} aria-pressed={row.mine === 'ok'} onclick={() => rateCompat(model, 'ok')}>{t('무난', 'OK')} {row.ok}</button>
                                <button type="button" disabled={sidecarBusy} aria-pressed={row.mine === 'poor'} onclick={() => rateCompat(model, 'poor')}>{t('아쉬움', 'Poor')} {row.poor}</button>
                            </div>
                        {/each}
                    </div>
                </details>
            {/if}
            {#if recIds.length}
                <div class="rp-also">
                    <small>{t('이 봇을 찜한 사람들이 함께 고른 봇', 'Also favorited by readers')}</small>
                    <div class="rp-also-list">
                        {#each recIds.slice(0, 6) as rid}
                            <button type="button" onclick={() => { openedData = null; void getRealmInfo(rid) }}>{rid.slice(0, 12)}…</button>
                        {/each}
                    </div>
                </div>
            {/if}
            {#if sidecarNotice}<small class="rp-muted-note" role="status">{sidecarNotice}</small>{/if}
        </section>

        {#if links.length}
            <div class="rp-links">
                {ko ? '설명에 포함된 외부 링크' : 'Links in description'}
                {#each links as link}
                    <a href={link.href} title={link.href} target="_blank" rel="noreferrer">{link.host}<ExternalLink size={12}/></a>
                {/each}
            </div>
        {/if}
        <RealmLicense license={openedData.license} />

        {#if openedData.tags?.length}
            <div class="rp-tags">
                {#each openedData.tags as tag}
                    {#if onTag}
                        <button type="button" class="rp-tag" onclick={() => { onTag(tag); openedData = null }}>#{tag}</button>
                    {:else}
                        <span class="rp-tag">{tag}</span>
                    {/if}
                {/each}
            </div>
        {/if}

        <div class="rp-meta">
            <span class="rp-pop" use:tooltip={language.popularityLevelDesc}>
                {(language.popularityLevel || (ko ? '다운로드 {}' : 'Downloads {}')).replace('{}', String(openedData.download ?? '—'))}
            </span>
            <span class="rp-meta-icons">
                {#if openedData.hasEmotion}
                    <button type="button" class="rp-meta-btn" onclick={() => notifyInfo(ko ? '감정 이미지가 포함된 캐릭터입니다.' : 'This character includes emotion images')}>
                        <SmileIcon size={15} />
                    </button>
                {/if}
                {#if openedData.hasAsset}
                    <button type="button" class="rp-meta-btn" onclick={() => notifyInfo(ko ? '추가 에셋이 포함된 캐릭터입니다.' : 'This character includes additional assets')}>
                        <ImageIcon size={15} />
                    </button>
                {/if}
                {#if openedData.hasLore}
                    <button type="button" class="rp-meta-btn" onclick={() => notifyInfo(ko ? '로어북이 포함된 캐릭터입니다.' : 'This character includes lorebook')}>
                        <BookIcon size={15} />
                    </button>
                {/if}
            </span>
        </div>

        <div class="rp-foot">
            {#if installedAt !== undefined}
                <button class="rp-primary" onclick={() => { changeChar(installedAt); openedData = null }}>
                    <MessageCircle size={16}/>{ko ? '채팅 열기' : 'Open chat'}
                </button>
                <button type="button" class="rp-secondary" disabled={updatingBot} onclick={handleUpdateInstalledBot}>
                    <RefreshCw size={15}/>
                    <span>{updatingBot ? (ko ? '업데이트 중…' : 'Updating…') : (ko ? '대화 유지하고 업데이트' : 'Update (keep chats)')}</span>
                </button>
            {/if}
            <button type="button" class="rp-primary" onclick={async () => {
                const card = openedData
                if (installedAt !== undefined && !await alertConfirm(ko ? '이미 설치되어 있어요. 별도 사본을 가져올까요?' : 'Already installed. Import another copy?')) return
                if (openedData !== card) return
                void downloadRisuHub(card.id, { creator: card.creator })
                openedData = null
            }}>
                <DownloadIcon size={16} />
                <span>{installedAt !== undefined ? (ko ? '사본 추가' : 'Add copy') : (ko ? '캐릭터 가져오기' : 'Import Character')}</span>
            </button>
            <div class="rp-tools">
                {#if onBookmark}
                    <button type="button" class="rp-tool" title={ko ? '북마크와 메모' : 'Bookmark and notes'} onclick={() => onBookmark(openedData)}>
                        <Bookmark size={16}/>
                    </button>
                {/if}
                <a class="rp-tool" title={ko ? 'RisuRealm에서 보기' : 'View on RisuRealm'} href={cardUrl(openedData.id)} target="_blank" rel="noreferrer"><ExternalLink size={16}/></a>
                <button type="button" class="rp-tool" title={ko ? '링크 복사' : 'Copy link'} onclick={async () => {
                    try { await navigator.clipboard.writeText(cardUrl(openedData.id)) }
                    catch { notifyInfo(ko ? '클립보드에 접근할 수 없어요.' : 'Clipboard unavailable.'); return }
                    notifyInfo(language.clipboardSuccess || (ko ? '링크를 복사했습니다.' : 'Copied link'))
                }}>
                    <PaperclipIcon size={16} />
                </button>
                {#if openedData.creator && (DBState.db.account?.token?.split('-') ?? [])[1] === openedData.creator}
                    <button type="button" class="rp-tool rp-tool-danger" title={ko ? '렐름에서 삭제' : 'Remove from Realm'} onclick={async () => {
                        const card = openedData
                        const conf = await alertConfirm(ko ? '이 캐릭터를 RisuRealm에서 삭제할까요?' : 'Do you want to remove this character from Realm?')
                        if (conf && openedData === card) {
                            const da = await fetch(hubURL + '/hub/remove', {
                                method: 'POST',
                                body: JSON.stringify({ id: openedData.id, token: DBState.db.account?.token })
                            })
                            alertNormal(await da.text())
                        }
                    }}>
                        <TrashIcon size={16} />
                    </button>
                {/if}
                <button type="button" class="rp-tool rp-tool-danger" title={ko ? '신고' : 'Report'} onclick={async () => {
                        const card = openedData
                        const conf = await alertConfirm(ko ? '이 캐릭터를 신고할까요?' : 'Report this character?')
                    if (conf) {
                        const report = await alertInput(ko ? '신고 사유를 입력해 주세요' : 'Write a report text for admin')
                            if (!report || openedData !== card) return
                        const da = await fetch(hubURL + '/hub/report', {
                            method: 'POST',
                            body: JSON.stringify({ id: openedData.id, report })
                        })
                        alertNormal(await da.text())
                    }
                }}>
                    <FlagIcon size={16} />
                </button>
                {#if openedData.creator && (DBState.db.account?.token?.split('-') ?? [])[1] !== openedData.creator}
                    <button type="button" class="rp-tool rp-tool-danger" title={language.blockRealmCreator || (ko ? '제작자 차단' : 'Block creator')} onclick={async () => {
                        const creatorId = openedData.creator
                        if (!creatorId) return
                        const creatorName = openedData.authorname ?? openedData.creatorName ?? creatorId
                        const msg = (language.blockRealmCreatorConfirm || (ko ? '{{creator}} 제작자를 차단할까요?' : 'Block creator {{creator}}?')).replace('{{creator}}', creatorName)
                        if (!await alertConfirm(msg)) return
                        DBState.db.blockedRealmCreators = addBlockedRealmCreator(
                            DBState.db.blockedRealmCreators,
                            { id: creatorId, name: creatorName },
                        )
                        onBlock(creatorId)
                        openedData = null
                        alertNormal(language.realmCreatorBlockedSuccess || (ko ? '제작자를 차단했습니다.' : 'Creator blocked.'))
                    }}>
                        <BanIcon size={16} />
                    </button>
                {/if}
            </div>
        </div>
    </div>
</div>

<style>
    .rp-backdrop {
        position: fixed;
        inset: 0;
        z-index: 60;
        background: rgba(0, 0, 0, 0.62);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
    }
    .rp-dialog {
        --nu-accent: #c92c52;
        --nu-accent-text: #e85678;
        --nu-accent-soft: rgba(201, 44, 82, 0.14);
        width: 100%;
        max-width: 760px;
        max-height: 92vh;
        overflow-y: auto;
        border-radius: 16px;
        border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc));
        background: var(--nu-bg-0, var(--risu-theme-darkbg));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
        padding: 20px;
        display: flex;
        flex-direction: column;
        gap: 14px;
    }
    .rp-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
    }
    .rp-title-wrap { min-width: 0; flex: 1; }
    .rp-links, .rp-links a { display:flex; align-items:center; flex-wrap:wrap; gap:6px; font-size:13px; overflow-wrap:anywhere }
    .rp-links a { color:var(--nu-accent-text); text-decoration:underline }
    button.rp-tag { border:0; cursor:pointer }
    .rp-title {
        margin: 0;
        font-size: 20px;
        font-weight: 800;
        line-height: 1.3;
        word-break: break-word;
    }
    .rp-sub {
        margin-top: 4px;
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12.5px;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
    }
    .rp-fork {
        border: 0;
        background: transparent;
        color: var(--nu-accent-text, var(--risu-theme-primary));
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        padding: 0;
    }
    .rp-close {
        flex-shrink: 0;
        width: 32px;
        height: 32px;
        border-radius: 8px;
        border: 0;
        background: transparent;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
    }
    .rp-close:hover {
        background: var(--nu-bg-2, var(--risu-theme-selected));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
    }
    .rp-content {
        display: flex;
        flex-wrap: wrap;
        gap: 14px;
        align-items: flex-start;
    }
    .rp-heart { position:absolute; bottom:8px; right:8px; width:32px; height:32px; border-radius:50%; background:#fffffff0; color:#514854; display:grid; place-items:center; cursor:pointer }
    .rp-heart[aria-pressed=true] { color:white; background:#c92c52 }
    .rp-thumb-box {
        position: relative;
        flex-shrink: 0;
        width: 164px;
        height: 196px;
        border-radius: 14px;
        overflow: hidden;
        background: var(--nu-bg-2, var(--risu-theme-darkbutton));
    }
    .rp-thumb-zoom { display: block; width: 100%; height: 100%; }
    .rp-rec-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
    .rp-rec-btn { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc)); background: var(--nu-bg-2, var(--risu-theme-darkbutton)); color: var(--nu-text-1, var(--risu-theme-textcolor)); font-size: 12px; font-weight: 600; cursor: pointer; }
    .rp-rec-btn[aria-pressed=true] { background: #c92c52; border-color: #c92c52; color: #fff; }
    .rp-warn { padding: 2px 7px; border-radius: 999px; background: rgba(201, 44, 82, 0.18); color: #fb7185; font-size: 11px; font-weight: 700; }
    .rp-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 10px 12px; border-radius: 12px; background: var(--nu-bg-2, var(--risu-theme-darkbutton)); border: 1px solid var(--nu-line, var(--risu-theme-darkborderc)); text-align: center; }
    .rp-stats span { display: block; font-size: 11px; color: var(--nu-text-2, var(--risu-theme-textcolor2)); }
    .rp-stats strong { display: block; font-size: 17px; font-weight: 800; color: var(--nu-accent-text); margin-top: 2px; }
    .rp-analysis { display: flex; flex-wrap: wrap; gap: 6px; }
    .rp-pill { padding: 3px 10px; border-radius: 999px; background: var(--nu-accent-soft); color: var(--nu-accent-text); font-size: 12px; font-weight: 600; border: 1px solid rgba(201, 44, 82, 0.25); }
    .rp-pill.rp-tech { background: var(--nu-bg-2, var(--risu-theme-darkbutton)); border-color: var(--nu-line-strong, var(--risu-theme-darkborderc)); color: var(--nu-text-2, var(--risu-theme-textcolor2)); }
    .rp-pill.rp-weight[data-weight="light"] { background: rgba(16, 185, 129, 0.14); border-color: rgba(16, 185, 129, 0.38); color: #34d399; }
    .rp-pill.rp-weight[data-weight="medium"] { background: rgba(245, 158, 11, 0.16); border-color: rgba(245, 158, 11, 0.4); color: #fbbf24; }
    .rp-pill.rp-weight[data-weight="heavy"] { background: rgba(239, 68, 68, 0.16); border-color: rgba(239, 68, 68, 0.42); color: #f87171; }
    .rp-tech-warnings { display: flex; flex-wrap: wrap; gap: 5px; }
    .rp-update-badge { padding: 2px 8px; border-radius: 999px; background: rgba(16, 185, 129, 0.16); border: 1px solid rgba(16, 185, 129, 0.4); color: #34d399; font-size: 11px; font-weight: 700; }
    .rp-secondary {
        height: 40px;
        padding: 0 14px;
        border-radius: 10px;
        border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc));
        background: var(--nu-bg-2, var(--risu-theme-darkbutton));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        font-size: 13.5px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        cursor: pointer;
    }
    .rp-secondary:hover:not(:disabled) { border-color: var(--nu-accent); color: var(--nu-accent-text); }
    .rp-secondary:disabled { opacity: 0.55; cursor: not-allowed; }
    .rp-details { font-size: 12.5px; color: var(--nu-text-2, var(--risu-theme-textcolor2)); }
    .rp-details summary { cursor: pointer; font-weight: 600; color: var(--nu-text-1, var(--risu-theme-textcolor)); }
    .rp-details small { display: block; margin-top: 4px; line-height: 1.5; }
    .rp-asset-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
    .rp-asset-chips span { padding: 2px 8px; border-radius: 999px; font-size: 11px; background: var(--nu-bg-2, var(--risu-theme-darkbutton)); border: 1px solid var(--nu-line, var(--risu-theme-darkborderc)); color: var(--nu-text-1, var(--risu-theme-textcolor)); }
    .rp-md { margin-top: 6px; line-height: 1.6; max-height: 220px; overflow-y: auto; }
    .rp-loading, .rp-muted-note { font-size: 12px; color: var(--nu-text-2, var(--risu-theme-textcolor2)); }
    .rp-community { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 12px; background: var(--nu-bg-2, var(--risu-theme-darkbutton)); border: 1px solid var(--nu-line, var(--risu-theme-darkborderc)); }
    .rp-community-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; }
    .rp-community-flags { display: inline-flex; gap: 6px; }
    .rp-flag-btn { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc)); background: transparent; color: var(--nu-text-2, var(--risu-theme-textcolor2)); font-size: 11.5px; cursor: pointer; }
    .rp-flag-btn[aria-pressed=true] { border-color: #c92c52; background: var(--nu-accent-soft); color: var(--nu-accent-text); }
    .rp-vote-tags { display: flex; flex-wrap: wrap; gap: 6px; }
    .rp-vote-pill { display: inline-flex; align-items: center; border-radius: 999px; overflow: hidden; border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc)); background: var(--nu-bg-0, var(--risu-theme-darkbg)); font-size: 12px; }
    .rp-vote-jump { border: 0; background: transparent; color: var(--nu-text-1, var(--risu-theme-textcolor)); padding: 3px 8px; cursor: pointer; font-weight: 600; }
    .rp-agree-btn { border: 0; border-left: 1px solid var(--nu-line, var(--risu-theme-darkborderc)); background: transparent; color: var(--nu-text-2, var(--risu-theme-textcolor2)); padding: 3px 8px; display: inline-flex; align-items: center; gap: 3px; cursor: pointer; font-size: 11.5px; }
    .rp-agree-btn[aria-pressed=true] { background: #c92c52; color: #fff; }
    .rp-tag-form { display: flex; gap: 6px; }
    .rp-tag-form input { flex: 1; min-width: 0; height: 34px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc)); background: var(--nu-bg-0, var(--risu-theme-darkbg)); color: var(--nu-text-1, var(--risu-theme-textcolor)); font-size: 12.5px; }
    .rp-add-tag { height: 34px; padding: 0 12px; border-radius: 8px; border: 0; background: #c92c52; color: #fff; font-size: 12.5px; font-weight: 600; cursor: pointer; }
    .rp-add-tag:disabled { opacity: 0.45; cursor: not-allowed; }
    .rp-compat-list { display: flex; flex-direction: column; gap: 5px; margin-top: 6px; }
    .rp-compat-row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
    .rp-compat-model { min-width: 66px; font-size: 11.5px; font-weight: 700; color: var(--nu-text-1, var(--risu-theme-textcolor)); }
    .rp-compat-row button { padding: 2px 8px; border-radius: 6px; border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc)); background: transparent; color: var(--nu-text-2, var(--risu-theme-textcolor2)); font-size: 11.5px; cursor: pointer; }
    .rp-compat-row button[aria-pressed=true] { background: #c92c52; border-color: #c92c52; color: #fff; }
    .rp-also { display: flex; flex-direction: column; gap: 4px; }
    .rp-also-list { display: flex; flex-wrap: wrap; gap: 6px; }
    .rp-also-list button { padding: 2px 8px; border-radius: 999px; border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc)); background: var(--nu-bg-0, var(--risu-theme-darkbg)); color: var(--nu-accent-text); font-size: 11.5px; cursor: pointer; }
    .rp-thumb {
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: top;
        display: block;
    }
    .rp-thumb-fallback {
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 36px;
        color: var(--nu-text-3, var(--risu-theme-textcolor2));
    }
    .rp-desc {
        flex: 1 1 240px;
        min-width: 0;
        max-height: 240px;
        overflow-y: auto;
        font-size: 13.5px;
        line-height: 1.55;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
    }
    .rp-tags {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
    }
    .rp-tag {
        padding: 2px 9px;
        border-radius: 999px;
        background: var(--nu-accent-soft, color-mix(in srgb, var(--risu-theme-primary) 16%, transparent));
        color: var(--nu-accent-text, var(--risu-theme-primary));
        font-size: 11.5px;
        font-weight: 600;
    }
    .rp-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-top: 8px;
        border-top: 1px solid var(--nu-line, var(--risu-theme-darkborderc));
        font-size: 12.5px;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
    }
    .rp-meta-icons {
        display: inline-flex;
        align-items: center;
        gap: 8px;
    }
    .rp-meta-btn {
        border: 0;
        background: transparent;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
        cursor: pointer;
        display: inline-flex;
        padding: 4px;
        border-radius: 6px;
    }
    .rp-meta-btn:hover {
        background: var(--nu-bg-2, var(--risu-theme-selected));
        color: var(--nu-accent-text, var(--risu-theme-primary));
    }
    .rp-foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
        padding-top: 6px;
    }
    .rp-primary {
        flex: 1;
        height: 40px;
        padding: 0 16px;
        border-radius: 10px;
        border: 0;
        background: var(--nu-accent, var(--risu-theme-primary));
        color: #fff;
        font-size: 14px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        cursor: pointer;
    }
    .rp-primary:hover {
        filter: brightness(1.08);
    }
    .rp-tools {
        flex-wrap: wrap;
        display: inline-flex;
        align-items: center;
        gap: 6px;
    }
    .rp-tool {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc));
        background: var(--nu-bg-2, var(--risu-theme-darkbg));
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
    }
    .rp-tool:hover {
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        border-color: var(--nu-accent, var(--risu-theme-primary));
    }
    .rp-tool-danger:hover {
        color: #fb7185;
        border-color: #fb7185;
    }
</style>
