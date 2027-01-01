<script lang="ts">
    import { untrack } from 'svelte'
    import { BotIcon, CheckIcon, ImageIcon, Settings2Icon, SlidersHorizontalIcon, UsersRoundIcon } from '@lucide/svelte'
    import ArtOutput from 'src/lib/PostTools/ArtOutput.svelte'
    import SettingPage from 'src/lib/UI/GUI/SettingPage.svelte'
    import ArtProvider from 'src/lib/PostTools/ArtProvider.svelte'
    import ArtModelPicker from 'src/lib/PostTools/ArtModelPicker.svelte'
    import ArtCast from 'src/lib/PostTools/ArtCast.svelte'
    import ArtDirection from 'src/lib/PostTools/ArtDirection.svelte'
    import 'src/lib/PostTools/illustration.css'
    import { DBState, OtherBotsSubmenuIndex, selectedCharID } from 'src/ts/stores.svelte'
    import { getShownChat } from 'src/ts/storage/database.svelte'
    import { trackCharacterForSave, trackChatForSave } from 'src/ts/storage/saveLoop.svelte'
    import { artSupport, gallery, normalizeLook, providers, type IllustrationLook } from 'src/ts/postTools/illustrations'
    import { panelLabel } from 'src/ts/postTools/panelOptions'
    import { supportsPortraits } from 'src/ts/postTools/artCast'
    import { artPresets, type ArtPreset } from 'src/ts/postTools/artStudio'
    import { artOptions, isAuto, sceneCountLabel, setAuto, settingLook, scopedCards, splitCards, type ScopedCard } from 'src/ts/postTools/artOptions'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { artFloating, resetArtFloatingPos, setArtChatButtonEnabled, setArtFloatingEnabled } from 'src/ts/postTools/artFloating.svelte'
    const lang = $derived(DBState.db.language)
    const ko = $derived(lang === 'ko')
    const tx = (k: string, en: string, ja: string, zh: string) =>
        lang === 'ko' ? k : lang === 'ja' ? ja : (lang === 'cn' || lang === 'zh-Hant') ? zh : en

    const t = (a: string, b: string) => ko ? a : b
    const char = $derived($selectedCharID >= 0 ? DBState.db.characters[$selectedCharID] : undefined)
    const chat = $derived(char ? getShownChat() : undefined)
    const ready = $derived(chat && !chat._placeholder)
    const provider = $derived(DBState.db.sdProvider || '')
    const name = $derived(Object.hasOwn(providers, provider) ? providers[provider] : tx('미설정','Not configured','未設定','未配置'))
    const support = $derived(artSupport(provider))
    const separate = $derived(supportsPortraits(provider,DBState.db.NAIImgModel))
    const configured = $derived(Object.hasOwn(providers,provider))
    const tabs = $derived([
        { title:tx('기본 설정','General','基本設定','基本设置'), icon:SlidersHorizontalIcon },
        { title:tx('등장인물','Cast','登場人物','人物'), icon:UsersRoundIcon },
        { title:tx('이미지 제공자','Provider','画像サービス','图像提供商'), icon:Settings2Icon },
    ])
    let tab = $state(0)
    let look = $state<IllustrationLook>(normalizeLook())
    let options = $state(artOptions())
    let presets = $state<ArtPreset[]>([])
    let owner = $state.raw<Chat>()
    const auto = $derived(ready && isAuto(DBState.db,char,chat))
    const count = $derived(options.output === 'comic' ? panelLabel(options.panels) : sceneCountLabel(options.sceneCount))
    const review=$derived(options.output!=='comic'&&(options.creation==='review'||options.creation==='series'))
    const planned=$derived(options.creation==='series'?sceneCountLabel(options.sceneCount):'1')
    const usingModel = $derived(review||options.assist || auto)

    // Only update the scopes actually edited. Browsing this page must not
    // write default settings or copy shared cast into a chat or its export.
    function snapshot() {
        const cards = splitCards(look.characters as ScopedCard[])
        return {
            chat: { look:normalizeLook({ ...look,characters:cards.chat }), options:artOptions(options), presets:artPresets(presets) },
            character: cards.character,
            global: cards.global,
        }
    }
    let previous: ReturnType<typeof snapshot>
    $effect(() => {
        const shown = ready ? chat : undefined
        const active = char
        untrack(() => {
            owner = shown
            if (!shown) return
            look = settingLook(shown.postArt?.look)
            look.characters = scopedCards(DBState.db,active,shown,true)
            presets = artPresets(shown.postArt?.presets)
            options = artOptions(shown.postArt?.options)
            previous = snapshot()
        })
    })
    $effect(() => {
        if (!owner || owner !== chat || !ready) return
        const next = snapshot()
        untrack(() => {
            if (JSON.stringify(previous.chat) !== JSON.stringify(next.chat)) {
                chat.postArt = { ...chat.postArt,items:gallery(chat), ...next.chat }
                trackChatForSave(char.chaId,chat.id)
            }
            if (JSON.stringify(previous.character) !== JSON.stringify(next.character)) {
                char.illustrationCast = next.character
                trackCharacterForSave(char.chaId)
            }
            if (JSON.stringify(previous.global) !== JSON.stringify(next.global)) DBState.db.illustrationCast = next.global
            previous = next
        })
    })
    function openProviderDetails() {
        OtherBotsSubmenuIndex.set(3)
        openSettings(SettingsRoute.OtherBots)
    }
</script>

<SettingPage title={tx('삽화','Illustration','挿絵','插画')}>
    <section class="art-settings art-ui" data-theme={DBState.db.colorScheme?.type}>
        {#if ready}
            <div class="context line spread">
                <span class="line"><ImageIcon size={16}/>{[char.name,chat.name].filter(Boolean).join(' · ')}</span>
                <span class="sub line"><CheckIcon size={14}/>{t('변경 시 자동 저장','Changes save automatically')}</span>
            </div>
            <div class="auto line" class:enabled={auto}>
                <span class="mark"><BotIcon size={22}/></span>
                <div class="flexible">
                    <h3>{tx('답변 후 자동 삽화','Illustrate new replies','返信後に自動生成','回复后自动绘图')}</h3>
                    {#if review}
                        <p class="sub">{ko?'새 답변마다 분석 모델을 한 번 호출해 '+planned+'장 분량의 연출을 준비합니다. 인물 목록은 보내지 않습니다. 그림은 채팅에서 확인하고 한 장씩 생성합니다. 분석 비용이 발생할 수 있습니다.':
                            'One planning request prepares '+planned+' scene(s) per new reply without sending your cast list. Review and draw one at a time. Planning charges may apply.'}</p>
                    {:else if provider === 'novelai'}
                        <p class="sub">{ko ? '새 답변마다 분석 모델을 1회 호출해 ' + count + '장 분량의 위치·구도·인물을 준비합니다. 채팅에서 버튼을 한 번 누르면 준비된 삽화를 모두 생성합니다. 비용이 발생할 수 있습니다.' :
                            'One auxiliary request plans ' + count + ' illustration(s) with positions, framing, and cast. Click once in chat to generate all planned NovelAI images. Charges may apply.'}</p>
                    {:else}
                        <p class="sub">{ko ? '새 답변마다 분석 모델을 1회 호출해 ' + count + '장 분량의 위치·구도·인물을 정하고 삽화를 자동 생성합니다. 비용이 발생할 수 있습니다.' :
                            'Each new reply uses one planning call and automatically generates ' + count + ' illustration(s). Charges may apply.'}</p>
                    {/if}
                </div>
                <button type="button" class="switch" role="switch" aria-label={t('답변 후 자동 삽화','Illustrate new replies')} aria-checked={!!auto}
                    disabled={!auto && (!configured || !char.chaId || !chat.id || DBState.db.hideAllImages)}
                    onclick={() => setAuto(DBState.db,char,chat,!auto)}><span></span></button>
            </div>
            {#if !configured || DBState.db.hideAllImages}
                <div class="hint line spread">
                    <span class="sub">{DBState.db.hideAllImages ? t('이미지 숨기기가 켜져 있습니다.','Images are hidden.') :
                        t('그림을 만들려면 이미지 제공자를 먼저 설정하세요.', 'Choose an image provider to start drawing.')}</span>
                    {#if !configured}<button class="link" onclick={() => tab = 2}>{t('제공자 설정','Set up provider')}</button>{/if}
                </div>
            {/if}
            <div class="switcher choice">
                {#each tabs as item,i}
                    <button aria-pressed={tab === i} onclick={() => tab = i}><item.icon size={15}/>{item.title}</button>
                {/each}
            </div>
        {:else}
            <p class="sub no-chat">{t('채팅을 열면 해당 대화의 삽화와 인물 설정을 변경할 수 있습니다.', 'Open a chat to configure its illustration and cast settings.')}</p>
            <div class="device-buttons compact-flow">
                <div class="line spread">
                    <label class="toggle"><input type="checkbox" checked={artFloating.enabled} onchange={e => setArtFloatingEnabled(e.currentTarget.checked)}/>{t('채팅 화면에 삽화 플로팅 버튼 표시','Show floating illustration button in chat')}</label>
                    {#if artFloating.enabled}
                        <button type="button" class="ghost" onclick={resetArtFloatingPos}>{t('위치 초기화','Reset position')}</button>
                    {/if}
                </div>
                <label class="toggle"><input type="checkbox" checked={artFloating.chatButton} onchange={e => setArtChatButtonEnabled(e.currentTarget.checked)}/>{t('채팅 답변에 삽화 버튼 표시','Show illustration button on chat replies')}</label>
            </div>
        {/if}
        <div class="body">
            {#if !ready || tab === 2}
                <ArtProvider {openProviderDetails}/>
            {:else if tab === 1}
                <div class="vflow">
                    <label class="toggle"><input type="checkbox" bind:checked={options.match}/>{t('장면에서 이름과 별칭을 찾아 등장인물 자동 선택','Select cast by names and aliases in the scene')}</label>
                    <ArtCast {ko} {char} {chat} {separate} bind:look/>
                </div>
            {:else}
                <div class="general">
                    <div class="vflow">
                        <ArtOutput {ko} bind:options bind:look shape={support.shape}/>
                        <div class="model compact-flow">
                            <ArtModelPicker {char} {chat} {ko}/>
                            <div class="line spread">
                                <label class="toggle"><input type="checkbox" checked={artFloating.enabled} onchange={e => setArtFloatingEnabled(e.currentTarget.checked)}/>{t('채팅 화면에 삽화 플로팅 버튼 표시','Show floating illustration button in chat')}</label>
                                {#if artFloating.enabled}
                                    <button type="button" class="ghost" onclick={resetArtFloatingPos}>{t('위치 초기화','Reset position')}</button>
                                {/if}
                            </div>
                            <label class="toggle"><input type="checkbox" checked={artFloating.chatButton} onchange={e => setArtChatButtonEnabled(e.currentTarget.checked)}/>{t('채팅 답변에 삽화 버튼 표시','Show illustration button on chat replies')}</label>
                            {#if !review}<label class="toggle"><input type="checkbox" bind:checked={options.assist}/>{t('수동 생성에도 분석 모델 사용','Use the auxiliary model for manual requests')}</label>{/if}
                            {#if usingModel}
                                <label>{t('분석 모델에 보낼 메시지','Message context')}
                                    <select bind:value={options.context}>
                                        {#each [1,2,3,4] as n}
                                            <option value={n}>{n === 1 ? t('선택한 메시지만','Selected message only') : t('선택한 메시지까지 최근 ','Last ') + n + t('개',' messages through selection')}</option>
                                        {/each}
                                    </select>
                                </label>
                            {/if}
                            <p class="sub">{review?
                                t('메시지 아래 그림 아이콘으로 연출을 엽니다. 원하는 문단을 우클릭하거나 휴대폰에서 눌러 그 문단만 그릴 수도 있어요.', 'Open the planner from the image button. Right-click or tap a paragraph to illustrate just that moment.'):options.assist ?
                                t('메시지 아래 그림 아이콘을 한 번 누르면 분석 모델이 1회 호출로 삽입 문단·구도·등장인물을 정하고 설정한 장수 범위대로 바로 그립니다.', 'Press the picture icon once to plan insertion paragraphs, framing, and cast in one call and generate all illustrations automatically.') :
                                t('직접 누르면 메시지의 삽화 태그 또는 원문 문단을 사용해 바로 그립니다. 자동 삽화에는 분석 모델을 사용합니다.', 'Manual requests use embedded image tags or paragraphs directly. Automatic requests still use the auxiliary model.')}</p>
                        </div>
                        <button class="provider-link" onclick={() => tab = 2}><Settings2Icon size={15}/>{name}</button>
                    </div>
                    <ArtDirection {ko} {char} {chat} {support} bind:look bind:options bind:presets/>
                </div>
            {/if}
        </div>
    </section>
</SettingPage>

<style>
    .art-settings { container-type:inline-size; margin-bottom:16px }
    .line.context { padding:0 1px 15px; color:var(--soft); gap:6px; font-size:13px }
    .context > span:first-child { font-weight:550; color:var(--ink); min-width:0; flex:1 1 auto }
    .context :global(svg) { color:var(--accent-ink) }
    .auto { background:color-mix(in srgb,var(--accent) 7%,var(--surface)); border:1px solid color-mix(in srgb,var(--accent) 26%,var(--edge)); padding:17px 19px; border-radius:15px; gap:14px }
    .auto.enabled { background:var(--tint); border-color:color-mix(in srgb,var(--accent) 65%, transparent) }
    .mark { color:var(--accent-ink); background:var(--tint); width:42px; height:42px; border-radius:13px; display:grid; place-items:center }
    .auto .sub { margin-top:3px }
    .switch { display:block; flex:none; width:44px; height:26px; min-height:26px; padding:3px; border-radius:16px; background:color-mix(in srgb,var(--soft) 55%,var(--surface)); border:0 }
    .switch span { display:block; border-radius:50%; background:#fff; width:20px; height:20px; box-shadow:0 1px 4px var(--art-shadow); transition:transform .16s }
    .switch[aria-checked=true], .switch[aria-checked=true]:enabled:hover { background:var(--accent) }
    .switch[aria-checked=true] span { transform:translateX(18px) }
    .switch[aria-checked=false]:enabled:hover { background:var(--soft) }
    .hint { margin-top:9px }
    .switcher { margin:20px 0 }
    .switcher.choice button { font-size:13px; padding:9px }
    .body { padding:2px 1px 20px }
    .general { display:grid; grid-template-columns:minmax(230px, .82fr) minmax(0,1.18fr); gap:24px }
    .general > .vflow { border-right:1px solid var(--edge); padding-right:24px; align-self:start }
    .model { border-top:1px solid var(--edge); padding-top:15px }
    .provider-link { color:var(--accent-ink) }
    .art-settings .no-chat { margin:0 0 12px }
    .art-settings .device-buttons { margin:0 0 18px; padding:12px 14px; border:1px solid var(--edge); border-radius:12px; background:var(--surface) }
    @container(max-width:548px) {
        .general { grid-template-columns:minmax(0,1fr); gap:16px }
        .general > .vflow { border:none; padding:0 0 16px; border-bottom:1px solid var(--edge) }
        .switcher { margin:16px 0 }
        .switcher.choice button { padding:8px 3px; font-size:12px }
        .switcher button :global(svg) { display:none }
    }
    @container(max-width:440px) {
        .auto { padding:14px; gap:10px }
        .auto .mark { display:none }
        .auto h3 { font-size:15px }
    }
</style>
