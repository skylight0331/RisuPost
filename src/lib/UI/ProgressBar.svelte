<script lang="ts" module>
    import { forageStorage } from 'src/ts/globalApi.svelte'

    export interface JobProgress {
        id: string
        kind: string
        done: number
        total: number
        percent: number | null
        phase: string
        state: 'running' | 'done' | 'error'
        error: string | null
    }

    /** A fresh id to pass as `progressId` to a server job before starting it. */
    export function newProgressId(kind: string): string {
        return `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    }

    /** One job from GET /api/progress, or null when the server does not know it (yet). */
    export async function fetchJobProgress(id: string): Promise<JobProgress | null> {
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/progress?id=' + encodeURIComponent(id), { headers: { 'risu-auth': auth } })
            if (!res.ok) return null
            return await res.json()
        } catch {
            return null
        }
    }
</script>

<script lang="ts">
    // Shared progress bar. Either pass `percent` directly, or pass `jobId` and
    // it polls GET /api/progress while mounted.
    import { onDestroy } from 'svelte'

    interface Props {
        percent?: number | null
        jobId?: string | null
        label?: string
        /** Maps a server phase name to display text. */
        phaseLabel?: (phase: string) => string
        intervalMs?: number
        onupdate?: (job: JobProgress) => void
        class?: string
    }

    let { percent = null, jobId = null, label = '', phaseLabel, intervalMs = 500, onupdate, class: className = '' }: Props = $props()

    let job = $state<JobProgress | null>(null)
    let timer: ReturnType<typeof setTimeout> | null = null
    let stopped = false

    async function poll(id: string) {
        const next = await fetchJobProgress(id)
        if (stopped || id !== jobId) return
        if (next) {
            job = next
            onupdate?.(next)
        }
        if (!next || next.state === 'running') timer = setTimeout(() => poll(id), intervalMs)
    }

    $effect(() => {
        const id = jobId
        if (timer) { clearTimeout(timer); timer = null }
        job = null
        if (id) poll(id)
    })

    onDestroy(() => {
        stopped = true
        if (timer) clearTimeout(timer)
    })

    const shown = $derived(percent ?? job?.percent ?? null)
    const clamped = $derived(shown == null ? null : Math.max(0, Math.min(100, shown)))
    const phaseText = $derived(job?.phase ? (phaseLabel ? phaseLabel(job.phase) : job.phase) : '')
</script>

<div class="w-full flex flex-col gap-1 {className}" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={clamped ?? undefined}>
    {#if label || phaseText || clamped != null}
        <div class="flex items-center justify-between gap-2 text-xs text-textcolor2">
            <span class="truncate">{label}{label && phaseText ? ' · ' : ''}{phaseText}</span>
            <span class="tabular-nums shrink-0">{clamped != null ? `${clamped.toFixed(0)}%` : ''}</span>
        </div>
    {/if}
    <div class="w-full h-2 bg-bgcolor border border-darkborderc rounded-md overflow-hidden">
        {#if clamped != null}
            <div class="h-full bg-primary transition-[width]" style:width={clamped + '%'}></div>
        {:else}
            <div class="h-full w-1/3 bg-primary/60 animate-pulse"></div>
        {/if}
    </div>
</div>
