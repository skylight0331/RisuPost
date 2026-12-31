// The cast, the local cue reader, the director schema and the editor must
// share a vocabulary. These are data, never arbitrary CSS or asset URLs.
export const stageNames = {
    motion: {
        nod: '끄덕임',
        flinch: '움츠림',
        lean: '몸 기울이기',
        jump: '가볍게 뛰기',
        shake: '고개 젓기',
        droop: '어깨 떨구기',
        enter: '등장',
        exit: '퇴장',
        none: '없음',
        bounce: '통통 튀기',
        jolt: '깜짝 놀람',
        bow: '인사',
        peek: '기웃거리기',
        tremble: '긴장',
        shiver: '오한',
        sway: '흔들림',
        sigh: '한숨',
        proud: '의기양양',
        lunge: '돌진',
        stepIn: '한 발 앞으로',
        stepBack: '한 발 뒤로',
        turn: '돌아보기',
        tilt: '갸웃',
        dash: '달려 나가기',
        vanish: '사라짐',
        panic: '당황',
        fall: '넘어짐',
        stagger: '비틀거림',
        slam: '내리치기',
        cheer: '환호',
        shy: '쑥스러움',
        huff: '씩씩거림',
        glance: '두리번',
        blinkStep: '순간 이동',
        float: '공중에 뜨기',
        spring: '뛰어들기',
        collapse: '무너지기',
        silhouette: '실루엣',
        comm: '통신 투영'
    },
    camera: {
        still: '고정',
        near: '다가가기',
        far: '뒤로 물러서기',
        left: '왼쪽',
        right: '오른쪽',
        shake: '진동',
        close: '얼굴 가까이',
        push: '천천히 전진',
        focus: '주인공에 초점',
        rack: '상대에게 초점',
        tilt: '비스듬히',
        punch: '빠르게 당기기',
        pan: '빠르게 돌리기',
        letterbox: '시네마스코프'
    },
    light: {
        day: '낮',
        dusk: '노을',
        moon: '달빛',
        dream: '꿈',
        danger: '위기',
        memory: '회상',
        dark: '어둠',
        noir: '누아르',
        spot: '집중 조명',
        silhouette: '역광',
        neutral: '원래 조명'
    },
    sound: {
        step: '발소리',
        door: '문',
        bell: '종',
        paper: '종이',
        hit: '충격',
        message: '알림',
        wind: '바람',
        water: '물',
        spark: '불꽃',
        none: '없음',
        punch: '타격',
        crash: '부딪힘',
        pop: '톡',
        ding: '띵',
        sweat: '땀방울',
        shock: '놀람',
        sparkle: '반짝임',
        heartbeat: '심장 소리',
        slash: '가르는 소리',
        gunshot: '총성',
        slap: '찰싹',
        glass: '유리',
        whoosh: '스쳐 가는 바람',
        phone: '전화',
        radio: '무전기',
        glitch: '전자 잡음',
        clock: '초침',
        chime: '풍경',
        thunder: '천둥',
        sword: '칼 부딪힘',
        kiss: '입맞춤',
        gasp: '숨 들이켬',
        laugh: '웃음',
        sigh: '한숨',
        lock: '잠금',
        fire: '불길',
        camera: '셔터',
        applause: '박수',
        knock: '노크',
        coin: '동전',
        scream: '비명'
    },
    transition: {
        iris: '원형으로 열기',
        blink: '눈꺼풀',
        wipeLeft: '왼쪽으로 걷기',
        wipeRight: '오른쪽으로 걷기',
        blinds: '블라인드',
        curtain: '막 열기',
        fade: '암전',
        white: '백색 전환',
        break: '장면 사이',
        none: '없음'
    },
    accent: {
        lines: '속도선',
        impact: '충격파',
        flash: '한 번 빛나기',
        glitch: '신호 끊김',
        pulse: '심장 고동',
        dizzy: '현기증',
        inset: '컷인',
        slash: '섬광 궤적',
        damage: '타격',
        shatter: '깨짐',
        quake: '지면 흔들림',
        chroma: '색 번짐',
        none: '없음'
    },
    foreground: { petals: '꽃잎', snow: '눈송이', rain: '빗줄기', dust: '공기 중 먼지', embers: '불티', none: '없음' },
    delivery: {
        tremble: '떨림',
        wave: '물결',
        bounce: '통통',
        glitch: '겹쳐 쓰기',
        slow: '느리게',
        fast: '빠르게',
        impact: '강조',
        fade: '서서히',
        none: '없음'
    }
} as const
type Names = typeof stageNames
export type EffectField = keyof Names
export type StageSignals = { [K in EffectField]?: keyof Names[K] }
export function effectIds<K extends EffectField>(key: K) {
    return Object.keys(stageNames[key]) as (keyof Names[K] & string)[]
}
export function effectLabel(key: EffectField, id: string, ko: boolean) {
    const table = stageNames[key] as Record<string, string>
    if (!Object.hasOwn(table, id)) return ''
    return ko ? table[id] : id.replace(/[A-Z]/g, (x) => ' ' + x.toLowerCase())
}
export const leaving = (id: string) => id === 'exit' || id === 'dash' || id === 'vanish' || id === 'collapse'
export const filmFields = ['transition', 'accent', 'foreground', 'delivery'] as const
export function filmSignals(input: Record<string, unknown>) {
    const out: StageSignals = {}
    for (const key of filmFields) {
        const value = input[key]
        if (typeof value === 'string' && Object.hasOwn(stageNames[key], value)) Object.assign(out, { [key]: value })
    }
    return out
}
