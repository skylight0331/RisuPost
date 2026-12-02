<script lang="ts">
    // Sh input — vega-derived spec, height matches ShButton/ShToggle/SelectInput
    // default (h-10) so form rows align without per-control overrides.
    // See .agent/guide/ui.md.
    import type { HTMLInputAttributes } from 'svelte/elements';
    import { cn } from 'src/lib/utils';
    import { DBState } from 'src/ts/stores.svelte';
    import { getPopupEditorButtonScope } from 'src/ts/gui/popupEditor';
    import PopupEditorButton from './PopupEditorButton.svelte';

    interface Props extends Omit<HTMLInputAttributes, 'class' | 'value'> {
        value?: string;
        className?: string;
        /** Popup-editor button at the right end. Unset: on only inside a screen
         *  that called providePopupEditorButtons (the character editor). */
        popupButton?: boolean;
    }

    // value: $bindable() with no fallback — Svelte 5 throws props_invalid_value
    // when a $bindable has a fallback but the bound source is undefined. Many
    // DB schema fields are optional (e.g. character.nickname?: string), so the
    // bind target may legitimately be undefined; the fallback would reject it.
    let {
        value = $bindable(),
        className = '',
        type = 'text',
        popupButton = undefined,
        ...rest
    }: Props = $props();

    const popupScope = getPopupEditorButtonScope()
    let inputEl: HTMLInputElement | undefined = $state()
    // Text fields only (not password/number/…, not datalist inputs); hidden
    // together with the input action bar.
    const showPopupButton = $derived(
        type === 'text' && !rest.list
        && (popupButton ?? !!popupScope)
        && (DBState.db?.showInputActionBar ?? true)
    )

    // text-base: 16px constant. Prevents iOS Safari's auto-zoom on focus
    // (which triggers when font-size < 16px) without the 768px jump.
    // min-h-10 paired with h-10: replaced elements like <input> sometimes
    // collapse to intrinsic height under flex, so the explicit min-height
    // pins the spec'd 40px. Same h-N + min-h-N pattern as the sidebar
    // buttons elsewhere in the codebase.
    const base =
        'flex h-10 min-h-10 w-full min-w-0 rounded-md border border-darkborderc bg-transparent px-2.5 py-1 text-base ' +
        'text-textcolor placeholder:text-textcolor2 ' +
        'transition-colors outline-none ' +
        'focus-visible:border-borderc focus-visible:ring-2 focus-visible:ring-borderc/50 ' +
        'disabled:opacity-50 disabled:cursor-not-allowed ' +
        'file:inline-flex file:h-8 file:border-0 file:bg-transparent file:text-sm file:font-medium';
</script>

{#if showPopupButton}
    <!-- Popup-editor button inside the field; className (outer layout) moves to the wrapper. -->
    <div class={cn('relative flex w-full min-w-0', className)}>
        <input
            {type}
            bind:value
            bind:this={inputEl}
            class={base}
            style="padding-right: 2rem"
            data-slot="input"
            {...rest}
        />
        <PopupEditorButton
            getInput={() => inputEl}
            getValue={() => value}
            scope={popupScope}
            disabled={!!rest.disabled}
        />
    </div>
{:else}
    <input
        {type}
        bind:value
        class={cn(base, className)}
        data-slot="input"
        {...rest}
    />
{/if}
