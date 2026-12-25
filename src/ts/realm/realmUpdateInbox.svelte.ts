export const realmUpdateInboxState = $state({
    open: false,
})

export function openRealmUpdateInbox() {
    realmUpdateInboxState.open = true
}

export function closeRealmUpdateInbox() {
    realmUpdateInboxState.open = false
}
