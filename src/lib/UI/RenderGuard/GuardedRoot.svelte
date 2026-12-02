<script lang="ts">
    // For a component mounted on its own (mount(), a root of its own): draws
    // it inside a RenderBoundary, so a render error stays in it and does not
    // freeze the roots updated after it (renderGuard.ts).
    //   mount(GuardedRoot, { target, props: { component: X, props: {...}, where: 'x' } })
    import type { Component } from 'svelte'
    import RenderBoundary from './RenderBoundary.svelte'

    interface Props {
        component: Component<any>
        props?: Record<string, unknown>
        where: string
        onfail?: (error: unknown) => void
        ondismiss?: () => void
    }

    let { component: Inner, props = {}, where, onfail, ondismiss }: Props = $props()
</script>

<RenderBoundary {where} variant="floating" {onfail} {ondismiss}>
    <Inner {...props} />
</RenderBoundary>
