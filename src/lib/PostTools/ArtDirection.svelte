<script lang="ts">
    import { ChevronDownIcon, PlusIcon, Trash2Icon, DownloadIcon, UploadIcon, SaveIcon } from '@lucide/svelte'
    import type { character } from 'src/ts/storage/databaseTypes'
    import { downloadFile } from 'src/ts/storage/fileIO'
    import { illustrationStyles, normalizeLook, type IllustrationLook } from 'src/ts/postTools/illustrations'
    import { shots, lighting, compositions, maxCast } from 'src/ts/postTools/artDirection'
    import { maxPresets, presetFile, readPresetFile, type ArtPreset } from 'src/ts/postTools/artStudio'

    let { ko, look = $bindable(), char, presets, support, save, setPresets }: {
        ko: boolean; look: IllustrationLook; char: character; presets: ArtPreset[]
        support: { negative: boolean; sampling: boolean }
        save: () => void; setPresets: (p: ArtPreset[]) => void
    } = $props()
    const t = (a: string, b: string) => ko ? a : b
    let name = $state('')
    let notice = $state('')
    let removing = $state('')
    let file: HTMLInputElement
    const match = $derived(presets.find(p => p.name === name.trim()))
    const groups = [
        { id: 'shot', title: ['구도', 'Camera'], entries: shots },
        { id: 'light', title: ['조명', 'Lighting'], entries: lighting },
        { id: 'composition', title: ['화면 구성', 'Layout'], entries: compositions },
    ] as const
    const swatches: Record<string, string> = {
        free: 'var(--edge), var(--surface)', book: '#84b9be, #f6e1b0', anime: '#856ddc, #ffa7b9',
        cinema: '#185366, #eba462', ink: '#242532, #dfdfdd', oil: '#8f3746, #d2b363',
        pastel: '#f4c1ad, #a4c39c', pixel: '#363d8f, #43cdc1', retro: '#fa8456, #ab4675',
    }
    function storePreset() {
        if (!name.trim() || (!match && presets.length >= maxPresets)) return
        setPresets([{ name: name.trim(), look: normalizeLook(look) }, ...presets.filter(p => p.name !== name.trim())])
        removing = notice = ''
    }
    async function loadFile() {
        const item = file.files?.[0]
        file.value = ''
        if (!item) return
        try {
            const p = item.size <= 64000 && readPresetFile(await item.text())
            if (!p) throw Error()
            look = p.look
            name = p.name
            removing = ''
            notice = t('편집기에 불러왔어요. 인물과 태그를 확인한 뒤 저장해 주세요.', 'Loaded into the editor. Check the cast and tags before saving.')
        } catch { notice = t('64 KB 이하의 리스포스트 화풍 파일을 선택해 주세요.', 'Choose a RisuPost look file under 64 KB.') }
    }
</script>

<div class="rp-stack">
    <div class="rp-row rp-spread">
        <strong>{t('기본 화풍', 'Base style')}</strong>
        <button type="button" class="rp-link" onclick={save}><SaveIcon size={15}/>{t('채팅 기본값으로', 'Save chat default')}</button>
    </div>
    <div class="styles">
        {#each illustrationStyles as style}
            <button type="button" class:rp-picked={look.style === style.key} aria-pressed={look.style === style.key}
                onclick={() => look.style = style.key}>
                <i style:background={'linear-gradient(135deg,' + swatches[style.key] + ')'}></i>
                {ko ? style.ko : style.en}
            </button>
        {/each}
    </div>
    <div class="directions">
        {#each groups as group}
            <label>{group.title[ko ? 0 : 1]}
                <select bind:value={look[group.id]}>
                    {#each group.entries as row}
                        <option value={row[0]}>{row[ko ? 1 : 2]}</option>
                    {/each}
                </select>
            </label>
        {/each}
    </div>
    {#if look.composition === 'comic' || look.composition === 'diptych'}
        <small class="rp-muted">{t('한 이미지 안에 여러 컷을 요청해요. 배치와 컷 수는 모델에 따라 달라져요.', 'Requests panels in a single image. Layout and panel count depend on the model.')}</small>
    {/if}
    <details>
        <summary>{t('인물과 의상', 'Cast and outfits')} · {look.characters.filter(c => c.enabled).length}/{maxCast}
            <ChevronDownIcon size={16}/>
        </summary>
        <div class="rp-stack">
            <label>{t('공통 외모와 의상', 'Shared appearance and outfit')}
                <input bind:value={look.cast} maxlength="1600" placeholder={t('모든 장면에 넣을 특징', 'Details to include in every frame')} />
            </label>
            {#each look.characters as person, i}
                <div class="person">
                    <div class="rp-row">
                        <label class="rp-row"><input type="checkbox" bind:checked={person.enabled} />{t('등장', 'Include')}</label>
                        <input class="rp-grow" maxlength="60" bind:value={person.name} aria-label={t('이름 ', 'Name ') + (i+1)} placeholder={t('이름', 'Name')} />
                        <button class="rp-icon" aria-label={t('인물 삭제 ', 'Remove person ') + (i+1)} onclick={() => look.characters.splice(i, 1)}><Trash2Icon size={15}/></button>
                    </div>
                    <textarea aria-label={t('인물 특징 ', 'Appearance ') + (i+1)} rows="2" bind:value={person.description} maxlength="480"
                        placeholder={t('외모, 표정, 옷차림과 위치', 'Face, expression, outfit and position')}></textarea>
                </div>
            {/each}
            <button disabled={look.characters.length >= maxCast} onclick={() => look.characters.push({ name: '', description: '', enabled: true })}>
                <PlusIcon size={15}/>{t('인물 추가', 'Add person')}
            </button>
            <small class="rp-muted">{t('등장을 켠 인물의 이름과 특징을 그림 요청에 넣어요. 인물 정보는 화풍 파일에도 포함돼요.', 'Enabled cast descriptions are sent with the image request. Look files include the cast.')}</small>
        </div>
    </details>
    <details>
        <summary>{t('세부 스타일과 제외 요소', 'Style and negative prompt')}<ChevronDownIcon size={16}/></summary>
        <div class="rp-stack">
            <label>{t('추가 스타일', 'Extra style')}<input maxlength="1600" bind:value={look.extra}/></label>
            {#if support.negative}
                <label>{t('제외할 요소', 'Negative prompt')}<input maxlength="1600" bind:value={look.negative}/></label>
            {/if}
            <label>{t('태그 치환 · 한 줄에 하나', 'Replace tags · one rule per line')}
                <textarea rows="2" maxlength="1600" bind:value={look.rules} placeholder="cloudy => sunny"></textarea>
            </label>
            <small class="rp-muted">{t('쉼표로 나눈 태그 전체가 왼쪽과 일치하면 바꿔요. 오른쪽을 비워 두면 삭제해요. 제외 요소에는 적용하지 않아요.', 'Matches whole comma-separated tags. Leave the right side blank to remove a tag. Negative prompts stay unchanged.')}</small>
            {#if support.sampling}
                <div class="pair">
                    <label>{t('단계 수', 'Steps')}<input type="number" min="1" max="50" bind:value={look.steps} placeholder={t('모델 기본값', 'Default')}/></label>
                    <label>{t('프롬프트 강도', 'Guidance')}<input type="number" min="0" max="30" step="0.1" bind:value={look.guidance} placeholder={t('모델 기본값', 'Default')}/></label>
                </div>
                <small class="rp-muted">{t('단계 1~50, 강도 0~30. 단계 수에 따라 비용이 늘 수 있어요. 비우면 제공자 설정을 사용해요.', 'Steps 1–50, guidance 0–30. Higher steps can cost more. Clear to use provider settings.')}</small>
            {/if}
            {#if char.newGenData?.prompt}
                <button onclick={() => { look.extra = char.newGenData.prompt.replaceAll('{{slot}}','').trim().slice(0,1600); look.negative = (char.newGenData.negative ?? '').slice(0,1600) }}>
                    {t('캐릭터의 이미지 설정 불러오기', 'Load character prompt style')}
                </button>
            {/if}
        </div>
    </details>
    <details>
        <summary>{t('내 화풍 저장 · 불러오기', 'Save and load looks')} · {presets.length}/{maxPresets}<ChevronDownIcon size={16}/></summary>
        <div class="rp-stack">
            {#if presets.length}
                <div class="rp-row">
                    {#each presets as p}
                        <button class:rp-picked={match === p} onclick={() => { name = p.name; look = normalizeLook(p.look); removing = notice = '' }}>{p.name}</button>
                    {/each}
                </div>
            {/if}
            <div class="rp-row">
                <input class="rp-grow" aria-label={t('화풍 이름', 'Look name')} placeholder={t('화풍 이름', 'Look name')} maxlength="60" bind:value={name} oninput={() => removing = ''}/>
                <button disabled={!name.trim() || (!match && presets.length >= maxPresets)} onclick={storePreset}>
                    {match ? t('덮어쓰기', 'Replace') : t('이 채팅에 저장', 'Save to chat')}
                </button>
                {#if match}
                    <button onclick={() => {
                        if (removing !== match.name) { removing = match.name; return }
                        setPresets(presets.filter(p => p.name !== removing)); removing = name = ''
                    }}>{removing === match.name ? t('삭제 확인', 'Confirm removal') : t('삭제', 'Delete')}</button>
                {/if}
            </div>
            <div class="rp-row">
                <button onclick={() => file.click()}><UploadIcon size={15}/>{t('파일 열기', 'Import look')}</button>
                <input hidden type="file" accept=".json,application/json" bind:this={file} onchange={loadFile}/>
                <button onclick={() => downloadFile('RisuPost-look.json', presetFile(name.trim() || t('내 화풍', 'My look'),look))}>
                    <DownloadIcon size={15}/>{t('현재 설정 내보내기', 'Export current look')}
                </button>
            </div>
            <small class="rp-muted">{t('JSON에 화풍, 연출, 인물, 태그와 세부 설정이 들어가요. 대사, 그림, API 키는 담지 않아요.', 'JSON contains style, direction, cast, tags and sampling options. No messages, images or API keys are included.')}</small>
            {#if notice}<p role="status">{notice}</p>{/if}
        </div>
    </details>
</div>

<style>
    .styles, .directions { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 6px; }
    .styles button { padding: 7px 4px; font-size: 13px; }
    .styles i { width: 13px; height: 13px; border-radius: 50%; border: 1px solid var(--edge); }
    .directions select { padding-inline: 7px 2px; }
    .pair { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; }
    .person { display: grid; gap: 6px; background: var(--base); padding: 10px; border-radius: 10px; }
    .person input.rp-grow { min-width: 6em; }
    details { border-top: 1px solid var(--edge); }
    summary { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 600; min-height: 38px; }
    summary::-webkit-details-marker { display: none; }
    details[open] > summary :global(svg) { transform: rotate(180deg); }
    details[open] > div { padding-block: 6px; }
    @media (max-width: 370px) {
        .styles { grid-template-columns: repeat(2,minmax(0,1fr)); }
        .directions { grid-template-columns: 1fr 1fr; }
    }
</style>
