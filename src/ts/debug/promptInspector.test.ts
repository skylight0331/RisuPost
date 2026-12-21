import { describe, expect, it } from 'vitest'
import {
    beginPromptTrace,
    finishPromptTrace,
    isPromptRegexTraceActive,
    promptInspectorState,
    recordLorebookTrace,
    recordRegexTrace,
    summarizeRegexChange,
} from './promptInspector.svelte'

describe('promptInspector', () => {
    it('captures lorebooks, regex diffs (when active), and final prompt sections into lastTrace', () => {
        beginPromptTrace({ chaId: 'c1', chatId: 'r1', charName: 'Alice', isDryRun: true })
        expect(isPromptRegexTraceActive()).toBe(true)

        recordLorebookTrace(
            [
                {
                    source: 'Kingdom Lore',
                    layer: 'character',
                    tokens: 120,
                    priority: 100,
                    order: 100,
                    pos: '',
                    alwaysActive: false,
                    matchedKeys: ['kingdom'],
                    matchedFrom: ['message 0 by user'],
                    status: 'included',
                    contentPreview: 'The kingdom is ancient.',
                },
                {
                    source: 'Overflow Entry',
                    layer: 'module',
                    tokens: 500,
                    priority: 10,
                    order: 10,
                    pos: '',
                    alwaysActive: false,
                    matchedKeys: ['dragon'],
                    matchedFrom: ['message 0 by user'],
                    status: 'evicted',
                    contentPreview: 'Evicted due to budget.',
                },
            ],
            { used: 120, limit: 300, totalMatched: 2, includedCount: 1, evictedCount: 1 },
        )

        recordRegexTrace({
            mode: 'editprocess',
            comment: 'Strip OOC',
            pattern: '\\(OOC:.*?\\)',
            replacement: '',
            chatIndex: 0,
            before: 'Hello (OOC: test)',
            after: 'Hello ',
        })
        // Unchanged diffs are ignored
        recordRegexTrace({
            mode: 'editprocess',
            comment: 'Noop',
            pattern: 'xyz',
            replacement: 'abc',
            chatIndex: 0,
            before: 'same',
            after: 'same',
        })

        finishPromptTrace({
            model: 'claude-sonnet-4-5',
            maxContext: 32000,
            totalInputTokens: 450,
            sections: [
                { key: 'lorebook', labelKo: '로어북', labelEn: 'Lorebook', tokens: 120, chars: 400, messageCount: 1, color: '#8b5cf6' },
            ],
            messages: [
                { index: 0, role: 'system', tokens: 120, chars: 400, content: 'The kingdom is ancient.' },
            ],
        })

        expect(promptInspectorState.lastTrace).not.toBeNull()
        expect(promptInspectorState.lastTrace?.lorebookBudget?.evictedCount).toBe(1)
        expect(promptInspectorState.lastTrace?.regexDiffs).toHaveLength(1)
        expect(promptInspectorState.lastTrace?.totalInputTokens).toBe(450)
        expect(isPromptRegexTraceActive()).toBe(false)
    })

    it('summarizes line-level regex changes cleanly', () => {
        const diff = summarizeRegexChange('line1\nold line\nline3', 'line1\nnew line\nline3')
        expect(diff.removedLines).toEqual(['old line'])
        expect(diff.addedLines).toEqual(['new line'])
        expect(diff.charDelta).toBe(0)
    })
})
