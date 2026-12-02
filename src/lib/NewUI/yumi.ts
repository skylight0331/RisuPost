// Yumi Provider Manager (bundled third-party plugin, name 'provider-manager';
// src/ts/plugins/bundled). The New UI only reads what the plugin itself gives
// the host: its registered settings screen / chat-menu button, and the status
// window it draws into the page (yumiFloatingDrag.ts). The plugin is never
// changed.

import { DBState, additionalChatMenu, additionalSettingsMenu, type MenuDef } from 'src/ts/stores.svelte'
import { YUMI_PROVIDER_NAME } from 'src/ts/plugins/bundled/bundledPlugins'

/** The chat-menu button id the plugin registers (`${name}-chat-open-settings`). */
const YUMI_CHAT_BUTTON_ID = `${YUMI_PROVIDER_NAME}-chat-open-settings`

type PluginLike = { name?: string, enabled?: boolean }

/** Installed and switched on. */
export function yumiEnabled(plugins: readonly PluginLike[] | undefined): boolean {
    return (plugins ?? []).some(p => p?.name === YUMI_PROVIDER_NAME && p.enabled !== false)
}

/**
 * The plugin's own way into its screen (provider, proxy and network settings):
 * the settings screen it registered, else its chat-menu button. Null while it
 * is not running.
 */
export function yumiEntry(settings: readonly MenuDef[], chatMenu: readonly MenuDef[]): MenuDef | null {
    return settings.find(m => m.pluginName === YUMI_PROVIDER_NAME)
        ?? chatMenu.find(m => m.pluginName === YUMI_PROVIDER_NAME || m.id === YUMI_CHAT_BUTTON_ID)
        ?? null
}

/** "Using Yumi Provider": switched on and running (its entry is registered). */
export const yumi = {
    get entry(): MenuDef | null {
        return yumiEnabled(DBState.db.plugins) ? yumiEntry(additionalSettingsMenu, additionalChatMenu) : null
    },
    get active(): boolean {
        return this.entry !== null
    },
}
