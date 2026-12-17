<script lang="ts">
    import BanIcon from '@lucide/svelte/icons/ban'
    import BookIcon from '@lucide/svelte/icons/book'
    import FlagIcon from '@lucide/svelte/icons/flag'
    import PaperclipIcon from '@lucide/svelte/icons/paperclip'
    import { ArrowLeft, ArrowRight, Heart, Bookmark, Download as DownloadIcon, ExternalLink, Image as ImageIcon, MessageCircle, Smile as SmileIcon, Trash2 as TrashIcon, X as XIcon } from '../../Region/icons'
    import { language } from "src/lang";
    import { alertConfirm, alertInput, alertNormal, notifyInfo } from "src/ts/alert";
    import { hubURL, type hubType, downloadRisuHub, getRealmInfo } from "src/ts/characterCards";
    import { DBState, alertStore } from 'src/ts/stores.svelte';
    import RealmLicense from "./RealmLicense.svelte";
    import MultiLangDisplay from "../GUI/MultiLangDisplay.svelte";
    import { tooltip } from "src/ts/gui/tooltip";
    import { addBlockedRealmCreator } from "src/ts/realmBlocking";
    import { changeChar } from 'src/ts/characters'
    import { cardUrl, externalLinks } from '../../Region/search'
    import { realmImage } from 'src/ts/realmClient'

    interface Props {
        openedData: hubType;
        onBlock?: (creatorId: string) => void;
        onMove?: (direction: number) => void
        onTag?: (name: string) => void
        localCover?: string
        favorite?: boolean
        onFavorite?: (item: hubType) => void
        onBookmark?: (item: hubType) => void
        installedAt?: number
    }

    let { openedData = $bindable(), onBlock = () => {}, onMove, onTag, onBookmark, onFavorite, localCover, favorite = false, installedAt }: Props = $props();
    const ko = $derived(DBState.db.language === 'ko')
    const links = $derived(externalLinks(openedData?.desc || ''))
    import { localThumbnail } from '../../Region/thumbnail.svelte'
    const custom = localThumbnail(() => localCover)
    const thumbnail = $derived(custom.src || realmImage(hubURL, openedData?.img))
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
                    {#if openedData.original}
                        <button type="button" class="rp-fork" onclick={() => {
                            const original = openedData.original
                            openedData = null
                            if (original) void getRealmInfo(original)
                        }}>{ko ? '원본 보기' : 'Forked'}</button>
                    {/if}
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
                    <img class="rp-thumb" alt={openedData.name} src={thumbnail} referrerpolicy="no-referrer" />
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
        --nu-accent: #8350dc;
        --nu-accent-text: #b695ff;
        width: 100%;
        max-width: 640px;
        max-height: 90vh;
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
        width: 132px;
        height: 132px;
        border-radius: 12px;
        overflow: hidden;
        background: var(--nu-bg-2, var(--risu-theme-darkbutton));
    }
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
