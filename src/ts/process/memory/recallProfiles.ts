import type { MemoryPreset, MemoryPresetBlock } from './memoryPresets'

export const recallModes = ['economy', 'balanced', 'deep', 'hybrid'] as const
export type RecallMode = typeof recallModes[number]
export const historyLimits = { economy: 4096, balanced: 12288, deep: 32768, hybrid: Infinity }

// Soft cap on dialogue only. Never cut the last six messages to save money.
export function recallStart(costs: number[], mode: RecallMode) {
    const max = historyLimits[mode]
    if (!Number.isFinite(max)) return 0
    let sum = 0
    for (let i = costs.length - 1; i >= 0; i--) {
        sum += costs[i]
        if (sum > max) return Math.min(i + 1, Math.max(0, costs.length - 6))
    }
    return 0
}
export const ceilings = { economy: 256, balanced: 768, deep: 1536, hybrid: 512 }

export function recallMode(preset?: MemoryPreset | null): RecallMode | undefined {
    const mode = preset?.blocks?.find(b => b?.source === 'localRecall')?.settings?.mode as RecallMode
    if (!recallModes.includes(mode) || !!preset?.canon !== (mode === 'hybrid')) return
    return mode
}

export function recallBlock(mode: RecallMode): MemoryPresetBlock {
    return { source: 'localRecall', settings: { mode }, placement: 'after', budget: ceilings[mode] }
}

// These are conservative application defaults, not model limits or benchmark results.
export function recallProfile(model: string, mode: RecallMode, context: number) {
    const id = model.toLowerCase().replace(/[^a-z0-9]/g, '')
    const family = id.includes('gemini') ? 'gemini' : id.includes('claude') ? 'claude'
        : id.includes('gpt') ? 'gpt' : 'other'
    let scale = 1
    let passages = 5
    let label: string = family
    if (family === 'gemini') {
        if (id.includes('38flash')) { label = '3.8 Flash'; scale = .625; passages = 3 }
        else if (id.includes('argon')) { label = 'Argon'; scale = .75; passages = 4 }
        else if (id.includes('carbon')) { label = 'Carbon'; passages = 6 }
        else if (id.includes('neon')) { label = 'Neon'; passages = 5 }
        else if (id.includes('flash')) { scale = .75; passages = 4 }
    } else if (family === 'gpt') {
        if (id.includes('56sol') || id.endsWith('gpt56')) { label = 'GPT 5.6 Sol'; scale = .875 }
        else if (/mini|nano/.test(id)) { scale = .75; passages = 3 }
    } else if (family === 'claude' && id.includes('opus55')) {
        label = 'Opus 5.5'
        passages = 6
    }
    const cap = Math.floor(Math.min(ceilings[mode] * scale, context * (mode === 'deep' ? .10 : .06)))
    return { label, family, cap, limit: mode === 'economy' ? 2 : mode === 'deep' ? passages + 3 : passages }
}

export function recallLabel(mode: RecallMode, ko: boolean) {
    return ko ? { economy: '원문 절약', balanced: '원문 균형', deep: '원문 심층', hybrid: 'HypaV3 + 원문' }[mode]
        : { economy: 'Local · Economy', balanced: 'Local · Balanced', deep: 'Local · Deep', hybrid: 'HypaV3 + local' }[mode]
}
