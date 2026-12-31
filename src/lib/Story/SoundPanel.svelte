<script lang="ts">
    import { onMount, untrack } from 'svelte'
    import { Music2Icon, PlayIcon, SquareIcon, UploadIcon } from '@lucide/svelte'
    import { effectLabel, effectIds } from 'src/ts/story/stageVocabulary'
    import { StageSound, availableVoices, soundKinds, type Effect } from 'src/ts/story/stageAudio'
    import type { StagePatch, StageSettings, AudioBus, Wave } from 'src/ts/story/stageSettings'
    import type { CastBook } from 'src/ts/story/playbook.svelte'
    import type { VoiceRoute, VoiceGrant } from 'src/ts/story/voice'
    import StageInput from './StageInput.svelte'
    let {
        ko,
        config,
        change,
        book,
        names,
        initial,
        sound,
        sample,
        route,
        characterName,
        voiceGrant = $bindable(),
        voiceProblem = $bindable()
    }: {
        ko: boolean
        config: StageSettings
        change: (values: StagePatch) => void
        book: CastBook
        names: string[]
        initial: string
        sound: StageSound
        sample: string
        route?: VoiceRoute
        characterName: string
        voiceGrant?: VoiceGrant
        voiceProblem: boolean
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    let who = $state(untrack(() => initial || names[0] || ''))
    const profile = $derived(book.artist(who))
    const waves: [string, string, string][] = [
        ['sine', '맑게', 'Sine'],
        ['triangle', '부드럽게', 'Triangle'],
        ['square', '전자음', 'Square']
    ]
    let error = $state('')
    let selected = $state<AudioBus>('key')
    let effect = $state<Effect>('door')
    let targetSingle = $state(false)
    const ambience = $derived(config.ambience === 'auto' ? 'drizzle' : config.ambience)
    const slotKey = $derived(
        !targetSingle
            ? selected
            : selected === 'fx'
              ? (`fx-${effect}` as const)
              : selected === 'room'
                ? (`room-${ambience}` as const)
                : selected
    )
    let voices = $state.raw<SpeechSynthesisVoice[]>([])
    const effects = effectIds('sound').filter((id) => id !== 'none')
    const tests: Record<AudioBus, Effect> = { key: 'message', fx: 'step', room: 'water', entry: 'step', skill: 'spark' }
    let run = 0
    function failure() {
        error = t(
            '재생하지 못했어요. 기기 음성이나 파일 형식을 확인하세요.',
            'Playback failed. Check installed voices or the selected file.'
        )
    }
    function test(kind: AudioBus, actor = who) {
        sound.suspend()
        error = ''
        const key = ++run
        const play = () =>
            void sound
                .effect(
                    kind as Exclude<AudioBus, 'room'>,
                    config,
                    book.data,
                    kind === 'fx' ? effect : tests[kind],
                    actor,
                    book.artist(actor),
                    true
                )
                .catch(failure)
        if (kind === 'room')
            void sound
                .background(config, book.data, config.ambience === 'auto' ? 'drizzle' : config.ambience, true)
                .catch(failure)
        else if (kind === 'key')
            for (let n = 0; n < 6; n++)
                setTimeout(
                    () => {
                        if (key === run) play()
                    },
                    n * Math.max(25, config.gap)
                )
        else play()
    }
    function stop() {
        run++
        sound.suspend()
    }
    async function replace(e: Event) {
        const input = e.currentTarget as HTMLInputElement
        const file = input.files?.[0],
            slot = slotKey
        input.value = ''
        if (!file) return
        error = ''
        if (file.size > 4 * 1024 * 1024 || !file.type.startsWith('audio/')) {
            error = t('4MB 이하의 오디오 파일을 골라 주세요.', 'Select an audio file up to 4 MB.')
            return
        }
        const reader = new FileReader()
        reader.onload = () => {
            if (typeof reader.result === 'string')
                book.edit({ audio: { ...book.data.audio, [slot]: { name: file.name, url: reader.result } } })
        }
        reader.onerror = failure
        reader.readAsDataURL(file)
    }
    onMount(() => {
        function refresh() {
            voices = availableVoices()
        }
        refresh()
        window.speechSynthesis?.addEventListener?.('voiceschanged', refresh)
        return () => {
            window.speechSynthesis?.removeEventListener?.('voiceschanged', refresh)
            stop()
        }
    })
</script>

{#snippet volume(field: AudioBus | 'master' | 'ttsVolume', label: [string, string])}
    <StageInput {ko} {config} {change} {field} {label} />
{/snippet}
<div class="stage-panel">
    <section class="vn-group">
        <h3>
            <Music2Icon size={15} />{t('소리 크기', 'Mixer')}<button
                class="st-icon st-push"
                aria-label={t('미리 듣기 중지', 'Stop preview')}
                onclick={stop}><SquareIcon size={15} /></button
            >
        </h3>
        {#if error}<p role="alert" class="st-warning">{error}</p>{/if}
        {@render volume('master', ['전체 음량', 'Master'])}
        {#each Object.entries(soundKinds) as [id, pair]}
            {@const bus = id as AudioBus}
            <div class="mix">
                {@render volume(bus, pair as [string, string])}
                <button
                    disabled={!config.master}
                    class="st-icon"
                    aria-label={pair[ko ? 0 : 1] + t(' 미리 듣기', ' preview')}
                    onclick={() => test(bus)}><PlayIcon size={15} /></button
                >
            </div>
        {/each}
        <small class="st-muted"
            >{t(
                '미리 듣기는 각 소리가 0이어도 작게 재생합니다. 전체 음량은 그대로 적용돼요.',
                'Preview plays quiet channels softly and respects master volume.'
            )}</small
        >
        <div class="mix">
            <label class="vn-field"
                >{t('효과음 고르기', 'Preview effect')} ({effects.length})<select bind:value={effect}>
                    {#each effects as item}<option value={item}>{effectLabel('sound', item, ko)}</option>{/each}
                </select></label
            >
            <button
                disabled={!config.master}
                class="st-icon"
                aria-label={t('선택한 효과음 듣기', 'Play selected effect')}
                onclick={() => test('fx')}><PlayIcon size={15} /></button
            >
        </div>
        <StageInput
            {ko}
            {config}
            {change}
            field="ambience"
            label={['환경음', 'Ambience']}
            items={[
                ['auto', '장소와 날씨에 맞춰', 'Match scene'],
                ['drizzle', '가랑비', 'Drizzle'],
                ['downpour', '폭우', 'Heavy rain'],
                ['wind', '바람', 'Wind'],
                ['wave', '파도', 'Waves'],
                ['hush', '실내', 'Room tone']
            ]}
        />
        <details>
            <summary>{t('내 오디오로 교체', 'Replace a sound')}</summary>
            <div class="vn-group">
                <select bind:value={selected} aria-label={t('교체할 소리', 'Sound to replace')}
                    >{#each Object.entries(soundKinds) as [id, label]}<option value={id}>{label[ko ? 0 : 1]}</option
                        >{/each}</select
                >
                {#if selected === 'fx' || selected === 'room'}
                    <label
                        ><input type="checkbox" bind:checked={targetSingle} />{t(
                            '위에서 고른 소리만 교체',
                            'Override only the previewed sound'
                        )}
                        · {selected === 'fx'
                            ? effectLabel('sound', effect, ko)
                            : ko
                              ? { drizzle: '가랑비', downpour: '폭우', wind: '바람', wave: '파도', hush: '실내' }[
                                    ambience
                                ]
                              : ambience}</label
                    >
                {/if}
                <label
                    ><UploadIcon size={15} />{t('오디오 파일', 'Audio file')}<input
                        type="file"
                        accept="audio/*"
                        onchange={replace}
                    /></label
                >
                {#if book.data.audio?.[slotKey]}
                    <small>{book.data.audio[slotKey].name}</small>
                    <button onclick={() => book.edit({ audio: { ...book.data.audio, [slotKey]: undefined } })}
                        >{t('기본 소리 복원', 'Restore default sound')}</button
                    >
                {/if}
                <small class="st-muted"
                    >{t(
                        '이 캐릭터에만 저장해요. 파일당 최대 4MB예요.',
                        'Saved for this character. 4 MB per file.'
                    )}</small
                >
            </div>
        </details>
    </section>
    <section class="vn-group">
        <h3>{t('타이핑 소리', 'Typewriter')}</h3>
        <StageInput {ko} {config} {change} field="wave" label={['음색', 'Tone']} items={waves} />
        <StageInput {ko} {config} {change} field="pitch" label={['높이', 'Pitch']} min={85} max={980} unit="Hz" />
        <StageInput
            {ko}
            {config}
            {change}
            field="gap"
            label={['간격', 'Interval']}
            min={20}
            max={250}
            step={5}
            unit="ms"
        />
        <StageInput {ko} {config} {change} field="perSpeaker" label={['화자별로 음색 바꾸기', 'Vary by speaker']} />
        {#if config.perSpeaker}
            <div class="st-row">
                {#each names.slice(0, 2) as n}<button onclick={() => test('key', n)}><PlayIcon size={14} />{n}</button
                    >{/each}
            </div>
        {/if}
    </section>
    <section class="vn-group">
        <h3>{t('소리 내어 읽기', 'Read aloud')}</h3>
        <StageInput
            {ko}
            {config}
            {change}
            field="tts"
            label={['대사와 지문 읽기 · 자동 넘김과 연동', 'Read aloud and sync automatic advance']}
        />
        {#if route && config.tts}
            <div class="vn-group st-note">
                <strong>{characterName} · {route.title}</strong>
                <small
                    >{t(
                        '이번에 연 비주얼노벨에서만 캐릭터의 TTS를 연결해요. 선택한 문장을 음성 서비스와 설정된 플러그인에 보내며 요금이 발생할 수 있어요. 내 메시지는 보내지 않아요.',
                        'Use the character’s TTS for this session. The selected lines go to your configured voice service and hooks and may cost money. Your messages stay local.'
                    )}</small
                >
                {#if voiceProblem}<small class="st-warning" role="status"
                        >{t(
                            '재생이 중단되어 기기 음성으로 돌아왔어요.',
                            'Playback stopped. Switched to device voices.'
                        )}</small
                    >{/if}
                <div class="vn-choice">
                    <button
                        aria-pressed={!voiceGrant}
                        onclick={() => {
                            voiceProblem = false
                            voiceGrant = undefined
                        }}>{t('기기 음성만', 'Device only')}</button
                    >
                    <button
                        aria-pressed={voiceGrant?.mode === 'character'}
                        onclick={() => {
                            voiceProblem = false
                            voiceGrant = { key: route.key, mode: 'character' }
                        }}>{t('캐릭터 대사만', 'Character lines')}</button
                    >
                    <button
                        aria-pressed={voiceGrant?.mode === 'all'}
                        onclick={() => {
                            voiceProblem = false
                            voiceGrant = { key: route.key, mode: 'all' }
                        }}
                        >{route.dialogueOnly
                            ? t('모든 대사', 'All dialogue')
                            : t('대사와 지문', 'All story lines')}</button
                    >
                </div>
                {#if voiceGrant}<small
                        >{t(
                            '같은 문장은 이번 재생 중에만 기억하고 다시 사용해요.',
                            'Previously generated lines can be reused in this session.'
                        )}</small
                    >{/if}
            </div>
        {/if}
        {#if !voices.length}<small class="st-muted"
                >{t(
                    '이 기기에서 사용할 수 있는 로컬 음성이 없어요.',
                    'There are no installed voices on this device.'
                )}</small
            >{/if}
        <label class="vn-field"
            >{t('기기 기본 음성', 'Default device voice')}
            <select value={config.narrationVoice} onchange={(e) => change({ narrationVoice: e.currentTarget.value })}>
                <option value="">{t('언어에 따라 자동', 'Match language')}</option>
                {#each voices as voice}<option value={voice.voiceURI}>{voice.name} · {voice.lang}</option>{/each}
            </select>
        </label>
        {@render volume('ttsVolume', ['음성 크기', 'Voice volume'])}
        <StageInput
            {ko}
            {config}
            {change}
            field="ttsPace"
            label={['읽기 속도', 'Speech rate']}
            min={50}
            max={200}
            step={5}
        />
        {#if who}
            <label class="vn-field"
                >{t('등장인물', 'Speaker')}<select bind:value={who}
                    >{#each names as n}<option value={n}>{n}</option>{/each}</select
                ></label
            >
            <label class="vn-field"
                >{t('이 인물의 음성', 'Voice override')}
                <select
                    value={profile.voice ?? ''}
                    onchange={(e) => book.assign(who, { voice: e.currentTarget.value })}
                >
                    <option value="">{t('기본 음성', 'Default')}</option>
                    {#each voices as voice}<option value={voice.voiceURI}>{voice.name} · {voice.lang}</option>{/each}
                </select>
            </label>
            <label class="vn-field"
                >{t('타이핑 음색', 'Typewriter tone')}
                <select
                    value={profile.wave ?? ''}
                    onchange={(e) => book.assign(who, { wave: (e.currentTarget.value as Wave) || undefined })}
                >
                    <option value="">{t('자동', 'Auto')}</option>{#each waves as wave}<option value={wave[0]}
                            >{wave[ko ? 1 : 2]}</option
                        >{/each}
                </select>
            </label>
            <label class="vn-field"
                >{t('높이', 'Pitch')}<input
                    type="range"
                    min="85"
                    max="980"
                    value={profile.pitch ?? config.pitch}
                    oninput={(e) => book.assign(who, { pitch: e.currentTarget.valueAsNumber })}
                />{profile.pitch ?? config.pitch}Hz</label
            >
            <button onclick={() => book.assign(who, { pitch: undefined, wave: undefined, voice: undefined })}
                >{t('인물별 소리 초기화', 'Reset voice overrides')}</button
            >
        {/if}
        <button
            disabled={!voices.length || !config.master}
            onclick={() => {
                error = ''
                sound.voice(sample, config, profile.voice || config.narrationVoice, (ok) => {
                    if (!ok) failure()
                })
            }}><PlayIcon size={15} />{t('기기 음성 미리 듣기', 'Preview device voice')}</button
        >
    </section>
</div>

<style>
    .mix {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 14px;
        align-items: center;
    }
    .vn-group input {
        max-width: 100%;
    }
    summary {
        cursor: pointer;
        padding-bottom: 9px;
    }
</style>
