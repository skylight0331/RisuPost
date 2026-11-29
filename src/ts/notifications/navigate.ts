// Opens the screen a notification points at. Works in Classic and New UI,
// which share the same stores.
import { get } from 'svelte/store'
import type { NotificationTarget } from './model'

/** Returns false when the target no longer exists. */
export async function openNotificationTarget(target: NotificationTarget | undefined): Promise<boolean> {
    if (!target) return false
    try {
        const stores = await import('../stores.svelte')
        if (target.type === 'settings') {
            stores.SettingsMenuIndex.set(target.page)
            stores.settingsOpen.set(true)
            return true
        }
        if (target.type === 'appUpdate') {
            const { openAppUpdateDialog } = await import('../native/appUpdate.svelte')
            openAppUpdateDialog()
            return true
        }
        if (target.type === 'syncQuestion') {
            const { openSyncQuestion } = await import('../sync/deviceSyncStatus.svelte')
            openSyncQuestion(target.signature)
            return true
        }
        if (target.type === 'chat') {
            const chars = stores.DBState.db?.characters ?? []
            const index = chars.findIndex(c => c?.chaId === target.chaId)
            if (index === -1) return false
            stores.settingsOpen.set(false)
            const { changeChar } = await import('../characters')
            if (get(stores.selectedCharID) !== index) changeChar(index)
            // changeChar refuses while a reply is generating; only switch the
            // chat when the character really is the open one.
            if (get(stores.selectedCharID) !== index) return false
            if (target.chatId) {
                const char = chars[index]
                const chatIndex = (char.chats ?? []).findIndex(c => c?.id === target.chatId)
                if (chatIndex !== -1 && chatIndex !== char.chatPage) {
                    const { changeChatTo } = await import('../globalApi.svelte')
                    changeChatTo(chatIndex)
                }
            }
            return true
        }
    } catch (error) {
        console.warn('[notifications] open target failed', error)
    }
    return false
}
