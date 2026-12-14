<script lang="ts">
    // Small "open in popup editor" button for single-line inputs (TextInput,
    // ShInput). Opens the shared Monaco popup and writes the edited text back
    // through the input element itself (sets .value, then fires input and
    // change), so both `bind:value` callers and `value` + `onchange` callers
    // receive it the same way as typing.
    import { onDestroy, tick } from 'svelte'
    import { Maximize2 } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { popUpEditorStore } from 'src/ts/stores.svelte'
    import { notifyWarning } from 'src/ts/alert'
    import { openPopupEditorSession, toSingleLine, type PopupEditorButtonScope } from 'src/ts/gui/popupEditor'

    interface Props {
        getInput: () => HTMLInputElement | undefined
        getValue: () => string | undefined
        scope?: PopupEditorButtonScope
        disabled?: boolean
    }

    let { getInput, getValue, scope, disabled = false }: Props = $props()

    let destroyed = false
    let cancel: (() => void) | null = null

    const readScope = () => {
        try {
            return scope?.scopeKey?.()
        } catch {
            return undefined
        }
    }

    // The bound value may come from a getter like characters[id].field; read it
    // defensively so a vanished target is a mismatch, not an exception.
    const readValue = (): string | null => {
        try {
            return String(getValue() ?? '')
        } catch {
            return null
        }
    }

    const open = () => {
        if (disabled || popUpEditorStore.open) return
        const openedValue = readValue()
        if (openedValue === null) return
        const openedScope = readScope()
        cancel?.()
        cancel = openPopupEditorSession(popUpEditorStore, {
            value: openedValue,
            language: 'markdown',
            onClose: async (edited) => {
                cancel = null
                // Let pending bind:value and bind:this updates settle before dispatching input.
                await tick()
                const input = destroyed ? undefined : getInput()
                // The field is gone (item deleted, screen closed) or now shows
                // something else (another character, or the value changed
                // underneath): do not write anywhere, tell the user instead.
                if (
                    !input || !input.isConnected
                    || readScope() !== openedScope
                    || readValue() !== openedValue
                ) {
                    notifyWarning(language.popupEditorTargetChanged)
                    return
                }
                const next = toSingleLine(edited)
                if (next === openedValue) return
                input.value = next
                input.dispatchEvent(new Event('input', { bubbles: true }))
                input.dispatchEvent(new Event('change', { bubbles: true }))
            },
        })
    }

    // The session is left running when the field goes away so that, on close,
    // the user is told the edit could not be applied (nothing is written).
    onDestroy(() => {
        destroyed = true
    })
</script>

<button
    type="button"
    class="absolute right-1 top-1/2 -translate-y-1/2 p-1 rounded text-textcolor2 hover:text-textcolor transition-colors disabled:opacity-50"
    title={language.hotkeyDesc.popupEditor}
    aria-label={language.hotkeyDesc.popupEditor}
    {disabled}
    onclick={open}
>
    <Maximize2 size={14} />
</button>
