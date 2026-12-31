<script lang="ts">
    import { UsersIcon, ScanFaceIcon, LayersIcon } from '@lucide/svelte'
    import { untrack, type Snippet } from 'svelte'
    import { costume, artist, crowd, type Library } from 'src/ts/story/vnCast'
    import type { CastBook } from 'src/ts/story/playbook.svelte'
    import type { Artist, StageSettings, StagePatch } from 'src/ts/story/stageSettings'
    import { trimSettings, maskId } from 'src/ts/story/matte'
    import StageInput from './StageInput.svelte'
    import StandIn from './StandIn.svelte'
    import { clothing, clothes } from 'src/ts/story/standCostume'
    import ContactEditor from './ContactEditor.svelte'
    import MaskEditor from './MaskEditor.svelte'
    let {
        ko,
        config,
        change,
        book,
        material,
        names,
        active,
        mood,
        face,
        hidden,
        replies
    }: {
        ko: boolean
        config: StageSettings
        change: (patch: StagePatch) => void
        book: CastBook
        material: Library
        names: string[]
        active: string
        mood: string
        face?: string
        hidden: boolean
        replies: Snippet
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    let tab = $state(0)
    function extraActor() {
        if (picture) who = names.find((name) => !costume(material, name, {}, '')) ?? who
        inspect = ''
    }
    let who = $state(untrack(() => active || names[0] || ''))
    let editing = $state(false)
    let resetAll = $state(false)
    let inspect = $state('')
    const role = $derived(clothing(who))
    const profile = $derived(artist(material, who))
    const opt = $derived(trimSettings(config, profile))
    const picture = $derived(costume(material, who, { face: inspect || (who === active ? face : undefined) }, mood))
    function update(patch: Artist) {
        if (who) book.assign(who, patch)
    }
    function clearMasks() {
        const artists = { ...book.data.artists }
        for (const [name, value] of Object.entries(artists)) {
            const { cut, threshold, trim, grow, featherMask, outline, outlineColor, ...rest } = value
            artists[name] = rest
        }
        book.edit({ artists, masks: {} })
        resetAll = false
    }
</script>

{#snippet slider(key: keyof Artist, name: string, value: number, min: number, max: number, unit = '%')}
    <label style="display:grid;gap:5px;width:100%">
        <span class="vn-adjust">{name}<output>{value}{unit}</output></span>
        <input type="range" {min} {max} {value} oninput={(e) => update({ [key]: +e.currentTarget.value })} />
    </label>
{/snippet}
{#snippet item(field: keyof StageSettings, a: string, b: string, min = 0, max = 100, unit = '%', step = 1)}
    <StageInput {ko} {config} {change} {field} label={[a, b]} {min} {max} {unit} {step} />
{/snippet}
<div class="stage-panel">
    <div class="vn-choice cast-tabs">
        {#each [['인물별', 'Profiles'], ['크기와 동작', 'Blocking'], ['배경 제거', 'Cutout'], ['단역', 'Extras'], ['터치 위치', 'Touch areas'], ['반응 대사', 'Reactions']] as p, i}
            <button
                aria-pressed={tab === i}
                onclick={() => {
                    tab = i
                    if (i === 3) extraActor()
                }}>{p[ko ? 0 : 1]}</button
            >
        {/each}
    </div>
    {#if hidden}<p class="st-warning">{t('이미지 숨기기가 켜져 있어요.', 'Images are hidden.')}</p>{/if}
    {#if tab === 0}
        <section class="vn-group">
            <h3><UsersIcon size={17} />{t('인물별 설정', 'Actor profiles')}</h3>
            <small class="st-muted"
                >{t(
                    '이 캐릭터의 채팅들에서 함께 써요. 표정이나 대체 그림은 등록된 에셋에서 고를 수 있어요.',
                    'These profiles apply to this character’s chats. Use expressions and local assets from the card.'
                )}</small
            >
            <label class="vn-field"
                >{t('등장인물', 'Actor')}
                <select
                    value={who}
                    onchange={(e) => {
                        who = e.currentTarget.value
                        inspect = ''
                        editing = false
                    }}
                >
                    {#each names as name}<option value={name}>{name}</option>{/each}
                </select>
            </label>
            <label
                >{t('다른 이름 · 쉼표로 구분', 'Aliases · comma separated')}
                <input
                    class="st-fill"
                    maxlength="200"
                    value={profile.alias ?? ''}
                    oninput={(e) => update({ alias: e.currentTarget.value })}
                />
            </label>
            <label class="vn-field"
                >{t('기본 그림', 'Default art')}
                <select
                    value={profile.asset ?? ''}
                    onchange={(e) => {
                        inspect = e.currentTarget.value
                        update({ asset: inspect || undefined })
                    }}
                >
                    <option value="">{t('표정에 따라 자동', 'Auto expression')}</option>
                    {#each material.entries as c}
                        <option value={c.key}>{c.owner ? c.owner + ' · ' : ''}{c.name}</option>
                    {/each}
                </select>
            </label>
            <label class="vn-field"
                >{t('기본 위치', 'Preferred side')}
                <select
                    value={profile.slot ?? ''}
                    onchange={(e) => update({ slot: (e.currentTarget.value as Artist['slot']) || undefined })}
                >
                    <option value="">{t('자동', 'Auto')}</option><option value="left">{t('왼쪽', 'Left')}</option>
                    <option value="middle">{t('가운데', 'Center')}</option><option value="right"
                        >{t('오른쪽', 'Right')}</option
                    >
                </select>
            </label>
            <label
                ><input
                    type="checkbox"
                    checked={!!profile.hidden}
                    onchange={(e) => update({ hidden: e.currentTarget.checked })}
                />{t('무대에서 숨기기', 'Hide on stage')}</label
            >
            <label
                ><input
                    type="checkbox"
                    checked={!!profile.mirror}
                    onchange={(e) => update({ mirror: e.currentTarget.checked })}
                />{t('좌우 반전', 'Mirror horizontally')}</label
            >
            {@render slider('zoom', t('크기', 'Scale'), profile.zoom ?? 100, 35, 230)}
            {@render slider('x', t('좌우', 'Horizontal'), profile.x ?? 0, -48, 48)}
            {@render slider('y', t('높이', 'Vertical'), profile.y ?? 0, -55, 50)}
            <label class="vn-field"
                >{t('배경 처리', 'Backdrop')}
                <select
                    value={profile.cut ?? 'inherit'}
                    onchange={(e) => update({ cut: e.currentTarget.value as Artist['cut'] })}
                >
                    <option value="inherit">{t('전체 설정 따르기', 'Inherit')}</option>
                    <option value="remove">{t('이 인물 배경 제거', 'Remove background')}</option>
                    <option value="keep">{t('배경 유지', 'Keep backdrop')}</option>
                </select>
            </label>
            {#if opt.remove}
                {@render slider('threshold', t('색 허용 범위', 'Color tolerance'), opt.threshold, 2, 130, '')}
                {@render slider('grow', t('가장자리 확장', 'Expand edge'), opt.grow, -10, 10, 'px')}
                {@render slider('trim', t('테두리 자르기', 'Trim border'), opt.trim, 0, 48, 'px')}
                {@render slider('featherMask', t('경계 부드럽게', 'Soften edges'), opt.feather, 0, 8, 'px')}
            {/if}
            {@render slider('outline', t('외곽선 두께', 'Outline width'), opt.outline, 0, 12, 'px')}
            {#if opt.outline}
                <label class="vn-field"
                    >{t('외곽선 색', 'Outline color')}<input
                        type="color"
                        value={opt.color}
                        oninput={(e) => update({ outlineColor: e.currentTarget.value })}
                    /></label
                >
            {/if}
            {#if picture && !hidden}
                <button aria-pressed={editing} onclick={() => (editing = !editing)}
                    ><ScanFaceIcon size={16} />{t('지우고 복원하기', 'Retouch cutout')}</button
                >
                {#if editing}
                    <label class="vn-field"
                        >{t('손질할 그림', 'Art to retouch')}
                        <select value={picture.key} onchange={(e) => (inspect = e.currentTarget.value)}>
                            {#each material.entries as c}<option value={c.key}>{c.name}</option>{/each}
                        </select>
                    </label>
                    {#key picture.asset}<MaskEditor {ko} {book} {opt} asset={picture.asset} name={who} />{/key}
                {/if}
            {/if}
            <button
                onclick={() => {
                    book.assign(who, null)
                    inspect = ''
                }}>{t('이 인물 설정 초기화', 'Reset profile')}</button
            >
        </section>
    {:else if tab === 1}
        <section class="vn-group">
            <h3><LayersIcon size={16} />{t('인물 배치', 'Stage positions')}</h3>
            <StageInput
                {ko}
                {config}
                {change}
                field="cast"
                label={['무대 인원', 'Cast on stage']}
                items={[
                    [1, '1명', 'One'],
                    [2, '2명', 'Two'],
                    [3, '3명', 'Three']
                ]}
            />
            {@render item('includeUser', '내 페르소나도 표시', 'Show my persona')}
            {@render item('retain', '듣는 인물 무대에 유지', 'Keep listeners on stage')}
            <StageInput
                {ko}
                {config}
                {change}
                field="align"
                label={['크기 기준', 'Match by']}
                items={[
                    ['height', '인물 키', 'Height'],
                    ['head', '머리 크기', 'Head size'],
                    ['native', '원본 비율', 'Whole frame']
                ]}
            />
            {@render item('center', '얼굴을 중심에 맞추기', 'Center on the face')}
            {#if config.align === 'head'}{@render item('headSize', '머리 크기', 'Head size', 12, 52)}{/if}
            {@render item('headTop', '머리 위 여백', 'Headroom', 0, 32)}
            {@render item('minScale', '최소 크기', 'Minimum scale', 30, 100)}
            {@render item('maxScale', '확대 한도', 'Maximum scale', 100, 350)}
            {@render item('enlarge', '말할 때 확대', 'Speaker zoom', 0, 25)}
            {@render item('inactive', '듣는 인물 밝기', 'Listener brightness', 20, 100)}
            {@render item('listenBlur', '듣는 인물 흐림', 'Listener blur', 0, 8, 'px', 0.5)}
            {@render item('depthBlur', '근접 촬영 시 흐림', 'Close-up blur', 0, 12, 'px', 0.5)}
            {@render item('fade', '그림 아래 페이드', 'Fade lower edge', 0, 50)}
        </section>
        <section class="vn-group">
            <h3>{t('미세 동작', 'Idle motion')}</h3>
            {@render item('breathing', '호흡', 'Breathing')}
            {@render item('sway', '몸 흔들림', 'Sway')}
            {@render item('tilt', '고개 기울임', 'Tilt')}
            {@render item('body', '동작 크기', 'Intensity')}
            {@render item('react', '눌렀을 때 살짝 뛰기', 'Bounce on tap')}
            {@render item('touch', '부위별 터치 반응', 'Touch reactions')}
        </section>
    {:else if tab === 2}
        <section class="vn-group">
            <h3><ScanFaceIcon size={17} />{t('인물 배경 제거', 'Portrait cutout')}</h3>
            {@render item('knockout', '단색 배경 자동 제거', 'Remove solid backgrounds')}
            <small class="st-muted"
                >{t(
                    '그림 가장자리에서 이어지는 색을 찾아 지웁니다. 복잡한 그림은 인물별 탭에서 붓으로 손질해 주세요.',
                    'Detects background colors along the edges. Refine complicated artwork with the brush on the Profiles tab.'
                )}</small
            >
            {#if config.knockout}
                {@render item('threshold', '색 허용 범위', 'Color tolerance', 2, 130, '')}
                {@render item('trim', '테두리 자르기', 'Trim border', 0, 48, 'px')}
                {@render item('grow', '가장자리 확장', 'Expand edge', -10, 10, 'px')}
                {@render item('featherMask', '경계 부드럽게', 'Soften edges', 0, 8, 'px')}
            {/if}
            {@render item('outline', '외곽선 두께', 'Outline width', 0, 12, 'px')}
            {#if config.outline}{@render item('outlineColor', '외곽선 색', 'Outline color')}{/if}
            {#if resetAll}
                <p class="st-warning">
                    {t(
                        '이 캐릭터의 모든 인물 배경 보정과 붓질이 지워져요.',
                        'Clears all individual cutout overrides and brush strokes for this character.'
                    )}
                </p>
                <div class="st-row">
                    <button onclick={() => (resetAll = false)}>{t('취소', 'Cancel')}</button><button
                        onclick={clearMasks}>{t('보정 지우기', 'Clear overrides')}</button
                    >
                </div>
            {:else}
                <button onclick={() => (resetAll = true)}
                    >{t('이 캐릭터의 모든 배경 보정 초기화', 'Reset all cutouts for this character')}</button
                >
            {/if}
        </section>
    {:else if tab === 5}
        {@render item('touch', '부위별 터치 반응', 'Touch reactions')}
        {#if config.touch}
            {@render replies()}
        {/if}
    {:else if tab === 4}
        <section class="vn-group">
            {@render item('touch', '부위별 터치 반응', 'Touch reactions')}
            {#if config.touch}
                {@render item('showContacts', '무대에서 터치 위치 표시', 'Show targets on stage')}
                <small class="st-muted"
                    >{t(
                        '그림별 위치는 기기에만 저장해요. 반응 대사는 AI 연출을 만들 때 함께 요청해요.',
                        'Locations stay on this device. AI direction can also suggest reactions.'
                    )}</small
                >
            {/if}
            {#if !hidden}
                <label class="vn-field"
                    >{t('등장인물', 'Actor')}
                    <select
                        value={who}
                        onchange={(e) => {
                            who = e.currentTarget.value
                            inspect = ''
                        }}
                    >
                        {#each names as name}<option value={name}>{name}</option>{/each}
                    </select>
                </label>
                {#if who && picture}
                    <label class="vn-field"
                        >{t('위치를 맞출 그림', 'Edit touch areas on')}
                        <select value={picture.key} onchange={(e) => (inspect = e.currentTarget.value)}>
                            {#each material.entries as c}<option value={c.key}
                                    >{c.owner ? c.owner + ' · ' : ''}{c.name}</option
                                >{/each}
                        </select>
                    </label>
                {/if}
                {#if who}
                    {#key JSON.stringify([who, picture?.asset])}
                        <ContactEditor
                            {ko}
                            name={who}
                            asset={picture?.asset ?? ''}
                            {profile}
                            {update}
                            {opt}
                            strokes={picture ? (book.data.masks?.[maskId(picture.asset)] ?? []) : []}
                        />
                    {/key}
                {/if}
            {/if}
        </section>
    {:else}
        <section class="vn-group">
            <h3><UsersIcon size={17} />{t('그림이 없는 단역', 'Extras without portraits')}</h3>
            {@render item('silhouettes', '단역 실루엣 표시', 'Show silhouettes')}
            {#if config.silhouettes}
                {@render item('extraAsset', '캐릭터에 포함된 단역 그림 우선', 'Prefer included extra portraits')}
                {@render item('neutral', '성별을 알 수 없으면 중립형', 'Use neutral silhouettes when unknown')}
                <label class="vn-field"
                    >{t('단역 설정', 'Extra profile')}
                    <select
                        value={who}
                        onchange={(e) => {
                            who = e.currentTarget.value
                            inspect = ''
                        }}
                    >
                        {#each names as name}<option value={name}>{name}</option>{/each}
                    </select>
                </label>
                {#if who && !hidden}
                    <div class="standin">
                        <div class="dummy">
                            <StandIn kind={profile.shape ?? crowd(who)} look={profile.clothes} name={who} />
                        </div>
                        <div class="st-stack">
                            <label class="vn-field"
                                >{t('형태', 'Shape')}
                                <select
                                    value={profile.shape ?? ''}
                                    onchange={(e) =>
                                        update({ shape: (e.currentTarget.value as Artist['shape']) || undefined })}
                                >
                                    <option value="">{t('자동', 'Auto')}</option><option value="neutral"
                                        >{t('중립형', 'Neutral')}</option
                                    >
                                    <option value="female">{t('여성형', 'Feminine')}</option><option value="male"
                                        >{t('남성형', 'Masculine')}</option
                                    >
                                </select>
                            </label>
                            <label class="vn-field"
                                >{t('단역 복장', 'Wardrobe')}
                                <select
                                    value={profile.clothes ?? ''}
                                    onchange={(e) =>
                                        update({ clothes: (e.currentTarget.value as Artist['clothes']) || undefined })}
                                >
                                    <option value="">{t('자동', 'Auto')} · {clothes[role][ko ? 0 : 1]}</option>
                                    {#each Object.entries(clothes) as [value, c]}<option {value}>{c[ko ? 0 : 1]}</option
                                        >{/each}
                                </select>
                            </label>
                            <small class="st-muted"
                                >{t('등록한 그림이 없을 때만 표시해요.', 'Used when no artwork is assigned.')}</small
                            >
                        </div>
                    </div>
                {/if}
                <StageInput
                    {ko}
                    {config}
                    {change}
                    field="extras"
                    label={['머무는 시간', 'Stay on stage']}
                    items={[
                        ['one', '말할 때만', 'Speaking'],
                        ['talk', '대화하는 동안', 'During dialogue'],
                        ['hold', '다음 전환까지', 'Until a cut']
                    ]}
                />
            {/if}
        </section>
    {/if}
</div>

<style>
    :global(.novel) .cast-tabs.vn-choice {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    :global(.novel) .vn-choice.cast-tabs button {
        white-space: normal;
        overflow-wrap: anywhere;
        min-width: 0;
        word-break: keep-all;
        line-height: 1.3;
        min-height: 40px;
    }
    .standin {
        display: grid;
        grid-template-columns: minmax(84px, 31%) minmax(0, 1fr);
        gap: 1rem;
        align-items: center;
    }
    .dummy {
        max-height: 224px;
        overflow: hidden;
        background: linear-gradient(148deg, #545674, #b1a1a4);
        border-radius: 9px;
    }
    .standin .vn-field {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        justify-content: normal;
        min-width: 0;
        gap: 0.27rem;
    }
    .standin .vn-field select {
        min-width: 0;
        width: 100%;
        max-width: none;
    }
</style>
