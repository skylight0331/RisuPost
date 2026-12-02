<script lang="ts">
    import RenderBoundary from '../RenderBoundary.svelte'
    import Thrower from './Thrower.svelte'
</script>

<RenderBoundary where="test-root" raw="raw text">
    <Thrower />
</RenderBoundary>
