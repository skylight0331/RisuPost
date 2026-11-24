<script lang="ts">
    // View-only sort picker shared by organized lists. The choice is kept per
    // device (localStorage) by the caller through `onChange`; stored order is
    // never touched.
    import { ArrowDownWideNarrowIcon, ArrowUpNarrowWideIcon, ArrowUpDownIcon, CheckIcon } from "@lucide/svelte";
    import { language } from "src/lang";
    import { defaultSortDir, type OrganizeSort, type OrganizeSortMode } from "src/ts/folders";
    import ShDropdownMenu from "../GUI/ShDropdownMenu.svelte";
    import ShDropdownMenuTrigger from "../GUI/ShDropdownMenuTrigger.svelte";
    import ShDropdownMenuContent from "../GUI/ShDropdownMenuContent.svelte";
    import ShDropdownMenuItem from "../GUI/ShDropdownMenuItem.svelte";
    import ShDropdownMenuSeparator from "../GUI/ShDropdownMenuSeparator.svelte";
    import { tooltip } from "src/ts/gui/tooltip";

    interface Props {
        sort: OrganizeSort;
        modes: OrganizeSortMode[];
        onChange: (sort: OrganizeSort) => void;
        /** Trigger button classes (icon-only by default). */
        className?: string;
        iconSize?: number;
    }

    let { sort, modes, onChange, className = '', iconSize = 16 }: Props = $props();

    const labels: Record<OrganizeSortMode, string> = {
        custom: language.organize.sortCustom,
        name: language.organize.sortName,
        recent: language.organize.sortRecent,
        created: language.organize.sortCreated,
        messages: language.chatManage.sortMessages,
    };

    function pick(mode: OrganizeSortMode) {
        if (mode === sort.mode) return;
        onChange({ mode, dir: defaultSortDir(mode) });
    }
</script>

<ShDropdownMenu>
    <ShDropdownMenuTrigger>
        {#snippet child({ props })}
            <button {...props} class="shrink-0 p-1 rounded cursor-pointer {sort.mode === 'custom' ? 'text-textcolor2' : 'text-primary'} hover:text-textcolor {className}"
                aria-label={language.organize.sort} use:tooltip={`${language.organize.sort}: ${labels[sort.mode]}`}>
                {#if sort.mode === 'custom'}
                    <ArrowUpDownIcon size={iconSize}/>
                {:else if sort.dir === 'asc'}
                    <ArrowUpNarrowWideIcon size={iconSize}/>
                {:else}
                    <ArrowDownWideNarrowIcon size={iconSize}/>
                {/if}
            </button>
        {/snippet}
    </ShDropdownMenuTrigger>
    <ShDropdownMenuContent align="start" class="min-w-44">
        {#each modes as mode}
            <ShDropdownMenuItem onSelect={() => pick(mode)}>
                <CheckIcon class={mode === sort.mode ? '' : 'invisible'} /><span>{labels[mode]}</span>
            </ShDropdownMenuItem>
        {/each}
        {#if sort.mode !== 'custom'}
            <ShDropdownMenuSeparator />
            <ShDropdownMenuItem onSelect={() => onChange({ ...sort, dir: 'asc' })}>
                <CheckIcon class={sort.dir === 'asc' ? '' : 'invisible'} /><span>{language.organize.sortAsc}</span>
            </ShDropdownMenuItem>
            <ShDropdownMenuItem onSelect={() => onChange({ ...sort, dir: 'desc' })}>
                <CheckIcon class={sort.dir === 'desc' ? '' : 'invisible'} /><span>{language.organize.sortDesc}</span>
            </ShDropdownMenuItem>
            <div class="px-2 py-1 text-xs text-textcolor2 max-w-56">{language.organize.sortDragOff}</div>
        {/if}
    </ShDropdownMenuContent>
</ShDropdownMenu>
