import { alertConfirm, alertError, alertSelect, notifySuccess } from './alert'
import { get } from 'svelte/store'
import { isAnyGenerating } from './process/generationState'
import { DBState } from './stores.svelte'
import { revisedModule } from './revision'
import { openCharacterUpdate } from './characterUpdateStore.svelte'
import type { character } from './storage/databaseTypes'

export async function applyRevision(kind: 'bot' | 'module', index: number) {
    const db = DBState.db
    const ko = db.language === 'ko'
    if (kind === 'bot') {
        const target = db.characters[index]
        if (!target || target.type !== 'character' || target.trashTime || (target as character).coldstorage) return
        openCharacterUpdate(index)
        return
    }
    const items = db.modules
    const target = items[index]
    const valid = (i: number) => !db.modules[i]?.mcp
    if (!target || !valid(index)) return
    const candidates = items.map((item, i) => ({ item, i })).filter(({ i }) => i !== index && valid(i))
    if (!candidates.length) return alertError(ko ? '먼저 새 버전을 별도로 가져오세요.' : 'Import the new version first.')
    const pick = await alertSelect(candidates.map(({ item, i }) =>
        ('#' + (i + 1) + ' ' + item.name).replaceAll('|', ' ')),
        ko ? '새 버전으로 가져온 항목 선택' : 'Choose the newly imported item')
    const chosen = candidates[parseInt(pick, 10)]
    if (!chosen) return
    const { item, i } = chosen
    const detail = ko
        ? '두 항목의 내용을 교환합니다. 기존 버전은 선택한 항목에 남습니다. 대화 기록과 모듈 연결은 각 위치에 유지됩니다. 양쪽 고급 접근 권한은 해제됩니다.'
        : 'Swap definitions. The selected item keeps the old version. Chats and module links stay in place. Low-level access is disabled on both.'
    if (!await alertConfirm('#' + (index + 1) + ' ' + target.name + ' ↔ #' + (i + 1) + ' ' + item.name + '\n' + detail)) return
    try {
        const [a, b] = await Promise.all([index, i].map(async n => (await import('./process/modules')).hydrateModuleAssets(db.modules[n])))
        if (get(isAnyGenerating) || db !== DBState.db || items !== db.modules ||
            items[index] !== target || items[i] !== item || !valid(i) || !valid(index)) {
            throw Error(ko ? '생성 중이거나 목록이 변경되었습니다. 다시 시도하세요.' : 'Busy or list changed. Try again.')
        }
        db.modules[index] = revisedModule(a, b)
        db.modules[i] = revisedModule(b, a)
        notifySuccess(ko ? '기록을 유지하고 업데이트했습니다.' : 'Updated with history preserved.')
    } catch (e) { alertError(String(e)) }
}
