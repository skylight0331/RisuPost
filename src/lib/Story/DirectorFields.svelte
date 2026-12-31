<script lang="ts">
    import EffectPicker from './EffectPicker.svelte'
    import { filmFields } from 'src/ts/story/stageVocabulary'
    import { frames, depths, type StageOverride } from 'src/ts/story/novel'
    import { schools } from 'src/ts/story/performance'
    let { ko, changes = $bindable() }: { ko: boolean; changes: StageOverride } = $props()
    const fields = ['camera', 'light', 'motion', 'sound', ...filmFields] as const
    const t = (a: string, b: string) => (ko ? a : b)
</script>

{#snippet choice(
    key: 'frame' | 'facing' | 'depth' | 'overlay' | 'mode',
    title: string,
    items: readonly string[],
    labels: string[]
)}
    <label class="vn-field"
        >{title}
        <select
            value={changes[key] ?? ''}
            onchange={(e) => Object.assign(changes, { [key]: e.currentTarget.value || undefined })}
        >
            <option value="">{t('자동', 'Auto')}</option>
            {#each items as id, i}<option value={id}>{ko ? labels[i] : id}</option>{/each}
        </select>
    </label>
{/snippet}
<details class="stage-detail">
    <summary>{t('카메라 · 몸짓 · 말풍선', 'Camera, gesture and bubble')}</summary>
    <div class="vn-group">
        {@render choice('frame', t('화면 구성', 'Framing'), frames, ['여럿', '한 사람', '두 사람', '배경만'])}
        {@render choice('depth', t('인물 거리', 'Depth'), depths, ['가까이', '중간', '멀리'])}
        {@render choice('facing', t('몸 방향', 'Facing'), ['left', 'front', 'right'], ['왼쪽', '정면', '오른쪽'])}
        {#each fields as field}
            <EffectPicker {ko} {field} selected={changes[field]} pick={(v) => Object.assign(changes, { [field]: v })} />
        {/each}
        {#if changes.motion && ['lean', 'stepIn', 'stepBack', 'tilt', 'turn', 'droop', 'comm', 'silhouette'].includes(changes.motion)}
            <small class="st-muted"
                >{t(
                    '이 자세는 같은 답변에서 유지돼요. 다음 문장에서 몸짓을 ‘없음’으로 바꾸면 풀려요.',
                    'This pose continues within the reply. Choose “none” on a later line to clear it.'
                )}</small
            >
        {/if}
        {@render choice('mode', t('어조', 'Delivery'), ['regular', 'whisper', 'shout'], ['평소', '속삭임', '외침'])}
        {@render choice('overlay', t('화면', 'Overlay'), ['normal', 'phone', 'spell'], ['평소', '문자', '스킬'])}
        {#if changes.overlay === 'spell'}
            <label class="vn-field"
                >{t('스킬 종류', 'Skill group')}
                <select bind:value={changes.spell}>
                    {#each Object.entries(schools) as [key, value]}<option value={key}>{value[ko ? 0 : 1]}</option
                        >{/each}
                </select>
            </label>
        {/if}
        <label
            >{t('반응 말풍선', 'Reaction')}<input
                value={changes.bubble ?? ''}
                maxlength="16"
                placeholder="?!　…　♪"
                oninput={(e) => (changes.bubble = e.currentTarget.value)}
            /></label
        >
        <label
            ><input type="checkbox" bind:checked={changes.cut} />{t(
                '이 지점에서 이전 인물 퇴장',
                'Clear previous cast at this point'
            )}</label
        >
    </div>
</details>

<style>
    .stage-detail summary {
        cursor: pointer;
        font-weight: 650;
        font-size: 14px;
        padding-block: 7px;
    }
    .vn-group {
        padding-block: 12px;
    }
</style>
