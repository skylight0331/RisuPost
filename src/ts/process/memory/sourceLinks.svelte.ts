import { untrack } from 'svelte'
import { yieldTask } from '../../gui/yieldTask'
import type { Message } from '../../storage/databaseTypes'
import { scanSources, type MemoryCard, type locateSources } from './memoryBook'

type Input = { rows: Message[], cards: Pick<MemoryCard, 'sources'>[], excluded?: string[], revision: symbol }

/** UI-only. Reuse the active message revision from autosave rather than
 * subscribing the notebook to the id and disabled flag of every turn.
 * Any edit invalidates the whole in-flight scan. Prompt construction still
 * checks the actual sources independently. */
export function sourceLinks(read: () => Input | undefined) {
    let result = $state.raw<ReturnType<typeof locateSources>>()
    $effect(() => {
        const input = read()
        if (!input) {
            result = undefined
            return
        }
        let cancelled = false
        const scan = scanSources(input.rows, input.cards, input.excluded)
        function step() {
            if (cancelled) return
            const until = performance.now() + 5
            do {
                const part = scan.next()
                if (part.done) {
                    result = part.value
                    return
                }
            } while (performance.now() < until)
            result = undefined
            void yieldTask().then(step)
        }
        untrack(step)
        return () => { cancelled = true }
    })
    return () => result
}
