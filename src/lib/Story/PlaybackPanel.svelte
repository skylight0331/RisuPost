<script lang="ts">
    import { ClapperboardIcon, EyeOffIcon, LayoutGridIcon, MountainIcon, ScanFaceIcon, UsersIcon, Volume2Icon } from '@lucide/svelte'
    import { prefs, preferences } from 'src/ts/story/preferences'
    import type { StageSettings, StagePatch, SpellLook } from 'src/ts/story/stageSettings'
    import { schools } from 'src/ts/story/performance'
    import StageInput from './StageInput.svelte'
    let {
        ko,
        config,
        change,
        open,
        openCutout,
        hide,
        preview,
        tab = $bindable(0)
    }: {
        ko: boolean
        config: StageSettings
        change: (patch: StagePatch) => void
        open: (name: 'backdrop' | 'cast' | 'design' | 'model' | 'sound') => void
        openCutout?: () => void
        hide: () => void
        preview: () => void
        tab: number
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const titles: [string, string, string][] = [
        ['off', '바로 읽기', 'Off'],
        ['cover', '작품 표지', 'Cover'],
        ['lineup', '출연진', 'Cast'],
        ['book', '양장본', 'Book'],
        ['archive', '기록실', 'Credits'],
        ['minimal', '간결하게', 'Simple']
    ]
    const effects = [
        ['off', '끔', 'Off'],
        ['burst', '섬광선', 'Burst'],
        ['rain', '빗줄기', 'Rain'],
        ['halo', '빛고리', 'Halo'],
        ['stars', '별빛', 'Stars'],
        ['mist', '안개', 'Mist']
    ]
</script>

{#snippet stageField(key: keyof StageSettings, a: string, b: string, min = 0, max = 100, unit = '%', step = 1)}
    <StageInput {ko} {config} {change} field={key} label={[a, b]} {min} {max} {unit} {step} />
{/snippet}
{#snippet select(key: keyof StageSettings, a: string, b: string, items: [string, string, string][])}
    <StageInput {ko} {config} {change} field={key} label={[a, b]} {items} />
{/snippet}
<div class="stage-panel">
    <div class="vn-links">
        <button onclick={() => open('model')}><ClapperboardIcon size={16} />{t('AI 연출', 'AI direction')}</button>
        <button onclick={() => open('cast')}><UsersIcon size={16} />{t('등장인물', 'Cast')}</button>
        {#if openCutout}
            <button onclick={openCutout}><ScanFaceIcon size={16} />{t('누끼 조정', 'Cutout')}</button>
        {/if}
        <button onclick={() => open('backdrop')}><MountainIcon size={16} />{t('배경 설정', 'Backdrop settings')}</button
        >
        <button onclick={() => open('sound')}><Volume2Icon size={16} />{t('소리와 음성', 'Audio & voice')}</button>
        <button onclick={() => open('design')}><LayoutGridIcon size={16} />{t('화면 모양', 'Stage designs')}</button>
    </div>
    <div class="vn-choice">
        {#each [['대사', 'Text'], ['화면', 'Stage'], ['효과', 'Effects'], ['조작', 'Input'], ['채팅', 'Chat']] as item, i}
            <button aria-pressed={tab === i} onclick={() => (tab = i)}>{item[ko ? 0 : 1]}</button>
        {/each}
    </div>
    {#if tab === 0}
        <section class="vn-group">
            {@render stageField('textSize', '글자 크기', 'Text size', 14, 36, 'px')}
            {@render stageField('lineHeight', '줄 간격', 'Line height', 110, 240, '%', 2)}
            {@render select('bodyFont', '본문 글꼴', 'Text font', [
                ['stage', '무대 기본', 'Stage'],
                ['serif', '명조', 'Serif'],
                ['sans', '고딕', 'Sans'],
                ['system', '기기 글꼴', 'System']
            ])}
            {@render select('caption', '정렬', 'Alignment', [
                ['auto', '자동', 'Auto'],
                ['left', '왼쪽', 'Left'],
                ['center', '가운데', 'Center']
            ])}
            {@render stageField('textOpacity', '대사창 농도', 'Panel opacity', 20, 100)}
            {@render stageField('textWait', '자동 넘김 전 대기', 'Auto delay', 0, 12, 's', 0.5)}
        </section>
        <section class="vn-group">
            <h3>{t('한 글자씩 보여 주기', 'Typewriter')}</h3>
            <label
                ><input
                    type="checkbox"
                    checked={!!config.textDelay}
                    onchange={(e) => change({ textDelay: e.currentTarget.checked ? 18 : 0 })}
                />{t('타이핑 효과 (차례대로 출력)', 'Typewriter effect')}</label
            >
            {#if config.textDelay}
                {@render stageField('textDelay', '한 글자당 시간', 'Delay per glyph', 5, 105, 'ms', 5)}
                {@render select('reveal', '등장 방식', 'Reveal', [
                    ['type', '타자기', 'Type'],
                    ['lift', '아래서 위로', 'Lift'],
                    ['fade', '서서히', 'Fade'],
                    ['bounce', '통통', 'Bounce'],
                    ['focus', '초점', 'Focus'],
                    ['glitch', '글리치', 'Glitch']
                ])}
                {@render stageField('rhythm', '문장부호에 맞춰 쉬기', 'Pause at punctuation')}
                {#if config.rhythm}{@render stageField('pause', '문장 끝 쉼', 'End pause', 0, 800, 'ms', 25)}{/if}
            {/if}
            {@render select('emphasis', '외침 감지', 'Emphasis', [
                ['auto', '자동', 'Auto'],
                ['marked', '강조 표시만', 'Marked'],
                ['off', '끔', 'Off']
            ])}
            {#if config.emphasis !== 'off'}{@render stageField('shake', '떨림 크기', 'Shake intensity')}{/if}
            <button onclick={hide}
                ><EyeOffIcon size={16} />{t('그림만 보기 · 눌러서 복귀', 'Hide text · tap to return')}</button
            >
        </section>
    {:else if tab === 1}
        <section class="vn-group">
            {@render select('palette', '색상', 'Palette', [
                ['original', '무대 기본', 'Stage original'],
                ['ink', '먹과 종이', 'India ink'],
                ['rose', '산딸기', 'Raspberry'],
                ['lagoon', '깊은 바다', 'Lagoon'],
                ['dawn', '살구빛', 'Apricot'],
                ['lilac', '라일락', 'Lilac'],
                ['amber', '금빛 극장', 'Amber']
            ])}
            {@render select('intro', '첫 화면', 'Opening', titles)}
            {#if config.intro !== 'off'}<button onclick={preview}>{t('첫 화면 미리 보기', 'Preview opening')}</button
                >{/if}
            {@render select('waiting', '답변 대기 화면', 'Reply screen', [
                ['same', '첫 화면과 같게', 'Match opening'],
                ...titles
            ])}
            {@render stageField('memory', '대기 중 방금 장면 표시', 'Recall the last line while waiting')}
            {@render stageField('introArt', '첫 화면에 캐릭터 배경 표시', 'Use character backdrop on cover')}
        </section>
        <section class="vn-group">
            {@render stageField('placeCard', '장소 전환에 이름 띄우기', 'Location cards')}
            {@render stageField('nameCard', '인물 첫 등장에 이름 띄우기', 'Debut cards')}
            {@render stageField('phone', '문자와 톡을 폰 화면으로', 'Messenger scenes')}
            {@render stageField('fullCG', '삽화를 화면 가득', 'Fill the screen with illustrations')}
            {@render stageField('drift', '삽화 천천히 확대', 'Slow zoom on illustrations')}
            {@render stageField('hold', '다음 표정까지 삽화 유지', 'Hold art until next expression')}
            {@render stageField('waitIllustration', '그리는 중인 삽화 기다리기', 'Wait for pending artwork')}
            {#if config.waitIllustration}<small class="st-muted"
                    >{t(
                        '이미 시작한 삽화를 1분까지 기다려요. 추가 생성은 하지 않아요.',
                        'Wait up to a minute for existing jobs. No new images are requested.'
                    )}</small
                >{/if}
        </section>
    {:else if tab === 2}
        <section class="vn-group">
            {@render select('calm', '움직임 줄이기', 'Reduce motion', [
                ['system', '기기 설정 따르기', 'Use system'],
                ['always', '항상', 'Always'],
                ['never', '끄기', 'Off']
            ])}
            {@render stageField('camera', '카메라와 조명', 'Camera and lighting')}
            {@render stageField('gestures', '인물 몸짓', 'Gestures')}
            {@render stageField('effects', '연출 강도', 'Effect strength')}
            {#if !config.textDelay}
                {@render stageField('sequence', '대사를 한 번에 보여도 동작은 순서대로', 'Sequence cues with instant text')}
            {/if}
            {@render stageField('reactions', '듣는 인물의 반응', 'Listener reactions')}
            {@render stageField('bubbles', '기호 말풍선', 'Emote bubbles')}
        </section>
        <section class="vn-group">
            {@render stageField('spells', '스킬 대사 꾸미기', 'Style skill lines')}
            {#if config.spells}
                {@render select('spellFont', '스킬 글꼴', 'Skill font', [
                    ['serif', '명조', 'Serif'],
                    ['brush', '붓글씨', 'Brush'],
                    ['sans', '고딕', 'Sans'],
                    ['book', '기울임', 'Italic']
                ])}
                {@render select('spellColor', '스킬 색', 'Color', [
                    ['category', '분류별', 'By category'],
                    ['gold', '금빛', 'Gold']
                ])}
                {@render stageField('spellFx', '스킬 화면 효과', 'Skill effects')}
                {#if config.spellFx}
                    {@render stageField('spellStrength', '효과 농도', 'Intensity')}
                    {@render stageField('spellSpeed', '효과 속도', 'Speed', 25, 200, '%', 5)}
                    {#each Object.entries(schools) as [key, group]}
                        <label class="vn-field"
                            ><span style:color={group[2]}>◆</span>{group[ko ? 0 : 1]}
                            <select
                                value={config.spellLooks[key]}
                                onchange={(e) =>
                                    change({
                                        spellLooks: { ...config.spellLooks, [key]: e.currentTarget.value as SpellLook }
                                    })}
                            >
                                {#each effects as opt}<option value={opt[0]}>{opt[ko ? 1 : 2]}</option>{/each}
                            </select>
                        </label>
                    {/each}
                {/if}
            {/if}
        </section>
    {:else if tab === 3}
        <section class="vn-group">
            {@render stageField('swipe', '밀어서 넘기기', 'Swipe to navigate')}
            {@render stageField('rightClick', '배경 우클릭으로 이전 문장', 'Right click the scene to go back')}
            {@render stageField('wheel', '마우스 휠로 넘기기', 'Mouse wheel navigation')}
            {@render stageField('readOnlySkip', '읽은 곳까지만 빨리감기', 'Skip read lines only')}
            {@render stageField('replyAtEnd', '자동 재생이 끝나면 답장 열기', 'Open replies after autoplay')}
            {@render select('ripple', '클릭 효과', 'Tap effect', [
                ['spark', '불티', 'Spark'],
                ['bang', '불티와 느낌표', 'Spark and !'],
                ['off', '끔', 'Off']
            ])}
            {@render stageField('gamepad', '게임패드', 'Gamepad')}
            {#if config.gamepad}<small
                    >{t('A 다음 · B 이전 · X 자동 재생 · Y 기록', 'A next · B back · X auto · Y log')}</small
                >{/if}
        </section>
        <section class="vn-group">
            <h3>{t('단축키', 'Shortcuts')}</h3>
            <p class="st-muted">
                {t('Space · Enter · → 다음　← 이전', 'Space · Enter · → Next　← Back')}<br />
                {t(
                    'A 자동 재생　S 빨리감기　L 기록　H 숨김　G 장면 앨범　I 상태창',
                    'A auto　S skip　L history　H hide　G album　I status'
                )}
            </p>
        </section>
    {:else}
        <section class="vn-group">
            <small class="st-muted"
                >{t(
                    '채팅 연결 설정은 이 기기의 모든 채팅에 적용해요.',
                    'Chat integration applies across this device.'
                )}</small
            >
            {#each [['vnChatButton', '채팅 답변에 VN 버튼 표시', 'Show VN button on chat replies'], ['vnTop', '답변 위에도 VN 버튼', 'Add VN above replies'], ['vnResume', '보던 곳부터 버튼', 'Show resume button'], ['vnAutoplay', '답변이 오면 비주얼노벨 열기', 'Open VN on new replies'], ['vnShowAssets', '채팅에 연출 그림 표시', 'Show stage art in chat'], ['vnStripTags', '지난 답변의 연출 태그 빼고 보내기', 'Strip stage tags from earlier replies']] as item}
                {@const key = item[0] as 'vnChatButton' | 'vnTop' | 'vnResume' | 'vnAutoplay' | 'vnShowAssets' | 'vnStripTags'}
                <label
                    ><input
                        type="checkbox"
                        checked={$prefs[key]}
                        onchange={(e) => preferences({ [key]: e.currentTarget.checked })}
                    />{item[ko ? 1 : 2]}</label
                >
            {/each}
            <small class="st-muted"
                >{t(
                    '태그 생략은 모델에 보내는 이전 답변에만 적용돼요. 원문은 유지됩니다.',
                    'Tag removal affects the history sent to the model. The original chat is preserved.'
                )}</small
            >
        </section>
    {/if}
</div>

<style>
    .vn-links {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
    }
    .vn-links button {
        justify-content: flex-start;
        min-height: 42px;
    }
</style>
