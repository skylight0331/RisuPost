<script lang="ts">
    import { onDestroy, onMount } from 'svelte'
    import { get } from 'svelte/store'
    import {
        AlertTriangleIcon,
        ArrowLeftIcon,
        BookOpenIcon,
        CheckIcon,
        ChevronDownIcon,
        CodeIcon,
        FileTextIcon,
        HistoryIcon,
        ImageIcon,
        MessageSquareIcon,
        PlusIcon,
        RefreshCwIcon,
        SearchIcon,
        ShieldIcon,
        SlidersHorizontalIcon,
        SplitIcon,
        Trash2Icon,
        Undo2Icon,
        UploadIcon,
        XIcon,
        ZapIcon
    } from '@lucide/svelte'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { isAnyGenerating } from 'src/ts/process/generationState'
    import { alertClear, alertConfirm, alertError, notifySuccess } from 'src/ts/alert'
    import { hydrateCharacterAssets, importCharacterProcess } from 'src/ts/characterCards'
    import { characterFormatUpdate } from 'src/ts/characters'
    import { trackCharacterForSave, trackChatForSave } from 'src/ts/storage/saveLoop.svelte'
    import { requestImmediateSave } from 'src/ts/globalApi.svelte'
    import type { character } from 'src/ts/storage/databaseTypes'
    import {
        applyCharacterUpdate,
        buildUpdatePlan,
        fieldLabel,
        formatItemValue,
        matchUpdateCandidates,
        mergeLoreContent,
        normalizedFileKey,
        resolveKeepSet,
        summarizePlan,
        wordDiff,
        type ItemChoice,
        type ItemKind,
        type UpdateBaseline,
        type UpdateCandidate,
        type UpdateItem,
        type UpdatePlan
    } from 'src/ts/characterUpdate'
    import {
        buildRestoredCharacter,
        characterUpdateModal,
        closeCharacterUpdate,
        getRememberedTarget,
        getUpdateBaseline,
        listUpdateBackups,
        removeUpdateBackup,
        saveRememberedTarget,
        saveUpdateBackup,
        saveUpdateBaseline,
        type CharacterUpdateBackup
    } from 'src/ts/characterUpdateStore.svelte'

    type Screen = 'pick' | 'loading' | 'match' | 'review' | 'done' | 'backups'

    const ko = $derived(DBState.db.language === 'ko')
    const t = (k: string, e: string) => (ko ? k : e)

    let screen = $state<Screen>('pick')
    let dragOver = $state(false)
    let fileInput = $state<HTMLInputElement>()
    let fileQueue = $state<File[]>([])
    let errorMsg = $state('')
    let loadingLabel = $state('')

    // Current comparison session
    let sourceLabel = $state('')
    let sourceFileKey = $state('')
    let sourceSize = $state(0)
    let incomingChar = $state.raw<character | null>(null)
    let targetIndex = $state<number | null>(null)
    let targetChar = $state.raw<character | null>(null)
    let candidates = $state<UpdateCandidate[]>([])
    let selectedCandidateIdx = $state<number>(0)
    let manualTargetIdx = $state<string>('')

    // Diff & merge state
    let baseline = $state.raw<UpdateBaseline | null>(null)
    let plan = $state.raw<UpdatePlan | null>(null)
    let choices = $state<Map<string, ItemChoice>>(new Map())
    let keepExistingOnly = $state(true)
    let showDetail = $state(false)
    let searchQuery = $state('')
    let filterKind = $state<'all' | ItemKind>('all')
    let selectedItemId = $state<string | null>(null)
    let applying = $state(false)

    // Existing bot picker (compare against an already-imported bot)
    let showExistingPicker = $state(false)

    // Done & Backups state
    let doneInfo = $state<{
        name: string
        assets: number
        lore: number
        chats: number
        remappedGreetings: number
        summaryParts: string[]
        backup: CharacterUpdateBackup | null
    } | null>(null)
    let backups = $state<CharacterUpdateBackup[]>([])
    let restoringId = $state<string | null>(null)

    const fixedTarget = $derived(
        characterUpdateModal.targetIndex !== null &&
            DBState.db.characters[characterUpdateModal.targetIndex]?.type === 'character'
            ? (DBState.db.characters[characterUpdateModal.targetIndex] as character)
            : null
    )

    const validCharacters = $derived(
        DBState.db.characters
            .map((c, i) => ({ c, i }))
            .filter(
                ({ c }) =>
                    c &&
                    c.type === 'character' &&
                    !c.trashTime &&
                    !(c as character).coldstorage
            ) as { c: character; i: number }[]
    )

    const otherBotsForCompare = $derived(
        validCharacters.filter(({ i }) => i !== characterUpdateModal.targetIndex)
    )

    const generating = $derived($isAnyGenerating)

    const keepSet = $derived(
        plan ? resolveKeepSet(plan, choices, keepExistingOnly) : new Set<string>()
    )

    const summary = $derived(
        plan && targetChar && incomingChar
            ? summarizePlan(plan, choices, keepExistingOnly, targetChar, incomingChar)
            : null
    )

    const filteredItems = $derived.by(() => {
        if (!plan) return [] as UpdateItem[]
        const q = searchQuery.trim().toLowerCase()
        return plan.items.filter((item) => {
            if (filterKind !== 'all' && item.kind !== filterKind) return false
            if (!q) return true
            const title = itemTitle(item).toLowerCase()
            if (title.includes(q)) return true
            if (formatItemValue(item.unit, item.current).toLowerCase().includes(q)) return true
            if (formatItemValue(item.unit, item.incoming).toLowerCase().includes(q)) return true
            return false
        })
    })

    const activeItem = $derived.by(() => {
        if (!plan || !plan.items.length) return null
        return plan.items.find((i) => i.id === selectedItemId) ?? filteredItems[0] ?? plan.items[0]
    })

    const activeDiff = $derived.by(() => {
        if (!activeItem || activeItem.current === undefined || activeItem.incoming === undefined) return null
        if (activeItem.unit === 'asset' || activeItem.unit === 'emotion') return null
        return wordDiff(
            formatItemValue(activeItem.unit, activeItem.current),
            formatItemValue(activeItem.unit, activeItem.incoming)
        )
    })

    const activeLoreMerge = $derived.by(() => {
        if (!activeItem?.canMergeLore) return null
        const cur = (activeItem.current as { content?: string })?.content ?? ''
        const inc = (activeItem.incoming as { content?: string })?.content ?? ''
        return mergeLoreContent(cur, inc)
    })

    const conflictCount = $derived(plan ? plan.items.filter((i) => i.kind === 'conflict').length : 0)
    const hasMergeableLore = $derived(plan ? plan.items.some((i) => i.canMergeLore) : false)

    function itemTitle(item: UpdateItem): string {
        return item.unit === 'field' ? fieldLabel(item.label, ko) : item.displayName
    }

    function kindLabel(kind: ItemKind): string {
        return {
            conflict: t('충돌', 'Conflict'),
            mine: t('내 수정', 'My edit'),
            update: t('새 버전', 'Update'),
            extra: t('새 버전에 없음', 'Existing only')
        }[kind]
    }

    function changeLabel(type: UpdateItem['changeType']): string {
        return {
            added: t('추가', 'Added'),
            removed: t('삭제', 'Removed'),
            changed: t('변경', 'Changed')
        }[type]
    }

    function formatSize(bytes: number): string {
        if (bytes >= 1e9) return (bytes / 1e9).toFixed(2) + ' GB'
        if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + ' MB'
        if (bytes >= 1e3) return Math.round(bytes / 1e3) + ' KB'
        return bytes + ' B'
    }

    function formatDate(ts: number): string {
        const d = new Date(ts)
        const pad = (n: number) => String(n).padStart(2, '0')
        return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    }

    function countKind(kind: 'all' | ItemKind): number {
        if (!plan) return 0
        if (kind === 'all') return plan.items.length
        return plan.items.filter((i) => i.kind === kind).length
    }

    function setChoice(id: string, pick: ItemChoice) {
        const next = new Map(choices)
        next.set(id, pick)
        choices = next
    }

    function bulkPick(pick: 'inc' | 'cur') {
        const next = new Map(choices)
        for (const item of filteredItems) next.set(item.id, pick)
        choices = next
    }

    function bulkMergeLore() {
        if (!plan) return
        const next = new Map(choices)
        for (const item of plan.items) {
            if (item.canMergeLore) next.set(item.id, 'merge')
        }
        choices = next
    }

    function jumpNextConflict() {
        if (!plan) return
        const conflicts = plan.items.filter((i) => i.kind === 'conflict')
        if (!conflicts.length) return
        if (filterKind !== 'all' && filterKind !== 'conflict') filterKind = 'all'
        const idx = conflicts.findIndex((c) => c.id === selectedItemId)
        selectedItemId = conflicts[(idx + 1) % conflicts.length].id
    }

    function resetReviewState() {
        choices = new Map()
        keepExistingOnly = true
        showDetail = false
        searchQuery = ''
        filterKind = 'all'
        selectedItemId = null
        errorMsg = ''
    }

    async function loadFile(file: File) {
        errorMsg = ''
        screen = 'loading'
        loadingLabel = t(`파일 읽는 중: ${file.name}`, `Reading file: ${file.name}`)
        try {
            const parsed = await importCharacterProcess({
                name: file.name,
                data: file,
                returnCharacter: true
            })
            alertClear()
            if (!parsed || typeof parsed !== 'object' || parsed.type !== 'character') {
                errorMsg = t(
                    '캐릭터 카드 데이터를 읽지 못했습니다. (.charx · .png · .jpg · .json 지원)',
                    'Could not read character card data (.charx, .png, .jpg, .json supported).'
                )
                screen = 'pick'
                return
            }
            incomingChar = await hydrateCharacterAssets(parsed)
            sourceLabel = file.name
            sourceFileKey = normalizedFileKey(file.name)
            sourceSize = file.size

            if (characterUpdateModal.targetIndex !== null && fixedTarget) {
                await openReviewForTarget(characterUpdateModal.targetIndex)
                return
            }

            const remembered = await getRememberedTarget(sourceFileKey)
            candidates = matchUpdateCandidates(incomingChar, DBState.db.characters, remembered, ko)
            selectedCandidateIdx = 0
            manualTargetIdx = ''
            screen = 'match'
        } catch (err) {
            alertClear()
            errorMsg = err instanceof Error ? err.message : String(err)
            screen = 'pick'
        }
    }

    async function compareWithExistingBot(sourceIndex: number) {
        const src = DBState.db.characters[sourceIndex]
        if (!src || src.type !== 'character') return
        errorMsg = ''
        screen = 'loading'
        loadingLabel = t('비교 준비 중…', 'Preparing comparison…')
        try {
            incomingChar = await hydrateCharacterAssets(src as character)
            sourceLabel = `${src.name} (#${sourceIndex + 1})`
            sourceFileKey = ''
            sourceSize = 0
            showExistingPicker = false

            if (characterUpdateModal.targetIndex !== null && fixedTarget) {
                await openReviewForTarget(characterUpdateModal.targetIndex)
                return
            }

            candidates = matchUpdateCandidates(incomingChar, DBState.db.characters, null, ko)
            selectedCandidateIdx = 0
            manualTargetIdx = ''
            screen = 'match'
        } catch (err) {
            errorMsg = err instanceof Error ? err.message : String(err)
            screen = 'pick'
        }
    }

    async function openReviewForTarget(idx: number) {
        const raw = DBState.db.characters[idx]
        if (!raw || raw.type !== 'character' || raw.trashTime || (raw as character).coldstorage) {
            errorMsg = t('업데이트할 캐릭터를 찾을 수 없습니다.', 'Target character is unavailable.')
            screen = 'pick'
            return
        }
        if (!incomingChar) return
        screen = 'loading'
        loadingLabel = t('변경 사항 비교 중…', 'Comparing differences…')
        try {
            const hydratedTarget = await hydrateCharacterAssets(raw as character)
            const savedBase = await getUpdateBaseline(hydratedTarget.chaId)
            const nextPlan = buildUpdatePlan(hydratedTarget, incomingChar, savedBase)

            targetIndex = idx
            targetChar = hydratedTarget
            baseline = savedBase
            plan = nextPlan
            resetReviewState()
            selectedItemId =
                nextPlan.items.find((i) => i.kind === 'conflict')?.id ?? nextPlan.items[0]?.id ?? null
            screen = 'review'
        } catch (err) {
            errorMsg = err instanceof Error ? err.message : String(err)
            screen = 'pick'
        }
    }

    function confirmMatch() {
        if (manualTargetIdx !== '') {
            void openReviewForTarget(Number(manualTargetIdx))
            return
        }
        const chosen = candidates[selectedCandidateIdx]
        if (chosen) {
            void openReviewForTarget(chosen.index)
        }
    }

    async function handleFiles(files: FileList | File[] | null | undefined) {
        const list = Array.from(files ?? []).filter((f) =>
            /\.(?:charx|png|jpe?g|json)$/i.test(f.name)
        )
        if (!list.length) {
            errorMsg = t(
                '지원하는 캐릭터 파일(.charx · .png · .jpg · .json)을 선택해 주세요.',
                'Please choose a supported character file (.charx, .png, .jpg, .json).'
            )
            return
        }
        fileQueue = [...list.slice(1), ...fileQueue]
        await loadFile(list[0])
    }

    async function nextQueuedFile() {
        const next = fileQueue[0]
        if (!next) {
            screen = 'pick'
            return
        }
        fileQueue = fileQueue.slice(1)
        await loadFile(next)
    }

    async function applyUpdate() {
        if (applying || !plan || !targetChar || !incomingChar || targetIndex === null) return
        if (get(isAnyGenerating)) {
            errorMsg = t(
                '응답 생성이 끝난 뒤 업데이트해 주세요.',
                'Please wait for generation to finish before updating.'
            )
            return
        }
        applying = true
        errorMsg = ''
        try {
            const db = DBState.db
            let idx = targetIndex
            let live = db.characters[idx]
            if (!live || live.chaId !== targetChar.chaId) {
                idx = db.characters.findIndex((c) => c?.chaId === targetChar!.chaId)
                live = idx >= 0 ? db.characters[idx] : undefined
            }
            if (!live || live.type !== 'character' || live.trashTime || (live as character).coldstorage) {
                throw new Error(t('업데이트할 캐릭터를 찾을 수 없습니다.', 'Target character could not be found.'))
            }

            const hydratedLive = await hydrateCharacterAssets(live as character)
            const applied = applyCharacterUpdate(
                hydratedLive,
                incomingChar,
                plan,
                choices,
                keepExistingOnly
            )

            let backup: CharacterUpdateBackup | null = null
            try {
                backup = await saveUpdateBackup(
                    hydratedLive,
                    sourceLabel,
                    applied.summaryParts.join(' · ') || t('변화 없음', 'No changes')
                )
            } catch (bkErr) {
                throw new Error(
                    t(
                        `백업을 만들지 못해 업데이트를 중단했습니다: ${bkErr instanceof Error ? bkErr.message : String(bkErr)}`,
                        `Backup failed; update aborted: ${bkErr instanceof Error ? bkErr.message : String(bkErr)}`
                    )
                )
            }

            db.characters[idx] = applied.merged
            characterFormatUpdate(idx)
            trackCharacterForSave(applied.merged.chaId)
            if (applied.remappedGreetings > 0 && Array.isArray(applied.merged.chats)) {
                for (const c of applied.merged.chats) {
                    if (c?.id && !c._placeholder) trackChatForSave(applied.merged.chaId, c.id)
                }
            }
            void requestImmediateSave()

            await saveUpdateBaseline(applied.merged.chaId, applied.baseline)
            if (sourceFileKey) await saveRememberedTarget(sourceFileKey, applied.merged.chaId)

            doneInfo = {
                name: applied.merged.name,
                assets:
                    (applied.merged.additionalAssets?.length ?? 0) +
                    (applied.merged.emotionImages?.length ?? 0),
                lore: applied.merged.globalLore?.length ?? 0,
                chats: applied.merged.chats?.length ?? 0,
                remappedGreetings: applied.remappedGreetings,
                summaryParts: applied.summaryParts,
                backup
            }
            notifySuccess(t('대화 기록을 유지하고 업데이트했습니다.', 'Character updated while keeping chats.'))
            screen = 'done'
        } catch (err) {
            errorMsg = err instanceof Error ? err.message : String(err)
        } finally {
            applying = false
        }
    }

    async function openBackups() {
        backups = await listUpdateBackups()
        errorMsg = ''
        screen = 'backups'
    }

    async function restoreBackup(entry: CharacterUpdateBackup) {
        if (restoringId) return
        if (get(isAnyGenerating)) {
            alertError(t('응답 생성이 끝난 뒤 되돌려 주세요.', 'Wait for generation to finish first.'))
            return
        }
        const ok = await alertConfirm(
            t(
                `'${entry.name}'을(를) ${formatDate(entry.createdAt)} 업데이트 직전 상태로 되돌릴까요?\n현재 채팅 기록과 설정은 그대로 유지됩니다.`,
                `Restore '${entry.name}' to before the ${formatDate(entry.createdAt)} update?\nYour current chats and personal settings are kept.`
            )
        )
        if (!ok) return
        restoringId = entry.id
        try {
            const db = DBState.db
            const idx = db.characters.findIndex((c) => c?.chaId === entry.chaId)
            if (idx < 0 || db.characters[idx]?.type !== 'character') {
                throw new Error(t('해당 캐릭터가 목록에 없습니다.', 'Character no longer exists in the list.'))
            }
            const hydrated = await hydrateCharacterAssets(db.characters[idx] as character)
            const restored = buildRestoredCharacter(hydrated, entry)
            db.characters[idx] = restored
            characterFormatUpdate(idx)
            trackCharacterForSave(restored.chaId)
            void requestImmediateSave()
            notifySuccess(t('업데이트 이전 상태로 되돌렸습니다.', 'Restored to pre-update state.'))
            if (screen === 'done') {
                closeCharacterUpdate()
            } else {
                backups = await listUpdateBackups()
            }
        } catch (err) {
            alertError(err instanceof Error ? err.message : String(err))
        } finally {
            restoringId = null
        }
    }

    async function deleteBackup(id: string) {
        await removeUpdateBackup(id)
        backups = await listUpdateBackups()
    }

    function onKeydown(e: KeyboardEvent) {
        if (e.key === 'Escape' && !applying) closeCharacterUpdate()
    }

    onMount(() => {
        window.addEventListener('keydown', onKeydown)
        if (characterUpdateModal.initialFiles.length > 0) {
            void handleFiles(characterUpdateModal.initialFiles)
        }
    })

    onDestroy(() => {
        window.removeEventListener('keydown', onKeydown)
    })
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div
    class="cu-overlay"
    onclick={(e) => {
        if (e.target === e.currentTarget && !applying) closeCharacterUpdate()
    }}
>
    <div class="cu-win" class:wide={screen === 'review' && showDetail} role="dialog" aria-modal="true">
        <div class="cu-head">
            <div class="cu-title">
                <RefreshCwIcon size={19} />
                <h2>
                    {#if fixedTarget}
                        {fixedTarget.name} · {t('캐릭터 업데이트', 'Character Update')}
                    {:else}
                        {t('캐릭터 업데이트', 'Character Update')}
                    {/if}
                </h2>
            </div>
            <button
                type="button"
                class="cu-icon-btn"
                disabled={applying}
                aria-label={t('닫기', 'Close')}
                onclick={closeCharacterUpdate}
            >
                <XIcon size={18} />
            </button>
        </div>

        {#if screen === 'pick'}
            <p class="cu-sub">
                {t(
                    '새 버전의 캐릭터 파일을 끌어 놓거나 고르면 바뀐 항목만 비교해 업데이트합니다. 채팅·메모·TTS·장기 기억·모듈 연결은 그대로 유지됩니다.',
                    'Drop or choose a newer character file to diff and update selectively. Chats, notes, TTS, memory and module links stay intact.'
                )}
            </p>
            <div
                class="cu-drop"
                class:over={dragOver}
                ondragover={(e) => {
                    e.preventDefault()
                    dragOver = true
                }}
                ondragleave={() => (dragOver = false)}
                ondrop={(e) => {
                    e.preventDefault()
                    dragOver = false
                    void handleFiles(e.dataTransfer?.files)
                }}
            >
                <UploadIcon size={28} />
                <strong>{t('파일을 여기로 끌어 놓거나 아래에서 고르세요 (여러 개 가능)', 'Drop character files here or pick below (multiple allowed)')}</strong>
                <span class="cu-muted">.charx · .png · .jpg · .jpeg · .json</span>
                <button type="button" class="cu-btn primary" onclick={() => fileInput?.click()}>
                    {t('파일 고르기', 'Choose File')}
                </button>
                <input
                    bind:this={fileInput}
                    type="file"
                    multiple
                    accept=".charx,.png,.jpg,.jpeg,.json"
                    style="display:none"
                    onchange={(e) => {
                        void handleFiles(e.currentTarget.files)
                        e.currentTarget.value = ''
                    }}
                />
            </div>

            {#if otherBotsForCompare.length > 0}
                <div class="cu-card">
                    <button
                        type="button"
                        class="cu-fold-btn"
                        onclick={() => (showExistingPicker = !showExistingPicker)}
                    >
                        <span>{t('이미 목록에 가져온 다른 봇으로 비교하기', 'Compare with an already-imported bot')}</span>
                        <ChevronDownIcon size={16} />
                    </button>
                    {#if showExistingPicker}
                        <div class="cu-existing-list">
                            {#each otherBotsForCompare as { c, i } (c.chaId)}
                                <button
                                    type="button"
                                    class="cu-existing-row"
                                    onclick={() => void compareWithExistingBot(i)}
                                >
                                    <span class="cu-existing-name">#{i + 1} {c.name}</span>
                                    <span class="cu-muted">
                                        {t(`로어북 ${c.globalLore?.length ?? 0} · 에셋 ${(c.additionalAssets?.length ?? 0) + (c.emotionImages?.length ?? 0)}`, `Lore ${c.globalLore?.length ?? 0} · Assets ${(c.additionalAssets?.length ?? 0) + (c.emotionImages?.length ?? 0)}`)}
                                    </span>
                                </button>
                            {/each}
                        </div>
                    {/if}
                </div>
            {/if}

            {#if errorMsg}
                <div class="cu-err">{errorMsg}</div>
            {/if}

            {#if fileQueue.length > 0}
                <div class="cu-muted">{t(`대기 중인 파일 ${fileQueue.length}개`, `${fileQueue.length} file(s) queued`)}</div>
            {/if}

            <div class="cu-footer">
                <button type="button" class="cu-btn" onclick={openBackups}>
                    <HistoryIcon size={15} />{t('백업 · 되돌리기', 'Backups & Restore')}
                </button>
                <div class="cu-spacer"></div>
                {#if fileQueue.length > 0}
                    <button type="button" class="cu-btn primary" onclick={nextQueuedFile}>
                        {t('다음 파일', 'Next file')}
                    </button>
                {/if}
                <button type="button" class="cu-btn" onclick={closeCharacterUpdate}>
                    {t('닫기', 'Close')}
                </button>
            </div>

        {:else if screen === 'loading'}
            <div class="cu-card cu-loading">
                <div class="cu-spinner"></div>
                <span>{loadingLabel}</span>
            </div>

        {:else if screen === 'match' && incomingChar}
            <div class="cu-card cu-meta-grid">
                <b>{t('파일', 'File')}</b>
                <span>{sourceLabel}{sourceSize ? ` (${formatSize(sourceSize)})` : ''}</span>
                <b>{t('이름', 'Name')}</b>
                <span>{incomingChar.name}</span>
                <b>{t('구성', 'Contents')}</b>
                <span>
                    {t(
                        `에셋 ${(incomingChar.additionalAssets?.length ?? 0) + (incomingChar.emotionImages?.length ?? 0)}개 · 로어북 ${incomingChar.globalLore?.length ?? 0}개`,
                        `${(incomingChar.additionalAssets?.length ?? 0) + (incomingChar.emotionImages?.length ?? 0)} assets · ${incomingChar.globalLore?.length ?? 0} lorebook entries`
                    )}
                </span>
            </div>

            <div class="cu-card cu-stack">
                <div class="cu-section-title">
                    {candidates.length
                        ? t('어느 캐릭터를 업데이트할까요?', 'Which character do you want to update?')
                        : t('비슷한 기존 캐릭터를 찾지 못했습니다. 아래 목록에서 직접 골라 주세요.', 'No close match found. Select a character manually below.')}
                </div>
                {#each candidates.slice(0, 6) as cand, idx (cand.chaId)}
                    <label class="cu-radio-row" class:selected={manualTargetIdx === '' && selectedCandidateIdx === idx}>
                        <input
                            type="radio"
                            name="cu-target"
                            checked={manualTargetIdx === '' && selectedCandidateIdx === idx}
                            onchange={() => {
                                selectedCandidateIdx = idx
                                manualTargetIdx = ''
                            }}
                        />
                        <div class="cu-radio-body">
                            <div class="cu-radio-top">
                                <b>{cand.name}</b>
                                <span class="cu-badge {cand.confidence}">
                                    {cand.confidence === 'high'
                                        ? t('일치 높음', 'High match')
                                        : cand.confidence === 'medium'
                                          ? t('보통', 'Medium')
                                          : t('낮음', 'Low')}
                                </span>
                            </div>
                            <div class="cu-muted">
                                {cand.reasons.join(' · ')} · {t(`에셋 ${cand.assetCount}개 · 로어북 ${cand.loreCount}개`, `${cand.assetCount} assets · ${cand.loreCount} lore`)}
                            </div>
                        </div>
                    </label>
                {/each}

                <label class="cu-manual-select">
                    <span class="cu-muted">{t('목록에서 직접 고르기', 'Choose manually from list')}</span>
                    <select bind:value={manualTargetIdx}>
                        <option value="">{t('— 직접 선택 안 함 —', '— Not selected —')}</option>
                        {#each validCharacters as { c, i } (c.chaId)}
                            <option value={String(i)}>#{i + 1} {c.name}</option>
                        {/each}
                    </select>
                </label>
            </div>

            <div class="cu-footer">
                <button type="button" class="cu-btn" onclick={() => (screen = 'pick')}>
                    <ArrowLeftIcon size={15} />{t('뒤로', 'Back')}
                </button>
                <div class="cu-spacer"></div>
                <button
                    type="button"
                    class="cu-btn primary"
                    disabled={manualTargetIdx === '' && candidates.length === 0}
                    onclick={confirmMatch}
                >
                    {t('다음 · 비교하기', 'Next · Compare')}
                </button>
            </div>

        {:else if screen === 'review' && plan && summary && targetChar && incomingChar}
            <div class="cu-card cu-stack">
                <div class="cu-review-head">
                    <span class="cu-kind-pill">{t('캐릭터', 'Character')}</span>
                    <b>{targetChar.name}</b>
                    {#if targetChar.name !== incomingChar.name}
                        <span class="cu-muted">→ <b>{incomingChar.name}</b></span>
                    {/if}
                    <span class="cu-muted cu-source-chip">{sourceLabel}</span>
                </div>

                <!-- Summary Tiles -->
                <div class="cu-tiles">
                    <div class="cu-tile upd" class:zero={summary.tiles.update === 0}>
                        <RefreshCwIcon size={15} />
                        <b>{summary.tiles.update}</b>
                        <span>{t('새 버전 적용', 'Apply new')}</span>
                    </div>
                    <div class="cu-tile add" class:zero={summary.tiles.added === 0}>
                        <PlusIcon size={15} />
                        <b>{summary.tiles.added}</b>
                        <span>{t('추가', 'Added')}</span>
                    </div>
                    <div class="cu-tile del" class:zero={summary.tiles.removed === 0}>
                        <Trash2Icon size={15} />
                        <b>{summary.tiles.removed}</b>
                        <span>{t('삭제', 'Removed')}</span>
                    </div>
                    <div class="cu-tile mine" class:zero={summary.tiles.keptMine === 0}>
                        <ShieldIcon size={15} />
                        <b>{summary.tiles.keptMine}</b>
                        <span>{t('내 것 유지', 'Keep mine')}</span>
                    </div>
                    {#if plan.hasBase}
                        <div class="cu-tile cf" class:zero={summary.tiles.conflict === 0}>
                            <AlertTriangleIcon size={15} />
                            <b>{summary.tiles.conflict}</b>
                            <span>{t('충돌', 'Conflict')}</span>
                        </div>
                    {/if}
                </div>

                {#if !showDetail}
                    <!-- Category Summary Rows -->
                    <div class="cu-rows">
                        {#if summary.texts.length > 0}
                            <div class="cu-cat-row">
                                <span class="cu-cat-label"><FileTextIcon size={14} />{t('글', 'Text')}</span>
                                <span class="cu-cat-val">
                                    {#each summary.texts.slice(0, 6) as key}
                                        <i class="cu-chip">{fieldLabel(key, ko)}</i>
                                    {/each}
                                    {#if summary.texts.length > 6}
                                        <span class="cu-muted">{t(`외 ${summary.texts.length - 6}개`, `+${summary.texts.length - 6} more`)}</span>
                                    {/if}
                                </span>
                            </div>
                        {/if}
                        <div class="cu-cat-row">
                            <span class="cu-cat-label"><BookOpenIcon size={14} />{t('로어북', 'Lorebook')}</span>
                            <span class="cu-cat-val">
                                {#if summary.lore.added}<i class="cu-pl add">+{summary.lore.added}</i>{/if}
                                {#if summary.lore.removed}<i class="cu-pl del">-{summary.lore.removed}</i>{/if}
                                {#if summary.lore.changed}<i class="cu-pl chg">~{summary.lore.changed}</i>{/if}
                                {#if !summary.lore.added && !summary.lore.removed && !summary.lore.changed}
                                    <span class="cu-muted">{t('그대로', 'Unchanged')}</span>
                                {/if}
                            </span>
                        </div>
                        {#if summary.regex.added + summary.regex.removed + summary.regex.changed > 0}
                            <div class="cu-cat-row">
                                <span class="cu-cat-label"><CodeIcon size={14} />{t('정규식', 'Regex')}</span>
                                <span class="cu-cat-val">
                                    {#if summary.regex.added}<i class="cu-pl add">+{summary.regex.added}</i>{/if}
                                    {#if summary.regex.removed}<i class="cu-pl del">-{summary.regex.removed}</i>{/if}
                                    {#if summary.regex.changed}<i class="cu-pl chg">~{summary.regex.changed}</i>{/if}
                                </span>
                            </div>
                        {/if}
                        {#if summary.triggersChanged}
                            <div class="cu-cat-row">
                                <span class="cu-cat-label"><ZapIcon size={14} />{t('트리거', 'Triggers')}</span>
                                <span class="cu-cat-val"><i class="cu-pl chg">{t('바뀜', 'Changed')}</i></span>
                            </div>
                        {/if}
                        {#if summary.assets.added + summary.assets.removed + summary.assets.changed > 0}
                            <div class="cu-cat-row">
                                <span class="cu-cat-label"><ImageIcon size={14} />{t('에셋', 'Assets')}</span>
                                <span class="cu-cat-val">
                                    {#if summary.assets.added}<i class="cu-pl add">+{summary.assets.added}</i>{/if}
                                    {#if summary.assets.removed}<i class="cu-pl del">-{summary.assets.removed}</i>{/if}
                                    {#if summary.assets.changed}<i class="cu-pl chg">~{summary.assets.changed}</i>{/if}
                                    <span class="cu-muted">{summary.assets.from} → {summary.assets.to}{t('개', '')}</span>
                                </span>
                            </div>
                        {/if}
                        {#if summary.others.length > 0}
                            <div class="cu-cat-row">
                                <span class="cu-cat-label"><SlidersHorizontalIcon size={14} />{t('설정', 'Settings')}</span>
                                <span class="cu-cat-val">
                                    {#each summary.others.slice(0, 5) as key}
                                        <i class="cu-chip">{fieldLabel(key, ko)}</i>
                                    {/each}
                                    {#if summary.others.length > 5}
                                        <span class="cu-muted">{t(`외 ${summary.others.length - 5}개`, `+${summary.others.length - 5} more`)}</span>
                                    {/if}
                                </span>
                            </div>
                        {/if}
                        {#if summary.chats > 0}
                            <div class="cu-cat-row">
                                <span class="cu-cat-label"><MessageSquareIcon size={14} />{t('채팅', 'Chats')}</span>
                                <span class="cu-cat-val">
                                    <i class="cu-pl ok"><CheckIcon size={12} /> {t(`${summary.chats}개 그대로`, `${summary.chats} kept`)}</i>
                                </span>
                            </div>
                        {/if}
                    </div>
                {/if}

                {#if summary.luaTriggers > 1}
                    <div class="cu-warn">
                        {t(
                            `업데이트 뒤 Lua 트리거가 ${summary.luaTriggers}개 남아요. 옛 버전 Lua가 섞여 있으면 순서대로 함께 돌아 출력이 꼬일 수 있으니 ‘자세히 보기’에서 트리거 항목을 확인해 주세요.`,
                            `${summary.luaTriggers} Lua triggers remain after update. Running old and new Lua scripts together may break output—please review triggers in Details.`
                        )}
                    </div>
                {/if}

                {#if incomingChar.lowLevelAccess && !targetChar.lowLevelAccess}
                    <div class="cu-warn">
                        {t(
                            '새 버전에 고급 접근 권한(Low-level Access)이 포함되어 있지만, 보안을 위해 비활성화된 상태로 적용합니다.',
                            'The new card requests Low-level Access, which is disabled automatically for safety.'
                        )}
                    </div>
                {/if}

                {#if !plan.hasBase}
                    <div class="cu-info-box">
                        {t(
                            '이전 업데이트 기준 기록이 없어 지금 내용과 새 버전을 2방향으로 비교합니다. 이번 업데이트부터 기준 기록이 저장되어 다음부터는 내가 수정한 항목을 자동으로 구분해 지킵니다.',
                            'No baseline recorded yet, so comparing current vs. incoming (2-way). This update saves a baseline so future updates automatically preserve your edits (3-way).'
                        )}
                    </div>
                    <label class="cu-check-row">
                        <input type="checkbox" bind:checked={keepExistingOnly} />
                        <span>
                            <b>{t('새 버전에 없는 기존 로어북·에셋·트리거 유지', 'Keep existing lorebook, assets & triggers missing in new version')}</b>
                            <small class="cu-muted">
                                {t(
                                    '직접 추가한 항목을 지킵니다. (Lua 트리거는 구버전과 신버전이 겹쳐 돌아 오류가 나지 않도록 자동 유지에서 제외됩니다.)',
                                    'Preserves entries you added locally. (Lua triggers are excluded automatically to avoid conflicting old/new scripts.)'
                                )}
                            </small>
                        </span>
                    </label>
                {/if}

                {#if plan.items.length === 0}
                    <div class="cu-muted">{t('바뀌는 항목이 없습니다.', 'No differences found.')}</div>
                {:else}
                    <button
                        type="button"
                        class="cu-detail-toggle"
                        class:open={showDetail}
                        onclick={() => (showDetail = !showDetail)}
                    >
                        <SplitIcon size={17} />
                        <span class="cu-detail-toggle-text">
                            <b>{showDetail ? t('간단히 보기', 'Compact view') : t('자세히 보기 · 항목별 비교', 'Inspect & choose per item')}</b>
                            <small class="cu-muted">
                                {showDetail
                                    ? t('요약 보기로 돌아갑니다', 'Return to summary view')
                                    : t(
                                          `바뀐 항목 ${plan.items.length}개를 나란히 비교하며 고르기${conflictCount ? ` · 충돌 ${conflictCount}개` : ''}`,
                                          `Compare ${plan.items.length} changed items side by side${conflictCount ? ` · ${conflictCount} conflicts` : ''}`
                                      )}
                            </small>
                        </span>
                        <ChevronDownIcon size={16} />
                    </button>

                    {#if showDetail}
                        <div class="cu-split">
                            <div class="cu-left">
                                <div class="cu-search-box">
                                    <SearchIcon size={14} />
                                    <input
                                        type="text"
                                        bind:value={searchQuery}
                                        placeholder={t('항목 이름·내용 검색', 'Search name or text')}
                                    />
                                </div>
                                <div class="cu-chips-row">
                                    {#each (['all', 'conflict', 'mine', 'update', 'extra'] as const).filter((k) => k === 'all' || countKind(k) > 0) as kind}
                                        <button
                                            type="button"
                                            class="cu-filter-chip {kind}"
                                            class:on={filterKind === kind}
                                            onclick={() => (filterKind = kind)}
                                        >
                                            {kind === 'all' ? t('전체', 'All') : kindLabel(kind)}
                                            <b>{countKind(kind)}</b>
                                        </button>
                                    {/each}
                                </div>
                                <div class="cu-bulk-row">
                                    <button type="button" class="cu-mini-btn" onclick={() => bulkPick('inc')}>
                                        <RefreshCwIcon size={12} />{t('보이는 것 모두 새 버전', 'All visible → New')}
                                    </button>
                                    <button type="button" class="cu-mini-btn" onclick={() => bulkPick('cur')}>
                                        <ShieldIcon size={12} />{t('모두 내 것', 'All → Mine')}
                                    </button>
                                    {#if conflictCount > 0}
                                        <button type="button" class="cu-mini-btn warn" onclick={jumpNextConflict}>
                                            <AlertTriangleIcon size={12} />{t('다음 충돌', 'Next conflict')}
                                        </button>
                                    {/if}
                                    {#if hasMergeableLore}
                                        <button type="button" class="cu-mini-btn merge" onclick={bulkMergeLore}>
                                            <SplitIcon size={12} />{t('고친 로어북 모두 합치기', 'Merge all edited lore')}
                                        </button>
                                    {/if}
                                </div>

                                <div class="cu-item-list">
                                    {#each filteredItems.slice(0, 300) as item (item.id)}
                                        {@const mergedChoice = choices.get(item.id) === 'merge' && item.canMergeLore}
                                        {@const kept = keepSet.has(item.id) && !mergedChoice}
                                        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                        <div
                                            class="cu-item-row {item.kind}"
                                            class:sel={activeItem?.id === item.id}
                                            onclick={() => (selectedItemId = item.id)}
                                        >
                                            <div class="cu-item-info">
                                                <b>{itemTitle(item)}</b>
                                                <div class="cu-item-tags">
                                                    <span class="cu-tg {item.kind}">{kindLabel(item.kind)}</span>
                                                    <span class="cu-tg">{changeLabel(item.changeType)}</span>
                                                    {#if item.isLua}<span class="cu-tg conflict">Lua</span>{/if}
                                                </div>
                                            </div>
                                            <div class="cu-item-actions" onclick={(e) => e.stopPropagation()}>
                                                <button
                                                    type="button"
                                                    class:on={!kept && !mergedChoice}
                                                    data-v="inc"
                                                    title={t('새 버전 적용', 'Use new')}
                                                    onclick={() => setChoice(item.id, 'inc')}
                                                >
                                                    <RefreshCwIcon size={12} />
                                                </button>
                                                <button
                                                    type="button"
                                                    class:on={kept}
                                                    data-v="cur"
                                                    title={t('내 것 유지', 'Keep mine')}
                                                    onclick={() => setChoice(item.id, 'cur')}
                                                >
                                                    <ShieldIcon size={12} />
                                                </button>
                                                {#if item.canMergeLore}
                                                    <button
                                                        type="button"
                                                        class:on={mergedChoice}
                                                        data-v="merge"
                                                        title={t('합치기: 내 글 유지 + 새 부분 추가', 'Merge: keep mine + add new')}
                                                        onclick={() => setChoice(item.id, 'merge')}
                                                    >
                                                        <SplitIcon size={12} />
                                                    </button>
                                                {/if}
                                            </div>
                                        </div>
                                    {:else}
                                        <div class="cu-muted" style="padding:12px">{t('조건에 맞는 항목이 없습니다.', 'No matching items.')}</div>
                                    {/each}
                                    {#if filteredItems.length > 300}
                                        <div class="cu-muted" style="padding:8px">
                                            {t('앞쪽 300개만 표시합니다. 검색어로 좁혀 보세요.', 'Showing first 300 items. Narrow down with search.')}
                                        </div>
                                    {/if}
                                </div>
                            </div>

                            <div class="cu-right">
                                {#if activeItem}
                                    {@const isMerge = choices.get(activeItem.id) === 'merge' && activeItem.canMergeLore}
                                    {@const isCur = keepSet.has(activeItem.id) && !isMerge}
                                    <div class="cu-pane-head">
                                        <b>{itemTitle(activeItem)}</b>
                                        <div class="cu-item-tags">
                                            <span class="cu-tg {activeItem.kind}">{kindLabel(activeItem.kind)}</span>
                                            <span class="cu-tg">{changeLabel(activeItem.changeType)}</span>
                                            {#if activeItem.isLua}<span class="cu-tg conflict">Lua</span>{/if}
                                        </div>
                                    </div>

                                    <div class="cu-seg">
                                        <button
                                            type="button"
                                            class:on={!isCur && !isMerge}
                                            data-pick="inc"
                                            onclick={() => setChoice(activeItem.id, 'inc')}
                                        >
                                            <RefreshCwIcon size={14} />{t('새 버전 적용', 'Apply new')}
                                        </button>
                                        <button
                                            type="button"
                                            class:on={isCur}
                                            data-pick="cur"
                                            onclick={() => setChoice(activeItem.id, 'cur')}
                                        >
                                            <ShieldIcon size={14} />{t('내 것 유지', 'Keep mine')}
                                        </button>
                                        {#if activeLoreMerge?.ok}
                                            <button
                                                type="button"
                                                class:on={isMerge}
                                                data-pick="merge"
                                                onclick={() => setChoice(activeItem.id, 'merge')}
                                            >
                                                <SplitIcon size={14} />{t('합치기', 'Merge')}
                                            </button>
                                        {/if}
                                    </div>

                                    {#if activeLoreMerge?.ok}
                                        <div class="cu-cap">
                                            {t('합치기 미리보기', 'Merge preview')}
                                            <span class="cu-muted">
                                                — {t(`내 글 유지 · 새 문단 ${activeLoreMerge.added}곳 추가`, `Keep mine + add ${activeLoreMerge.added} new block(s)`)}
                                                {#if activeLoreMerge.skipped}
                                                    · {t(`유사 구간 ${activeLoreMerge.skipped}곳 건너뜀`, `${activeLoreMerge.skipped} similar skipped`)}
                                                {/if}
                                            </span>
                                        </div>
                                        {#if isMerge}
                                            <div class="cu-merge-box">{activeLoreMerge.text}</div>
                                        {/if}
                                    {/if}

                                    {#if activeDiff}
                                        <div class="cu-cap">
                                            {t('바뀐 곳', 'Diff')}
                                            <span class="cu-muted">
                                                — <del>{t('지운 글', 'Removed')}</del> <ins>{t('새 글', 'Added')}</ins>
                                            </span>
                                        </div>
                                        <div class="cu-diff-box">
                                            {#each activeDiff.parts as part}
                                                {#if part.op === 'same'}{part.text}{:else if part.op === 'add'}<ins>{part.text}</ins>{:else}<del>{part.text}</del>{/if}
                                            {/each}
                                            {#if activeDiff.cut}
                                                <div class="cu-muted">{t('글이 길어 변경 주변 일부만 표시합니다.', 'Showing excerpt around changes.')}</div>
                                            {/if}
                                        </div>
                                    {/if}

                                    <div class="cu-cols">
                                        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                        <div
                                            class="cu-col"
                                            class:pick={isCur}
                                            onclick={() => setChoice(activeItem.id, 'cur')}
                                            title={t('눌러서 지금 것 유지', 'Click to keep current')}
                                        >
                                            <div class="cu-cap">
                                                {t('지금', 'Current')}
                                                {#if isCur}<span class="cu-tg mine">{t('유지', 'Kept')}</span>{/if}
                                            </div>
                                            <div class="cu-text">
                                                {formatItemValue(activeItem.unit, activeItem.current) || t('(없음)', '(Empty)')}
                                            </div>
                                        </div>
                                        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                                        <div
                                            class="cu-col"
                                            class:pick={!isCur && !isMerge}
                                            onclick={() => setChoice(activeItem.id, 'inc')}
                                            title={t('눌러서 새 버전 적용', 'Click to apply new')}
                                        >
                                            <div class="cu-cap">
                                                {t('새 버전', 'Incoming')}
                                                {#if !isCur && !isMerge}<span class="cu-tg update">{t('적용', 'Applied')}</span>{/if}
                                            </div>
                                            <div class="cu-text">
                                                {formatItemValue(activeItem.unit, activeItem.incoming) || t('(없음)', '(Empty)')}
                                            </div>
                                        </div>
                                    </div>
                                {:else}
                                    <div class="cu-empty-pane">
                                        <SplitIcon size={26} />
                                        <span>{t('왼쪽에서 항목을 고르면 지금과 새 버전을 나란히 보여 드립니다.', 'Select an item on the left to compare.')}</span>
                                    </div>
                                {/if}
                            </div>
                        </div>
                    {/if}
                {/if}

                {#if generating}
                    <div class="cu-err">
                        {t('응답이 생성되는 중입니다. 생성이 끝난 뒤 업데이트해 주세요.', 'A response is currently generating. Wait until it finishes.')}
                    </div>
                {/if}
                {#if errorMsg}
                    <div class="cu-err">{errorMsg}</div>
                {/if}

                <p class="cu-muted" style="margin:2px 0 0">
                    {t(
                        '채팅·메모·TTS·장기 기억 설정은 그대로 유지되며, 대체 인사말 순서가 바뀌어도 각 채팅이 고른 인사말을 자동으로 맞춥니다. 적용 전 상태를 백업해 언제든 되돌릴 수 있습니다.',
                        'Chats, notes, TTS and memory settings stay untouched. Alternate greeting indices remap automatically, and a pre-update backup is saved for one-click restore.'
                    )}
                </p>
            </div>

            <div class="cu-footer">
                <button
                    type="button"
                    class="cu-btn"
                    disabled={applying}
                    onclick={() => (screen = fixedTarget ? 'pick' : 'match')}
                >
                    <ArrowLeftIcon size={15} />{t('뒤로', 'Back')}
                </button>
                <div class="cu-spacer"></div>
                <button type="button" class="cu-btn" disabled={applying} onclick={closeCharacterUpdate}>
                    {t('취소', 'Cancel')}
                </button>
                <button
                    type="button"
                    class="cu-btn primary"
                    disabled={applying || generating}
                    onclick={applyUpdate}
                >
                    {#if applying}
                        {t('업데이트 적용 중…', 'Applying…')}
                    {:else}
                        <CheckIcon size={15} />{t('업데이트 적용', 'Apply Update')}
                    {/if}
                </button>
            </div>

        {:else if screen === 'done' && doneInfo}
            <div class="cu-card cu-stack">
                <div class="cu-done-head">
                    <span class="cu-done-icon"><CheckIcon size={20} /></span>
                    <div>
                        <b>{doneInfo.name} {t('업데이트 완료', 'Updated')}</b>
                        <div class="cu-muted">
                            {t(
                                `전체 에셋 ${doneInfo.assets}개 · 로어북 ${doneInfo.lore}개 · 채팅 ${doneInfo.chats}개 유지`,
                                `${doneInfo.assets} assets · ${doneInfo.lore} lore entries · ${doneInfo.chats} chats preserved`
                            )}
                            {#if doneInfo.remappedGreetings > 0}
                                · {t(`인사말 번호 맞춤 ${doneInfo.remappedGreetings}건`, `${doneInfo.remappedGreetings} greeting index remapped`)}
                            {/if}
                        </div>
                    </div>
                </div>
                {#if doneInfo.summaryParts.length > 0}
                    <div class="cu-muted">{doneInfo.summaryParts.join(' · ')}</div>
                {/if}
            </div>

            <div class="cu-footer">
                {#if doneInfo.backup}
                    <button
                        type="button"
                        class="cu-btn"
                        disabled={!!restoringId}
                        onclick={() => doneInfo?.backup && restoreBackup(doneInfo.backup)}
                    >
                        <Undo2Icon size={15} />{t('바로 되돌리기', 'Undo Update')}
                    </button>
                {/if}
                <div class="cu-spacer"></div>
                {#if fileQueue.length > 0}
                    <button type="button" class="cu-btn primary" onclick={nextQueuedFile}>
                        {t(`다음 파일 (${fileQueue.length})`, `Next file (${fileQueue.length})`)}
                    </button>
                {:else}
                    <button type="button" class="cu-btn" onclick={() => (screen = 'pick')}>
                        {t('다른 파일', 'Another file')}
                    </button>
                {/if}
                <button type="button" class="cu-btn primary" onclick={closeCharacterUpdate}>
                    {t('닫기', 'Done')}
                </button>
            </div>

        {:else if screen === 'backups'}
            <p class="cu-sub">
                {t(
                    '최근 캐릭터 업데이트 직전의 정의를 최대 10개까지 보관합니다. 되돌려도 현재 채팅 기록은 그대로 남습니다.',
                    'Up to 10 recent pre-update character snapshots are stored. Restoring keeps all current chats intact.'
                )}
            </p>
            <div class="cu-card cu-backup-list">
                {#each backups as entry (entry.id)}
                    <div class="cu-backup-row">
                        <div class="cu-backup-info">
                            <b>{entry.name}</b>
                            <span class="cu-muted">{formatDate(entry.createdAt)} · {entry.source}</span>
                            {#if entry.summary}
                                <span class="cu-muted">{entry.summary}</span>
                            {/if}
                        </div>
                        <div class="cu-backup-actions">
                            <button
                                type="button"
                                class="cu-btn primary"
                                disabled={restoringId === entry.id}
                                onclick={() => restoreBackup(entry)}
                            >
                                <Undo2Icon size={14} />{t('되돌리기', 'Restore')}
                            </button>
                            <button
                                type="button"
                                class="cu-icon-btn"
                                title={t('백업 삭제', 'Delete backup')}
                                onclick={() => deleteBackup(entry.id)}
                            >
                                <Trash2Icon size={15} />
                            </button>
                        </div>
                    </div>
                {:else}
                    <div class="cu-muted" style="padding:18px;text-align:center">
                        {t('저장된 업데이트 백업이 아직 없습니다.', 'No pre-update backups saved yet.')}
                    </div>
                {/each}
            </div>
            <div class="cu-footer">
                <button type="button" class="cu-btn" onclick={() => (screen = 'pick')}>
                    <ArrowLeftIcon size={15} />{t('돌아가기', 'Back')}
                </button>
                <div class="cu-spacer"></div>
                <button type="button" class="cu-btn" onclick={closeCharacterUpdate}>{t('닫기', 'Close')}</button>
            </div>
        {/if}
    </div>
</div>

<style>
    .cu-overlay {
        position: fixed;
        inset: 0;
        z-index: 60;
        background: rgba(0, 0, 0, 0.58);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
    }
    .cu-win {
        width: 100%;
        max-width: 640px;
        max-height: 92vh;
        overflow-y: auto;
        background: var(--risu-theme-darkbg, #181922);
        color: var(--risu-theme-textcolor, #eee);
        border: 1px solid var(--risu-theme-darkborderc, #313344);
        border-radius: 14px;
        padding: 18px 20px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
    }
    .cu-win.wide {
        max-width: 1040px;
    }
    .cu-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
    }
    .cu-title {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
    }
    .cu-title h2 {
        margin: 0;
        font-size: 16px;
        font-weight: 700;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .cu-icon-btn {
        background: transparent;
        border: 1px solid transparent;
        color: var(--risu-theme-textcolor2, #aaa);
        border-radius: 8px;
        padding: 6px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }
    .cu-icon-btn:hover {
        background: var(--risu-theme-selected, rgba(255, 255, 255, 0.08));
        color: var(--risu-theme-textcolor, #fff);
    }
    .cu-sub {
        margin: 0;
        font-size: 13px;
        line-height: 1.55;
        color: var(--risu-theme-textcolor2, #aaa);
    }
    .cu-muted {
        font-size: 12px;
        color: var(--risu-theme-textcolor2, #999);
    }
    .cu-card {
        background: var(--risu-theme-bgcolor, #20222f);
        border: 1px solid var(--risu-theme-darkborderc, #313344);
        border-radius: 12px;
        padding: 14px;
    }
    .cu-stack {
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    .cu-drop {
        border: 2px dashed var(--risu-theme-darkborderc, #44475a);
        border-radius: 12px;
        padding: 28px 18px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        text-align: center;
        background: var(--risu-theme-bgcolor, #20222f);
        transition: border-color 0.15s ease, background 0.15s ease;
    }
    .cu-drop.over {
        border-color: #c92c52;
        background: rgba(201, 44, 82, 0.1);
    }
    .cu-drop strong {
        font-size: 14px;
    }
    .cu-fold-btn {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        background: transparent;
        border: 0;
        color: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        padding: 2px 0;
    }
    .cu-existing-list {
        margin-top: 10px;
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-height: 220px;
        overflow-y: auto;
    }
    .cu-existing-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid var(--risu-theme-darkborderc, #313344);
        background: var(--risu-theme-darkbg, #181922);
        color: inherit;
        cursor: pointer;
        text-align: left;
    }
    .cu-existing-row:hover {
        border-color: #c92c52;
    }
    .cu-existing-name {
        font-size: 13px;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .cu-footer {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        margin-top: 4px;
    }
    .cu-spacer {
        flex: 1;
    }
    .cu-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 36px;
        padding: 6px 14px;
        border-radius: 9px;
        border: 1px solid var(--risu-theme-darkborderc, #3d4055);
        background: var(--risu-theme-bgcolor, #232534);
        color: var(--risu-theme-textcolor, #eee);
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
    }
    .cu-btn:hover:not(:disabled) {
        background: var(--risu-theme-selected, #2d3044);
    }
    .cu-btn.primary {
        background: #c92c52;
        border-color: #c92c52;
        color: #fff;
    }
    .cu-btn.primary:hover:not(:disabled) {
        background: #b02346;
    }
    .cu-btn:disabled {
        opacity: 0.48;
        cursor: not-allowed;
    }
    .cu-loading {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        padding: 36px 16px;
        font-size: 14px;
    }
    .cu-spinner {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        border: 2px solid var(--risu-theme-darkborderc, #444);
        border-top-color: #c92c52;
        animation: cu-spin 0.8s linear infinite;
    }
    @keyframes cu-spin {
        to {
            transform: rotate(360deg);
        }
    }
    .cu-meta-grid {
        display: grid;
        grid-template-columns: 72px minmax(0, 1fr);
        gap: 6px 10px;
        font-size: 13px;
    }
    .cu-section-title {
        font-size: 13.5px;
        font-weight: 600;
    }
    .cu-radio-row {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 10px;
        border-radius: 10px;
        border: 1px solid var(--risu-theme-darkborderc, #313344);
        cursor: pointer;
    }
    .cu-radio-row.selected {
        border-color: #c92c52;
        background: rgba(201, 44, 82, 0.08);
    }
    .cu-radio-body {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 3px;
    }
    .cu-radio-top {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        font-size: 13.5px;
    }
    .cu-badge {
        font-size: 11px;
        font-weight: 700;
        padding: 1px 7px;
        border-radius: 99px;
    }
    .cu-badge.high {
        background: rgba(90, 200, 140, 0.2);
        color: #5fd3b5;
    }
    .cu-badge.medium {
        background: rgba(240, 180, 70, 0.2);
        color: #f0b446;
    }
    .cu-badge.low {
        background: rgba(150, 150, 175, 0.2);
        color: #aaa;
    }
    .cu-manual-select {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-top: 4px;
    }
    .cu-manual-select select {
        width: 100%;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid var(--risu-theme-darkborderc, #3b3e52);
        background: var(--risu-theme-darkbg, #181922);
        color: inherit;
        font-size: 13px;
    }
    .cu-review-head {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        font-size: 14px;
    }
    .cu-kind-pill {
        font-size: 11px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 6px;
        background: rgba(201, 44, 82, 0.2);
        color: #ff9ab3;
    }
    .cu-source-chip {
        margin-left: auto;
    }
    .cu-tiles {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
        gap: 8px;
    }
    .cu-tile {
        padding: 10px 8px;
        border-radius: 10px;
        border: 1px solid var(--risu-theme-darkborderc, #313344);
        background: var(--risu-theme-darkbg, #181922);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
        text-align: center;
    }
    .cu-tile.zero {
        opacity: 0.42;
    }
    .cu-tile b {
        font-size: 18px;
        line-height: 1.2;
    }
    .cu-tile span {
        font-size: 11px;
        color: var(--risu-theme-textcolor2, #aaa);
    }
    .cu-tile.upd { color: #8ea2ff; }
    .cu-tile.add { color: #5fd3b5; }
    .cu-tile.del { color: #f27a93; }
    .cu-tile.mine { color: #c4b1ff; }
    .cu-tile.cf { color: #f5b963; }

    .cu-rows {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 8px 10px;
        border-radius: 10px;
        background: var(--risu-theme-darkbg, #181922);
    }
    .cu-cat-row {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 12.5px;
        flex-wrap: wrap;
    }
    .cu-cat-label {
        width: 82px;
        flex-shrink: 0;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--risu-theme-textcolor2, #aaa);
        font-weight: 600;
    }
    .cu-cat-val {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 5px;
    }
    .cu-chip {
        font-style: normal;
        font-size: 11.5px;
        padding: 1px 7px;
        border-radius: 6px;
        background: var(--risu-theme-bgcolor, #26293a);
        border: 1px solid var(--risu-theme-darkborderc, #373a4f);
    }
    .cu-pl {
        font-style: normal;
        font-size: 11.5px;
        font-weight: 700;
        padding: 1px 7px;
        border-radius: 99px;
        display: inline-flex;
        align-items: center;
        gap: 3px;
    }
    .cu-pl.add, .cu-pl.ok {
        background: rgba(95, 211, 181, 0.16);
        color: #5fd3b5;
    }
    .cu-pl.del {
        background: rgba(242, 122, 147, 0.16);
        color: #f27a93;
    }
    .cu-pl.chg {
        background: rgba(142, 162, 255, 0.16);
        color: #8ea2ff;
    }
    .cu-warn {
        padding: 10px 12px;
        border-radius: 10px;
        background: rgba(245, 185, 99, 0.14);
        border: 1px solid rgba(245, 185, 99, 0.35);
        font-size: 12.5px;
        line-height: 1.55;
    }
    .cu-info-box {
        padding: 10px 12px;
        border-radius: 10px;
        background: rgba(142, 162, 255, 0.1);
        border: 1px solid rgba(142, 162, 255, 0.25);
        font-size: 12.5px;
        line-height: 1.55;
    }
    .cu-err {
        padding: 10px 12px;
        border-radius: 10px;
        background: rgba(242, 122, 147, 0.15);
        border: 1px solid rgba(242, 122, 147, 0.4);
        color: #ff9ab3;
        font-size: 13px;
    }
    .cu-check-row {
        display: flex;
        align-items: flex-start;
        gap: 9px;
        cursor: pointer;
        font-size: 13px;
    }
    .cu-check-row input {
        margin-top: 3px;
        width: 16px;
        height: 16px;
        accent-color: #c92c52;
    }
    .cu-check-row span {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }
    .cu-detail-toggle {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 10px;
        border: 1px solid var(--risu-theme-darkborderc, #3b3e52);
        background: var(--risu-theme-darkbg, #181922);
        color: inherit;
        cursor: pointer;
        text-align: left;
    }
    .cu-detail-toggle.open {
        border-color: #c92c52;
    }
    .cu-detail-toggle-text {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 1px;
        font-size: 13px;
    }
    .cu-split {
        display: grid;
        grid-template-columns: minmax(260px, 340px) minmax(0, 1fr);
        gap: 12px;
        height: min(56vh, 520px);
    }
    .cu-left {
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-height: 0;
    }
    .cu-search-box {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 6px 10px;
        border-radius: 8px;
        border: 1px solid var(--risu-theme-darkborderc, #383b50);
        background: var(--risu-theme-darkbg, #181922);
    }
    .cu-search-box input {
        flex: 1;
        min-width: 0;
        background: transparent;
        border: 0;
        color: inherit;
        font-size: 12.5px;
        outline: none;
    }
    .cu-chips-row, .cu-bulk-row {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
    }
    .cu-filter-chip {
        font-size: 11.5px;
        padding: 3px 8px;
        border-radius: 99px;
        border: 1px solid var(--risu-theme-darkborderc, #383b50);
        background: var(--risu-theme-darkbg, #181922);
        color: var(--risu-theme-textcolor2, #aaa);
        cursor: pointer;
    }
    .cu-filter-chip.on {
        border-color: #c92c52;
        background: rgba(201, 44, 82, 0.2);
        color: #fff;
    }
    .cu-mini-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 11.5px;
        padding: 4px 8px;
        border-radius: 7px;
        border: 1px solid var(--risu-theme-darkborderc, #383b50);
        background: var(--risu-theme-darkbg, #181922);
        color: inherit;
        cursor: pointer;
    }
    .cu-mini-btn:hover {
        border-color: #8ea2ff;
    }
    .cu-mini-btn.warn {
        border-color: rgba(245, 185, 99, 0.45);
        color: #f5b963;
    }
    .cu-mini-btn.merge {
        border-color: rgba(95, 211, 181, 0.45);
        color: #5fd3b5;
    }
    .cu-item-list {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding-right: 2px;
    }
    .cu-item-row {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 9px;
        border-radius: 9px;
        border: 1px solid var(--risu-theme-darkborderc, #2f3245);
        background: var(--risu-theme-darkbg, #181922);
        cursor: pointer;
    }
    .cu-item-row.sel {
        border-color: #c92c52;
        background: rgba(201, 44, 82, 0.1);
    }
    .cu-item-info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 3px;
    }
    .cu-item-info b {
        font-size: 12.5px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .cu-item-tags {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
    }
    .cu-tg {
        font-size: 10.5px;
        font-weight: 600;
        padding: 1px 6px;
        border-radius: 5px;
        background: rgba(255, 255, 255, 0.08);
        color: var(--risu-theme-textcolor2, #bbb);
    }
    .cu-tg.update { background: rgba(142, 162, 255, 0.18); color: #8ea2ff; }
    .cu-tg.mine { background: rgba(196, 177, 255, 0.2); color: #c4b1ff; }
    .cu-tg.conflict { background: rgba(245, 185, 99, 0.22); color: #f5b963; }
    .cu-tg.extra { background: rgba(242, 122, 147, 0.18); color: #f27a93; }

    .cu-item-actions {
        display: inline-flex;
        gap: 3px;
        flex-shrink: 0;
    }
    .cu-item-actions button {
        width: 26px;
        height: 26px;
        border-radius: 6px;
        border: 1px solid var(--risu-theme-darkborderc, #383b50);
        background: transparent;
        color: var(--risu-theme-textcolor2, #888);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }
    .cu-item-actions button.on[data-v='inc'] {
        background: rgba(142, 162, 255, 0.22);
        border-color: #8ea2ff;
        color: #8ea2ff;
    }
    .cu-item-actions button.on[data-v='cur'] {
        background: rgba(196, 177, 255, 0.22);
        border-color: #c4b1ff;
        color: #c4b1ff;
    }
    .cu-item-actions button.on[data-v='merge'] {
        background: rgba(95, 211, 181, 0.22);
        border-color: #5fd3b5;
        color: #5fd3b5;
    }

    .cu-right {
        min-height: 0;
        overflow-y: auto;
        border: 1px solid var(--risu-theme-darkborderc, #2f3245);
        border-radius: 11px;
        background: var(--risu-theme-darkbg, #181922);
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    .cu-pane-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        font-size: 14px;
    }
    .cu-seg {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(105px, 1fr));
        gap: 6px;
        padding: 4px;
        border-radius: 10px;
        background: var(--risu-theme-bgcolor, #222536);
    }
    .cu-seg button {
        min-height: 34px;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--risu-theme-textcolor2, #aaa);
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
    }
    .cu-seg button.on[data-pick='inc'] {
        background: #c92c52;
        color: #fff;
    }
    .cu-seg button.on[data-pick='cur'] {
        background: rgba(196, 177, 255, 0.28);
        color: #fff;
    }
    .cu-seg button.on[data-pick='merge'] {
        background: rgba(95, 211, 181, 0.24);
        color: #fff;
    }
    .cu-cap {
        font-size: 12px;
        font-weight: 600;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
    }
    .cu-cap ins, .cu-diff-box ins {
        text-decoration: none;
        background: rgba(95, 211, 181, 0.2);
        color: #5fd3b5;
        border-radius: 3px;
    }
    .cu-cap del, .cu-diff-box del {
        background: rgba(242, 122, 147, 0.2);
        color: #f27a93;
        border-radius: 3px;
    }
    .cu-diff-box, .cu-merge-box {
        font-size: 12.5px;
        line-height: 1.65;
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 220px;
        overflow-y: auto;
        padding: 10px 12px;
        border-radius: 9px;
        background: var(--risu-theme-bgcolor, #20222f);
    }
    .cu-merge-box {
        border: 1px solid rgba(95, 211, 181, 0.35);
    }
    .cu-cols {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
    }
    .cu-col {
        min-width: 0;
        padding: 10px;
        border-radius: 10px;
        border: 1px solid var(--risu-theme-darkborderc, #313344);
        opacity: 0.72;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .cu-col:hover {
        opacity: 0.96;
    }
    .cu-col.pick {
        opacity: 1;
        border-color: #c92c52;
        background: rgba(201, 44, 82, 0.06);
    }
    .cu-text {
        font-size: 12px;
        line-height: 1.65;
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 220px;
        overflow-y: auto;
    }
    .cu-empty-pane {
        margin: auto;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        color: var(--risu-theme-textcolor2, #999);
        font-size: 13px;
        text-align: center;
    }
    .cu-done-head {
        display: flex;
        align-items: center;
        gap: 12px;
    }
    .cu-done-icon {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: rgba(95, 211, 181, 0.18);
        color: #5fd3b5;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }
    .cu-backup-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        max-height: 50vh;
        overflow-y: auto;
    }
    .cu-backup-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 10px;
        background: var(--risu-theme-darkbg, #181922);
        border: 1px solid var(--risu-theme-darkborderc, #313344);
        flex-wrap: wrap;
    }
    .cu-backup-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        flex: 1;
        font-size: 13px;
    }
    .cu-backup-actions {
        display: inline-flex;
        align-items: center;
        gap: 6px;
    }
    @media (max-width: 760px) {
        .cu-overlay {
            padding: 0;
            align-items: stretch;
        }
        .cu-win, .cu-win.wide {
            max-width: none;
            max-height: none;
            border-radius: 0;
            border: 0;
            padding: 14px;
        }
        .cu-split {
            grid-template-columns: 1fr;
            height: auto;
        }
        .cu-item-list {
            max-height: 240px;
        }
        .cu-cols {
            grid-template-columns: 1fr;
        }
    }
</style>
