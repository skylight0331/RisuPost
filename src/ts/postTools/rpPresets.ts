import type { Access } from './assistantActions'

export type RpPresetId = 'reply-3-tones' | 'polish-ooc' | 'lore-check' | 'new-greeting'

export interface RpPreset {
    id: RpPresetId
    label: (ko: boolean) => string
    description: (ko: boolean) => string
    needsDraftInput: boolean
    recommendedAccess: Partial<Access>
    draftTemplate: (ko: boolean) => string
    buildPrompt: (ko: boolean, userDraft?: string) => string
}

export const RP_PRESETS: readonly RpPreset[] = [
    {
        id: 'reply-3-tones',
        label: (ko) => ko ? '답장 3가지 톤' : '3 Reply Tones',
        description: (ko) => ko
            ? '현재 대화 흐름에 맞춰 차분·유쾌·극적 3가지 버전의 다음 답장을 제안합니다.'
            : 'Suggest 3 next replies (calm, playful, dramatic) matching the current scene.',
        needsDraftInput: false,
        recommendedAccess: { character: true, history: true },
        draftTemplate: () => '',
        buildPrompt: (ko) => ko
            ? '현재 캐릭터 설정과 최근 대화 흐름을 바탕으로 내가 다음에 보낼 RP 답장을 3가지 톤으로 제안해 줘:\n1) 차분하고 감정선이 살아 있는 버전\n2) 유쾌하고 티키타카가 살아 있는 버전\n3) 전개에 긴장감이나 반전을 주는 극적인 버전\n각 버전은 바로 보낼 수 있는 자연스러운 문체로 작성하고, 가장 어울리는 1가지는 draft에도 넣어 줘.'
            : 'Based on the character profile and recent conversation, propose 3 ready-to-send RP replies in different tones:\n1) Calm & emotionally grounded\n2) Playful & witty banter\n3) Dramatic & plot-advancing\nWrite each naturally in-character, and put the strongest pick in draft as well.',
    },
    {
        id: 'polish-ooc',
        label: (ko) => ko ? '입력 다듬기 / OOC 변환' : 'Polish / OOC to RP',
        description: (ko) => ko
            ? '짧은 행동 메모나 OOC 지시를 현재 RP 분위기에 맞는 몰입형 문장으로 윤문합니다.'
            : 'Rewrite rough notes or OOC directions into immersive RP prose.',
        needsDraftInput: true,
        recommendedAccess: { character: true, history: true },
        draftTemplate: (ko) => ko
            ? '[여기에 다듬을 문장이나 OOC 행동 메모를 적어 주세요]\n'
            : '[Paste rough text or OOC notes to polish into RP prose]\n',
        buildPrompt: (ko, userDraft = '') => {
            const trimmed = userDraft.trim()
            if (ko) {
                return `아래 초안/OOC 메모를 현재 대화의 시점·문체·분위기에 자연스럽게 녹아드는 RP 입력문으로 다듬어 줘. 불필요한 메타 설명 없이 바로 채팅창에 넣을 수 있는 완성본을 draft에도 담아 줘.\n\n[초안]\n${trimmed}`
            }
            return `Rewrite the draft/OOC memo below into immersive RP prose that matches the current scene's POV, style, and tone. Put the ready-to-send version in draft without meta commentary.\n\n[Draft]\n${trimmed}`
        },
    },
    {
        id: 'lore-check',
        label: (ko) => ko ? '로어·설정 모순 점검' : 'Lore & Continuity Check',
        description: (ko) => ko
            ? '최근 대화에서 캐릭터 설정·로어북·기억과 충돌하는 부분이 있는지 점검합니다.'
            : 'Check recent messages for conflicts with character profile, lorebook, or memories.',
        needsDraftInput: false,
        recommendedAccess: { character: true, history: true },
        draftTemplate: () => '',
        buildPrompt: (ko) => ko
            ? '캐릭터 설정, 로어북, 채팅 노트/기억과 최근 대화를 대조해서 설정 충돌, 말투 흔들림, 잊힌 약속이나 소품·위치 모순이 있는지 점검해 줘. 문제가 있다면 해당 메시지 번호와 함께 간단한 수정 방향이나 채팅 노트에 추가할 문장을 제안해 줘.'
            : 'Cross-check recent messages against the character profile, lorebook, and chat notes/memories for continuity errors, voice drift, or forgotten promises. List any issues with message numbers and suggest concise fixes or note updates.',
    },
    {
        id: 'new-greeting',
        label: (ko) => ko ? '새 인사말 초안' : 'Draft Alternate Greeting',
        description: (ko) => ko
            ? '캐릭터의 성격과 세계관에 어울리는 새로운 시작 상황(퍼스트 메시지)을 작성합니다.'
            : 'Write a fresh alternate first message fitting the character and world.',
        needsDraftInput: false,
        recommendedAccess: { character: true, history: false },
        draftTemplate: () => '',
        buildPrompt: (ko, userDraft = '') => {
            const topic = userDraft.trim()
            if (ko) {
                return topic
                    ? `이 캐릭터의 설정·말투·세계관을 충실히 반영해서 아래 테마로 새로운 퍼스트 메시지(추가 인사말) 초안을 작성해 줘. 유저가 바로 대답하기 좋은 상황 훅을 마지막에 남겨 줘.\n\n[원하는 상황/테마]\n${topic}`
                    : '이 캐릭터의 설정·말투·세계관을 충실히 반영해서 기존 첫 메시지와 색다른 상황의 새로운 퍼스트 메시지(추가 인사말) 초안을 1편 작성해 줘. 장면 묘사와 대사를 균형 있게 섞고, 유저가 바로 대답하기 좋은 훅으로 마무리해 줘.'
            }
            return topic
                ? `Write a new alternate first message faithful to this character's profile, voice, and lore for the theme below, ending with an inviting hook for the user.\n\n[Theme]\n${topic}`
                : 'Write one fresh alternate first message faithful to this character’s voice, personality, and lore, set in a distinct new situation with a strong hook for the user to respond to.'
        },
    },
]

export function getRpPreset(id: RpPresetId): RpPreset | undefined {
    return RP_PRESETS.find(p => p.id === id)
}
