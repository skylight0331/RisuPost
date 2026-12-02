<script lang="ts">
    import RenderBoundary from '../RenderBoundary.svelte'
    import Thrower from './Thrower.svelte'

    let { autoRetry = 0, retryDelayMs = 250, stableMs = 5000 }: { autoRetry?: number, retryDelayMs?: number, stableMs?: number } = $props()
</script>

<RenderBoundary where="retry-root" {autoRetry} {retryDelayMs} {stableMs}>
    <Thrower />
</RenderBoundary>
