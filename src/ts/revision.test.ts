import { expect, it } from 'vitest'
import { revisedBot, revisedModule } from './revision'
import type { character } from './storage/databaseTypes'

it('keeps chat identity, folders, variables and memory when changing a card', () => {
    const target = { chaId: 'a', name: 'old', chats: [{ id: 'archived' }], chatFolders: [],
        pinnedChats: ['archived'], chatPage: 0, memoryPresetId: 'm', modules: ['x'], scriptstate: { money: 3 } } as unknown as character
    const source = { chaId: 'b', name: 'new', chats: [], lowLevelAccess: true } as unknown as character
    const result = revisedBot(target, source)
    expect(result.chats).toBe(target.chats)
    expect(result).toMatchObject({ ...target, name: 'new', lowLevelAccess: false })
    expect(revisedBot(result, target).name).toBe('old')
})

it('keeps module IDs and namespace without importing privileges', () => {
    const old = { id: 'a', namespace: 'x', folderId: 'f', name: 'old', description: '' }
    const source = { id: 'b', namespace: 'y', name: 'new', description: 'text', lowLevelAccess: true }
    expect(revisedModule(old, source)).toEqual({ ...old, name: 'new', description: 'text', lowLevelAccess: false })
})
