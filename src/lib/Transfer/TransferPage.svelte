<script lang="ts">
    import { onDestroy, onMount, tick } from 'svelte'
    import {
        ArrowLeftIcon,
        ArrowRightIcon,
        ArchiveIcon,
        CheckIcon,
        ChevronRightIcon,
        CloudIcon,
        FolderOpenIcon,
        HistoryIcon,
        LaptopIcon,
        ShieldCheckIcon,
        Undo2Icon
    } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { standaloneWeb } from 'src/ts/web/standalone'
    import { deviceSyncState } from 'src/ts/sync/deviceSyncStatus.svelte'
    import { alertConfirm } from 'src/ts/alert'
    import { accountArchive } from 'src/ts/transfer/account'
    import { openArchive } from 'src/ts/transfer/open'
    import { openBackup, selectedFolder, type Archive } from 'src/ts/transfer/files'
    import { discover, desktopTransfer, openLocation, type Location } from 'src/ts/transfer/desktop'
    import { type Catalog, type ItemKind } from 'src/ts/transfer/catalog'
    import { type Choice, type Receipt, type Plan, selectedCard, libraryIndex } from 'src/ts/transfer/prepare'
    import {
        commit,
        review,
        receipts,
        previewUndo,
        undoTransfer,
        openImported,
        retryConfirmation
    } from 'src/ts/transfer/service'
    import RisuAccountLoginDialog from '../Setting/RisuAccountLoginDialog.svelte'
    import Scope from './Scope.svelte'
    import '../Story/story.css'

    const ko = $derived(DBState.db.language === 'ko')
    const t = (k: string, e: string) => (ko ? k : e)
    const native = desktopTransfer()
    const folderInput = typeof document !== 'undefined' && 'webkitdirectory' in document.createElement('input')
    const steps = $derived([t('원본 찾기', 'Source'), t('골라 담기', 'Choose'), t('확인', 'Review'), t('완료', 'Done')])
    const titles = $derived({
        characters: t('캐릭터', 'Characters'),
        chats: t('대화', 'Chats'),
        personas: t('페르소나', 'Personas'),
        loreBook: t('로어북', 'Lorebooks'),
        modules: t('모듈', 'Modules'),
        botPresets: t('프롬프트', 'Prompts'),
        themePresets: t('테마', 'Themes')
    })
    const status = $derived(deviceSyncState.status)
    const destination = $derived(
        standaloneWeb
            ? t('이 브라우저에 추가', 'Add to this browser')
            : native
              ? t('이 PC의 RisuPost에 추가', 'Add to this PC')
              : t('현재 RisuPost 서버에 추가', 'Add to the connected RisuPost server')
    )
    const devices = $derived(new Set([...(status?.peers || []), ...(status?.inbound || [])].map((p) => p.id)).size)
    const profile = $derived(
        JSON.stringify([
            status?.deviceId,
            status?.dataEpoch,
            status?.peers?.map((p) => p.id),
            status?.inbound?.map((p) => p.id)
        ])
    )
    let directory: HTMLInputElement, backup: HTMLInputElement, top: HTMLDivElement
    let step = $state(0),
        login = $state(false),
        notice = $state(''),
        problem = $state(''),
        busy = $state(''),
        progress = $state(''),
        progressDone = $state<number | null>(null),
        progressTotal = $state<number | null>(null)
    let choice = $state.raw<Choice>({ keys: new Set(), attach: new Map(), copy: false })
    let book = $state.raw<Catalog>(),
        plan = $state.raw<Plan>(),
        outcome = $state.raw<Receipt>()
    let history = $state.raw<Receipt[]>([]),
        locations = $state.raw<Location[]>([])
    let pendingAccount = $state(false),
        working = new AbortController(),
        source = new AbortController(),
        active = true
    let title = $state(''),
        targetProfile = '',
        reading = $state(false),
        moving = $state(false)
    let showAdditions = $state(false),
        additionLimit = $state(80),
        revisionLimit = $state(20),
        heldLimit = $state(20)
    const available = $derived.by(() => {
        if (!history.length) return []
        const library = libraryIndex(DBState.db)
        return history.filter((h) => h.lines.some((l) => library.find(l)))
    })
    const countRooms = $derived(
        book?.cards.reduce((sum, c) => sum + c.rooms.filter((r) => choice.keys.has(r.key)).length, 0) || 0
    )
    const countCards = $derived(
        book?.cards.filter((c) => !choice.attach.has(c.key) && selectedCard(c, choice.keys)).length || 0
    )
    const countExtra = $derived(book?.extras.filter((x) => choice.keys.has(x.key)).length || 0)
    const files = $derived(plan ? [...plan.media.items.values()] : [])
    const summary = (items: Receipt['lines']) =>
        (Object.keys(titles) as ItemKind[])
            .flatMap((k) => {
                const count = items.filter((v) => v.kind === k && !v.source.endsWith('-blank')).length
                return count > 0 ? [titles[k] + ' ' + count] : []
            })
            .join(' · ')

    function describe(e: unknown) {
        const key = e instanceof Error ? e.message : String(e)
        switch (key) {
            case 'folder':
                return t(
                    'SQLite 저장소는 앱을 닫은 뒤 파일이 들어 있는 폴더를 선택해 주세요.',
                    'For SQLite, close the app and select the containing folder.'
                )
            case 'inactive':
                return t(
                    '이 기기에서 대화를 이어갈 수 있는 상태인지 확인하고, 답변 생성이 끝난 뒤 다시 시도해 주세요.',
                    'Use the active device and wait for any replies to finish before trying again.'
                )
            case 'busy':
                return t(
                    '원본 앱이나 서버를 정상 종료한 뒤 저장 폴더를 다시 선택해 주세요. 다른 창에서 이사 중이라면 끝날 때까지 기다려 주세요.',
                    'Close the source app or server normally before choosing its folder again. Wait for other copies to finish.'
                )
            case 'changed':
            case 'expired':
                return t(
                    '원본이 바뀌었거나 읽기 권한이 만료됐어요. 원본을 다시 선택해 주세요.',
                    'The source changed or access expired. Choose the source again.'
                )
            case 'target':
                return t(
                    '저장 위치나 기존 목록이 바뀌었어요. 저장 상태와 선택을 다시 확인해 주세요.',
                    'The destination or its library changed. Check saving and review your selection.'
                )
            case 'pending':
                return t(
                    '저장 확인이 아직 끝나지 않았어요. 다시 가져오지 말고 이사 기록에서 저장 확인을 재시도해 주세요.',
                    'Saving is unconfirmed. Retry verification in history before importing again.'
                )
            case 'edited':
                return t(
                    '이사 후 수정했거나 사용 중인 항목이 있어요. 이번 복사를 그대로 남겼어요.',
                    'The copies have changed or are in use. They were kept.'
                )
            case 'account':
                return t(
                    '계정 파일을 읽을 수 없어요. 연결 상태를 확인하고 다시 로그인해 주세요.',
                    'Account read failed. Check your connection and sign in again.'
                )
            case 'tanium':
                return t(
                    'RisuTanium의 새 저장 형식을 찾았어요. 이 버전은 직접 이전을 지원하지 않아요.',
                    'RisuTanium detected. This storage version is not supported yet.'
                )
            case 'access':
                return t(
                    '이 위치를 읽을 권한이 없어요. 원본에서 공개한 폴더를 직접 골라 주세요.',
                    'Cannot read this location. Select a shared data folder.'
                )
            case 'incomplete':
            case 'ambiguous':
                return t(
                    '서로 다른 저장 형식이나 중복된 ID가 있어요. 사용 중인 프로필 하나의 저장 폴더를 골라 주세요.',
                    'Conflicting versions or IDs. Choose the current data folder for a single profile.'
                )
            case 'missing':
                return t('대화 본문 또는 연결 파일이 없어요.', 'A transcript or a linked file is missing.')
            case 'empty':
                return t('가져올 수 있는 항목이 없어요.', 'No items to add.')
            case 'copy':
                return t(
                    '복사한 파일을 검증하지 못해 대화를 추가하지 않았어요.',
                    'A file could not be verified. Chats have not been added.'
                )
            case 'limit':
                return t(
                    '단일 데이터 512MB, 미디어 한 개 64MB, 폴더 30만 파일까지 읽을 수 있어요.',
                    'Limits are 512 MB per document, 64 MB per media file and 300,000 files per folder.'
                )
            case 'storage':
                return t(
                    '이 기기에 이사 기록을 저장할 수 없어요. 브라우저 저장 권한과 여유 공간을 확인해 주세요.',
                    'Cannot save import history. Check storage permissions and free space.'
                )
            case 'damaged':
                return t('파일이 손상됐거나 끝까지 저장되지 않았어요.', 'An incomplete or damaged file was found.')
            default: {
                if (e instanceof DOMException && e.name === 'QuotaExceededError') {
                    return t(
                        '저장 공간이 부족해요. 불필요한 파일이나 브라우저 저장 공간을 확보한 뒤 다시 시도해 주세요.',
                        'Storage space is full. Free up disk or browser storage space and try again.'
                    )
                }
                if (e instanceof TypeError && /fetch|network|load failed/i.test(e.message)) {
                    return t(
                        '서버 연결이 끊겼어요. RisuPost 서버가 실행 중인지 확인하고 다시 시도해 주세요.',
                        'Connection lost. Check that the RisuPost server is running and try again.'
                    )
                }
                if (moving || step >= 2) {
                    return t(
                        '이사 도중 오류가 발생했어요. 연결과 저장 상태를 확인한 뒤 다시 시도해 주세요.',
                        'An error occurred during transfer. Check connection and storage, then try again.'
                    )
                }
                return t(
                    '지원되는 저장 내용을 찾지 못했어요. 원본의 데이터 폴더나 기존 RisuAI 백업을 선택해 주세요.',
                    'Could not read this format. Select the data folder or an existing RisuAI backup.'
                )
            }
        }
    }
    async function loadHistory() {
        history = await receipts().catch(() => {
            problem = describe('storage')
            return []
        })
    }
    onMount(() => {
        void loadHistory()
    })
    onDestroy(() => {
        active = false
        working.abort()
        source.abort()
        void book?.close().catch(() => {})
    })
    function go(n: number) {
        step = n
        void tick().then(() => {
            if (top) top.closest('.rs-setting-cont-4')?.scrollTo({ top: 0 })
        })
    }
    async function run(label: string, fn: () => Promise<void>) {
        if (busy) return
        busy = label
        progress = ''
        progressDone = null
        progressTotal = null
        notice = ''
        problem = ''
        working = new AbortController()
        try {
            await fn()
        } catch (e) {
            if (active && !working.signal.aborted) problem = describe(e)
        } finally {
            busy = ''
            progress = ''
            progressDone = null
            progressTotal = null
            moving = false
            reading = false
        }
    }
    function cancel() {
        working.abort()
        if (reading) source.abort()
    }
    async function startOver() {
        source.abort()
        const old = book
        book = undefined
        plan = undefined
        outcome = undefined
        pendingAccount = false
        locations = []
        problem = ''
        notice = ''
        go(0)
        await old?.close().catch(() => {})
        await loadHistory()
    }
    async function chooseArchive(build: () => Promise<Archive> | Archive) {
        await run(t('원본 목록을 확인하고 있어요', 'Checking the source'), async () => {
            reading = true
            source = new AbortController()
            const archive = await build()
            const catalog = await openArchive(archive)
            if (!active || working.signal.aborted) {
                await catalog.close()
                return
            }
            book = catalog
            title = book.format
            choice = { keys: new Set(), attach: new Map(), copy: false }
            locations = []
            go(1)
        })
    }
    function fromFiles(input: HTMLInputElement, isBackup: boolean) {
        const files = Array.from(input.files || [])
        input.value = ''
        if (files.length) void chooseArchive(() => (isBackup ? openBackup(files[0]) : selectedFolder(files)))
    }
    async function search(pick = false) {
        await run(t('저장 위치를 확인하고 있어요', 'Looking for save folders'), async () => {
            const result = await discover(pick)
            if (result.cancelled || working.signal.aborted) return
            locations = (result.locations || []).sort((a, b) => b.modified - a.modified)
            if (result.denied) problem = describe('access')
            if (!locations.length && !problem)
                notice = pick
                    ? describe('format')
                    : t(
                          '표준 위치에 원본이 없어요. 서버의 save 폴더나 옮겨 둔 데이터 폴더를 선택해 주세요.',
                          'No standard location found. Choose the server save folder or a relocated data directory.'
                      )
        })
    }
    function inspect() {
        return run(t('선택한 대화와 파일을 확인하고 있어요', 'Checking selected chats and attachments'), async () => {
            showAdditions = false
            additionLimit = 80
            revisionLimit = heldLimit = 20
            targetProfile = profile
            plan = await review(
                book,
                choice,
                working.signal,
                (done, total, n) => {
                    progressDone = done
                    progressTotal = total
                    progress = done + ' / ' + total + ' · ' + t('미디어 ', 'Media ') + n
                }
            )
            go(2)
        })
    }
    function copy() {
        if (profile !== targetProfile) {
            problem = describe('target')
            return
        }
        return run(t('기존 자료에 추가하는 중', 'Copying to your library'), async () => {
            moving = true
            progressDone = 0
            progressTotal = files.length || null
            try {
                outcome = await commit(
                    book,
                    plan,
                    working.signal,
                    (n) => {
                        progressDone = n
                        progressTotal = files.length
                        progress = t('파일 ', 'Files ') + n + ' / ' + files.length
                    },
                    () => active && profile === targetProfile
                )
                go(3)
            } catch (e) {
                if (e instanceof Error && e.message === 'pending') await startOver()
                throw e
            } finally {
                await loadHistory()
            }
        })
    }
    async function undo(item: Receipt) {
        const connection = profile
        await run(t('이사 기록을 확인하고 있어요', 'Checking the receipt'), async () => {
            const { remove, retained } = await previewUndo(item, working.signal)
            working.signal.throwIfAborted()
            const library = libraryIndex(DBState.db)
            const names = remove.lines
                .filter((r) => r.kind === 'chats')
                .map((l) => library.find(l)?.name)
                .filter(Boolean)
            const message = [
                t('이번에 추가한 항목을 되돌릴까요?', 'Undo the following additions?'),
                t('되돌릴 항목 · ', 'Undo · ') + summary(remove.lines),
                names.length ? names.slice(0, 4).join(' / ') + (names.length > 4 ? ' …' : '') : '',
                retained.lines.length
                    ? t('수정되었거나 연결되어 유지할 항목 · ', 'Edited or linked items to keep · ') +
                      summary(retained.lines)
                    : '',
                t('공유될 수 있는 미디어 파일은 유지됩니다.', 'Shared media files will stay.')
            ]
                .filter(Boolean)
                .join('\n')
            if (!(await alertConfirm(message))) return
            if (connection !== profile) throw new Error('target')
            moving = true
            await undoTransfer(item, remove, working.signal, () => active && profile === connection)
            await startOver()
            notice = retained.lines.length
                ? t('수정한 내용과 연결된 항목은 남기고 되돌렸어요.', 'Undone. Edited or linked items were kept.')
                : t('이번에 추가한 항목을 되돌렸어요.', 'Additions undone.')
        })
    }
    function check(item: Receipt) {
        return run(t('저장 확인 중', 'Verifying'), async () => {
            await retryConfirmation(item)
            await loadHistory()
            notice = t('저장을 확인했어요.', 'Save verified.')
        })
    }
    function open(item: Receipt) {
        return run(t('대화를 여는 중', 'Opening chat'), () => openImported(item.target))
    }
</script>

{#snippet option(Icon: any, label: string, hint: string, action: () => unknown)}
    <button class="source" onclick={action}>
        <span class="symbol"><Icon size={20} /></span>
        <span class="st-fill"><strong>{label}</strong><small>{hint}</small></span>
        <ChevronRightIcon size={15} />
    </button>
{/snippet}

{#snippet target()}
    <div class="st-row dest">
        <LaptopIcon size={19} />
        <div class="st-fill">
            <strong>{destination}{!standaloneWeb && status?.name ? ' · ' + status.name : ''}</strong>
            <small
                >{standaloneWeb
                    ? t('사이트 데이터를 지우면 복사한 대화도 사라집니다.', 'Clearing site data removes local chats.')
                    : devices
                      ? t(
                            '연결된 기기 ' + devices + '대에 동기화될 수 있어요.',
                            'May sync to ' + devices + ' linked devices.'
                        )
                      : t(
                            '기기 동기화를 사용하면 연결된 기기로도 전송됩니다.',
                            'Changes can reach paired devices when sync is enabled.'
                        )}</small
            >
        </div>
    </div>
{/snippet}

{#snippet actions(item: Receipt)}
    <div class="st-row">
        {#if item.status === 'pending'}<button class="st-primary" onclick={() => check(item)}
                >{t('저장 확인 재시도', 'Verify again')}</button
            >{/if}
        {#if item.target}<button class:st-primary={item.status === 'saved'} onclick={() => open(item)}
                >{t('마지막 대화 열기', 'Open last chat')} <ArrowRightIcon size={15} /></button
            >{/if}
        <button onclick={() => undo(item)}><Undo2Icon size={14} />{t('이번 이사 되돌리기', 'Undo this import')}</button>
    </div>
{/snippet}

<div class="story-ui st-stack transfer" bind:this={top} data-testid="transfer-page">
    <div class="st-row">
        {#if step > 0 && !busy}<button
                aria-label={t('이전', 'Back')}
                class="st-icon"
                onclick={() => {
                    if (step === 2) {
                        plan = undefined
                        problem = ''
                        go(1)
                    } else void startOver()
                }}><ArrowLeftIcon size={18} /></button
            >{/if}
        <h2>
            {step === 0
                ? t('기존 대화 가져오기', 'Bring your chats')
                : step === 1
                  ? t('골라 담기', 'Choose what to copy')
                  : step === 2
                    ? t('가져올 항목 확인', 'Review your selection')
                    : t('이사를 마쳤어요', 'Import complete')}
        </h2>
    </div>
    <div class="steps">
        {#each steps as label, i}
            <div class:active={i === step} class:done={i < step}>
                <span
                    >{#if i < step}<CheckIcon size={13} />{:else}{i + 1}{/if}</span
                >{label}
            </div>
        {/each}
    </div>
    {#if notice}<p class="st-note" role="status">{notice}</p>{/if}
    {#if problem}<p class="st-warning" role="alert">{problem}</p>{/if}
    {#if busy}
        <div class="st-message" role="status">
            {#if progressTotal && progressTotal > 0}
                <progress value={progressDone ?? 0} max={progressTotal}></progress>
            {:else}
                <progress></progress>
            {/if}
            <strong>{busy}</strong>
            {#if progress}<span>{progress}</span>{/if}
            {#if reading || step === 1 || (moving && files.length > 0 && (progressDone ?? 0) < files.length)}
                <button onclick={cancel}>{t('중단', 'Stop')}</button>
            {/if}
        </div>
    {:else if step === 0}
        <p class="st-muted">
            {t(
                '이전 앱을 먼저 닫아 주세요. 목록과 본문이 한 파일에 있으면 전체를 임시로 읽고 선택한 항목만 추가해요. 원본은 그대로 남아요.',
                'Close the source app first. Combined files are read in full to list chats. Only selected items are added and the source stays intact.'
            )}
        </p>
        {#if native}
            {@render option(
                LaptopIcon,
                t('이 기기에서 찾기', 'Find on this device'),
                t(
                    '내 계정의 알려진 리스 저장 위치만 확인해요. 대화는 원본을 고른 뒤 읽어요.',
                    'Check known Risu locations for this OS account. Chats are read after selection.'
                ),
                () => search()
            )}
        {:else}
            <p class="st-note">
                {standaloneWeb
                    ? t(
                          '이 브라우저는 다른 사이트의 비공개 저장소를 읽을 수 없어요.',
                          'This browser cannot read other sites’ private data.'
                      )
                    : t(
                          '다른 앱의 비공개 폴더는 열 수 없어요. PC 설치판에서는 표준 저장 위치를 찾을 수 있어요.',
                          'Other apps’ private folders are inaccessible. Use the desktop app to discover standard locations.'
                      )}
            </p>
        {/if}
        {#each locations as loc}
            <div class="st-card st-stack">
                <strong>{loc.label || t('선택한 폴더', 'Selected folder')}</strong>
                <small>{loc.path}<br />{new Date(loc.modified).toLocaleString()}</small>
                <button class="st-primary" onclick={() => chooseArchive(() => openLocation(loc))}
                    >{t('이 원본 확인하기', 'Read this source')}</button
                >
            </div>
        {/each}
        {#if native || folderInput}
            {@render option(
                FolderOpenIcon,
                t('폴더 선택', 'Choose folder'),
                t(
                    '원본 앱의 데이터 폴더 또는 서버의 save 폴더를 골라 주세요.',
                    'Choose the app data folder or the server save directory.'
                ),
                () => (native ? search(true) : directory.click())
            )}
        {/if}
        {#if !standaloneWeb}
            {@render option(
                CloudIcon,
                t('RisuAI 계정 연결', 'Connect RisuAI'),
                t(
                    '계정 저장을 켜 놓았다면 로그인해서 가져올 수 있어요.',
                    'For RisuAI accounts with cloud saves enabled.'
                ),
                () => (pendingAccount = !pendingAccount)
            )}
            {#if pendingAccount}
                <div class="st-card st-stack">
                    <p>
                        {t(
                            '목록을 보려면 계정의 전체 저장 문서를 현재 RisuPost 서버를 거쳐 임시로 받아야 합니다. 전송량은 미리 알 수 없어요. 필요한 이미지는 선택 후 1초에 하나씩 받아요. 브라우저에만 있는 인레이는 제외됩니다.',
                            'Your full account document passes through this RisuPost server to list items. Size is unknown. Selected media are fetched at one file per second. Browser-only inlays are unavailable.'
                        )}
                    </p>
                    <button class="st-primary" onclick={() => (login = true)}
                        >{t('동의하고 로그인', 'Continue to login')}</button
                    >
                </div>
            {/if}
        {/if}
        {@render option(
            ArchiveIcon,
            t('기존 백업 파일 열기', 'Open an existing backup'),
            t(
                'RisuAI .bin, .risudat 또는 JSON · 암호화된 웹 백업은 웹 저장 관리에서 복원하세요.',
                'RisuAI .bin, .risudat or JSON. Restore encrypted web backups through Web storage.'
            ),
            () => backup.click()
        )}
        {@render target()}
        {#if available.length}
            <details open={available[0].status === 'pending'}>
                <summary
                    ><HistoryIcon size={16} />{t('이 기기의 이사 기록', 'History on this device')} · {available.length}</summary
                >
                {#each available as item}
                    <div class="st-stack st-card record">
                        <small>{new Date(item.time).toLocaleString()}</small>
                        <strong>{summary(item.lines)}</strong>
                        {@render actions(item)}
                    </div>
                {/each}
            </details>
        {/if}
    {:else if step === 1 && book}
        <div class="st-stack source-note">
            <strong>{title}</strong>
            <small>{book.archive.name}</small>
            {#if book.excluded || book.missing}<small
                    >{t('원본에서 제외', 'Excluded in source')}
                    {book.excluded} · {t('읽기 보류', 'Unavailable')}
                    {book.missing}</small
                >{/if}
        </div>
        <Scope {book} {ko} bind:choice />
        <p class="st-muted">
            {t(
                'API 키, 로그인, 실행 스크립트, 사용자 CSS와 권한은 가져오지 않아요. 대화나 메모에 직접 쓴 정보는 남아요. 가져온 모듈은 꺼진 상태예요.',
                'API keys, logins, scripts, custom CSS and permissions are excluded. Text typed in chats or notes stays. Imported modules are inactive.'
            )}
        </p>
        {#if pendingAccount && book.archive.fetchKey}<p class="st-note">
                {t(
                    '선택한 파일을 1초에 하나씩 읽어요. 원본 브라우저에만 있는 이미지는 포함되지 않아요.',
                    'One file per second. Browser-only images are unavailable.'
                )}
            </p>{/if}
        <div class="st-row sticky-actions">
            <small class="st-fill"
                >{t('캐릭터', 'Characters')}
                {countCards} · {t('대화', 'Chats')}
                {countRooms} · {t('기타', 'Other')}
                {countExtra}</small
            >
            <button class="st-primary" disabled={!countCards && !countRooms && !countExtra} onclick={inspect}
                >{t('선택 확인', 'Review')}<ArrowRightIcon size={15} /></button
            >
        </div>
    {:else if step === 2 && plan}
        <section class="st-card st-stack">
            <div>
                <small>{t('새로 추가', 'To add')}</small>
                <h3>{summary(plan.receipt.lines) || t('없음', 'None')}</h3>
            </div>
            {#if plan.reused.length}<div>
                    <small>{t('이미 가져옴', 'Already imported')}</small>
                    <h4>{summary(plan.reused)}</h4>
                </div>{/if}
            {#if plan.revisions.length}
                <div class="st-note st-stack">
                    <strong>{t('이전 이사와 달라진 항목', 'Changed since the previous import')}</strong>
                    {#each plan.revisions.slice(0, revisionLimit) as row}
                        <div>
                            <b>{row.name}</b> · {row.changed
                                ? t('원본 변경 · 새 사본으로 추가', 'Source changed · add a copy')
                                : t('여기서 이어 쓴 내용 유지', 'Keep local edits')}
                            {#if row.common != null}
                                <small
                                    >{t('본문 수 · 원본 ', 'Messages · source ')}{row.originalCount} / {t(
                                        '현재 ',
                                        'local '
                                    )}{row.localCount} · {t(
                                        '처음부터 같은 글 ',
                                        'Identical from start '
                                    )}{row.common}</small
                                >
                            {/if}
                        </div>
                    {/each}
                    {#if plan.revisions.length > revisionLimit}
                        <button onclick={() => (revisionLimit += 60)}
                            >{t('더 보기', 'More')} · {revisionLimit}/{plan.revisions.length}</button
                        >
                    {/if}
                    <small
                        >{t(
                            '기존 자료는 덮어쓰지 않아요. 원하지 않는 사본은 선택 바꾸기에서 빼 주세요.',
                            'Existing data stays intact. Change the selection to skip unwanted copies.'
                        )}</small
                    >
                </div>
            {/if}
            <p>
                {t('미디어 복사', 'New media')}
                {files.filter((f) => !f.reuse).length} · {t('재사용', 'Reused')}
                {files.filter((f) => f.reuse).length} · {(
                    files.reduce((n, f) => n + (f.reuse ? 0 : f.size), 0) / 1048576
                ).toFixed(1)} MB
            </p>
            {#if plan.held.length}
                <div class="st-warning">
                    {t('보류', 'On hold')}
                    {plan.held.length}
                    {#each plan.held.slice(0, heldLimit) as row}<p><b>{row.name}</b> · {describe(row.why)}</p>{/each}
                    {#if plan.held.length > heldLimit}
                        <button onclick={() => (heldLimit += 60)}
                            >{t('더 보기', 'More')} · {heldLimit}/{plan.held.length}</button
                        >
                    {/if}
                </div>
            {/if}
            {#if plan.media.absent.size}<p class="st-warning">
                    {t('찾지 못한 미디어', 'Missing media')}
                    {plan.media.absent.size} · {t(
                        '해당 그림 없이 본문만 복사합니다.',
                        'Text will be copied without these files.'
                    )}
                </p>{/if}
            {#if plan.parentMissing}<p class="st-note">
                    {t(
                        '부모가 없는 분기는 독립 대화로 추가해요.',
                        'Branches with no parent are copied as standalone chats.'
                    )} ({plan.parentMissing})
                </p>{/if}
            {#if plan.unlinked.size}<p class="st-warning">
                    {t('연결되지 않는 모듈·페르소나·프리셋', 'Unlinked modules, personas or presets')}
                    {plan.unlinked.size} · {t(
                        '상태창이나 응답이 달라질 수 있어요. 이사 후 확인하고 연결해 주세요.',
                        'Displays or responses may differ. Check bindings after import.'
                    )}
                </p>{/if}
            {#if plan.additions.length}
                <details bind:open={showAdditions}>
                    <summary>{t('가져올 항목 보기', 'View additions')}</summary>
                    {#if showAdditions}
                        {#each plan.additions.slice(0, additionLimit) as a}<p>
                                {titles[a.line.kind]} · {a.data.name}
                            </p>{/each}
                        {#if plan.additions.length > additionLimit}
                            <button onclick={() => (additionLimit += 80)}
                                >{t('더 보기', 'More')} · {additionLimit}/{plan.additions.length}</button
                            >
                        {/if}
                    {/if}
                </details>
            {/if}
        </section>
        {@render target()}
        <div class="st-row sticky-actions">
            <button
                onclick={() => {
                    plan = undefined
                    problem = ''
                    go(1)
                }}>{t('선택 바꾸기', 'Change selection')}</button
            >
            {#if plan.additions.length}
                <button class="st-primary st-fill" onclick={copy}
                    >{plan.held.length || plan.media.absent.size
                        ? t('가능한 항목만 가져오기', 'Copy available items')
                        : t('선택한 항목 가져오기', 'Add selected items')}</button
                >
            {:else if plan.receipt.target}
                <button class="st-primary st-fill" onclick={() => open(plan.receipt)}
                    >{t('이미 가져온 대화 열기', 'Open imported chat')}</button
                >
            {/if}
        </div>
    {:else if outcome}
        <div class="st-card st-stack">
            <div class="st-row">
                <ShieldCheckIcon size={24} />
                <h3>{t('저장한 대화를 다시 읽어 확인했어요', 'Saved changes verified')}</h3>
            </div>
            <strong>{summary(outcome.lines)}</strong>
            <small
                >{t('미디어', 'Media')}
                {files.length} · {t('누락', 'Missing')}
                {plan.media.absent.size} · {t('보류', 'Held')}
                {plan.held.length}</small
            >
            {@render actions(outcome)}
        </div>
        <button onclick={startOver}>{t('다른 원본 가져오기', 'Use another source')}</button>
    {/if}
</div>
<input
    hidden
    type="file"
    multiple
    webkitdirectory
    bind:this={directory}
    onchange={(e) => fromFiles(e.currentTarget, false)}
/>
<input
    hidden
    type="file"
    accept=".bin,.risubackup,.risudat,.risusave,.json"
    bind:this={backup}
    onchange={(e) => fromFiles(e.currentTarget, true)}
/>
{#if !standaloneWeb}<RisuAccountLoginDialog
        bind:open={login}
        onLogin={(token, id) => void chooseArchive(() => accountArchive(token, id, source.signal))}
    />{/if}

<style>
    .transfer {
        padding-bottom: 22px;
        max-width: 100%;
        min-width: 0;
    }
    .steps {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 5px;
        margin-bottom: 6px;
    }
    .steps div {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        color: var(--st-muted);
        border-bottom: 2px solid var(--st-line);
        font-size: 12px;
        padding: 6px 0 12px;
    }
    .steps .active,
    .steps .done {
        border-color: var(--st-accent);
        color: var(--st-tone);
        font-weight: 650;
    }
    .steps span {
        border-radius: 50%;
        font-size: 11px;
        display: grid;
        place-items: center;
        width: 20px;
        height: 20px;
        background: var(--st-raise);
    }
    .active span {
        background: var(--st-accent);
        color: var(--risu-theme-textPrimary, #fff);
    }
    .source {
        background: var(--st-raise);
        padding: 17px 16px;
        display: flex;
        gap: 14px;
        text-align: left;
        border: 1px solid var(--st-line);
        border-radius: 15px;
        min-height: 80px;
    }
    .source strong {
        font-size: 15px;
        font-weight: 650;
    }
    .source small,
    .dest small {
        display: block;
        margin-top: 5px;
        font-weight: 420;
    }
    .source .symbol {
        width: 40px;
        height: 40px;
        color: var(--st-tone);
        background: var(--st-tint);
        border-radius: 12px;
        display: grid;
        place-items: center;
        flex: none;
    }
    .source:hover {
        border-color: var(--st-tone);
    }
    .source-note {
        gap: 3px;
        padding-inline-start: 12px;
        border-inline-start: 2px solid var(--st-accent);
    }
    .sticky-actions {
        position: sticky;
        bottom: -24px;
        padding: 12px 0;
        border-top: 1px solid var(--st-line);
        background: var(--st-bg);
        z-index: 1;
    }
    .dest {
        padding: 10px;
    }
    .record {
        margin-top: 10px;
    }
    summary {
        cursor: pointer;
        display: flex;
        gap: 6px;
        align-items: center;
        font-weight: 600;
        min-height: 36px;
    }
    summary::after {
        content: '+';
        margin-left: auto;
    }
    details[open] > summary::after {
        content: '−';
    }
    progress {
        accent-color: var(--st-accent);
    }
    @media (max-width: 440px) {
        .steps div {
            flex-direction: column;
            line-height: 1.15;
            gap: 5px;
            font-size: 11px;
        }
        .source {
            gap: 10px;
            padding: 14px;
        }
    }
</style>
