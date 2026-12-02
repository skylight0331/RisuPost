<script lang="ts">
    // The 'ask' dialog of AlertComp.svelte on its own store, drawing the
    // message raw (AlertComp now turns it into text first) so the dialog's
    // own guard is what is tested: a failing part closes it like "no".
    import { get } from 'svelte/store'
    import ShAlertDialog from 'src/lib/UI/GUI/ShAlertDialog.svelte'
    import { askStore } from './alertState'

    function closeOnRenderError() {
        if (get(askStore).type === 'ask') askStore.set({ type: 'none', msg: 'no' })
    }
</script>

<ShAlertDialog
    open={$askStore.type === 'ask'}
    closeOnOutsideClick={true}
    onRenderError={closeOnRenderError}
    onOpenChange={(v) => {
        if (!v && $askStore.type === 'ask') askStore.set({ type: 'none', msg: 'no' })
    }}
>
    <span class="ask-body">{$askStore.msg}</span>
    {#snippet footer()}
        <button class="ask-no" onclick={() => askStore.set({ type: 'none', msg: 'no' })}>no</button>
        <button class="ask-yes" onclick={() => askStore.set({ type: 'none', msg: 'yes' })}>yes</button>
    {/snippet}
</ShAlertDialog>
