import type { ScriptMode } from 'src/ts/process/scripts'
import { registerMemoryTrimHook } from 'src/ts/memoryTrim'

export interface PromptSectionBreakdown {
    key: string
    labelKo: string
    labelEn: string
    tokens: number
    chars: number
    messageCount: number
    color: string
}

export interface LorebookTraceEntry {
    source: string
    layer: 'character' | 'chat' | 'module'
    tokens: number
    priority: number
    order: number
    pos: string
    alwaysActive: boolean
    matchedKeys: string[]
    matchedFrom: string[]
    status: 'included' | 'evicted'
    contentPreview: string
}

export interface LorebookBudgetTrace {
    used: number
    limit: number
    totalMatched: number
    includedCount: number
    evictedCount: number
}

export interface RegexTraceEntry {
    mode: ScriptMode
    comment: string
    pattern: string
    replacement: string
    chatIndex: number
    before: string
    after: string
}

export interface FormattedPromptMessageTrace {
    index: number
    role: string
    memo?: string
    name?: string
    cachePoint?: boolean
    tokens: number
    chars: number
    content: string
}

export interface PromptTrace {
    timestamp: number
    isDryRun: boolean
    chaId?: string
    chatId?: string
    charName: string
    model: string
    maxContext: number
    totalInputTokens: number
    sections: PromptSectionBreakdown[]
    lorebooks: LorebookTraceEntry[]
    lorebookBudget: LorebookBudgetTrace | null
    regexDiffs: RegexTraceEntry[]
    messages: FormattedPromptMessageTrace[]
}

const MAX_REGEX_DIFFS = 80
const MAX_SNIPPET_LEN = 800

export const promptInspectorState = $state<{
    open: boolean
    lastTrace: PromptTrace | null
    dryRunBusy: boolean
    dryRunError: string | null
}>({
    open: false,
    lastTrace: null,
    dryRunBusy: false,
    dryRunError: null,
})

registerMemoryTrimHook(() => {
    if (!promptInspectorState.open && !promptInspectorState.dryRunBusy) {
        promptInspectorState.lastTrace = null
    }
})

/** True when the user actively opened the Prompt Inspector or triggered a Dry Run. */
export function isPromptTraceDetailed(): boolean {
    return promptInspectorState.open || promptInspectorState.dryRunBusy || !!activeTrace?.isDryRun
}

interface ActiveTrace {
    startedAt: number
    isDryRun: boolean
    chaId?: string
    chatId?: string
    charName: string
    lorebooks: LorebookTraceEntry[]
    lorebookBudget: LorebookBudgetTrace | null
    regexDiffs: RegexTraceEntry[]
}

let activeTrace: ActiveTrace | null = null

export function openPromptInspector() {
    promptInspectorState.open = true
}

export function closePromptInspector() {
    promptInspectorState.open = false
}

export function beginPromptTrace(meta: {
    chaId?: string
    chatId?: string
    charName?: string
    isDryRun?: boolean
}) {
    activeTrace = {
        startedAt: Date.now(),
        isDryRun: !!meta.isDryRun,
        chaId: meta.chaId,
        chatId: meta.chatId,
        charName: meta.charName || '',
        lorebooks: [],
        lorebookBudget: null,
        regexDiffs: [],
    }
}

export function isPromptRegexTraceActive(): boolean {
    return activeTrace !== null && (promptInspectorState.open || promptInspectorState.dryRunBusy || activeTrace.isDryRun)
}

export function recordLorebookTrace(
    entries: LorebookTraceEntry[],
    budget: LorebookBudgetTrace,
) {
    if (!activeTrace) return
    activeTrace.lorebooks = entries
    activeTrace.lorebookBudget = budget
}

function clipDiff(text: string): string {
    if (text.length <= MAX_SNIPPET_LEN) return text
    return text.slice(0, MAX_SNIPPET_LEN) + `… (+${text.length - MAX_SNIPPET_LEN})`
}

export function recordRegexTrace(entry: RegexTraceEntry) {
    if (!activeTrace || activeTrace.regexDiffs.length >= MAX_REGEX_DIFFS) return
    if (entry.before === entry.after) return
    activeTrace.regexDiffs.push({
        ...entry,
        before: clipDiff(entry.before),
        after: clipDiff(entry.after),
    })
}

export function finishPromptTrace(summary: {
    model: string
    maxContext: number
    totalInputTokens: number
    sections: PromptSectionBreakdown[]
    messages: FormattedPromptMessageTrace[]
}) {
    const cur = activeTrace
    const trace: PromptTrace = {
        timestamp: Date.now(),
        isDryRun: cur?.isDryRun ?? false,
        chaId: cur?.chaId,
        chatId: cur?.chatId,
        charName: cur?.charName ?? '',
        model: summary.model,
        maxContext: summary.maxContext,
        totalInputTokens: summary.totalInputTokens,
        sections: summary.sections,
        lorebooks: cur?.lorebooks ?? [],
        lorebookBudget: cur?.lorebookBudget ?? null,
        regexDiffs: cur?.regexDiffs ?? [],
        messages: summary.messages,
    }
    activeTrace = null
    // Freeze the trace snapshot so Svelte doesn't wrap megabytes of prompt strings in deep reactive proxies.
    promptInspectorState.lastTrace = Object.freeze(trace)
}

export async function runPromptDryRun(): Promise<boolean> {
    if (promptInspectorState.dryRunBusy) return false
    promptInspectorState.dryRunBusy = true
    promptInspectorState.dryRunError = null
    try {
        const { sendChat } = await import('src/ts/process/index.svelte')
        const ok = await sendChat(-1, { preview: true, fromUser: true })
        if (!ok && !promptInspectorState.lastTrace) {
            promptInspectorState.dryRunError = '드라이런을 실행할 활성 채팅이 없거나 생성 중입니다.'
        }
        return ok
    } catch (e) {
        promptInspectorState.dryRunError = e instanceof Error ? e.message : String(e)
        return false
    } finally {
        promptInspectorState.dryRunBusy = false
        activeTrace = null
    }
}

/** Simple line-level summary of what changed between two strings for regex diff viewing. */
export function summarizeRegexChange(before: string, after: string): {
    removedLines: string[]
    addedLines: string[]
    charDelta: number
} {
    const a = before.split('\n')
    const b = after.split('\n')
    const bSet = new Set(b)
    const aSet = new Set(a)
    const removedLines = a.filter(line => !bSet.has(line)).slice(0, 8)
    const addedLines = b.filter(line => !aSet.has(line)).slice(0, 8)
    return {
        removedLines,
        addedLines,
        charDelta: after.length - before.length,
    }
}
