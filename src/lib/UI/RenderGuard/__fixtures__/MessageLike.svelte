<script lang="ts">
    // Stands in for Chat.svelte in rootFreeze.test.ts: the same unguarded
    // read as Chat.svelte:1080 in 0.8.2 (`characters[selId].ttsMode`).
    import { applied, fx, nextInstance } from './state.svelte'

    let { idx = 0 }: { idx?: number, [key: string]: unknown } = $props()
    const instance = nextInstance()
    export function updateStreamingDisplay(state: unknown) { applied.push({ instance, kind: 'streaming', state }) }
    export function updateRerollTarget(state: unknown) { applied.push({ instance, kind: 'reroll', state }) }
</script>

{#if idx > -1}
    <span class="tts" data-instance={instance}>{fx.chars[fx.sel].ttsMode}</span>
{/if}
