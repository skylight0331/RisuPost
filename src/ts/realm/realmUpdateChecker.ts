import type { character, customscript, loreBook } from '../storage/databaseTypes'

export type RealmMergeSection = 'desc' | 'greetings' | 'lorebook' | 'regex' | 'assets'

export interface RealmSectionDiff {
    changed: boolean
    localSummary: string
    remoteSummary: string
}

export interface RealmUpdateCheckResult {
    charIndex: number
    chaId: string
    realmId: string
    charName: string
    remoteName: string
    status: 'updated' | 'up-to-date' | 'error'
    error?: string
    remoteCard?: any
    sections: Record<RealmMergeSection, RealmSectionDiff>
}

function normStr(s: unknown): string {
    return typeof s === 'string' ? s.replace(/\r\n/g, '\n').trim() : ''
}

function extractRemoteLorebooks(cardData: any): loreBook[] {
    const entries = cardData?.character_book?.entries
    if (!Array.isArray(entries)) return []
    const out: loreBook[] = []
    for (const e of entries) {
        if (!e || typeof e !== 'object') continue
        const keys = Array.isArray(e.keys) ? e.keys.join(', ') : (typeof e.key === 'string' ? e.key : '')
        const secKeys = Array.isArray(e.secondary_keys) ? e.secondary_keys.join(', ') : (typeof e.secondkey === 'string' ? e.secondkey : '')
        const ext = e.extensions ?? {}
        out.push({
            key: keys,
            secondkey: secKeys,
            insertorder: Number.isFinite(Number(e.insertion_order)) ? Number(e.insertion_order) : 100,
            comment: String(e.comment ?? e.name ?? ''),
            content: String(e.content ?? ''),
            mode: (ext.risu_loreMode as any) || (e.mode === 'folder' ? 'folder' : 'normal'),
            alwaysActive: Boolean(e.constant ?? e.alwaysActive),
            selective: Boolean(e.selective),
            useRegex: Boolean(e.use_regex ?? e.useRegex),
            id: typeof e.id === 'string' ? e.id : undefined,
            folder: typeof ext.risu_folder === 'string' ? ext.risu_folder : undefined,
            activationPercent: typeof ext.risu_activationPercent === 'number' ? ext.risu_activationPercent : undefined,
            extentions: typeof e.case_sensitive === 'boolean' ? { risu_case_sensitive: e.case_sensitive } : undefined,
        })
    }
    return out
}

function extractRemoteRegex(cardData: any): customscript[] {
    const list = cardData?.extensions?.risuai?.customScripts
    if (!Array.isArray(list)) return []
    return list.map((r: any) => ({
        comment: String(r?.comment ?? ''),
        in: String(r?.in ?? ''),
        out: String(r?.out ?? ''),
        type: String(r?.type ?? 'editoutput'),
        flag: typeof r?.flag === 'string' ? r.flag : undefined,
        ableFlag: Boolean(r?.ableFlag),
    }))
}

function normalizeLoreForCompare(list: loreBook[]): string {
    return JSON.stringify(
        (list ?? []).map(b => ({
            k: normStr(b.key),
            s: normStr(b.secondkey),
            c: normStr(b.content),
            cm: normStr(b.comment),
            a: !!b.alwaysActive,
            r: !!b.useRegex,
            o: b.insertorder ?? 100,
        })),
    )
}

function normalizeRegexForCompare(list: customscript[]): string {
    return JSON.stringify(
        (list ?? []).map(r => ({
            t: r.type ?? '',
            i: r.in ?? '',
            o: r.out ?? '',
            f: r.flag ?? '',
            af: !!r.ableFlag,
        })),
    )
}

export function diffCharacterAgainstRemoteCard(
    charIndex: number,
    chara: character,
    remoteCard: any,
): RealmUpdateCheckResult {
    const data = remoteCard?.data ?? remoteCard ?? {}
    const localDesc = normStr(chara.desc)
    const remoteDesc = normStr(data.description)
    const localNotes = normStr(chara.creatorNotes)
    const remoteNotes = normStr(data.creator_notes)
    const descChanged = localDesc !== remoteDesc || (!!remoteNotes && localNotes !== remoteNotes)

    const localFm = normStr(chara.firstMessage)
    const remoteFm = normStr(data.first_mes)
    const localAlts = (chara.alternateGreetings ?? []).map(normStr)
    const remoteAlts = (Array.isArray(data.alternate_greetings) ? data.alternate_greetings : []).map(normStr)
    const greetingsChanged = localFm !== remoteFm || JSON.stringify(localAlts) !== JSON.stringify(remoteAlts)

    const remoteLore = extractRemoteLorebooks(data)
    const loreChanged = normalizeLoreForCompare(chara.globalLore ?? []) !== normalizeLoreForCompare(remoteLore)

    const remoteRegex = extractRemoteRegex(data)
    const regexChanged = normalizeRegexForCompare(chara.customscript ?? []) !== normalizeRegexForCompare(remoteRegex)

    const localAssetCount = chara.additionalAssetManifest?.count ?? (chara.additionalAssets?.length ?? 0)
    const remoteAssets = Array.isArray(data.assets) ? data.assets : []
    const remoteExtraAssets = Array.isArray(data.extensions?.risuai?.additionalAssets) ? data.extensions.risuai.additionalAssets : []
    const remoteAssetCount = Math.max(remoteAssets.filter((a: any) => a?.type !== 'icon').length, remoteExtraAssets.length)
    const assetsChanged = remoteAssetCount > 0 && remoteAssetCount !== localAssetCount

    const anyChanged = descChanged || greetingsChanged || loreChanged || regexChanged || assetsChanged

    return {
        charIndex,
        chaId: chara.chaId,
        realmId: chara.realmId ?? '',
        charName: chara.name || 'Unnamed',
        remoteName: String(data.name || chara.name || 'Unnamed'),
        status: anyChanged ? 'updated' : 'up-to-date',
        remoteCard,
        sections: {
            desc: {
                changed: descChanged,
                localSummary: `${localDesc.length}자`,
                remoteSummary: `${remoteDesc.length}자`,
            },
            greetings: {
                changed: greetingsChanged,
                localSummary: `1 + ${localAlts.length}`,
                remoteSummary: `1 + ${remoteAlts.length}`,
            },
            lorebook: {
                changed: loreChanged,
                localSummary: `${(chara.globalLore ?? []).length}`,
                remoteSummary: `${remoteLore.length}`,
            },
            regex: {
                changed: regexChanged,
                localSummary: `${(chara.customscript ?? []).length}`,
                remoteSummary: `${remoteRegex.length}`,
            },
            assets: {
                changed: assetsChanged,
                localSummary: `${localAssetCount}`,
                remoteSummary: `${remoteAssetCount}`,
            },
        },
    }
}

export async function fetchRealmCardJson(realmId: string, signal?: AbortSignal): Promise<any> {
    const url = `https://realm.risuai.net/api/v1/download/json-v3/${encodeURIComponent(realmId)}?non_commercial=true`
    const res = await fetch(url, { signal })
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`)
    }
    return await res.json()
}

export async function checkInstalledRealmUpdates(
    characters: character[],
    onProgress?: (done: number, total: number) => void,
    signal?: AbortSignal,
): Promise<RealmUpdateCheckResult[]> {
    const targets: { index: number; chara: character }[] = []
    for (let i = 0; i < characters.length; i++) {
        const c = characters[i]
        if (c && !c.trashTime && c.realmId && c.realmId.trim()) {
            targets.push({ index: i, chara: c })
        }
    }
    const results: RealmUpdateCheckResult[] = []
    let done = 0
    onProgress?.(0, targets.length)
    for (const { index, chara } of targets) {
        if (signal?.aborted) break
        try {
            const card = await fetchRealmCardJson(chara.realmId, signal)
            results.push(diffCharacterAgainstRemoteCard(index, chara, card))
        } catch (err) {
            results.push({
                charIndex: index,
                chaId: chara.chaId,
                realmId: chara.realmId,
                charName: chara.name || 'Unnamed',
                remoteName: chara.name || 'Unnamed',
                status: 'error',
                error: err instanceof Error ? err.message : String(err),
                sections: {
                    desc: { changed: false, localSummary: '-', remoteSummary: '-' },
                    greetings: { changed: false, localSummary: '-', remoteSummary: '-' },
                    lorebook: { changed: false, localSummary: '-', remoteSummary: '-' },
                    regex: { changed: false, localSummary: '-', remoteSummary: '-' },
                    assets: { changed: false, localSummary: '-', remoteSummary: '-' },
                },
            })
        }
        done++
        onProgress?.(done, targets.length)
    }
    return results
}

/**
 * Selectively merges checked sections from a fetched RisuRealm V3 card into an installed
 * character while preserving all existing chats, branches, pins, and history intact.
 */
export function applySelectiveRealmMerge(
    chara: character,
    remoteCard: any,
    selected: Record<RealmMergeSection, boolean>,
): RealmMergeSection[] {
    const data = remoteCard?.data ?? remoteCard
    if (!data || typeof data !== 'object') return []
    const applied: RealmMergeSection[] = []

    if (selected.desc) {
        if (typeof data.description === 'string') chara.desc = data.description
        if (typeof data.personality === 'string') chara.personality = data.personality
        if (typeof data.scenario === 'string') chara.scenario = data.scenario
        if (typeof data.system_prompt === 'string') chara.systemPrompt = data.system_prompt
        if (typeof data.post_history_instructions === 'string') chara.replaceGlobalNote = data.post_history_instructions
        if (typeof data.creator_notes === 'string') chara.creatorNotes = data.creator_notes
        applied.push('desc')
    }
    if (selected.greetings) {
        if (typeof data.first_mes === 'string') chara.firstMessage = data.first_mes
        if (Array.isArray(data.alternate_greetings)) {
            chara.alternateGreetings = data.alternate_greetings.map((s: unknown) => String(s ?? ''))
        }
        applied.push('greetings')
    }
    if (selected.lorebook) {
        chara.globalLore = extractRemoteLorebooks(data)
        applied.push('lorebook')
    }
    if (selected.regex) {
        chara.customscript = extractRemoteRegex(data)
        applied.push('regex')
    }
    // Note: binary assets in CharX require full download; we flag 'assets' separately in the UI.
    return applied
}
