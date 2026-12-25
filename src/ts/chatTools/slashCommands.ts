export interface SlashCommandDef {
    name: string
    usage: string
    descKo: string
    descEn: string
}

export const SLASH_COMMANDS: SlashCommandDef[] = [
    { name: '/ooc', usage: '/ooc <지시문>', descKo: 'OOC 메타 지시문으로 감싸서 전송', descEn: 'Wrap text as [OOC: ...] and send' },
    { name: '/note', usage: '/note <내용>', descKo: '이 채팅의 작가의 노트 즉시 수정', descEn: "Update this chat's author's note" },
    { name: '/roll', usage: '/roll 2d6+3', descKo: '주사위 굴림 계산 후 입력창에 삽입', descEn: 'Roll dice (NdM±K) and insert result' },
    { name: '/persona', usage: '/persona <이름>', descKo: '이름으로 페르소나 빠른 전환', descEn: 'Quick-switch persona by name' },
    { name: '/model', usage: '/model <이름>', descKo: '모델 검색 또는 모델 설정 열기', descEn: 'Switch model or open model settings' },
    { name: '/branch', usage: '/branch', descKo: '현재 최신 턴에서 새 분기 생성', descEn: 'Branch a new chat from the latest turn' },
    { name: '/find', usage: '/find <검색어>', descKo: '채팅 내 실시간 검색 열기', descEn: 'Open in-chat live search bar' },
]

export interface ParsedSlashCommand {
    cmd: string
    args: string
}

export function parseSlashCommand(input: string): ParsedSlashCommand | null {
    const trimmed = input.trim()
    if (!trimmed.startsWith('/')) return null
    const match = trimmed.match(/^(\/[a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/)
    if (!match) return null
    return {
        cmd: match[1].toLowerCase(),
        args: (match[2] ?? '').trim(),
    }
}

export function filterSlashCommands(input: string): SlashCommandDef[] {
    if (!input.startsWith('/') || input.includes('\n')) return []
    const firstSpace = input.indexOf(' ')
    const prefix = (firstSpace === -1 ? input : input.slice(0, firstSpace)).toLowerCase()
    return SLASH_COMMANDS.filter(c => c.name.startsWith(prefix))
}

export interface DiceRollResult {
    expr: string
    count: number
    sides: number
    modifier: number
    rolls: number[]
    total: number
    formatted: string
}

export function rollDiceExpression(rawExpr: string, rng: () => number = Math.random): DiceRollResult | null {
    const cleaned = (rawExpr || '1d20').replace(/\s+/g, '').toLowerCase()
    const m = cleaned.match(/^(\d*)d(\d+)([+-]\d+)?$/)
    if (!m) return null
    const count = m[1] ? parseInt(m[1], 10) : 1
    const sides = parseInt(m[2], 10)
    const modifier = m[3] ? parseInt(m[3], 10) : 0
    if (!Number.isFinite(count) || !Number.isFinite(sides) || count < 1 || count > 100 || sides < 2 || sides > 10000) {
        return null
    }
    const rolls: number[] = []
    let sum = 0
    for (let i = 0; i < count; i++) {
        const v = Math.floor(rng() * sides) + 1
        rolls.push(v)
        sum += v
    }
    const total = sum + modifier
    const modText = modifier === 0 ? '' : modifier > 0 ? ` + ${modifier}` : ` - ${Math.abs(modifier)}`
    const rollList = rolls.length <= 12 ? rolls.join(', ') : `${rolls.slice(0, 12).join(', ')}…`
    const exprLabel = `${count}d${sides}${modifier === 0 ? '' : modifier > 0 ? `+${modifier}` : `${modifier}`}`
    const formatted = `[🎲 Roll ${exprLabel}: (${rollList})${modText} = ${total}]`
    return { expr: exprLabel, count, sides, modifier, rolls, total, formatted }
}
