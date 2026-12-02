<script lang="ts">
    // Mounted once in App.svelte: shows the freeze watch's counter in a
    // hidden element, so the watch can tell whether the App root still
    // updates (freezeWatch.svelte.ts).
    import { onMount } from 'svelte'
    import { freezeProbe, startFreezeWatch } from './freezeWatch.svelte'

    let el = $state.raw<HTMLElement | null>(null)

    onMount(() => {
        startFreezeWatch(() => el)
    })
</script>

<span bind:this={el} hidden aria-hidden="true" data-freeze-probe={freezeProbe.n}></span>
