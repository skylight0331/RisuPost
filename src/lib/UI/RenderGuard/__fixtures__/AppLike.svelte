<script lang="ts">
    // Stands in for the App root: shows the selection, has its own state.
    import { fx } from './state.svelte'

    let open = $state(false)
    export function toggle() { open = !open }
</script>

<span class="sel">{fx.sel}</span><span class="open">{open}</span>
