<script lang="ts">
    import { effectIds, effectLabel, type EffectField } from 'src/ts/story/stageVocabulary'
    let {
        ko,
        field,
        selected,
        pick,
        empty
    }: {
        ko: boolean
        field: EffectField
        selected?: string
        pick: (value: string | undefined) => void
        empty?: string
    } = $props()
    const titles: Record<EffectField, [string, string]> = {
        motion: ['몸짓', 'Gesture'],
        camera: ['카메라', 'Camera'],
        light: ['조명', 'Light'],
        sound: ['효과음', 'Sound'],
        transition: ['장면 전환', 'Transition'],
        accent: ['강조 효과', 'Accent'],
        foreground: ['전경', 'Particles'],
        delivery: ['글자 연출', 'Lettering']
    }
</script>

<label class="vn-field"
    >{titles[field][ko ? 0 : 1]}
    <select value={selected ?? ''} onchange={(e) => pick(e.currentTarget.value || undefined)}>
        <option value="">{empty ?? (ko ? '자동' : 'Auto')}</option>
        {#each effectIds(field) as id}<option value={id}>{effectLabel(field, id, ko)}</option>{/each}
    </select>
</label>
