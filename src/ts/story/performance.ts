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
    if (last === '…') return base + config.pause * 1.15
    if (/[.!?。！？\n]/.test(last)) return base + config.pause
    if (/[,，、;:—―]/.test(last)) return base + config.pause * 0.35
    return base
}
export function isMonologue(text: string): boolean {
    const t = text.trim()
    return (
        (t.startsWith('(') && t.endsWith(')')) ||
        (t.startsWith('（') && t.endsWith('）')) ||
        (t.startsWith('‘') && t.endsWith('’'))
    )
}
export function isOnomatopoeia(text: string): boolean {
    const t = text.trim()
    return t.length >= 3 && t.startsWith('§') && t.endsWith('§')
}
export function moodOf(text: string) {
    if (/(?:얼굴이? 빨|볼이? 붉|부끄|수줍|홍조|\/\/\/|blush)/i.test(text)) return 'shy'
    if (/(?:눈물|울먹|슬펐|흐느끼|흑흑|미안해|기진맥진|crying|sadly|wept)/i.test(text)) return 'sad'
    if (/(?:분노|화가 나|씩씩|버럭|짜증|닥쳐|흥[,!]|치잇|바보!|삐졌|angry|furious|shout)/i.test(text)) return 'angry'
    if (/(?:깜짝|헉|설마|뭐라고|놀라|놀랐|큰일|[!！][?？]|[?？][!！]|startl|gasp)/i.test(text)) return 'shock'
    if (/(?:웃|하하|히히|미소|행복|기뻐|다행|좋아|반가워|만세|야호|해냈|신나|smil|grin|laugh|[♪♡♥])/i.test(text))
        return 'happy'
    if (/(?:어쩌|무서|두려|불안|걱정|허둥|afraid|scared)/i.test(text)) return 'afraid'
    if (/(?:졸려|피곤|하품|잠이|sleepy|yawn)/i.test(text)) return 'tired'
    return ''
}

export type EmoteKind =
    | 'sweat'
    | 'exclaim'
    | 'question'
    | 'anger'
    | 'heart'
    | 'music'
    | 'silence'
    | 'idea'
    | 'gloom'
    | 'sparkle'

export function emoteKindFromBubble(bubble: string | undefined): EmoteKind | undefined {
    if (!bubble) return
    const s = bubble.trim()
    if (!s) return
    if (/^[?？!！]{2,}$|^!+$/.test(s)) return 'exclaim'
    if (/^[?？]+$/.test(s)) return 'question'
    if (/[💧汗]/u.test(s)) return 'sweat'
    if (/💢/u.test(s)) return 'anger'
    if (/[♥♡💕❤]/u.test(s)) return 'heart'
    if (/[♪♫🎵]/u.test(s)) return 'music'
    if (/^[.…·]{2,}$/.test(s)) return 'silence'
    if (/💡/u.test(s)) return 'idea'
    if (/┃|💧{2}/u.test(s)) return 'gloom'
    if (/[☆✦✧✨]/u.test(s)) return 'sparkle'
    return undefined
}

export function bubbleFor(text: string): string {
    const inner = text.replace(/^[「『"“']|[」』"”']$/g, '').trim()
    if (!inner) return ''
    if (/^[.…·\s]{2,}$/.test(inner)) return '…'
    if (/(?:털썩|주저앉|힘이 풀|기진맥진)/.test(inner) && inner.length <= 52) return '┃┃'
    if (/(?:큰일(?:이야|났)|어어어|안 돼!|허둥)/.test(inner) && inner.length <= 36) return '💧'
    if (/(?:만세|야호|해냈|신나|최고야|좋았어)/.test(inner) && inner.length <= 52) return '✧'
    if (/(?:흥[,!]|치잇|몰라!|바보!|삐졌)/.test(inner) && inner.length <= 44) return '💢'
    if (/(?:\/\/\/|부끄러|수줍|어,? 어쩌지|[♡♥💕])/u.test(inner) && inner.length <= 52) return '♡'
    if (/[♪♫🎵]/u.test(inner)) return '♪'
    if (/(?:어디 있지|누구 있|두리번|아무도 없)/.test(inner) && inner.length <= 46) return '?'
    if (/[!！][?？]|[?？][!！]/.test(inner)) return '?!'
    if (/[!！]{2,}/.test(inner)) return '!'
    if (/[?？]{2,}/.test(inner) || (inner.length <= 28 && /[?？]$/.test(inner) && !/[!！]/.test(inner))) return '?'
    if (/(?:…{2,}|\.{3,})/.test(inner)) return '…'
    return ''
}

export function actionFor(text: string): StageOverride['motion'] {
    const inner = text.replace(/^[「『"“']|[」』"”']$/g, '').trim()
    if (/(?:으악|크윽|커헉|컥[!…])/.test(inner) && inner.length <= 34) return 'stagger'
    if (/(?:털썩|주저앉|힘이 풀|기진맥진)/.test(inner) && inner.length <= 52) return 'fall'
    if (/(?:큰일(?:이야|났)|어어어|안 돼!|허둥)/.test(inner) && inner.length <= 36) return 'panic'
    if (/(?:만세|야호|해냈|신나|최고야|좋았어)/.test(inner) && inner.length <= 52) return 'cheer'
    if (/(?:흥[,!]|치잇|몰라!|바보!|삐졌)/.test(inner) && inner.length <= 44) return 'huff'
    if (/(?:\/\/\/|부끄러|수줍|어,? 어쩌지)/.test(inner) && inner.length <= 48) return 'shy'
    if (/(?:어디 있지|누구 있|두리번|아무도 없)/.test(inner) && inner.length <= 46) return 'glance'
    if (/[!！]{2,}/.test(inner) && inner.length <= 26) return 'slam'
    if (/(?:고개를? 끄덕|끄덕였|nods?\b|nodded)/i.test(inner)) return 'nod'
    if (/(?:고개를? (?:저|흔)|도리도리|고갤 젓|shook (?:his|her|their) head)/i.test(inner)) return 'shake'
    if (/(?:화들짝|움찔|[!！][?？]|[?？][!！]|깜짝|flinch)/i.test(inner)) return 'flinch'
    if (/(?:폴짝|펄쩍|뛰어올|leap|hopped)/i.test(inner)) return 'jump'
    if (/(?:바짝|다가왔|몸을 기울|leaned)/i.test(inner)) return 'lean'
    if (/(?:고개를? 숙|한숨|어깨를? 떨|sigh)/i.test(inner)) return 'droop'
    return 'none'
}

/** Local narrative VFX/SFX fallback for beats without explicit AI cues. */
export function fallbackAccent(text: string, narration: boolean): Partial<StageOverride> {
    if (!text) return {}
    if (narration) {
        if (/(?:서걱|베어 냈|참격|검기|칼날이 스)/.test(text)) return { accent: 'slash', sound: 'slash' }
        if (/(?:칼[을이]? 부딪|검[을이]? 맞대|챙강|검극)/.test(text)) return { accent: 'slash', sound: 'sword' }
        if (/(?:쨍그랑|(?:유리|유리창|유리잔|창문|거울)[이가] (?:깨|산산조각))/.test(text))
            return { accent: 'shatter', sound: 'glass' }
        if (/(?:천둥|벼락|낙뢰|번개[가이]? 내리)/.test(text)) return { accent: 'flash', sound: 'thunder' }
        if (/(?:콰광|우르릉|땅이 흔들|폭발이 일어|폭발했)/.test(text)) return { accent: 'quake', sound: 'crash' }
        if (/(?:총성|총소리|발포했)/.test(text)) return { accent: 'impact', sound: 'gunshot' }
        if (/(?:경보음|사이렌|비상 경보)/.test(text)) return { light: 'danger', sound: 'shock' }
        if (/(?:심장[이가]? (?:뛰|두근|쿵쾅))/.test(text)) return { accent: 'pulse', sound: 'heartbeat' }
        if (/(?:고개를 확|순식간에 돌아)/.test(text)) return { camera: 'pan', sound: 'whoosh' }
    } else {
        const inner = text.replace(/^[「『"“']|[」』"”']$/g, '').trim()
        if (/(?:으악|크윽|커헉|컥[!…])/.test(inner) && inner.length <= 34)
            return { accent: 'damage', sound: 'punch' }
        if (/[!！][?？]|[?？][!！]/.test(inner) && inner.length <= 28) return { camera: 'punch', sound: 'shock' }
    }
    return {}
}
