<script lang="ts">
    import { SparklesIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { openPostPanel } from 'src/ts/postTools/panel'

    let { compact = false }: { compact?: boolean } = $props()
    const label = $derived(
        DBState.db.language === 'ko'
            ? 'AI 도우미'
            : DBState.db.language === 'ja'
                ? 'AIアシスタント'
                : (DBState.db.language === 'cn' || DBState.db.language === 'zh-Hant')
                    ? 'AI 助手'
                    : 'AI assistant'
    )
</script>

<button type="button" class="post-assistant" class:compact data-post-assistant
    title={label} aria-label={label} aria-haspopup="dialog" onclick={() => openPostPanel('assistant')}>
    <SparklesIcon size={18} strokeWidth={2.2} aria-hidden="true" />
</button>

<style>
    .post-assistant {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        padding: 0;
        border-radius: 11px;
        color: #fff;
        background: #b42249;
        border: 1px solid #ffffff26;
        box-shadow: 0 2px 6px #7d0a271a;
        cursor: pointer;
        touch-action: manipulation;
    }
    .post-assistant.compact { width: 34px; height: 34px; border-radius: 10px; }
    .post-assistant:hover { background: #981c3c; }
    .post-assistant:focus-visible { outline: 2px solid var(--nu-text-1, var(--textcolor)); outline-offset: 2px; }
    @media (pointer:coarse) {
        .post-assistant { width: 42px; height: 42px; }
        .post-assistant.compact { width: 38px; height: 38px; }
    }
</style>
