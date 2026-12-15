<script lang="ts">
    import { SparklesIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { openPostPanel } from 'src/ts/postTools/panel'

    let { compact = false }: { compact?: boolean } = $props()
    const label = $derived(DBState.db.language === 'ko' ? 'AI 도우미' : 'AI assistant')
</script>

<button type="button" class="post-assistant" class:compact data-post-assistant
    title={label} aria-label={label} aria-haspopup="dialog" onclick={() => openPostPanel('assistant')}>
    <SparklesIcon size={17} strokeWidth={2.3} aria-hidden="true" />
    <span>{compact ? 'AI' : label}</span>
</button>

<style>
    .post-assistant {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 36px;
        padding: 0 12px;
        font: inherit;
        font-weight: 650;
        font-size: 14px;
        white-space: nowrap;
        border-radius: 12px;
        color: #fff;
        background: #b42249;
        border: 1px solid #ffffff26;
        box-shadow: 0 2px 6px #7d0a271a;
        cursor: pointer;
        touch-action: manipulation;
    }
    .post-assistant.compact { gap: 3px; padding: 0 7px; font-size: 12px; border-radius: 11px; }
    .post-assistant:hover { background: #981c3c; }
    .post-assistant:focus-visible { outline: 2px solid var(--nu-text-1, var(--textcolor)); outline-offset: 2px; }
    @media (pointer:coarse) {
        .post-assistant { min-height: 42px; }
    }
</style>
