import { isDevDebugMode } from '../devDebugMode.svelte'

export const realmUpdateInboxState = $state({
    open: false,
})

export function openRealmUpdateInbox() {
    if (!isDevDebugMode()) return
    realmUpdateInboxState.open = true
}

export function closeRealmUpdateInbox() {
    realmUpdateInboxState.open = false
}
