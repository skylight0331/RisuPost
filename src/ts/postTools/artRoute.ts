import { directorRoutes } from '../story/directorRoute'
import type { PluginModelEntry } from '../plugins/apiV3/pluginModels'
import type { StudioRoute } from './model'

export const artSlots = { ...directorRoutes, memory: ['메모리 모델', 'Memory model'] } as const
export type ArtSlot = keyof typeof artSlots
export const isArtSlot = (key: string): key is ArtSlot => Object.hasOwn(artSlots, key)
export const entryKey = (item: PluginModelEntry) => item.kind + '/' + item.id

/** Only an existing local model can be pinned. A removed entry must never
 * turn into a different model or an unconfigured compatibility endpoint. */
export function resolveArtRoute(key: string, choices: readonly PluginModelEntry[]): StudioRoute | undefined {
    if (isArtSlot(key)) return key
    const entry = choices.find((x) => entryKey(x) === key)
    if (!entry?.id.trim()) return
    return entry.kind === 'preset' ? { staticModelPresetId: entry.id } : { staticModel: entry.id }
}

export function searchArtRoutes(choices: readonly PluginModelEntry[], query: string, selected: string) {
    const terms = query.trim().toLocaleLowerCase().split(/\s+/)
    return choices.filter((item) => {
        if (entryKey(item) === selected) return true
        const text = (item.name + ' ' + item.id).toLocaleLowerCase()
        return terms.every((word) => text.includes(word))
    })
}
