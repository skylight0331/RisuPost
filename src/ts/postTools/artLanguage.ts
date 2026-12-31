import { SvelteMap } from 'svelte/reactivity'
import { DBState } from '../stores.svelte'
import { LLMModels } from '../model/modellist'
import { customV3ProviderMetaStore } from '../plugins/pluginRegistry'
import { pluginModelList } from '../plugins/apiV3/pluginModels'
import type { Chat, character } from '../storage/databaseTypes'
import { artSlots, entryKey, isArtSlot, resolveArtRoute } from './artRoute'
import { askStudio, studioModel } from './model'

const routes = new SvelteMap<string, string>()
const routeIndex = (char: character, chat: Chat) => 'risupost.art.model.1.' + JSON.stringify([char.chaId, chat.id])

export function artModels() {
    return pluginModelList(DBState.db, customV3ProviderMetaStore, LLMModels)
}
export function artRouteKey(char: character, chat: Chat) {
    const index = routeIndex(char, chat)
    try {
        return routes.get(index) ?? localStorage.getItem(index) ?? 'submodel'
    } catch {
        return routes.get(index) ?? 'submodel'
    }
}
export function selectArtRoute(char: character, chat: Chat, key: string) {
    if (!resolveArtRoute(key, isArtSlot(key) ? [] : artModels())) return false
    const index = routeIndex(char, chat)
    routes.set(index, key)
    try {
        if (key === 'submodel') localStorage.removeItem(index)
        else localStorage.setItem(index, key)
        return true
    } catch {
        return false
    }
}

export function artModelInfo(char: character, chat: Chat) {
    const key = artRouteKey(char, chat)
    if (isArtSlot(key)) {
        const current = studioModel(chat, key)
        return { key, label: current.label || artSlots[key][DBState.db.language === 'ko' ? 0 : 1], id: current.id }
    }
    const choice = artModels().find((model) => entryKey(model) === key)
    return { key, label: choice?.name ?? '', id: choice ? key : '' }
}

/** The route lives on this device, outside data supplied by a chat, a
 * model, or an imported prompt. Validate the registration at dispatch. */
export function askIllustrator(
    char: character,
    chat: Chat,
    rows: Parameters<typeof askStudio>[2],
    signal: AbortSignal,
    tokens = 1600
) {
    const key = artRouteKey(char, chat)
    const target = resolveArtRoute(key, isArtSlot(key) ? [] : artModels())
    if (!target)
        throw Error(
            DBState.db.language === 'ko'
                ? '삽화 분석 모델을 다시 골라 주세요.'
                : 'Choose an available illustration model.'
        )
    return askStudio(char, chat, rows, signal, tokens, target)
}
