<script lang="ts">
    import { DownloadIcon, UploadIcon } from '@lucide/svelte'
    import { v4 } from 'uuid'
    import { isShown } from 'src/ts/postTools/model'
    import { downloadFile } from 'src/ts/storage/fileIO'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { readBook, locateSources, sourcesCurrent, type MemoryBook, type MemoryCard } from 'src/ts/process/memory/memoryBook'
    import { exportCards, importCards, maxTransferBytes, parseCards } from 'src/ts/process/memory/memoryTransfer'

    let { book, chat, char, ko, changed }: { book: MemoryBook, chat: Chat, char: character, ko: boolean, changed: () => void } = $props()
    const t = (a: string, b: string) => ko ? a : b
    let input: HTMLInputElement
    let candidate = $state.raw<MemoryCard[] | null>(null)
    let pending = $state(false)
    let failure = $state('')
    let limit = $state(10)
    const found = $derived(locateSources(chat.message, candidate ?? [], book.excluded))
    const blocked = $derived(candidate?.filter(c => !sourcesCurrent(c, found)).length ?? 0)

    async function save() {
        failure = ''
        try {
            const file = new Blob([exportCards(book)], {type: 'application/json'})
            if (file.size > maxTransferBytes) { failure = t('32MB가 넘습니다. 전체 백업을 이용하세요.', 'Over 32 MB. Use a full backup.'); return }
            await downloadFile('PostMemory-' + new Date().toISOString().slice(0,10) + '.json', file)
        } catch { failure = t('파일을 저장하지 못했습니다.', 'Could not save file.') }
    }
    async function read(file: File) {
        failure = ''
        candidate = null
        input.value = ''
        if (!file) return
        if (file.size > maxTransferBytes) { failure = t('32MB 이하의 파일을 선택하세요.', 'Select a file up to 32 MB.'); return }
        pending = true
        limit = 10
        try {
            const cards = parseCards(await file.text())
            if (isShown(char, chat)) candidate = importCards(book, cards, v4)
        } catch { failure = t('올바른 PostMemory 기억 파일이 아닙니다.', 'Invalid PostMemory file.') }
        finally { pending = false }
    }
    function accept() {
        if (!isShown(char, chat) || !candidate?.length) return
        const latest = readBook(chat.postMemory)
        const additions = importCards(latest, candidate, v4)
        chat.postMemory = { ...latest, cards: [...latest.cards, ...additions] }
        candidate = null
        changed()
    }
</script>

<details class="rp-hint">
    <summary>{t('기억 파일 가져오기·내보내기', 'Import and export notes')}</summary>
    <div class="rp-stack">
        <p class="rp-muted">{t('기억 내용과 별명, 변경 이력, 원문 식별자가 평문으로 저장됩니다. 대화 원문과 회상 설정은 포함하지 않습니다.', 'The plain-text file includes notes, aliases, version history and source identifiers. Raw messages and recall preferences stay here.')}</p>
        <div class="rp-row">
            <input hidden type="file" accept=".json,application/json" bind:this={input} onchange={() => read(input.files?.[0])} />
            <button disabled={pending} onclick={() => input.click()}><UploadIcon size={15}/>{t('가져오기', 'Import')}</button>
            <button disabled={!book.cards.length} onclick={save}><DownloadIcon size={15}/>{t('내보내기', 'Export')} · {book.cards.length}</button>
        </div>
        {#if failure}<p class="rp-error" role="alert">{failure}</p>{/if}
        {#if candidate}
            <p role="status">{t('추가할 기억', 'New notes')} {candidate.length} · {t('출처 확인 필요', 'Review sources')} {blocked}</p>
            {#if candidate.length}
                <p class="rp-muted">{t('기존 기억을 덮어쓰지 않습니다. 출처가 다른 기록은 원문을 다시 연결하기 전까지 회상되지 않습니다. 고정한 기억은 다음 요청에 포함될 수 있습니다.', 'Existing notes stay in place. Unmatched sources pause recall until reviewed. Pinned notes can enter the next request.')}</p>
                {#each candidate.slice(0, limit) as note}
                    <div class="rp-rule">
                        <strong>{note.title}</strong>
                        <p class="rp-copy">{note.text}</p>
                        <span class="rp-muted">{note.state === 'pinned' ? t('고정', 'Pinned') : note.state === 'archived' ? t('보관함', 'Archived') : t('관련 있을 때', 'When relevant')}</span>
                    </div>
                {/each}
                {#if candidate.length > limit}<button onclick={() => limit += 20}>{t('더 보기', 'More')}</button>{/if}
                <div class="rp-row rp-spread">
                    <button onclick={() => candidate = null}>{t('취소', 'Cancel')}</button>
                    <button class="rp-primary" onclick={accept}>{t('확인하고 추가', 'Confirm and add')}</button>
                </div>
            {:else}<p>{t('이미 같은 기억이 있습니다.', 'All notes already exist.')}</p>{/if}
        {/if}
    </div>
</details>
