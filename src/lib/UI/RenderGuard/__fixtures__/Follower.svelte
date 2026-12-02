<script lang="ts">
    import { fx } from './state.svelte'

    let local = $state(0)
    export function bump() { local++ }
</script>

<span class="shared">{fx.n}</span><span class="local">{local}</span>
