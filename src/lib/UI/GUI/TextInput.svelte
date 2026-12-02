
<!-- Since svelte doesn't allow two-way binding for dynamic types, we use this -->

{#if hideText}
     <!-- new-password disables autofill -->
    <input 
        class={"risu-field-border peer rounded-md shadow-xs text-textcolor bg-transparent" + ((className) ? (' ' + className) : '')}
        class:text-sm={size === 'sm'}
        class:text-md={size === 'md'}
        class:text-lg={size === 'lg'}
        class:text-xl={size === 'xl'}

        class:px-4={size === 'md' && padding}
        class:py-2={size === 'md' && padding}
        class:px-2={size === 'sm' && padding}
        class:py-1={size === 'sm' && padding}
        class:px-6={size === 'lg' || size === 'xl' && padding}
        class:py-3={size === 'lg' || size === 'xl'&& padding}

        class:mb-4={marginBottom}
        class:mt-4={marginTop}
        class:w-full={fullwidth}
        class:h-full={fullh}
        class:text-textcolor2={disabled}

        autocomplete="new-password"
        {placeholder}
        id={id}
        type="password"
        bind:value
        disabled={disabled}
        oninput={oninput}
        onchange={onchange}
        onkeydown={onkeydown}
        onfocus={onfocus}
        list={list}
        {role}
        aria-controls={ariaControls}
        aria-expanded={ariaExpanded}
        aria-autocomplete={ariaAutocomplete}
        aria-activedescendant={ariaActiveDescendant}
    />
{:else if showPopupButton}
    <!-- Popup-editor button inside the field; outer layout classes move to the wrapper. -->
    <div
        class={"relative flex min-w-0" + ((className) ? (' ' + className) : '')}
        class:mb-4={marginBottom}
        class:mt-4={marginTop}
        class:w-full={fullwidth}
        class:h-full={fullh}
    >
        {@render textField("flex-1 min-w-0 w-full", "padding-right: 2rem")}
        <PopupEditorButton
            getInput={() => inputEl}
            getValue={() => value}
            scope={popupScope}
            {disabled}
        />
    </div>
{:else}
    {@render textField(className, undefined)}
{/if}

{#snippet textField(extraClass: string, extraStyle: string | undefined)}
    <input 
        class={"risu-field-border peer rounded-md shadow-xs text-textcolor bg-transparent" + ((extraClass) ? (' ' + extraClass) : '')}
        style={extraStyle}
        list={list}
        class:text-sm={size === 'sm'}
        class:text-md={size === 'md'}
        class:text-lg={size === 'lg'}
        class:text-xl={size === 'xl'}

        class:px-4={size === 'md' && padding}
        class:py-2={size === 'md' && padding}
        class:px-2={size === 'sm' && padding}
        class:py-1={size === 'sm' && padding}
        class:px-6={size === 'lg' || size === 'xl' && padding}
        class:py-3={size === 'lg' || size === 'xl'&& padding}

        class:mb-4={marginBottom && !showPopupButton}
        class:mt-4={marginTop && !showPopupButton}
        class:w-full={fullwidth && !showPopupButton}
        class:h-full={fullh && !showPopupButton}
        class:text-textcolor2={disabled}

        {autocomplete}
        {placeholder}
        id={id}
        type="text"
        bind:value
        bind:this={inputEl}
        disabled={disabled}
        oninput={oninput}
        onchange={onchange}
        onkeydown={onkeydown}
        onfocus={onfocus}
        {role}
        aria-controls={ariaControls}
        aria-expanded={ariaExpanded}
        aria-autocomplete={ariaAutocomplete}
        aria-activedescendant={ariaActiveDescendant}
    />
{/snippet}

<script lang="ts">
    import { DBState } from 'src/ts/stores.svelte'
    import { getPopupEditorButtonScope } from 'src/ts/gui/popupEditor'
    import PopupEditorButton from './PopupEditorButton.svelte'

    type FormEventHandler<T extends EventTarget> = (event: Event & {
        currentTarget: EventTarget & T;
    }) => any

    interface Props {
        size?: 'sm'|'md'|'lg'|'xl';
        autocomplete?: 'on'|'off';
        placeholder?: string;
        value: string;
        id?: string;
        padding?: boolean;
        marginBottom?: boolean;
        marginTop?: boolean;
        oninput?: FormEventHandler<HTMLInputElement>
        onchange?: FormEventHandler<HTMLInputElement>;
        onkeydown?: (event: KeyboardEvent) => any;
        onfocus?: FormEventHandler<HTMLInputElement>;
        fullwidth?: boolean;
        fullh?: boolean;
        className?: string;
        disabled?: boolean;
        hideText?: boolean;
        list?: string;
        role?: string;
        ariaControls?: string;
        ariaExpanded?: 'true' | 'false';
        ariaAutocomplete?: 'none' | 'inline' | 'list' | 'both';
        ariaActiveDescendant?: string;
        /** Popup-editor button at the right end. Unset: on only inside a screen
         *  that called providePopupEditorButtons (the character editor). */
        popupButton?: boolean;
    }

    let {
        size = 'md',
        autocomplete = 'off',
        placeholder = '',
        value = $bindable(),
        id = undefined,
        padding = true,
        marginBottom = false,
        marginTop = false,
        oninput,
        onchange,
        onkeydown,
        onfocus,
        fullwidth = false,
        fullh = false,
        className = '',
        disabled = false,
        hideText = false,
        list = undefined,
        role = undefined,
        ariaControls = undefined,
        ariaExpanded = undefined,
        ariaAutocomplete = undefined,
        ariaActiveDescendant = undefined,
        popupButton = undefined
    }: Props = $props();

    const popupScope = getPopupEditorButtonScope()
    let inputEl: HTMLInputElement | undefined = $state()
    // Not for passwords or list/combobox inputs; hidden with the input action bar.
    const showPopupButton = $derived(
        !hideText && !list && !role
        && (popupButton ?? !!popupScope)
        && (DBState.db?.showInputActionBar ?? true)
    )
</script>

<style>
    .hide-text:not(:focus):not(:hover) {
        text-indent: -9999px;
    }
</style>
