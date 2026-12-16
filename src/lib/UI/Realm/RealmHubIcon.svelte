<script lang="ts">
    import { BookIcon, ImageIcon, SmileIcon } from "@lucide/svelte";
    import { notifyInfo } from "src/ts/alert";
    import { hubURL, type hubType } from "src/ts/characterCards";
    import { DBState } from "src/ts/stores.svelte";
    import { parseMultilangString } from "src/ts/util";

    interface Props {
        onClick?: () => void;
        chara: hubType;
    }

    let { onClick = () => {}, chara }: Props = $props();
    const ko = $derived(DBState.db.language === 'ko')
    const desc = $derived.by(() => {
        const parsed = parseMultilangString(chara.desc)
        return parsed[DBState.db.language] ?? parsed.en ?? parsed.xx ?? ''
    })
</script>

<button type="button" class="realm-card" onclick={onClick}>
    <div class="realm-thumb-wrap">
        {#if DBState.db.hideAllImages}
            <div class="realm-thumb-fallback">?</div>
        {:else}
            <img
                class="realm-thumb"
                alt={chara.name}
                loading="lazy"
                decoding="async"
                src={`${hubURL}/resource/` + chara.img}
            />
        {/if}
    </div>
    <div class="realm-card-body">
        <div class="realm-card-title">{chara.name}</div>
        <div class="realm-card-desc">{desc || (ko ? '설명 없음' : 'No description')}</div>
        {#if chara.tags?.length}
            <div class="realm-tags">
                {#each chara.tags.slice(0, 4) as tag}
                    <span class="realm-tag">{tag}</span>
                {/each}
                {#if chara.tags.length > 4}
                    <span class="realm-tag realm-tag-more">+{chara.tags.length - 4}</span>
                {/if}
            </div>
        {/if}
        <div class="realm-card-foot">
            {#if chara.authorname}
                <span class="realm-author">{chara.authorname}</span>
            {/if}
            <span class="realm-badges">
                {#if chara.hasEmotion}
                    <span
                        class="realm-badge"
                        role="button"
                        tabindex="-1"
                        title={ko ? '감정 이미지 포함' : 'Includes emotion images'}
                        onclick={(e) => { e.stopPropagation(); notifyInfo(ko ? '감정 이미지가 포함된 캐릭터입니다.' : 'This character includes emotion images') }}
                        onkeydown={() => {}}
                    ><SmileIcon size={14} /></span>
                {/if}
                {#if chara.hasAsset}
                    <span
                        class="realm-badge"
                        role="button"
                        tabindex="-1"
                        title={ko ? '추가 에셋 포함' : 'Includes additional assets'}
                        onclick={(e) => { e.stopPropagation(); notifyInfo(ko ? '추가 에셋이 포함된 캐릭터입니다.' : 'This character includes additional assets') }}
                        onkeydown={() => {}}
                    ><ImageIcon size={14} /></span>
                {/if}
                {#if chara.hasLore}
                    <span
                        class="realm-badge"
                        role="button"
                        tabindex="-1"
                        title={ko ? '로어북 포함' : 'Includes lorebook'}
                        onclick={(e) => { e.stopPropagation(); notifyInfo(ko ? '로어북이 포함된 캐릭터입니다.' : 'This character includes lorebook') }}
                        onkeydown={() => {}}
                    ><BookIcon size={14} /></span>
                {/if}
            </span>
        </div>
    </div>
</button>

<style>
    .realm-card {
        width: 100%;
        padding: 12px;
        border-radius: 12px;
        border: 1px solid var(--nu-line, var(--risu-theme-darkborderc));
        background: var(--nu-bg-0, var(--risu-theme-darkbg));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        display: flex;
        align-items: stretch;
        gap: 12px;
        text-align: left;
        cursor: pointer;
        transition: border-color 120ms ease, background 120ms ease, transform 120ms ease;
        box-sizing: border-box;
    }
    .realm-card:hover {
        background: var(--nu-bg-2, var(--risu-theme-selected));
        border-color: var(--nu-accent, var(--risu-theme-primary));
        transform: translateY(-1px);
    }
    .realm-thumb-wrap {
        flex-shrink: 0;
        width: 88px;
        height: 88px;
        border-radius: 10px;
        overflow: hidden;
        background: var(--nu-bg-2, var(--risu-theme-darkbutton));
    }
    .realm-thumb {
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: top;
        display: block;
    }
    .realm-thumb-fallback {
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 28px;
        font-weight: 700;
        color: var(--nu-text-3, var(--risu-theme-textcolor2));
    }
    .realm-card-body {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 5px;
    }
    .realm-card-title {
        font-size: 15px;
        font-weight: 700;
        line-height: 1.3;
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .realm-card-desc {
        font-size: 12.5px;
        line-height: 1.45;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
        display: -webkit-box;
        -webkit-line-clamp: 2;
        line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
    }
    .realm-tags {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 2px;
    }
    .realm-tag {
        padding: 1px 7px;
        border-radius: 999px;
        background: var(--nu-accent-soft, color-mix(in srgb, var(--risu-theme-primary) 14%, transparent));
        color: var(--nu-accent-text, var(--risu-theme-primary));
        font-size: 11px;
        font-weight: 600;
        max-width: 110px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .realm-tag-more {
        background: var(--nu-bg-2, var(--risu-theme-darkbutton));
        color: var(--nu-text-3, var(--risu-theme-textcolor2));
    }
    .realm-card-foot {
        margin-top: auto;
        padding-top: 2px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .realm-author {
        font-size: 11px;
        color: var(--nu-text-3, var(--risu-theme-textcolor2));
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .realm-badges {
        margin-left: auto;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--nu-text-3, var(--risu-theme-textcolor2));
    }
    .realm-badge {
        display: inline-flex;
        align-items: center;
        transition: color 120ms ease;
    }
    .realm-badge:hover {
        color: var(--nu-accent-text, var(--risu-theme-primary));
    }
</style>
