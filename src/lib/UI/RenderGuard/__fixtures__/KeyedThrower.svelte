<script lang="ts">
    import RenderBoundary from '../RenderBoundary.svelte'
    import Thrower from './Thrower.svelte'
    import { fx } from './state.svelte'
</script>

<!-- fx.sel stands for the selected character / chat (resetKey). -->
<RenderBoundary where="retry-root" autoRetry={2} retryDelayMs={250} stableMs={5000} resetKey={fx.sel}>
    <Thrower />
</RenderBoundary>
