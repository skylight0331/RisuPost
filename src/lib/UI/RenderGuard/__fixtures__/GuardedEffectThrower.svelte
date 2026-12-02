<script lang="ts">
    import RenderBoundary from '../RenderBoundary.svelte'
    import EffectThrower from './EffectThrower.svelte'
</script>

<RenderBoundary where="test-effect">
    <EffectThrower />
</RenderBoundary>
