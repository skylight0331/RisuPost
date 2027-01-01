<script lang="ts">
    import { ParseMarkdown, risuChatParser } from "src/ts/parser/parser.svelte";
    import { withShownScope } from "src/ts/process/generationPin";
    import { type character } from "src/ts/storage/database.svelte";
    import { DBState, moduleBackgroundEmbedding, ReloadGUIPointer, selIdState } from "src/ts/stores.svelte";

    let backgroundHTML = $derived(DBState.db?.characters?.[selIdState.selId]?.backgroundHTML)
    let currentChar: character = $derived(DBState.db?.characters?.[selIdState.selId])
    let rendered = $state.raw('')
    let lastCharId = ''

    // Keep the previous background DOM & styles mounted while re-parsing on
    // ReloadGUIPointer so clicking in-chat toggles/menus never flashes unstyled.
    $effect(() => {
        void $ReloadGUIPointer
        const selId = selIdState.selId
        const chara = currentChar
        const hasBg = !!(backgroundHTML || $moduleBackgroundEmbedding)
        if (selId <= -1 || !hasBg) {
            rendered = ''
            lastCharId = ''
            return
        }
        const chaId = chara?.chaId ?? String(selId)
        if (chaId !== lastCharId) {
            rendered = ''
            lastCharId = chaId
        }
        const raw = (backgroundHTML || '') + '\n' + ($moduleBackgroundEmbedding || '')
        let cancelled = false
        void ParseMarkdown(withShownScope(() => risuChatParser(raw, { chara })), chara, 'back')
            .then((md) => {
                if (!cancelled) rendered = md
            })
            .catch(() => {})
        return () => {
            cancelled = true
        }
    })
</script>


{#if (backgroundHTML || $moduleBackgroundEmbedding) && selIdState.selId > -1 && rendered}
    <div class="absolute top-0 left-0 w-full h-full">
        {@html rendered}
    </div>
{/if}