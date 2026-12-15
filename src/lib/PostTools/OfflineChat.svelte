<script lang="ts">
    import { onDestroy } from 'svelte'
    import { ArrowDownToLineIcon, ArrowUpFromLineIcon, CheckIcon, CopyIcon, FileLock2Icon, QrCodeIcon } from '@lucide/svelte'
    import type { character, Chat } from 'src/ts/storage/databaseTypes'
    import { changeChatTo, downloadFile, flushSaves, trackCharacterForSave, trackChatForSave } from 'src/ts/globalApi.svelte'
    import { checkpointChatDraft, flushChatDraft, loadChatDraft, removeChatDraft } from 'src/ts/storage/chatDraft'
    import { isAnyGenerating, preparingGenerations } from 'src/ts/process/generationState'
    import { editingTurns, pendingAttachments, screenRest } from 'src/ts/sync/screenRest.svelte'
    import { openChatCopy, packChatCopy, maxChatFileBytes, type ChatCopy } from 'src/ts/sync/offlineChat'
    import { beginTool } from 'src/ts/postTools/activity'
    import { closePostPanel } from 'src/ts/postTools/panel'
    import { isShown } from 'src/ts/postTools/model'

    let { char, chat, ko }: { char: character, chat: Chat, ko: boolean } = $props()
    const controller = new AbortController()
    const { signal } = controller
    onDestroy(() => controller.abort())

    let send = $state(true)
    let pending = $state(false)
    let includeDraft = $state(false)
    let packet = $state.raw<Awaited<ReturnType<typeof packChatCopy>>>()
    let qr = $state('')
    let copied = $state(false)
    let file = $state.raw<File>()
    let code = $state('')
    let preview = $state.raw<ChatCopy>()
    let error = $state('')
    let added = $state('')
    const available = !!globalThis.crypto?.subtle
    const locked = $derived($isAnyGenerating || $preparingGenerations.size > 0 || $editingTurns > 0 ||
        $pendingAttachments > 0 || screenRest.resting || !!chat.isStreaming)
    const tooLarge = $derived(ko ? '파일 한도는 48MiB, 메시지 20만 개입니다. 더 큰 대화는 기기 동기화로 옮겨 주세요.' :
        'Limit of 48 MiB or 200,000 messages. Use device sync for larger chats.')
    const saveError = $derived(ko ? '저장을 확인하지 못했습니다. 연결을 확인한 뒤 다시 시도하세요.' :
        'Could not confirm the save. Check the connection and retry.')

    function shown() {
        return !signal.aborted && !locked && isShown(char, chat)
    }
    async function run(job: () => Promise<void>, message: string) {
        if (pending || !shown()) return
        pending = true
        error = ''
        const release = beginTool('offline', signal)
        try {
            await job()
        } catch {
            if (!signal.aborted) error = message
        } finally {
            pending = false
            release()
        }
    }
    async function create() {
        await run(async () => {
            if (includeDraft && !await checkpointChatDraft()) { error = saveError; return }
            const draft = includeDraft ? await loadChatDraft(char.chaId, chat.id) : undefined
            if (includeDraft && !draft?.m && !draft?.t) {
                error = ko ? '저장된 초안 문장이 없습니다. 초안 포함을 해제하거나 입력창을 확인하세요.' :
                    'No draft text was found. Clear the draft option or check the composer.'
                return
            }
            if (!shown()) return
            try {
                packet = await packChatCopy(char, chat, draft, signal)
            } catch (e) {
                if (e instanceof RangeError) { error = tooLarge; return }
                throw e
            }
        }, ko ? '파일을 만들지 못했습니다. 대화가 바뀌었거나 메시지 번호가 중복됐는지 확인하세요.' :
            'Could not prepare the file. Check for changes or duplicate message IDs.')
    }
    async function saveFile() {
        if (!packet) return
        try {
            await downloadFile('RisuPost-' + new Date().toISOString().replace(/\D/g, '').slice(0, 14) + '.risuchat', packet.file)
        } catch { error = saveError }
    }
    async function copyCode() {
        try {
            await navigator.clipboard.writeText(packet.code)
            copied = true
        } catch { error = ko ? '열쇠를 직접 선택해 복사하세요.' : 'Select and copy the key manually.' }
    }
    async function toggleQr() {
        if (qr) { qr = ''; return }
        const current = packet
        try {
            const { toDataURL } = await import('qrcode')
            const data = await toDataURL(current.code, {width:320, margin:4})
            if (!signal.aborted && current === packet) qr = data
        } catch { error = ko ? 'QR을 만들지 못했습니다. 열쇠를 복사하세요.' : 'Could not make a QR code. Copy the key instead.' }
    }
    async function inspect() {
        await run(async () => {
            if (!file || file.size > maxChatFileBytes) { error = tooLarge; return }
            preview = await openChatCopy(await file.arrayBuffer(), code, signal)
            code = ''
        }, ko ? '파일과 열쇠가 맞는지 확인하세요. 파일이 손상되었어도 열 수 없습니다.' :
            'Check that the file and key match. Damaged files cannot be opened.')
    }
    function invalidate() {
        preview = undefined
        error = ''
    }
    async function take() {
        const item = preview
        if (!item || item.bot.chaId !== char.chaId) return
        const id = item.chat.id
        await run(async () => {
            if (!await checkpointChatDraft() || !await flushSaves()) { error = saveError; return }
            if (!shown() || char.chats.some(c => c.id === id)) return
            if (item.draft && !await flushChatDraft(char.chaId, id, item.draft)) { error = saveError; return }
            if (!shown()) {
                if (item.draft) removeChatDraft(char.chaId, id)
                return
            }
            const next = item.chat
            next.name = (next.name || char.name) + (ko ? ' · 이어받음' : ' · Transferred')
            if (next.fmIndex >= (char.alternateGreetings?.length ?? 0) || next.fmIndex < -1) next.fmIndex = -1
            char.chats.push(next)
            trackCharacterForSave(char.chaId)
            trackChatForSave(char.chaId, id)
            added = id
            if (!await flushSaves()) error = saveError
        }, saveError)
        if (added && !error && shown()) openAdded()
    }
    function openAdded() {
        if (!added || !shown() || !char.chats.some(c => c.id === added)) return
        closePostPanel()
        changeChatTo(added)
    }
</script>

<div class="transfer">
    <div class="mark"><FileLock2Icon size={23} /></div>
    <h2>{ko ? '파일로 이어가기' : 'Transfer by file'}</h2>
    <p class="rp-muted">{ko ? '두 기기를 동시에 켜기 어려울 때 사용하세요. 다른 기기에서 같은 봇을 열고 이 메뉴로 돌아오세요.' :
        'Move one conversation between devices that cannot be online together. Open this menu in the same bot on the other device.'}</p>
    {#if !available}
        <p class="rp-hint" role="alert">{ko ? '앱 또는 HTTPS 연결에서 열어 주세요.' : 'Open the app or use HTTPS to transfer a chat.'}</p>
    {:else}
        {#if !added}
            <div class="switch">
                <button aria-pressed={send} disabled={pending} onclick={() => { send = true; error = '' }}>
                    <ArrowUpFromLineIcon size={16} />{ko ? '내보내기' : 'Export'}
                </button>
                <button aria-pressed={!send} disabled={pending} onclick={() => { send = false; error = '' }}>
                    <ArrowDownToLineIcon size={16} />{ko ? '이어받기' : 'Import'}
                </button>
            </div>
        {/if}
        {#if locked}
            <p class="rp-hint" role="status">{ko ? '응답 생성, 첨부와 편집을 마치고 활성 화면에서 계속하세요.' :
                'Finish generation, uploads and edits, then continue on the active screen.'}</p>
        {/if}
        {#if added}
            <p>{ko ? '사본이 대화 목록에 추가됐습니다.' : 'The copy was added to the chat list.'}</p>
            <button class="rp-primary" disabled={pending || locked} onclick={openAdded}>{ko ? '사본 열기' : 'Open copy'}</button>
        {:else if send}
            {#if !packet}
                <section>
                    <strong>{chat.name || char.name}</strong>
                    <p>{ko ? '메시지 ' + chat.message.length.toLocaleString() + '개 · 기억 ' + (chat.postMemory?.cards?.length ?? 0) + '개' :
                        chat.message.length.toLocaleString() + ' messages · ' + (chat.postMemory?.cards?.length ?? 0) + ' memories'}</p>
                    <p class="rp-muted">{ko ? '다른 답변 후보, 노트, 북마크와 PostMemory 카드가 포함됩니다. 회상에서 제외한 메시지도 파일에는 남습니다.' :
                        'Includes alternative replies, notes, bookmarks and PostMemory cards. Messages excluded from recall remain in the file.'}</p>
                    <label class="rp-row"><input type="checkbox" bind:checked={includeDraft} disabled={pending} />
                        {ko ? '보내지 않은 초안과 번역 입력문도 포함' : 'Include draft and translation input text'}
                    </label>
                </section>
                <button class="rp-primary" disabled={pending || locked} onclick={create}>
                    {ko ? '암호화 파일 만들기' : 'Prepare encrypted file'}
                </button>
            {:else}
                <section>
                    <strong>{ko ? '1. 파일 저장' : '1. Save the file'}</strong>
                    <button class="rp-primary" onclick={saveFile}><ArrowDownToLineIcon size={16} />
                        {ko ? '대화 파일 저장' : 'Save chat file'} · {Math.ceil(packet.file.size / 1024).toLocaleString()} KiB
                    </button>
                    <strong>{ko ? '2. 열쇠 따로 보관' : '2. Keep the key separately'}</strong>
                    <p class="rp-muted">{ko ? '창을 닫으면 열쇠를 다시 볼 수 없습니다. 파일과 열쇠를 모두 가진 사람은 내용을 읽을 수 있습니다.' :
                        'The key disappears when you close this window. Anyone with both the file and the key can read this chat.'}</p>
                    <code data-testid="offline-key">{packet.code}</code>
                    <div class="rp-row">
                        <button onclick={copyCode}>
                            {#if copied}<CheckIcon size={16} />{:else}<CopyIcon size={16} />{/if}
                            {copied ? (ko ? '복사됨' : 'Copied') : (ko ? '열쇠 복사' : 'Copy key')}
                        </button>
                        <button aria-pressed={!!qr} onclick={toggleQr}><QrCodeIcon size={16} />{qr ? (ko ? '숨기기' : 'Hide') : (ko ? '열쇠 QR' : 'Show QR')}</button>
                    </div>
                    {#if qr}<img src={qr} alt={ko ? '열쇠 QR 코드' : 'Key QR code'} />{/if}
                </section>
            {/if}
        {:else}
            <section>
                <label>{ko ? '내가 만든 .risuchat 파일' : 'Your .risuchat file'}
                    <input type="file" disabled={pending} onchange={e => { file = e.currentTarget.files?.[0]; invalidate() }} />
                </label>
                {#if !preview}
                    <label>{ko ? '파일을 만들 때 나온 열쇠' : 'Key shown when exporting'}
                        <input type="password" autocomplete="off" spellcheck="false" maxlength="96" bind:value={code} disabled={pending}
                            placeholder="XXXX-XXXX-…" />
                    </label>
                    <button disabled={!file || !code.trim() || pending || locked} onclick={inspect}>{ko ? '내용 확인' : 'Preview'}</button>
                {:else}
                    <strong>{preview.bot.name} · {preview.chat.name}</strong>
                    <p>{new Date(preview.created).toLocaleString()} · {preview.chat.message.length.toLocaleString()}{ko ? '개 메시지' : ' messages'}
                        {preview.draft ? (ko ? ' · 초안 포함' : ' · Includes draft') : ''}</p>
                    {#if preview.bot.chaId !== char.chaId}
                        <p class="rp-error" role="alert">{ko ? '다른 봇의 대화입니다. 기기 동기화로 옮긴 원래 봇에서 열어 주세요.' :
                            'This chat belongs to a different bot. Open it in the original bot on a synced device.'}</p>
                    {:else}
                        <p class="rp-muted">{ko ? '현재 대화와 초안은 그대로 남습니다. 직접 만든 파일만 열어 주세요.' :
                            'Your current chat and draft stay intact. Only open files you created.'}</p>
                        <button class="rp-primary" disabled={pending || locked} onclick={take}>{ko ? '새 대화로 이어받기' : 'Continue in a new chat'}</button>
                    {/if}
                {/if}
            </section>
        {/if}
        {#if pending}<p role="status">{ko ? '처리 중…' : 'Working…'}</p>{/if}
        {#if error}<p class="rp-error" role="alert">{error}</p>{/if}
        <p class="rp-muted">{ko ? '텍스트 중심의 사본입니다. 삽화·첨부 파일, 봇, 로컬 로어북, 모듈, 플러그인 상태와 모델 설정은 기기 동기화나 백업으로 옮겨 주세요.' :
            'This is a text copy. Use device sync or backup for artwork, attachments, bots, local lore, modules, plugin state and model settings.'}</p>
    {/if}
</div>

<style>
    .transfer { width: min(100%, 520px); margin: 8px auto; display: grid; grid-template-columns: minmax(0,1fr); gap: 14px }
    .transfer .mark { background: var(--tint); color: var(--accent-ink); width: 46px; height: 46px; border-radius: 14px; display: grid; place-items: center }
    .transfer h2 { font-size: 21px; font-weight: 700; margin: 0 }
    .transfer .switch { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 6px; padding: 4px; border-radius: 12px; background: var(--base) }
    .transfer .switch button { border-color: transparent; min-height: 40px; color: var(--soft); background: none }
    .transfer .switch button[aria-pressed=true] { color: var(--ink); background: var(--surface); border-color: var(--edge); font-weight: 600 }
    .transfer section { border: 1px solid var(--edge); padding: 16px; border-radius: 14px; display: grid; gap: 12px; grid-template-columns: minmax(0,1fr) }
    .transfer label:not(.rp-row) { display: grid; gap: 5px }
    .transfer code { padding: 12px; color: var(--ink); background: var(--base); border-radius: 10px; text-align: center; font: 600 16px/1.7 ui-monospace, monospace; user-select: all; overflow-wrap: anywhere }
    .transfer img { width: min(100%, 232px); margin: auto; border-radius: 10px }
</style>
