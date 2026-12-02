<script lang="ts">
    import { fx } from './state.svelte'

    // The first effect writes state another root shows; the second throws in
    // the same flush.
    $effect(() => { if (fx.boom) fx.n = 5 })
    $effect(() => { if (fx.boom) throw new Error('effect boom') })
</script>

<p class="effect-thrower"></p>
