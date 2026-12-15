import type { SyncStatus } from './deviceSyncStatus.svelte'

export type DraftText = { m: string, t: string }
export type DraftOffer = DraftText & { chaId: string, chatId: string, to: string }
export type DraftNotice = { id: string, chaId: string, chatId: string }

export function draftPeers(status?: SyncStatus | null) {
    if (!status?.draftTransfer || status.paused || !status.deviceId) return []
    const direct = new Map<string, { id: string, name: string }>()
    for (const p of [...status.peers, ...status.inbound ?? []]) {
        if (p.id && p.id !== status.deviceId && !direct.has(p.id))
            direct.set(p.id, { id: p.id, name: p.name || p.id })
    }
    return [...direct.values()]
}

export function checkDraftText(value: unknown): value is DraftText {
    const d = value as Partial<DraftText>
    if (typeof d?.m !== 'string' || typeof d.t !== 'string' || !(d.m || d.t)) return false
    // Treat embedded file data as attachments, even on older clients that
    // inserted them into the text field. No attachment references travel.
    const file = /\{\{\s*(?:file|inlay(?:ed(?:data)?)?)\s*::/i
    if (d.m.length + d.t.length > 65536 || file.test(d.m) || file.test(d.t)) return false
    const enc = new TextEncoder()
    return enc.encode(d.m).length + enc.encode(d.t).length <= 65536
}

function append(before: string, part: string) {
    if (!part || before === part) return before
    return before ? before + '\n' + part : part
}

export function appendDraftText(before: DraftText, draft: DraftText): DraftText {
    return { m: append(before.m, draft.m), t: append(before.t, draft.t) }
}
