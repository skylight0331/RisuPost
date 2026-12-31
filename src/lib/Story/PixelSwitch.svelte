<script lang="ts">
    let {
        checked,
        label,
        name = label,
        change
    }: {
        checked: boolean
        label: string
        name?: string
        change: (enabled: boolean) => void
    } = $props()
</script>

<button
    type="button"
    class="pixel-switch"
    role="switch"
    aria-checked={checked}
    aria-label={name}
    onclick={() => change(!checked)}>{label}<i aria-hidden="true"></i></button
>

<style>
    button.pixel-switch {
        background: transparent;
        justify-content: space-between;
        text-align: start;
        padding: 5px 6px;
        white-space: normal;
        border-radius: 8px;
        min-height: 38px;
    }
    button.pixel-switch:hover {
        background: var(--st-raise);
    }
    i {
        position: relative;
        flex: none;
        width: 32px;
        height: 19px;
        border-radius: 20px;
        background: color-mix(in srgb, currentColor 28%, transparent);
        box-shadow: inset 0 0 0 1px #0002;
    }
    i::after {
        content: '';
        position: absolute;
        inset-block-start: 3px;
        inset-inline-start: 3px;
        width: 13px;
        height: 13px;
        border-radius: 50%;
        background: white;
        box-shadow: 0 1px 3px #0005;
    }
    [aria-checked='true'] i {
        background: var(--st-accent);
    }
    [aria-checked='true'] i::after {
        inset-inline-start: 16px;
    }
    @media (prefers-reduced-motion: no-preference) {
        i::after {
            transition: inset-inline-start 0.13s;
        }
    }
    @media (pointer: coarse) {
        button.pixel-switch {
            min-height: 44px;
        }
    }
</style>
