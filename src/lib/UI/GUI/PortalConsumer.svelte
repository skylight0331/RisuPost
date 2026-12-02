<script lang="ts">
	// Portal.svelte / LazyPortal.svelte mount this as a root of its own; the
	// boundary keeps a render error in it from freezing the App root
	// (src/lib/UI/RenderGuard/renderGuard.ts).
	import RenderBoundary from '../RenderGuard/RenderBoundary.svelte';
	interface Props {
		children?: import('svelte').Snippet;
	}
	const { children }: Props = $props();
</script>

{#if children}
	<RenderBoundary where="portal" variant="floating">
		{@render children()}
	</RenderBoundary>
{:else}
	<div class="empty-portal"></div>
{/if}
