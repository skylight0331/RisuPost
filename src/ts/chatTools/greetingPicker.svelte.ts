import { isDevDebugMode } from '../devDebugMode.svelte'

export interface GreetingPickerState {
    open: boolean
    charIndex: number
    onCreated: (() => void) | null
}

export const greetingPickerState = $state<GreetingPickerState>({
    open: false,
    charIndex: -1,
    onCreated: null,
})

export function openGreetingPicker(charIndex: number, onCreated?: () => void): boolean {
    if (!isDevDebugMode() || charIndex < 0) return false
    greetingPickerState.charIndex = charIndex
    greetingPickerState.onCreated = onCreated ?? null
    greetingPickerState.open = true
    return true
}

export function closeGreetingPicker() {
    greetingPickerState.open = false
    greetingPickerState.charIndex = -1
    greetingPickerState.onCreated = null
}
