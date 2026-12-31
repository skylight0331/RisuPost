<script lang="ts">
    import { DownloadIcon, UploadIcon, XIcon, PlusIcon, SlidersHorizontalIcon, BookMarkedIcon, TagsIcon, AlertTriangleIcon } from '@lucide/svelte'
    import type { character,Chat } from 'src/ts/storage/databaseTypes'
    import { downloadFile } from 'src/ts/storage/fileIO'
    import { imageSeed, joinTags, normalizeLook, type IllustrationLook } from 'src/ts/postTools/illustrations'
    import ArtMetadata from './ArtMetadata.svelte'
    import ArtTagPresets from './ArtTagPresets.svelte'
    import { inspectNaiSampling, isNaiV5, recommendedNaiSampling } from 'src/ts/postTools/artReference'
    import { supportsPortraits } from 'src/ts/postTools/artCast'
    import { DBState } from 'src/ts/stores.svelte'
    import { shots, lighting, compositions } from 'src/ts/postTools/artDirection'
    import { settingLook, type ScopedCard, type ArtOptions } from 'src/ts/postTools/artOptions'
    import { maxLookBytes, maxPresets, presetFile, readPresetFile, type ArtPreset } from 'src/ts/postTools/artStudio'

    let { ko, look = $bindable(), char, chat, presets = $bindable(), options = $bindable(), support }: {
        ko: boolean; look: IllustrationLook; char: character; chat: Chat; presets: ArtPreset[]; options: ArtOptions
        support: { negative:boolean; sampling:boolean; seed:boolean }
    } = $props()
    const t = (a:string,b:string) => ko ? a : b
    let name = $state('')
    let notice = $state('')
    let removing = $state('')
    let tagTitle = $state('')
    let tagValue = $state('')
    let file: HTMLInputElement
    const v5 = $derived(DBState.db.sdProvider === 'novelai' && isNaiV5(DBState.db.NAIImgModel))
    const separate = $derived(supportsPortraits(DBState.db.sdProvider, DBState.db.NAIImgModel))
    const naiLowScale = $derived(
        DBState.db.sdProvider === 'novelai'
            ? inspectNaiSampling(DBState.db.NAIImgModel, DBState.db.NAIImgConfig, { steps: look.steps, guidance: look.guidance }).find(w => w.kind === 'low_scale')
            : undefined
    )
    function fixNaiScale() {
        const preset = recommendedNaiSampling(DBState.db.NAIImgModel)
        if (typeof look.guidance === 'number' && look.guidance < 1.5) look.guidance = undefined
        if (DBState.db.NAIImgConfig.scale < 1.5) DBState.db.NAIImgConfig.scale = preset.scale
    }
    const match = $derived(presets.find(p => p.name === name.trim()))
    const groups = [
        { id: 'shot', title: ['구도', 'Camera'], entries: shots },
        { id: 'light', title: ['조명', 'Lighting'], entries: lighting },
        { id: 'composition', title: ['화면 구성', 'Layout'], entries: compositions.slice(0,2) },
    ] as const

    function localLook() {
        return normalizeLook({ ...look, characters: (look.characters as ScopedCard[]).filter(c => (c.scope ?? 'chat') === 'chat') })
    }
    function apply(p: ArtPreset) {
        const shared = (look.characters as ScopedCard[]).filter(c => c.scope && c.scope !== 'chat')
        const next = settingLook(p.look)
        const ids = new Set(shared.map(c => c.id))
        next.characters = [...next.characters.map(c => {
            let id = c.id
            while (ids.has(id)) id = 'local-' + id
            ids.add(id)
            return { ...c, id, scope: 'chat' as const }
        }), ...shared]
        look = next
        name = p.name
        removing = notice = ''
    }
    function storePreset() {
        if (!name.trim() || (!match && presets.length >= maxPresets)) return
        presets = [{ name:name.trim(), look:localLook() }, ...presets.filter(p => p.name !== name.trim())]
        removing = notice = ''
    }
    async function loadFile() {
        const list = Array.from(file.files ?? [])
        file.value = ''
        if (!list.length) return
        const additions: ArtPreset[] = []
        const names = new Set(presets.map(p => p.name))
        for (const item of list) {
            if (names.size >= maxPresets) break
            try {
                const p = item.size <= maxLookBytes && readPresetFile(await item.text())
                if (!p) continue
                const base = p.name.slice(0,54)
                let n = 2
                while (names.has(p.name)) p.name = base + ' (' + n++ + ')'
                names.add(p.name)
                additions.push(p)
            } catch { /* report skipped entries together */ }
        }
        presets = [...additions,...presets]
        notice = t('가져온 프리셋', 'Imported presets') + ' · ' + additions.length + ' / ' + list.length +
            (additions.length ? t('  이름을 누르면 현재 채팅에 적용합니다.', '  Press a name to apply it.') : '') +
            (additions.length !== list.length ? t('  JSON의 형식·크기와 남은 칸을 확인하세요.', '  Check JSON format, size and available slots.') : '')
    }
    function saveFragment() {
        const title = tagTitle.trim()
        if (!title || !tagValue.trim() || options.fragments.length >= 24) return
        options.fragments.push({ name:title, tags:tagValue.trim() })
        tagTitle = tagValue = ''
    }
    function append(tags: string) {
        return [look.extra.trim(), tags].filter(Boolean).join(', ')
    }
</script>

<section class="direction">
    <div class="vflow">
        <ArtTagPresets {ko} {chat} bind:value={look.extra}/>
        <ArtMetadata {ko} {char} {chat}
            choices={[
                {key:'extra',label:t('그림체 태그','Style tags'),limit:1600},{key:'subTags',label:t('서브 태그','Sub tags'),limit:1600},
                {key:'auxiliaryTags',label:t('보조 태그','Additional tags'),limit:1600},{key:'negative',label:t('네거티브 태그','Negative tags'),limit:1600}
            ]} value={key=>look[key]} apply={(key,text)=>look[key]=text}/>
        <div class="compact-flow sections">
            <label class="tags">
                <span class="line"><TagsIcon size={15}/>{t('그림체 태그','Art style tags')}</span>
                <textarea rows="2" maxlength="1600" bind:value={look.extra} placeholder="clean linework, soft shading"></textarea>
            </label>
            <label class="tags">
                <span>{t('서브 태그','Sub tags')}</span>
                <textarea rows="2" maxlength="1600" bind:value={look.subTags} placeholder="detailed background, rim light"></textarea>
            </label>
            <label class="tags">
                <span>{t('보조 태그','Additional tags')}</span>
                <textarea rows="2" maxlength="1600" bind:value={look.auxiliaryTags} placeholder="high quality, sharp focus"></textarea>
            </label>
            <label class="tags">
                <span>{t('네거티브 태그','Negative tags')}</span>
                <textarea rows="2" maxlength="1600" bind:value={look.negative} placeholder="blurry, watermark"></textarea>
            </label>
            {#if !support.negative && look.negative}
                <p class="sub">{t('현재 제공자는 네거티브 태그를 받지 않습니다. 입력한 값은 보관됩니다.', 'This provider does not use negative tags. The field is retained.')}</p>
            {/if}
        </div>
        <details class="fold combined">
            <summary>{t('기본 프롬프트 미리보기','Base prompt preview')}</summary>
            <p>{joinTags(look.extra,look.subTags,look.auxiliaryTags) || '—'}</p>
            <p class="sub">{t('이 뒤에 메시지 묘사와 연출을 붙입니다. 네거티브 태그는 따로 보냅니다.', 'Scene and framing follow these tags. Negative tags go to a separate field.')}</p>
        </details>
        {#if options.fragments.length}
            <div class="line tag-parts">
                {#each options.fragments as frag, i}
                    <span>
                        <button class="link" title={frag.tags} disabled={append(frag.tags).length > 1600} onclick={() => look.extra = append(frag.tags)}>{frag.name}</button>
                        <button class="ico" aria-label={frag.name + t(' 묶음 삭제',' · Remove')} onclick={() => options.fragments.splice(i,1)}><XIcon size={13}/></button>
                    </span>
                {/each}
            </div>
        {/if}
        <details class="fold">
            <summary><PlusIcon size={16}/>{t('자주 쓰는 태그 묶음','Reusable tag groups')} <span class="num">{options.fragments.length} / 24</span></summary>
            <div class="compact-flow">
                <textarea aria-label={t('묶음 태그','Group tags')} rows="2" maxlength="480" bind:value={tagValue} placeholder="clean linework, soft shadows"></textarea>
                <div class="line">
                    <input class="flexible" aria-label={t('묶음 이름','Group name')} placeholder={t('묶음 이름','Group name')} maxlength="40" bind:value={tagTitle}/>
                    <button disabled={!tagTitle.trim() || !tagValue.trim() || options.fragments.length >= 24} onclick={saveFragment}>{t('묶음 추가','Add group')}</button>
                </div>
            </div>
        </details>
        <div class="cameras">
            {#each groups as group}
                {#if group.id !== 'composition' || options.output !== 'comic'}<label>{group.title[ko ? 0 : 1]}
                    <select bind:value={look[group.id]}>
                        {#each group.entries as row}
                            <option value={row[0]}>{row[ko ? 1 : 2]}</option>
                        {/each}
                    </select>
                </label>{/if}
            {/each}
        </div>
        <div class="pair">
            <label>{t('묘사 형식','Prompt format')}
                <select bind:value={look.format}><option value="prose">{t('문장','Prose')}</option><option value="tags">{t('쉼표 태그','Comma-separated tags')}</option></select>
            </label>
            {#if support.seed}
                <label>{t('시드','Seed')}
                    <input type="text" maxlength="10" inputmode="numeric" bind:value={options.seed} placeholder={t('무작위','Random')}/>
                </label>
            {/if}
        </div>
        {#if separate}
            <div class="compact-flow">
                <label>{t('인물 배치 좌표 (NovelAI V4/V5)','Character placement (NovelAI V4/V5)')}
                    <select bind:value={options.coords}>
                        <option value="auto">{t('AI 자동 배치 · 권장 (AI\'s Choice)','AI automatic placement · Recommended')}</option>
                        <option value="fixed">{t('지정 좌표 사용','Use fixed coordinates')}</option>
                    </select>
                </label>
                <small class="sub">{t('AI 자동 배치는 여러 인물이 겹치거나 뭉개지지 않게 모델이 구도를 스스로 정리합니다. 직접 위치를 지정하려면 "지정 좌표 사용"을 선택하세요.', 'AI automatic placement lets NovelAI arrange multiple characters naturally without crowding. Choose fixed coordinates to enforce manual blocking.')}</small>
            </div>
        {/if}
        {#if naiLowScale}
            <div class="scale-alert line spread" role="alert">
                <span class="line"><AlertTriangleIcon size={15}/>{t(`현재 NovelAI CFG 강도(Scale)가 ${naiLowScale.value}로 너무 낮아 그림이 깨질 수 있습니다. (권장 4.5~6.5)`, `NovelAI CFG Scale is ${naiLowScale.value} (too low; recommended 4.5–6.5).`)}</span>
                <button type="button" class="pick" onclick={fixNaiScale}>{t('5.5로 수정','Set to 5.5')}</button>
            </div>
        {/if}
        {#if support.seed && Number.isNaN(imageSeed(options.seed))}
            <p role="alert" class="bad">{t('시드는 0부터 4294967295까지의 정수입니다. 수정 전에는 무작위를 사용합니다.', 'Enter an integer from 0 to 4294967295. Invalid seeds use random values.')}</p>
        {/if}
    </div>
    <details class="fold">
        <summary><SlidersHorizontalIcon size={16}/>{t('태그 치환과 샘플링', 'Tag rules and sampling')}</summary>
        <div class="compact-flow">
            <label>{t('태그 치환 · 한 줄에 하나', 'Replace tags · one rule per line')}
                <textarea rows="2" maxlength="1600" bind:value={look.rules} placeholder="cloudy => sunny"></textarea>
            </label>
            <small class="sub">{t('쉼표로 나눈 태그 전체가 왼쪽과 일치하면 바꿔요. 오른쪽을 비워 두면 삭제해요. 제외 요소에는 적용하지 않아요.', 'Matches whole comma-separated tags. Leave the right side blank to remove a tag. Negative prompts stay unchanged.')}</small>
            {#if support.sampling}
                <div class="pair">
                    <label>{t('단계 수', 'Steps')}<input type="number" min="1" max="50" bind:value={look.steps} placeholder={t('모델 기본값', 'Default')}/></label>
                    <label>{t('프롬프트 강도', 'Guidance')}<input type="number" min={v5 ? 0.1 : 0} max={v5 ? 10 : 30} step="0.1" bind:value={look.guidance} placeholder={t('모델 기본값', 'Default')}/></label>
                </div>
                <small class="sub">{t('단계 1~50, 강도 ', 'Steps 1–50, guidance ')}{v5 ? '0.1–10' : '0–30'}{t('. 단계 수에 따라 비용이 늘 수 있어요. 비우면 제공자 설정을 사용해요.', '. Higher steps can cost more. Clear to use provider settings.')}</small>
            {/if}
            {#if char.newGenData?.prompt}
                <button onclick={() => { look.extra = char.newGenData.prompt.replaceAll('{{slot}}','').trim().slice(0,1600); look.negative = (char.newGenData.negative ?? '').slice(0,1600) }}>
                    {t('캐릭터의 이미지 설정 불러오기', 'Load character prompt style')}
                </button>
            {/if}
        </div>
    </details>
    <details class="fold">
        <summary><BookMarkedIcon size={16}/>{t('삽화 프리셋', 'Illustration presets')} <span class="num">{presets.length} / {maxPresets}</span></summary>
        <div class="compact-flow">
            {#if presets.length}
                <div class="line">
                    {#each presets as p}
                        <button class:pick={match === p} onclick={() => { apply(p) }}>{p.name}</button>
                    {/each}
                </div>
            {/if}
            <div class="line">
                <input class="flexible" aria-label={t('프리셋 이름', 'Preset name')} placeholder={t('프리셋 이름', 'Preset name')} maxlength="60" bind:value={name} oninput={() => removing = ''}/>
                <button disabled={!name.trim() || (!match && presets.length >= maxPresets)} onclick={storePreset}>
                    {match ? t('덮어쓰기', 'Replace') : t('프리셋 저장', 'Save preset')}
                </button>
                {#if match}
                    <button onclick={() => {
                        if (removing !== match.name) { removing = match.name; return }
                        presets = presets.filter(p => p.name !== removing); removing = name = ''
                    }}>{removing === match.name ? t('삭제 확인', 'Confirm removal') : t('삭제', 'Delete')}</button>
                {/if}
            </div>
            <div class="line">
                <button onclick={() => file.click()}><UploadIcon size={15}/>{t('프리셋 가져오기', 'Import presets')}</button>
                <input hidden multiple type="file" accept=".json,application/json" bind:this={file} onchange={loadFile}/>
                <button onclick={() => downloadFile('RisuPost-look.json', presetFile(name.trim() || t('삽화 설정', 'My illustration'),localLook()))}>
                    <DownloadIcon size={15}/>{t('현재 설정 내보내기', 'Export current look')}
                </button>
            </div>
            <small class="sub">{t('그림체 태그, 구도, 이 채팅 전용 인물과 샘플링 설정을 담습니다. 공유 인물과 대사, 그림, API 키는 포함하지 않습니다.', 'Includes tags, camera, chat-only cast and sampling. Excludes shared cast, messages, images and keys.')}</small>
            {#if notice}<p role="status">{notice}</p>{/if}
        </div>
    </details>
</section>

<style>
    .direction > .vflow { gap: 13px; margin-bottom: 18px }
    .cameras { display:grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap:8px }
    .cameras select { padding:7px 5px; font-size:13px }
    .direction .fold .compact-flow { gap:12px }
    .direction .line button { max-width:100%; overflow-wrap:anywhere }
    @media(max-width: 400px) { .cameras { grid-template-columns: 1fr 1fr } .cameras label:last-child { grid-column:1/-1 } }
    .tag-parts { gap:5px }
    .tag-parts > span { display:inline-flex; background:var(--tint); border-radius:8px; max-width:100% }
    .tag-parts span button { padding:4px 8px; min-height:30px; min-width:26px; color:var(--accent-ink) }
    .tag-parts span button.ico { padding:4px }
    .tags > span { font-size:14px; font-weight:600; color:var(--ink) }
    .tags textarea { background:var(--base); padding:8px 11px; min-height:54px; line-height:1.45 }
    .sections { gap:12px }
    .combined p { overflow-wrap:anywhere; user-select:text; margin:0 0 6px }
    .direction .fold > summary { padding:9px 0 }
    .scale-alert { padding:10px 12px; border-radius:10px; border:1px solid color-mix(in srgb, #e5484d 55%, var(--edge)); background:color-mix(in srgb, #e5484d 10%, var(--surface)); font-size:12.5px; color:var(--ink); gap:10px }
    .scale-alert :global(svg) { color:#e5484d; flex:none }
</style>
