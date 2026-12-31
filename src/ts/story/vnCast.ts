import { hash64 } from '../storage/chatFingerprint'
import type { Artist, Playbook, StageSettings } from './stageSettings'
import { displaySpeaker, spoken, type Beat, type Intervention, type StageOverride } from './novel'
import { moodOf, spellLine } from './performance'
import { stageOffsets } from './stageOffsets'
import { authoredTags, importedDetails, scriptTags } from './stageCues'
import type { StageCommand } from './stageCommands'
import { applyEvent } from './cueTiming'
import { leaving } from './stageVocabulary'

export type Performer = {
    name: string
    image?: string
    emotionImages?: [string, string][]
    additionalAssets?: [string, string, string][]
    user?: boolean
}
export type Costume = {
    name: string
    owner: string
    asset: string
    mood: string
    key: string
    set: 'portrait' | 'face' | 'art' | 'backdrop'
}
export type Library = {
    entries: Costume[]
    roles: Map<string, string>
    profiles: Map<string, Costume>
    expressions: Map<string, Costume[]>
    people: Map<string, string>
    user: string
    root: string
    simulator: boolean
    artists: Record<string, Artist>
    byKey: Map<string, Costume>
    byLabel: Map<string, Costume>
}
export const localAsset = (path: string) => !!path && !/^(?:\w+:|\/\/|\\\\)/i.test(path.trim())
export const isPicture = (a: string[]) =>
    !!a &&
    localAsset(a[1]) &&
    (/\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(a[0]) || /^\.?(?:png|jpe?g|webp|avif|gif|bmp)$/i.test(a[2]))
const plain = (name: string) =>
    name
        ?.trim()
        .replace(/\.(png|jpe?g|webp|avif|gif|bmp)$/i, '')
        .toLowerCase() ?? ''
const canonical = (name: string) => plain(name).replace(/[\s_-]+/g, '')
const moods: Record<string, RegExp> = {
    happy: /기쁨|기쁜|웃|행복|미소|윙크|신남|뿌듯|happy|smil|grin|laugh|joy|delight|cheer|wink|smug/i,
    shy: /부끄|수줍|당황|홍조|난처|머쓱|shy|blush|fluster|embarrass/i,
    angry: /화남|분노|짜증|경멸|삐짐|뾰로통|정색|angry|anger|rage|mad|pout|glare|annoy|furious/i,
    sad: /울음|눈물|슬픔|슬픈|우울|침울|cry|tear|sad|sorrow|gloom|depress/i,
    tired: /피곤|나른|졸림|멍함|지침|sleep|tired|yawn|blank|daze/i,
    afraid: /걱정|두려|겁|불안|고민|긴장|scared|fear|worried|afraid|nervous|anxious|think/i,
    shock: /놀람|깜짝|경악|충격|어이|shock|surpris|startled|stun|gasp/i,
    neutral: /보통|기본|평상|무표정|일반|진지|default|neutral|normal|idle|base|serious|^00?$/i
}

// Non-stage / UI / decorative asset filter for keeping sprites cleanly separated from UI graphics
const nonStageAssetRe =
    /(?:\.__am__\.|^s2di_[0-9a-f]{12}$|^asset[-_]maid[-_]|^dielsound|^s2dhalf-)/i
const decorativeAssetRe =
    /^(?:icon|ui|logo|btn|button|frame|border|thumb|thumbnail|banner|cursor|overlay|effect|fx|sfx|bgm|se|title|cover|watermark|avatar|profile|badge|stamp|sticker|arrow|divider|bar|gauge|meter|slot|panel|box|card|window|dialog|menu|tab|check|star|heart|dot|line|grid|noise|mask|shadow|glow|light|spark|particle|blank|empty|none|null|test|placeholder)(?:[._:/ -]|\d|$)/i
const explicitCgRe = /^(?:cg|event[-_ ]?cg|illust(?:ration)?|still|삽화|스틸|이벤트[-_ ]?cg)(?:[._:/ -]|\d|$)/i
const backdropAssetRe =
    /^(?:(?:bg|background|location|scene|backdrop|배경|장소)(?:[._:/ -]|\d|$)|(?:classroom|library|hallway|corridor|street|forest|bedroom|living[ _-]?room|kitchen|school|park|beach|교실|도서관|복도|거리|숲|침실|거실|주방|학교|공원|해변)(?:[._:/ -]?(?:day|night|morning|evening|sunset|sunrise|rain|snow|empty|inside|outside|낮|밤|아침|저녁|실내|실외|\d+))*$)/i
const expressionOrOutfitTokenRe =
    /^(?:casual|uniform|school|swimsuit|dress|pajama|naked|nude|pose|standing|basic|default|normal|neutral|idle|base|happy|sad|angry|smile|blush|crying|cry|shy|shock|surprised|pout|smug|wink|serious|thinking|worried|afraid|scared|tired|sleepy|laugh|grin|smirk|glare|tears|panic|flustered|embarrassed|기쁨|미소|웃음|행복|슬픔|울음|눈물|화남|분노|짜증|부끄|수줍|당황|홍조|놀람|경악|무표정|기본|보통|평상|정색|경멸|난처|고민|멍함|피곤|졸림|불안|걱정|교복|사복|수영복|드레스|표정|스탠딩|\d+)$/i

function inferCharacterPrefix(key: string): { prefix: string; explicitExpr: boolean } | null {
    const cleaned = key.replace(
        /^(?:character|actor|char|npc|expression|face|sprite|img|emo|캐릭터|인물|표정)(?:[._:/ -]+)/i,
        ''
    )
    const parts = cleaned.split(/[./:_ -]+/).filter(Boolean)
    if (parts.length < 2) return null
    const head = parts[0]
    if (!head || head.length < 2 || expressionOrOutfitTokenRe.test(head) || /^\d+$/.test(head)) return null
    const explicitExpr = parts.slice(1).some((p) => expressionOrOutfitTokenRe.test(p))
    return { prefix: head, explicitExpr }
}

export function isNonStageAsset(name: string): boolean {
    const key = plain(name)
    if (!key) return true
    return nonStageAssetRe.test(key) || decorativeAssetRe.test(key)
}

export function library(
    cast: Performer[],
    extras: Performer | undefined,
    book: Playbook,
    otherNames: string[] = [],
    reserved?: Set<string>
): Library {
    const user = cast.find((p) => p.user)?.name ?? ''
    const roles = new Map<string, string>(),
        people = new Map<string, string>(),
        expressions = new Map<string, Costume[]>()
    const entries: Costume[] = [],
        profiles = new Map<string, Costume>(),
        byKey = new Map<string, Costume>(),
        byLabel = new Map<string, Costume>()
    const artists = book.artists ?? {}
    const members = cast.filter((p) => p.name),
        root = members.find((p) => !p.user)?.name ?? ''
    const alias = (name: string, owner: string) => {
        const key = canonical(name)
        if (key) roles.set(key, roles.has(key) && roles.get(key) !== owner ? '' : owner)
    }
    for (const { name, image } of members) {
        people.set(name, people.has(name) ? '' : (image ?? ''))
        alias(name, name)
    }
    for (const name of Object.keys(artists)) {
        alias(name, name)
        if (artists[name].custom?.trim()) alias(artists[name].custom, name)
        for (const a of artists[name].alias?.split(/[,，;|]/) ?? []) alias(a, name)
    }
    for (const who of otherNames) if (who && !roles.has(canonical(who))) alias(who, who)
    const add = (name: string, asset: string, owner: string, set: Costume['set']) => {
        if (!name || !localAsset(asset)) return
        const key = hash64(JSON.stringify([owner, set, name]))
        if (byKey.has(key)) return
        const mood = Object.keys(moods).find((m) => moods[m].test(plain(name))) ?? ''
        const c = { name, asset, owner, key, set, mood }
        entries.push(c)
        byKey.set(key, c)
        if (!byLabel.has(plain(name))) byLabel.set(plain(name), c)
        if (set === 'portrait') profiles.set(owner, c)
        else if (owner && set === 'face') {
            if (!expressions.has(owner)) expressions.set(owner, [])
            expressions.get(owner).push(c)
        }
    }
    for (const person of members) {
        if (!members.some((p) => p !== person && p.name === person.name)) {
            if (person.image) add(person.name, person.image, person.name, 'portrait')
            for (const [name, path] of person.emotionImages ?? []) add(name, path, person.name, 'face')
        }
    }

    // Pre-scan additionalAssets to discover multi-asset character prefixes
    // so NPC emotion sprites in simulator/multi-character bots are classified as 'face', never CG 'art'.
    const allBots = [...new Set(extras ? [extras, ...members] : members)]
    const prefixCounts = new Map<string, number>()
    const explicitPrefixes = new Set<string>()
    for (const bot of allBots) {
        for (const item of bot.additionalAssets ?? []) {
            if (!isPicture(item)) continue
            const [name, asset] = item
            if (reserved?.has(asset) || isNonStageAsset(name)) continue
            const key = plain(name)
            if (backdropAssetRe.test(key) || explicitCgRe.test(key)) continue
            const inferred = inferCharacterPrefix(key)
            if (inferred) {
                prefixCounts.set(inferred.prefix, (prefixCounts.get(inferred.prefix) ?? 0) + 1)
                if (inferred.explicitExpr) explicitPrefixes.add(inferred.prefix)
            }
        }
    }
    for (const [pref, count] of prefixCounts) {
        if ((count >= 2 || explicitPrefixes.has(pref)) && !roles.has(canonical(pref))) alias(pref, pref)
    }

    const nonUserMembers = members.filter((p) => !p.user)
    const rootMember = nonUserMembers[0]
    const discoveredOwners = new Set<string>()
    let hasExplicitRootAsset = !!(rootMember?.emotionImages?.length)
    for (const [pref, count] of prefixCounts) {
        if (count >= 2 || explicitPrefixes.has(pref)) {
            const resolved = roles.get(canonical(pref)) || pref
            if (resolved === root) hasExplicitRootAsset = true
            else if (resolved && resolved !== user) discoveredOwners.add(resolved)
        }
    }
    const simulator =
        nonUserMembers.length === 1 &&
        !hasExplicitRootAsset &&
        discoveredOwners.size >= 2

    for (const bot of allBots) {
        const isGroupContainer = !!extras && bot === extras
        for (const item of bot.additionalAssets ?? []) {
            if (!isPicture(item)) continue
            const [name, asset] = item
            if (reserved?.has(asset) || isNonStageAsset(name)) continue
            const key = plain(name)
            if (backdropAssetRe.test(key)) {
                add(name, asset, '', 'backdrop')
                continue
            }
            if (explicitCgRe.test(key)) {
                add(name, asset, '', 'art')
                continue
            }
            const prefixed = key.replace(
                /^(?:character|actor|char|npc|expression|face|sprite|img|emo|캐릭터|인물|표정)(?:[._:/ -]+)/i,
                ''
            )
            const parts = prefixed.split(/[./:_ -]+/)
            const matchedOwner =
                roles.get(canonical(parts.slice(0, 2).join(' '))) ||
                roles.get(canonical(parts[0])) ||
                ''
            // Default character additionalAssets to 'face' (emotion/standing sprite), NEVER 'art' (CG),
            // so CGs come only from explicit CG tags/projections/native illustrations.
            const inferred = inferCharacterPrefix(key)
            const inferredOwner =
                inferred && ((prefixCounts.get(inferred.prefix) ?? 0) >= 2 || explicitPrefixes.has(inferred.prefix))
                    ? inferred.prefix
                    : ''
            const owner =
                matchedOwner ||
                inferredOwner ||
                (simulator ? '' : (!isGroupContainer && bot.name && !bot.user ? bot.name : '') || root)
            add(name, asset, owner, 'face')
        }
    }
    return { entries, byKey, byLabel, roles, profiles, expressions, people, artists, user, root, simulator }
}
export function resolveName(name: string, lib: Library) {
    return displaySpeaker(lib.roles.get(canonical(name)) || name)
}
export function isSimulatorCover(lib: Library, name: string): boolean {
    if (!lib.simulator || !name) return false
    const resolved = resolveName(name, lib)
    if (resolved !== lib.root) return false
    const prof = artist(lib, lib.root)
    return !prof.asset && !prof.face
}
export function actorDisplayName(lib: Library, name: string): string {
    if (!name) return ''
    const resolved = resolveName(name, lib)
    const custom = artist(lib, resolved).custom?.trim()
    return custom || resolved || name
}
export function findAsset(lib: Library, owner: string, key: string | undefined) {
    if (!key) return
    return (
        lib.byKey.get(key) ??
        lib.expressions.get(owner)?.find((c) => plain(c.name) === plain(key)) ??
        lib.byLabel.get(plain(key))
    )
}
export function artist(lib: Library, name: string): Artist {
    return Object.hasOwn(lib.artists, name) ? lib.artists[name] : {}
}

type ContextCue = {
    id: string
    assetRe: RegExp
    textRe: RegExp
    weight: number
    valence?: 'pos' | 'neg' | 'angry' | 'sad' | 'neutral'
}

const EXPRESSION_CUES: ContextCue[] = [
    {
        id: 'blush',
        assetRe: /홍조|부끄|수줍|발그레|붉힘|blush|shy|embarrass|bashful|fluster/i,
        textRe: /얼굴이?\s*(?:빨|붉|화끈|달아)|볼이?\s*(?:붉|빨|물들)|귀끝이?\s*붉|부끄|수줍|홍조|\/\/\/|blush|shy|embarrass|bashful/i,
        weight: 12
    },
    {
        id: 'panic',
        assetRe: /당황|허둥|난처|식은땀|어색|머쓱|패닉|panic|fluster|sweat|awkward|frantic|troubl/i,
        textRe: /당황|허둥|쩔쩔|어쩔\s*줄|안절부절|식은땀|머쓱|난처|어색|큰일|어어어|fluster|panic|awkward|frantic/i,
        weight: 11
    },
    {
        id: 'cry',
        assetRe: /눈물|울음|울먹|오열|흐느|울보|cry|tear|sob|weep/i,
        textRe: /눈물|울먹|흐느끼|오열|글썽|울었|울며|눈시울|흑흑|훌쩍|crying|cried|tears?|sobb|wept/i,
        weight: 13,
        valence: 'sad'
    },
    {
        id: 'sad',
        assetRe: /슬픔|슬픈|우울|침울|시무룩|풀이\s*죽|서글|sad|gloom|depress|sorrow|downcast|melanchol|lonely/i,
        textRe: /슬펐|슬프|슬픈|우울|침울|시무룩|허탈|쓸쓸|서글|미안해|미안하|죄송|힘이\s*풀|기진맥진|sadly|sorrow|gloom|depress|sorry/i,
        weight: 10,
        valence: 'sad'
    },
    {
        id: 'wink',
        assetRe: /윙크|wink/i,
        textRe: /윙크|한쪽\s*눈을?\s*(?:감|찡긋)|wink/i,
        weight: 13,
        valence: 'pos'
    },
    {
        id: 'smug',
        assetRe: /능글|비웃|씨익|장난|여유|자신|으쓱|히죽|피식|smug|smirk|tease|playful|cocky|mischiev|proud|confident/i,
        textRe: /능글|씨익|비웃|장난스럽|장난기|놀리|히죽|피식|코웃음|여유롭|자신만만|으쓱|후훗|크큭|smug|smirk|teas|playful|cocky|proud/i,
        weight: 12,
        valence: 'pos'
    },
    {
        id: 'laugh',
        assetRe: /활짝|폭소|신남|행복|기쁨|기쁜|환한|웃음|하하|laugh|grin|joy|cheer|happy|excited|beam|delight/i,
        textRe: /폭소|깔깔|하하|히히|활짝|환하게\s*웃|함박|기뻐|신나|행복|만세|야호|최고야|해냈|좋았어|laugh|grin|joy|cheer|excited|delight/i,
        weight: 11,
        valence: 'pos'
    },
    {
        id: 'smile',
        assetRe: /미소|웃|온화|다정|포근|부드|반가|smile|smil|gentle|warm|soft|fond|pleased|happy/i,
        textRe: /미소|살짝\s*웃|부드럽게\s*웃|웃으며|웃었|다정|온화|반가|다행|고마워|감사|좋아|[♪]|smil|gentle|warm|fond/i,
        weight: 9,
        valence: 'pos'
    },
    {
        id: 'love',
        assetRe: /하트|설렘|사랑|황홀|반짝|두근|love|heart|affection|adore|sparkl|starry/i,
        textRe: /설렘|두근|사랑해|좋아해|황홀|눈이?\s*반짝|반짝였|[♥♡💕❤]|in\s*love|adore|affection|sparkl/i,
        weight: 12,
        valence: 'pos'
    },
    {
        id: 'pout',
        assetRe: /삐짐|뾰로통|투정|불만|pout|sulk|hmph|grumpy/i,
        textRe: /삐졌|삐짐|뾰로통|볼을?\s*부풀|입술을?\s*내밀|투정|흥[,!]|치잇|몰라!|바보!|pout|sulk|grumpy/i,
        weight: 12,
        valence: 'angry'
    },
    {
        id: 'angry',
        assetRe: /분노|화남|격노|버럭|짜증|성질|화낸|angry|anger|rage|fury|furious|mad|shout|yell|annoy/i,
        textRe: /분노|격노|화가\s*나|화나|씩씩|버럭|짜증|닥쳐|꺼져|소리쳤|고함|열받|짜증나|angry|furious|rage|shout|yell|annoy/i,
        weight: 12,
        valence: 'angry'
    },
    {
        id: 'glare',
        assetRe: /정색|노려|째려|경멸|혐오|싸늘|차갑|냉정|찌푸|glare|cold|stern|disgust|contempt|scowl|frown/i,
        textRe: /정색|노려보|째려|경멸|혐오|한심|싸늘|차가운|차갑게|눈살을?\s*찌푸|인상을?\s*(?:쓰|찌푸)|냉정|glare|scowl|frown|disgust|contempt|coldly/i,
        weight: 11,
        valence: 'angry'
    },
    {
        id: 'shock',
        assetRe: /놀람|경악|충격|깜짝|어이|멍|shock|surpris|startl|stun|gasp|wide/i,
        textRe: /깜짝|경악|충격|헉|설마|뭐라고|놀라|놀랐|눈이?\s*(?:휘둥|커졌)|입이?\s*떡|[!！][?？]|[?？][!！]|shock|surpris|startl|stun|gasp/i,
        weight: 12
    },
    {
        id: 'afraid',
        assetRe: /공포|두려|겁|무서|불안|긴장|떨|afraid|fear|scared|terrifi|anxious|nervous|tense/i,
        textRe: /무서|두려|겁이?\s*나|공포|불안|오싹|긴장|몸을?\s*떨|떨렸|소름|afraid|scared|fear|terrifi|anxious|nervous/i,
        weight: 11,
        valence: 'neg'
    },
    {
        id: 'worry',
        assetRe: /걱정|근심|고민|안쓰|worr|concern|uneas|troubl/i,
        textRe: /걱정|근심|염려|괜찮아\?|괜찮으|안쓰러|어쩌지|어쩌면\s*좋|worr|concern/i,
        weight: 10,
        valence: 'neg'
    },
    {
        id: 'think',
        assetRe: /고민|생각|의아|의문|궁금|물음|think|ponder|wonder|curious|confus|question/i,
        textRe: /고민|생각에\s*잠|궁리|팔짱|턱을?\s*괴|고개를?\s*갸웃|의아|이상하네|글쎄|음[.…]{1,3}|hmm|wonder|curious|confus|ponder/i,
        weight: 9
    },
    {
        id: 'serious',
        assetRe: /진지|엄숙|결연|단호|심각|집중|serious|determin|solemn|intense|focus|grave/i,
        textRe: /진지|엄숙|결연|단호|심각|굳은\s*표정|눈빛이?\s*날카|집중|serious|solemn|determin|intense/i,
        weight: 9
    },
    {
        id: 'tired',
        assetRe: /피곤|졸림|나른|지침|하품|멍함|sleep|tired|yawn|exhaust|drows|daze|blank/i,
        textRe: /졸려|졸림|피곤|하품|나른|잠이|지쳤|지친|멍하니|한숨을?\s*내쉬|sleepy|tired|yawn|exhaust|drowsy/i,
        weight: 11
    },
    {
        id: 'pain',
        assetRe: /고통|아픔|신음|부상|상처|괴로|pain|hurt|wince|injur|damage|suffer/i,
        textRe: /고통|아파|신음|괴로|으악|크윽|커헉|비명|피를?\s*흘|다쳤|상처|pain|hurt|wince|agony/i,
        weight: 12,
        valence: 'neg'
    },
    {
        id: 'dark',
        assetRe: /광기|섬뜩|얀데레|어둠|집착|싸늘|yandere|crazy|madness|dark|creepy|sinister|shadow|unhinged/i,
        textRe: /광기|섬뜩|어두운\s*미소|눈빛이?\s*(?:죽|가라앉)|집착|소름\s*돋|yandere|sinister|creepy|unhinged/i,
        weight: 12
    },
    {
        id: 'closed',
        assetRe: /눈감|감은|한숨|closed|sigh|eyes[_-]?closed/i,
        textRe: /눈을?\s*(?:지그시\s*)?감|눈을?\s*내리깔|조용히\s*한숨|closed\s+(?:his|her|their)\s+eyes|sighed/i,
        weight: 8
    },
    {
        id: 'neutral',
        assetRe: /보통|기본|평상|무표정|일반|평온|덤덤|default|neutral|normal|idle|base|calm|plain|^00?$/i,
        textRe: /무표정|덤덤|담담|차분|평온|neutral|calmly|expressionless/i,
        weight: 6,
        valence: 'neutral'
    }
]

const OUTFIT_CUES: { id: string; assetRe: RegExp; textRe: RegExp }[] = [
    { id: 'uniform', assetRe: /교복|제복|학생복|uniform|school/i, textRe: /교복|학생복|제복|등교|학교\s*복장|uniform/i },
    { id: 'casual', assetRe: /사복|평상복|일상복|캐주얼|casual|plainclothes/i, textRe: /사복|평상복|일상복|캐주얼|외출복|casual/i },
    { id: 'pajama', assetRe: /잠옷|파자마|실내복|홈웨어|pajama|sleepwear|nightgown|loungewear/i, textRe: /잠옷|파자마|실내복|홈웨어|잠자리|pajama|sleepwear/i },
    { id: 'swimsuit', assetRe: /수영복|비키니|swimsuit|bikini/i, textRe: /수영복|비키니|수영장|해수욕장|swimsuit|bikini/i },
    { id: 'dress', assetRe: /드레스|원피스|정장|예복|dress|gown|formal|suit/i, textRe: /드레스|원피스|정장|예복|파티복|dress|gown|suit/i },
    { id: 'apron', assetRe: /앞치마|apron/i, textRe: /앞치마|요리하|주방에서|apron/i },
    { id: 'coat', assetRe: /코트|외투|패딩|자켓|재킷|목도리|coat|jacket|winter|scarf/i, textRe: /코트|외투|패딩|목도리|자켓|재킷|coat|jacket/i },
    { id: 'gym', assetRe: /체육복|운동복|트레이닝|gym|jersey|sportswear|tracksuit/i, textRe: /체육복|운동복|트레이닝복|gym\s*clothes|tracksuit/i },
    { id: 'armor', assetRe: /갑옷|전투복|무장|armor|battle|combat/i, textRe: /갑옷|전투복|갑주|무장|armor|battle\s*gear/i },
    { id: 'maid', assetRe: /메이드|maid/i, textRe: /메이드복|메이드|maid/i },
    { id: 'traditional', assetRe: /한복|기모노|유카타|hanbok|kimono|yukata/i, textRe: /한복|기모노|유카타|hanbok|kimono|yukata/i },
    { id: 'towel', assetRe: /수건|타월|목욕|towel|bath/i, textRe: /수건만|타월|목욕\s*후|샤워\s*후|bath\s*towel/i },
    { id: 'wet', assetRe: /젖은|비젖|물기|wet|drenched|soaked/i, textRe: /흠뻑\s*젖|비에\s*젖|물기가?\s*뚝뚝|drenched|soaked/i },
    { id: 'glasses', assetRe: /안경|glasses|megane/i, textRe: /안경을?\s*(?:쓰|고쳐|올려|벗지\s*않)|glasses/i }
]

const assetTokenCache = new WeakMap<Costume, string[]>()
function costumeTokens(c: Costume): string[] {
    let cached = assetTokenCache.get(c)
    if (cached) return cached
    const ownerNorm = canonical(c.owner)
    const parts = plain(c.name)
        .replace(/^(?:character|actor|char|npc|expression|face|sprite|img|emo|캐릭터|인물|표정)(?:[._:/ -]+)/i, '')
        .split(/[./:_ -]+/)
        .filter((p) => p.length >= 2 && canonical(p) !== ownerNorm && !/^\d+$/.test(p))
    cached = parts
    assetTokenCache.set(c, cached)
    return cached
}

const outfitSigCache = new WeakMap<Costume, string[]>()
function outfitSignature(c: Costume): string[] {
    let cached = outfitSigCache.get(c)
    if (cached) return cached
    const label = plain(c.name)
    cached = OUTFIT_CUES.filter((o) => o.assetRe.test(label)).map((o) => o.id)
    outfitSigCache.set(c, cached)
    return cached
}

const exprHitCache = new WeakMap<Costume, Set<string>>()
function costumeExpressionIds(c: Costume): Set<string> {
    let cached = exprHitCache.get(c)
    if (cached) return cached
    const label = plain(c.name)
    cached = new Set<string>()
    for (const cue of EXPRESSION_CUES) {
        if (cue.assetRe.test(label)) cached.add(cue.id)
    }
    exprHitCache.set(c, cached)
    return cached
}

export type CostumeContext = {
    context?: string
    sceneContext?: string
    previous?: Costume
}

export function scoreCostumeForText(
    c: Costume,
    text: string,
    opts?: CostumeContext
): { score: number; emotionHits: number } {
    const primary = text || ''
    const adjacent = opts?.context || ''
    const scene = opts?.sceneContext || ''
    let score = 0
    let emotionHits = 0

    // 1. Direct token match between asset name tokens and dialogue/adjacent narration
    const tokens = costumeTokens(c)
    const primaryLow = primary.toLowerCase()
    const adjacentLow = adjacent.toLowerCase()
    for (const tok of tokens) {
        if (tok.length < 2) continue
        if (primaryLow.includes(tok)) {
            score += 14
            emotionHits++
        } else if (adjacentLow.includes(tok)) {
            score += 8
            emotionHits++
        }
    }

    // 2. Fine-grained 22-emotion lexicon matching (asset regexes cached per Costume)
    const exprIds = costumeExpressionIds(c)
    let primaryValence: string | undefined
    for (const cue of EXPRESSION_CUES) {
        const hitPrimary = !!primary && cue.textRe.test(primary)
        const hitAdj = !hitPrimary && !!adjacent && cue.textRe.test(adjacent)
        if (!hitPrimary && !hitAdj) continue
        if (hitPrimary && cue.valence && !primaryValence) primaryValence = cue.valence
        if (exprIds.has(cue.id)) {
            score += hitPrimary ? cue.weight : cue.weight * 0.62
            if (cue.id !== 'neutral') emotionHits++
        }
    }

    // 3. Coarse mood compatibility + valence conflict damping
    const primaryMood = primary ? moodOf(primary) : ''
    const adjMood = !primaryMood && adjacent ? moodOf(adjacent) : ''
    if (primaryMood && c.mood === primaryMood) {
        score += 5
        emotionHits++
    } else if (adjMood && c.mood === adjMood) {
        score += 3
        emotionHits++
    }
    if (primaryValence === 'sad' && c.mood === 'happy') score -= 5
    if (primaryValence === 'angry' && c.mood === 'happy') score -= 4
    if (primaryValence === 'pos' && (c.mood === 'angry' || c.mood === 'sad')) score -= 4

    // 4. Outfit / state context matching & continuity across beats
    const outfitText = `${primary} ${adjacent} ${scene}`.trim()
    const candOutfits = outfitSignature(c)
    let sceneOutfitMentioned = false
    if (outfitText) {
        for (const o of OUTFIT_CUES) {
            if (o.textRe.test(outfitText)) {
                sceneOutfitMentioned = true
                if (candOutfits.includes(o.id)) score += 11
                else if (candOutfits.length > 0) score -= 4
            }
        }
    }
    if (!sceneOutfitMentioned && opts?.previous && opts.previous.owner === c.owner) {
        const prevOutfits = outfitSignature(opts.previous)
        if (prevOutfits.length > 0 && candOutfits.length > 0) {
            const overlap = prevOutfits.some((id) => candOutfits.includes(id))
            score += overlap ? 7 : -3
        }
    }

    return { score, emotionHits }
}

export function costume(lib: Library, name: string, d: StageOverride, text: string, opts?: CostumeContext) {
    if (isSimulatorCover(lib, name)) return undefined
    const settings = artist(lib, name)
    const explicit = findAsset(lib, name, d.face ?? settings.face ?? settings.asset)
    if (explicit) return explicit
    const expressions = lib.expressions.get(name) ?? []
    if (!expressions.length) return lib.profiles.get(name)

    let best: Costume | undefined
    let bestScore = -Infinity
    let anyEmotionSignal = false

    for (const c of expressions) {
        const { score, emotionHits } = scoreCostumeForText(c, text, opts)
        if (emotionHits > 0) anyEmotionSignal = true
        let total = score
        if (c.mood === 'neutral') total += 1.5
        if (opts?.previous && c.key === opts.previous.key) total += 0.75
        if (total > bestScore) {
            bestScore = total
            best = c
        }
    }

    // On calm beats with no emotional signal, preserve previous expression continuity when available,
    // otherwise prefer neutral/default over an arbitrary first sprite.
    if (!anyEmotionSignal) {
        if (opts?.previous && opts.previous.owner === name && expressions.some((c) => c.key === opts.previous.key)) {
            return opts.previous
        }
        const neutral = expressions.find((c) => c.mood === 'neutral')
        if (neutral) {
            const { score: neutralScore } = scoreCostumeForText(neutral, text, opts)
            if (neutralScore + 1.5 >= bestScore - 0.5) return neutral
        }
    }

    return best || expressions.find((c) => c.mood === 'neutral') || lib.profiles.get(name) || expressions[0]
}
export function crowd(name: string) {
    if (/^(?:여(?:자|성|학생|인|사원|직원|손님)|소녀|할머니|어머니|아주머니|woman|female|girl)/i.test(name))
        return 'female'
    if (/^(?:남(?:자|성|학생|사원|직원|손님)|소년|할아버지|아버지|아저씨|man|male|boy)/i.test(name)) return 'male'
    return 'neutral'
}

export type Standing = {
    name: string
    face?: Costume
    profile: Artist
    active: boolean
    extra: boolean
    outline: ReturnType<typeof crowd>
    motion?: StageOverride['motion']
    bubble?: string
    position: StageOverride['pos']
    side: number
    pose?: StageOverride['facing']
    depth?: StageOverride['depth']
}
type Row = { beat: Beat; cue: StageOverride }
export function castAt(rows: Row[], lib: Library, config: StageSettings) {
    if (!rows.length) return []
    const front = rows[0].cue
    if (front.art === 'none' || front.art === 'scene' || front.frame === 'setting') return []
    const capacity = Math.min(config.cast, front.frame === 'solo' ? 1 : front.frame === 'pair' ? 2 : 3)
    const seen = new Set<string>()
    const result: Standing[] = []
    const names = rows.map(({ beat, cue }) => {
        if (cue.frame === 'setting') return ''
        const who = resolveName(cue.subject || cue.name || beat.actor, lib)
        return isSimulatorCover(lib, who) ? '' : who
    })
    const sceneContext = rows
        .slice(0, 6)
        .map((r) => spoken(r.beat))
        .join(' ')
    const slots = new Set<StageOverride['pos']>()
    function previousFaceFor(name: string, fromIndex: number): Costume | undefined {
        for (let j = fromIndex + 1; j < rows.length; j++) {
            const r = rows[j]
            if (r.cue.cut || r.cue.frame === 'setting') break
            if (names[j] === name) {
                const found = findAsset(lib, name, r.cue.face)
                if (found) return found
                const resolved = costume(lib, name, r.cue, r.beat.text, { sceneContext })
                if (resolved) return resolved
            }
            const listener = r.cue.listeners?.find((l) => resolveName(l.name, lib) === name)
            if (listener?.face) {
                const found = findAsset(lib, name, listener.face)
                if (found) return found
            }
        }
        return undefined
    }
    function add(name: string, beat: Beat, cue: StageOverride, i: number, listener = false) {
        if (!name || seen.has(name) || result.length >= capacity) return
        if (isSimulatorCover(lib, name)) return
        if (name === lib.user && !config.includeUser) return
        seen.add(name)
        const profile = artist(lib, name)
        if (profile.hidden || (leaving(cue.motion) && i !== 0)) return
        // Provide adjacent narration context (immediately before/after in rows) so short quotes
        // inherit expression & outfit cues from surrounding narration!
        const adjParts: string[] = []
        if (i + 1 < rows.length && rows[i + 1].beat.narration) adjParts.push(spoken(rows[i + 1].beat))
        if (i > 0 && rows[i - 1].beat.narration) adjParts.push(spoken(rows[i - 1].beat))
        const prevFace = !cue.face ? previousFaceFor(name, i) : undefined
        let face = costume(lib, name, cue, beat.text, {
            context: adjParts.join(' '),
            sceneContext,
            previous: prevFace
        })
        const extra = !face && (!lib.people.has(name) || !!profile.shape || !!profile.clothes)
        const outline = profile.shape ?? crowd(name)
        if (extra) {
            if (!config.silhouettes || (outline === 'neutral' && !config.neutral)) return
            if (i > 0 && (config.extras === 'one' || (config.extras === 'talk' && (i > 4 || !names[0])))) return
            if (config.extraAsset) face = lib.byLabel.get(outline)
        } else if (!face) return
        let position = cue.pos ?? profile.slot
        if (slots.has(position)) position = undefined
        if (position) slots.add(position)
        const active = !listener && i === 0
        result.push({
            name,
            face,
            profile,
            active,
            extra,
            outline,
            position,
            side: 0,
            pose: cue.facing,
            depth: cue.depth,
            motion: i === 0 && (active || (listener && config.reactions)) ? cue.motion : undefined,
            bubble: i === 0 && (active || (listener && config.reactions)) ? cue.bubble : undefined
        })
    }
    for (let i = 0; i < rows.length && result.length < capacity; i++) {
        const { beat, cue: original } = rows[i]
        const cue = i ? applyEvent(original, beat.actor, Infinity, config.reactions) : original
        if (i && (!config.retain || rows[i - 1].cue.cut || front.frame === 'solo' || cue.frame === 'setting')) break
        if (cue.art === 'none' || cue.art === 'scene') break
        if (!spellLine(beat, cue)) add(names[i], beat, cue, i)
        for (const listener of cue.listeners ?? []) add(resolveName(listener.name, lib), beat, listener, i, true)
    }
    const rank = (who: string) => {
        const r = lib.people.has(who) ? [...lib.people.keys()].indexOf(who) : -1
        return r < 0 ? 999 : r
    }
    const order = result.slice().sort((a, b) => rank(b.name) - rank(a.name) || a.name.localeCompare(b.name))
    const defaults: Standing['position'][] =
        order.length === 1
            ? ['middle', 'left', 'right']
            : order.length === 2
              ? ['left', 'right', 'middle']
              : ['left', 'middle', 'right']
    for (const member of order) {
        if (!member.position) {
            member.position = defaults.find((v) => !slots.has(v))
            slots.add(member.position)
        }
        member.side = member.position === 'left' ? -1 : member.position === 'right' ? 1 : 0
    }
    return order
}

/** Only bind declared local asset names. Never evaluate CBS, load URLs, or
 * let an image reference inside a hidden plugin envelope escape. */
export function assetCues(beats: Beat[], messages: ReadonlyArray<{ data: string }>, lib: Library) {
    const result: Record<string, StageOverride> = {}
    let position: ReturnType<typeof stageOffsets>
    let last = -1,
        list: ReturnType<typeof authoredTags> = [],
        idx = 0,
        notes = importedDetails([])
    for (const [n, b] of beats.entries()) {
        const line = b.line
        if (line.at !== last) {
            last = line.at
            const raw = messages[last]?.data ?? ''
            const all = authoredTags(raw)
            position = stageOffsets(raw, true)
            notes = importedDetails(all)
            list = line.script ? scriptTags(raw) : all.filter((item) => !item.meta)
            idx = 0
        }
        const final = beats[n + 1]?.line.at !== line.at
        let fg: string | undefined,
            fgEmotion = false,
            bg: string | undefined
        const cue: StageOverride = {}
        if (!b.offset) {
            fg = line.image
            bg = line.background
        }
        const speaker = notes.speaker(line.paragraph)
        if (speaker !== undefined && !b.narration && !b.header) cue.name = speaker
        const through = b.offset + b.text.length
        const actions: { at: number; command: StageCommand }[] = []
        while (idx < list.length && (list[idx].at < line.end || final)) {
            const hint = list[idx]
            const offset = hint.offset ?? position(line, hint.at)
            if (!final && through < line.text.length && offset >= through) break
            idx++
            if (hint.command) {
                const at = Math.max(0, offset - b.offset - b.header)
                actions.push({ at, command: hint.command })
            }
            if (!hint.image) continue
            if (hint.back) bg = hint.image
            else {
                fg = hint.image
                fgEmotion = !!hint.emotion
            }
        }
        const art = findAsset(lib, cue.name ?? b.actor, fg),
            back = findAsset(lib, b.actor, bg)
        if (art) {
            if (art.set === 'backdrop' && !fgEmotion) cue.background = art.name
            else if (art.set === 'art' && !art.owner && !fgEmotion) cue.illustration = art.key
            else {
                cue.face = art.key
                if (art.owner) cue.subject = art.owner
            }
        }
        if (back?.set === 'backdrop' || back?.set === 'art') cue.background = back.name
        if (actions.length) placeActions(cue, actions, b, lib)
        const who = cue.subject ?? cue.name ?? b.actor
        if (notes.cast.has(who)) Object.assign(cue, notes.cast.get(who))
        if (final && notes.choices.length) cue.choices = notes.choices
        if (Object.keys(cue).length) result[b.token] = cue
    }
    return result
}

function placeActions(cue: StageOverride, actions: { at: number; command: StageCommand }[], b: Beat, lib: Library) {
    const words = spoken(b)
    const timed = actions.some(({ at, command }) => command.extended || (at > 0 && at < words.length))
    const lead = resolveName(cue.subject ?? cue.name ?? b.actor, lib)
    function known(name: string) {
        if (!name) return
        const who = resolveName(name, lib)
        return who && (who === lead || lib.roles.get(canonical(who)) === who || words.includes(who)) ? who : undefined
    }
    for (const { command, at } of actions.slice(0, 80)) {
        const picture = findAsset(lib, command.target ?? lead, command.expression)
        const target = known(command.target) ?? (!command.target ? picture?.owner || lead : undefined)
        if (command.target && !target) continue
        const action = { ...command.cue }
        if (picture?.set === 'face' && picture.owner === target) action.face = picture.key
        if (!Object.keys(action).length) continue
        const partner = known(command.partner)
        const relative = timed ? words.slice(0, at).trimEnd().length : 0
        if (!relative && (!target || target === lead) && !partner) {
            Object.assign(cue, action)
            continue
        }
        // Exclude cut and asset directives from timed pose changes. They
        // establish the frame for a whole beat and never reassign its voice.
        const { pos, cut, art, ...delta } = action
        if (pos || cut || art) Object.assign(cue, action)
        else {
            const event: Intervention = { ...delta, at: relative }
            if (target && target !== lead) event.target = target
            if (partner) event.partner = partner
            ;(cue.events ??= []).push(event)
        }
    }
}
