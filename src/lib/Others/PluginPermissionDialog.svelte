<script lang="ts">
    // One dialog for every queued plugin permission request (see
    // pluginPermissionCache.ts). Requests made while it is open appear in it,
    // checked by default. Closing it without a button denies for this session.
    import { onMount } from "svelte";
    import { language } from "src/lang";
    import { DBState } from "src/ts/stores.svelte";
    import ShDialog from "src/lib/UI/GUI/ShDialog.svelte";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import CheckInput from "src/lib/UI/GUI/CheckInput.svelte";
    import {
        buildPermissionAnswer,
        groupPermissionItems,
        type PluginPermissionAnswer,
        type PluginPermissionPrompt,
        type PluginPermissionRequestItem,
    } from "src/ts/plugins/apiV3/pluginPermissionCache";

    interface Props {
        prompt: PluginPermissionPrompt;
        onDone: (answer: PluginPermissionAnswer) => void;
    }
    let { prompt, onDone }: Props = $props();

    let open = $state(true);
    let items = $state<PluginPermissionRequestItem[]>([]);
    // Unchecked rather than checked, so rows that join later start checked.
    let unchecked = $state<Set<string>>(new Set());
    let finished = false;

    const groups = $derived(groupPermissionItems(items));

    function pluginLabel(name: string) {
        const plugin = DBState.db.plugins?.find((p) => p.name === name);
        return plugin?.displayName ?? name;
    }

    function finish(answer: PluginPermissionAnswer) {
        if (finished) return;
        finished = true;
        open = false;
        onDone(answer);
    }

    function setChecked(key: string, check: boolean) {
        const next = new Set(unchecked);
        if (check) next.delete(key);
        else next.add(key);
        unchecked = next;
    }

    onMount(() => {
        items = prompt.items();
        const unsubscribe = prompt.subscribe((next) => { items = next; });
        const onAbort = () => finish(null);
        prompt.signal.addEventListener("abort", onAbort);
        return () => {
            unsubscribe();
            prompt.signal.removeEventListener("abort", onAbort);
        };
    });
</script>

<ShDialog
    bind:open
    onOpenChange={(next) => { if (!next) finish(null); }}
    size="default"
    tier="alert"
    closeOnOutsideClick={false}
    contentClass="plugin-permission-dialog"
>
    {#snippet title()}{language.pluginPermissionDialog.title}{/snippet}
    {#snippet description()}{language.pluginPermissionDialog.desc}{/snippet}

    <div class="flex flex-col gap-4">
        {#each groups as group (group.pluginName)}
            <section class="flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-plugin={group.pluginName}>
                <h3 class="font-semibold text-textcolor break-all">{pluginLabel(group.pluginName)}</h3>
                {#each group.items as item (item.key)}
                    <div class="flex flex-col" data-permission={item.permission}>
                        <CheckInput
                            check={!unchecked.has(item.key)}
                            onChange={(check) => setChecked(item.key, check)}
                            margin={false}
                            name={language.pluginPermissionDialog.names[item.permission]}
                        />
                        <span class="ml-7 text-sm text-textcolor2">{language.pluginPermissionDialog.descs[item.permission]}</span>
                    </div>
                {/each}
            </section>
        {/each}
    </div>

    {#snippet footer()}
        <ShButton variant="outline" onclick={() => finish(buildPermissionAnswer(items, 'none'))}>{language.pluginPermissionDialog.denyAll}</ShButton>
        <ShButton variant="outline" onclick={() => finish(buildPermissionAnswer(items, 'selected', unchecked))}>{language.pluginPermissionDialog.allowSelected}</ShButton>
        <ShButton variant="primary" onclick={() => finish(buildPermissionAnswer(items, 'all'))}>{language.pluginPermissionDialog.allowAll}</ShButton>
    {/snippet}
</ShDialog>
