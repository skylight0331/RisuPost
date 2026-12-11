<script lang="ts">
    // 0.9.4 "Model rotation" (New UI only): shown under the main model picker
    // of the Chat Bot settings (BotSettings, also in the chat header's model
    // popup). The list is db.modelRotation (saved with the bot preset); whose
    // turn it is lives on this device (modelRotation.svelte.ts). Classic UI
    // has no screen for it but sends the same way.
    import { ArrowDownIcon, ArrowUpIcon, PlusIcon, TrashIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { getModelInfo } from 'src/ts/model/modellist'
    import { resolveChatModelBinding } from 'src/ts/process/request/modelPresetBinding'
    import { normalizeModelRotation, nextTurnIndex, rotationTurn } from 'src/ts/process/request/modelRotation.svelte'
    import type { ModelRotationSettings } from 'src/ts/storage/databaseTypes'
    import ModelList from 'src/lib/UI/ModelList.svelte'
    import ShSwitch from 'src/lib/UI/GUI/ShSwitch.svelte'
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'

    const t = $derived(language.modelRotation)

    const settings = $derived(normalizeModelRotation(DBState.db.modelRotation))
    const models = $derived(settings.models)
    const nextIndex = $derived(settings.enabled && models.length >= 2 ? nextTurnIndex(models, rotationTurn) : -1)

    // The open chat follows a model preset (or a slot-pinned model): rotation
    // does not apply to it (resolveChatModelBinding, send/setup.ts).
    const chat = $derived(DBState.db.characters?.[$selectedCharID]?.chats?.[DBState.db.characters?.[$selectedCharID]?.chatPage])
    const notApplied = $derived.by(() => {
        if (!settings.enabled || !chat) return false
        const binding = resolveChatModelBinding(chat, 'model')
        return binding.kind !== 'classic' || !!binding.fromSlot
    })

    let adding = $state('')

    /** The stored object, created on first use (absent until then: nothing is written just by looking). */
    function stored(): ModelRotationSettings {
        if (!DBState.db.modelRotation) {
            DBState.db.modelRotation = { enabled: false, models: [], retryOn429: false }
        }
        const s = DBState.db.modelRotation
        if (!Array.isArray(s.models)) s.models = []
        return s
    }

    function label(id: string): string {
        const info = getModelInfo(id)
        return info?.shortName || info?.name || id
    }

    function setEnabled(v: boolean) {
        const s = stored()
        s.enabled = v
        // First switch-on: start the list with the current main model.
        if (v && s.models.length === 0 && DBState.db.aiModel) s.models = [DBState.db.aiModel]
    }

    function add(id: string) {
        if (!id) return
        stored().models = [...normalizeModelRotation(DBState.db.modelRotation).models, id]
        adding = ''
    }

    function move(i: number, d: -1 | 1) {
        const list = [...models]
        const j = i + d
        if (j < 0 || j >= list.length) return
        ;[list[i], list[j]] = [list[j], list[i]]
        stored().models = list
    }

    function remove(i: number) {
        stored().models = models.filter((_, k) => k !== i)
    }

    function replace(i: number, id: string) {
        if (!id) return
        const list = [...models]
        list[i] = id
        stored().models = list
    }
</script>

<div class="py-3 border-t border-darkborderc flex flex-col gap-2" data-model-rotation>
    <div class="flex items-center justify-between gap-3">
        <span class="text-sm text-textcolor">{t.enable}</span>
        <ShSwitch checked={settings.enabled} onCheckedChange={setEnabled} />
    </div>
    {#if settings.enabled}
        <p class="text-xs text-textcolor2">{t.hint}</p>
        {#if notApplied}
            <p class="text-xs text-warning" data-model-rotation-not-applied>{t.notForPreset}</p>
        {/if}
        <ol class="flex flex-col gap-1" aria-label={t.title}>
            {#each models as id, i (i + ':' + id)}
                <li class="flex items-center gap-1 min-w-0" data-model-rotation-row={i}>
                    <span class="w-6 shrink-0 text-xs text-textcolor2 tabular-nums text-right">{i + 1}</span>
                    <div class="flex-1 min-w-0">
                        <ModelList compact value={id} onChange={(v) => replace(i, v)} />
                    </div>
                    {#if i === nextIndex}
                        <span class="shrink-0 text-xs px-1.5 rounded-full border border-darkborderc text-textcolor" data-model-rotation-next>{t.next}</span>
                    {/if}
                    <ShButton variant="ghost" size="icon-sm" title={t.moveUp} aria-label={t.moveUp} disabled={i === 0} onclick={() => move(i, -1)}><ArrowUpIcon /></ShButton>
                    <ShButton variant="ghost" size="icon-sm" title={t.moveDown} aria-label={t.moveDown} disabled={i === models.length - 1} onclick={() => move(i, 1)}><ArrowDownIcon /></ShButton>
                    <ShButton variant="ghost" size="icon-sm" title={t.remove} aria-label={t.remove} onclick={() => remove(i)}><TrashIcon /></ShButton>
                </li>
            {/each}
        </ol>
        <div class="flex items-center gap-1 min-w-0" data-model-rotation-add>
            <span class="w-6 shrink-0 flex justify-end text-textcolor2"><PlusIcon size={14} aria-hidden="true" /></span>
            <div class="flex-1 min-w-0">
                <ModelList compact blankable blankLabel={t.add} bind:value={adding} onChange={add} />
            </div>
        </div>
        {#if models.length < 2}
            <p class="text-xs text-textcolor2">{t.needTwo}</p>
        {:else if nextIndex >= 0}
            <p class="text-xs text-textcolor2" data-model-rotation-next-label>{t.nextModel.replace('{model}', label(models[nextIndex]))}</p>
        {/if}
        <div class="flex items-center justify-between gap-3 pt-1">
            <span class="text-sm text-textcolor">{t.retryOn429}</span>
            <ShSwitch checked={settings.retryOn429} onCheckedChange={(v) => { stored().retryOn429 = v }} />
        </div>
        <p class="text-xs text-textcolor2">{t.retryHint}</p>
    {/if}
</div>
