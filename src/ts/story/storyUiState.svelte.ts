import { prefs, preferences } from './preferences'

export const storyUiState = $state({
    vnChatButton: true
})

prefs.subscribe((p) => {
    storyUiState.vnChatButton = p.vnChatButton
})

export function setVnChatButtonEnabled(enabled: boolean): void {
    preferences({ vnChatButton: enabled })
}
