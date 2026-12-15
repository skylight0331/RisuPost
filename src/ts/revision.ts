import type { character } from './storage/databaseTypes'
import type { RisuModule } from './process/modules'

// Only definitions move. Never clone or reparent chat bodies or lazy chat references.
export function revisedBot(target: character, source: character): character {
    const { chaId, chats, chatFolders, chatPage, pinnedChats, scriptstate, memoryPresetId,
        supaMemory, lastInteraction, modules, translatorNote, coldstorage, coldStoragedChats, private: privacy } = target
    return { ...source, chaId, chats, chatFolders, chatPage, pinnedChats, scriptstate,
        memoryPresetId, supaMemory, lastInteraction, modules, translatorNote, coldstorage, coldStoragedChats, private: privacy,
        lowLevelAccess: false }
}

export function revisedModule(target: RisuModule, source: RisuModule): RisuModule {
    return { ...source, id: target.id, namespace: target.namespace, folderId: target.folderId,
        lowLevelAccess: false }
}
