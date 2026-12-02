<script lang="ts">
    import { fx } from './state.svelte'

    function value() {
        if (fx.boom) throw new Error('render boom')
        return fx.n
    }
</script>

<p class="thrower">{value()}</p>
