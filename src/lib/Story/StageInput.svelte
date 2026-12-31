<script lang="ts">
    import type { StagePatch, StageSettings } from 'src/ts/story/stageSettings'
    let {
        ko,
        config,
        change,
        field,
        label,
        min = 0,
        max = 100,
        step = 1,
        unit = '%',
        items
    }: {
        ko: boolean
        config: StageSettings
        change: (values: StagePatch) => void
        field: keyof StageSettings
        label: [string, string]
        min?: number
        max?: number
        step?: number
        unit?: string
        items?: [string | number, string, string][]
    } = $props()
    const text = $derived(label[ko ? 0 : 1])
    const value = $derived(config[field])
    function update(v: string | number | boolean) {
        change({ [field]: typeof value === 'number' ? Number(v) : v })
    }
</script>

{#if items}
    <label class="vn-field"
        >{text}<select value={String(value)} onchange={(e) => update(e.currentTarget.value)}>
            {#each items as option}
                <option value={String(option[0])}>{option[ko ? 1 : 2]}</option>
            {/each}
        </select></label
    >
{:else if typeof value === 'boolean'}
    <label class="vn-toggle"
        ><input type="checkbox" checked={value} onchange={(e) => update(e.currentTarget.checked)} />{text}</label
    >
{:else if typeof value === 'number'}
    <label style="display:grid;grid-template-columns:minmax(0,1fr);gap:5px;width:100%">
        <span class="vn-adjust">{text} <output>{value}{unit}</output></span>
        <input
            type="range"
            aria-label={text}
            {min}
            {max}
            {step}
            {value}
            oninput={(e) => update(e.currentTarget.valueAsNumber)}
        />
    </label>
{:else if field === 'outlineColor'}
    <label class="vn-field"
        >{text}<input type="color" value={config.outlineColor} oninput={(e) => update(e.currentTarget.value)} /></label
    >
{/if}

<style>
    input[type='range'] {
        width: 100%;
        max-width: none;
        min-width: 0;
        height: 22px;
        cursor: pointer;
        margin: 0;
    }
    .vn-toggle {
        display: flex;
        align-items: center;
        gap: 9px;
        cursor: pointer;
        font-size: 14px;
    }
    select {
        min-width: 70px;
    }
</style>
