<script lang="ts">
    import { Trash2 as TrashIcon, X as XIcon } from '../../Region/icons'
    import { language } from "src/lang";
    import { removeBlockedRealmCreator } from "src/ts/realmBlocking";
    import { DBState } from "src/ts/stores.svelte";

    interface Props {
        onClose?: () => void;
        onUnblock?: () => void | Promise<void>;
    }

    let { onClose = () => {}, onUnblock = () => {} }: Props = $props();
    const ko = $derived(DBState.db.language === 'ko')
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div class="rb-backdrop" role="button" tabindex="0" onclick={onClose}>
    <div class="rb-dialog" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()}>
        <div class="rb-head">
            <h2>{language.blockedRealmCreators || (ko ? '차단한 제작자' : 'Blocked Creators')}</h2>
            <button type="button" class="rb-close" onclick={onClose} aria-label={ko ? '닫기' : 'Close'}>
                <XIcon size={18} />
            </button>
        </div>

        {#if (DBState.db.blockedRealmCreators ?? []).length === 0}
            <p class="rb-empty">{language.noBlockedRealmCreators || (ko ? '차단한 제작자가 없습니다.' : 'No blocked creators.')}</p>
        {:else}
            <div class="rb-list">
                {#each DBState.db.blockedRealmCreators as creator (creator.id)}
                    <div class="rb-row">
                        <div class="rb-info">
                            <div class="rb-name">{creator.name}</div>
                            <div class="rb-id">{creator.id}</div>
                        </div>
                        <button type="button" class="rb-unblock" onclick={async () => {
                            DBState.db.blockedRealmCreators = removeBlockedRealmCreator(
                                DBState.db.blockedRealmCreators,
                                creator.id,
                            )
                            await onUnblock()
                        }}>
                            <TrashIcon size={15} />
                            <span>{language.unblockRealmCreator || (ko ? '차단 해제' : 'Unblock')}</span>
                        </button>
                    </div>
                {/each}
            </div>
        {/if}
    </div>
</div>

<style>
    .rb-backdrop {
        position: fixed;
        inset: 0;
        z-index: 65;
        background: rgba(0, 0, 0, 0.6);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
    }
    .rb-dialog {
        width: 100%;
        max-width: 440px;
        max-height: 85vh;
        overflow-y: auto;
        border-radius: 14px;
        border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc));
        background: var(--nu-bg-0, var(--risu-theme-darkbg));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        padding: 18px;
        display: flex;
        flex-direction: column;
        gap: 12px;
    }
    .rb-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 10px;
        border-bottom: 1px solid var(--nu-line, var(--risu-theme-darkborderc));
    }
    .rb-head h2 {
        margin: 0;
        font-size: 16px;
        font-weight: 700;
    }
    .rb-close {
        width: 30px;
        height: 30px;
        border-radius: 8px;
        border: 0;
        background: transparent;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
    }
    .rb-close:hover {
        background: var(--nu-bg-2, var(--risu-theme-selected));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
    }
    .rb-empty {
        margin: 8px 0;
        font-size: 13.5px;
        color: var(--nu-text-2, var(--risu-theme-textcolor2));
    }
    .rb-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .rb-row {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 10px;
        border: 1px solid var(--nu-line, var(--risu-theme-darkborderc));
        background: var(--nu-bg-2, var(--risu-theme-bgcolor));
    }
    .rb-info { flex: 1; min-width: 0; }
    .rb-name { font-size: 13.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .rb-id { font-size: 11px; color: var(--nu-text-3, var(--risu-theme-textcolor2)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .rb-unblock {
        flex-shrink: 0;
        height: 32px;
        padding: 0 10px;
        border-radius: 8px;
        border: 1px solid var(--nu-line-strong, var(--risu-theme-darkborderc));
        background: var(--nu-bg-0, var(--risu-theme-darkbg));
        color: var(--nu-text-1, var(--risu-theme-textcolor));
        font-size: 12px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;
    }
    .rb-unblock:hover {
        border-color: #fb7185;
        color: #fb7185;
    }
</style>
