<script lang="ts">
    // Small action bar shown while a list is in selection mode.
    import type { Component } from "svelte";
    import { XIcon } from "@lucide/svelte";
    import { language } from "src/lang";
    import { tooltip } from "src/ts/gui/tooltip";

    export interface OrganizeAction {
        label: string;
        icon: Component<{ size?: number }>;
        onclick: () => void;
        destructive?: boolean;
        disabled?: boolean;
    }

    interface Props {
        count: number;
        actions: OrganizeAction[];
        onDone: () => void;
        onSelectAll?: () => void;
        className?: string;
        /** Stack the buttons vertically (narrow rails). */
        vertical?: boolean;
    }

    let { count, actions, onDone, onSelectAll, className = '', vertical = false }: Props = $props();
</script>

<div class="flex {vertical ? 'flex-col' : 'flex-wrap'} items-center gap-1 rounded-md border border-darkborderc bg-darkbg p-1 text-textcolor shadow-md {className}"
    role="toolbar" aria-label={language.organize.select}>
    {#if onSelectAll}
        <button class="px-1.5 py-1 text-xs rounded text-textcolor2 hover:text-primary cursor-pointer" onclick={onSelectAll}>{language.organize.selectAll}</button>
    {/if}
    <span class="px-1 text-xs text-textcolor2 {vertical ? 'text-center' : ''}">{language.organize.selectedCount(count)}</span>
    {#if !vertical}<span class="grow"></span>{/if}
    {#each actions as action}
        {@const Icon = action.icon}
        <button class="p-1.5 rounded cursor-pointer disabled:opacity-40 disabled:pointer-events-none {action.destructive ? 'text-textcolor2 hover:text-draculared' : 'text-textcolor2 hover:text-primary'}"
            disabled={action.disabled || count === 0}
            aria-label={action.label} use:tooltip={action.label}
            onclick={action.onclick}>
            <Icon size={18}/>
        </button>
    {/each}
    <button class="p-1.5 rounded cursor-pointer text-textcolor2 hover:text-textcolor" aria-label={language.organize.cancel} use:tooltip={language.organize.cancel} onclick={onDone}>
        <XIcon size={18}/>
    </button>
</div>
