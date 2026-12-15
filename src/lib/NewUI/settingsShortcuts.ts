import { CodeIcon, ContactIcon, PackageIcon, ScrollTextIcon } from '@lucide/svelte'
import { language } from 'src/lang'
import { SettingsRoute } from 'src/ts/routing'

// The navigator, phone character list and collapsed rail share the same order.
export const settingsShortcuts = [
    { route: SettingsRoute.PromptPreset, label: () => language.promptPresetMenu, icon: ScrollTextIcon },
    { route: SettingsRoute.Persona, label: () => language.persona, icon: ContactIcon },
    { route: SettingsRoute.Module, label: () => language.modules, icon: PackageIcon },
    { route: SettingsRoute.Plugin, label: () => language.plugin, icon: CodeIcon },
]
