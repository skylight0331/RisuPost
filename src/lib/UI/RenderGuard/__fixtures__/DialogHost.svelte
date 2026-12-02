<script lang="ts">
    import ShDialog from 'src/lib/UI/GUI/ShDialog.svelte'
    let { boom = false }: { boom?: boolean } = $props()
    let open = $state(false)
    export function show() { open = true }
    export function hide() { open = false }
    function body() { if (boom) throw new Error('dialog body boom'); return 'ok' }
</script>
<ShDialog bind:open ariaLabel="probe">
    <p class="probe-body">{body()}</p>
</ShDialog>
