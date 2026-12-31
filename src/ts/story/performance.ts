import type { Beat, StageOverride } from './novel'
import type { StageSettings, SpellKind } from './stageSettings'

export const schools: Record<SpellKind, [string, string, string, RegExp]> = {
    intellect: [
        '지성',
        'Intellect',
        '#91dcff',
        /^(?:지성|지력|논리|백과사전|수사학|연기|드라마|개념화|시각적? ?분석|시각 ?계산|intellect|logic|encyclopedia|rhetoric|drama|conceptualization|visual calculus)$/i
    ],
    psyche: [
        '정신',
        'Psyche',
        '#ddb4ff',
        /^(?:정신(?:력)?|의지(?:력)?|내면 ?세계|내륙 ?제국|공감|권위|경찰 ?정신|단결심|설득|암시|psyche|volition|inland empire|empathy|authority|esprit de corps|suggestion)$/i
    ],
    physique: [
        '육체',
        'Physique',
        '#ffa8a8',
        /^(?:육체|신체|지구력|인내|고통 ?한계|물리력|근력|전기화학|소름|오한|반사신경|반감|반동|physique|endurance|pain threshold|physical instrument|electrochemistry|shivers|half light)$/i
    ],
    motorics: [
        '운동',
        'Motorics',
        '#ffe59f',
        /^(?:운동(?:신경)?|눈과 손의 협응|손과 눈의 협응|지각(?:력)?|인지|반응 ?속도|몸놀림|수완|접속|인터페이스|침착|평정(?:심)?|motorics|hand eye coordination|perception|reaction speed|savoir faire|interfacing|composure)$/i
    ],
    fire: ['불', 'Fire', '#ffb584', /^(?:불|화염|화속성|fire|flame)$/i],
    water: ['물', 'Water', '#9be5ff', /^(?:물|얼음|냉기|빙결|수속성|ice|water|frost)$/i],
    storm: ['바람과 번개', 'Storm', '#d1bcff', /^(?:바람|전기|번개|전격|폭풍|wind|thunder|storm|lightning)$/i],
    nature: ['자연', 'Nature', '#acf2b0', /^(?:풀|식물|숲|대지|자연|earth|nature|wood)$/i],
    light: ['빛', 'Light', '#ffebad', /^(?:빛|신성|회복|성속성|light|holy|healing)$/i],
    shadow: ['어둠', 'Shadow', '#d3b2ff', /^(?:어둠|암흑|저주|암속성|shadow|dark|curse)$/i],
    arcane: ['마법', 'Arcane', '#f0bdee', /^(?:스킬|마력|마법|skill|magic|arcane)$/i]
}
export function spellFor(speaker = '', category = ''): SpellKind | undefined {
    for (const raw of [category, speaker]) {
        const name = raw
            .replace(/\s*\(.*\)\s*$/, '')
            .replace(/[-_]/g, ' ')
            .trim()
        if (!name) continue
        for (const item of Object.keys(schools) as SpellKind[]) if (schools[item][3].test(name)) return item
    }
}
export function phoneLine(b: Beat, d: StageOverride) {
    return d.overlay ? d.overlay === 'phone' : b.phone
}
export function spellLine(b: Beat, d: StageOverride) {
    if (d.overlay && d.overlay !== 'spell') return
    return d.spell ?? b.spell ?? (d.overlay === 'spell' ? 'arcane' : undefined)
}
export function shout(text: string, config: StageSettings) {
    if (config.emphasis === 'off') return false
    if (/\*\*[^*]{1,160}[\!！]\*\*/.test(text)) return true
    return config.emphasis === 'auto' && /[!！][!！?？]+/.test(text)
}
export function cadence(last: string, next: string, base: number, config: StageSettings) {
    if (!config.rhythm || !config.pause) return base
    if (/[.…!?。！？]/.test(next)) return base
    if (/[.…!?。！？\n]/.test(last)) return base + config.pause
    if (/[,，、;:]/.test(last)) return base + config.pause * 0.4
    return base
}
export function moodOf(text: string) {
    if (/(?:얼굴이? 빨|볼이? 붉|부끄|수줍|blush)/i.test(text)) return 'shy'
    if (/(?:눈물|울먹|슬펐|흐느끼|흑흑|미안해|crying|sadly|wept)/i.test(text)) return 'sad'
    if (/(?:분노|화가 나|씩씩|버럭|짜증|닥쳐|으악|angry|furious|shout)/i.test(text)) return 'angry'
    if (/(?:깜짝|헉|설마|뭐라고|놀라|놀랐|[!！][?？]|[?？][!！]|startl|gasp)/i.test(text)) return 'shock'
    if (/(?:웃|하하|히히|미소|행복|기뻐|다행|좋아|반가워|smil|grin|laugh|[♪♡♥])/i.test(text)) return 'happy'
    if (/(?:어쩌|무서|두려|불안|걱정|afraid|scared)/i.test(text)) return 'afraid'
    if (/(?:졸려|피곤|하품|잠이|sleepy|yawn)/i.test(text)) return 'tired'
    return ''
}
export function bubbleFor(text: string) {
    return /[!！][?？]|[?？][!！]/.test(text)
        ? '?!'
        : /[♪♫]/.test(text)
          ? '♪'
          : /[♡♥]/.test(text)
            ? '♡'
            : /[!！]{2,}/.test(text)
              ? '!'
              : /[?？]{2,}/.test(text)
                ? '?'
                : /(?:…{2,}|\.{3,})/.test(text)
                  ? '…'
                  : ''
}
export function actionFor(text: string): StageOverride['motion'] {
    if (/(?:고개를? 끄덕|끄덕였|nods?\b|nodded)/i.test(text)) return 'nod'
    if (/(?:고개를? (?:저|흔)|도리도리|고갤 젓|shook (?:his|her|their) head)/i.test(text)) return 'shake'
    if (/(?:화들짝|움찔|[!?]{2,}|깜짝|flinch)/i.test(text)) return 'flinch'
    if (/(?:폴짝|펄쩍|뛰어올|leap|hopped)/i.test(text)) return 'jump'
    if (/(?:바짝|다가왔|몸을 기울|leaned)/i.test(text)) return 'lean'
    if (/(?:고개를? 숙|한숨|어깨를? 떨|sigh)/i.test(text)) return 'droop'
    return 'none'
}
