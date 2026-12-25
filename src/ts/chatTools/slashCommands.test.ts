import { describe, expect, it } from 'vitest'
import { filterSlashCommands, parseSlashCommand, rollDiceExpression } from './slashCommands'

describe('slashCommands', () => {
    it('parses valid slash commands with and without args', () => {
        expect(parseSlashCommand('/ooc keep it tense')).toEqual({ cmd: '/ooc', args: 'keep it tense' })
        expect(parseSlashCommand('  /BRANCH  ')).toEqual({ cmd: '/branch', args: '' })
        expect(parseSlashCommand('/roll 2d6+3')).toEqual({ cmd: '/roll', args: '2d6+3' })
        expect(parseSlashCommand('hello world')).toBeNull()
        expect(parseSlashCommand('/')).toBeNull()
    })

    it('filters autocomplete suggestions only for single-line slash prefixes', () => {
        expect(filterSlashCommands('/').length).toBeGreaterThan(4)
        expect(filterSlashCommands('/ro').map(c => c.name)).toEqual(['/roll'])
        expect(filterSlashCommands('/ooc test').map(c => c.name)).toEqual(['/ooc'])
        expect(filterSlashCommands('/ooc\nline2')).toEqual([])
        expect(filterSlashCommands('normal text')).toEqual([])
    })

    it('evaluates dice expressions deterministically with custom rng', () => {
        const res = rollDiceExpression('2d6+3', () => 0.5)
        expect(res).not.toBeNull()
        expect(res!.rolls).toEqual([4, 4])
        expect(res!.total).toBe(11)
        expect(res!.formatted).toBe('[🎲 Roll 2d6+3: (4, 4) + 3 = 11]')

        const d20 = rollDiceExpression('d20-2', () => 0)
        expect(d20!.rolls).toEqual([1])
        expect(d20!.total).toBe(-1)

        expect(rollDiceExpression('0d6')).toBeNull()
        expect(rollDiceExpression('101d6')).toBeNull()
        expect(rollDiceExpression('1d1')).toBeNull()
        expect(rollDiceExpression('not-dice')).toBeNull()
    })
})
