import { downloadUrl, externalLinks, validId } from './search'

export type AssetBreakdown = { image: number, audio: number, video: number, other: number }
export type CharacterAnalysis = {
    botType: 'single' | 'simulation' | 'multi'
    characterCount: number
    emotionsPerChar: number
    outfitsPerChar: number
    detectedNames: string[]
}

const EMOTION_RE = /\b(?:smile|smiling|happy|joy|laugh|grin|angry|mad|furious|sad|cry|crying|tear|weep|shy|blush|embarrass\w*|fluster\w*|surpris\w*|shock\w*|fear|scare\w*|nervous|anxious|worr\w*|smug|wink|pout\w*|annoy\w*|bored|tired|sleep\w*|confus\w*|think\w*|neutral|nutral|default|normal|love|affection\w*|playful|serious|stern|cold|calm|relief|disgust\w*|jealous|coy|cute|admir\w*|lonely|excited|proud|guilty|tired|yawn|panick\w*|glare|tease|teasing|sulky)\b|(?:미소|웃음|기쁨|행복|화남|분노|슬픔|울음|눈물|부끄|수줍|당황|놀람|공포|불안|짜증|무표정|진지|사랑|졸림|피곤|경멸|질투|도발|당당|머쓱|멍함|삐짐|활짝)/i
const OUTFIT_RE = /\b(?:uniform|school|casual|swim\w*|bikini|pajama\w*|sleepwear|dress|maid|suit|gym|sport\w*|winter|summer|coat|hoodie|apron|wedding|kimono|hanbok|armor|battle|lingerie|underwear|nude|naked|towel|bath|bunny|nurse|office|formal|party|date|outfit\w*|costume\w*|clothes|bikini|tracksuit|jersey|robe|cloak|tuxedo|bikini|apron)\b|(?:교복|사복|수영복|비키니|잠옷|파자마|드레스|메이드|정장|체육복|겨울복|여름복|코트|후드|앞치마|웨딩|기모노|한복|갑옷|전투복|속옷|알몸|수건|목욕|바니|간호사|오피스|데이트복|의상|복장|코스튬)/i
const SIM_TAG_RE = /^(?:simulation|rpg|world|sandbox|strategy|simulator|시뮬|시뮬레이션|월드|세계관|텍스트rpg)$/i
const MULTI_TAG_RE = /^(?:multiple-characters|multiple|group|harem|reverse-harem|multi|다인|하렘|역하렘|그룹)$/i

function analyzeBot(
    name: string,
    tags: string[],
    notes: string,
    rawAssets: Record<string, unknown>[],
    loreEntries: unknown[]
): CharacterAnalysis {
    const cleanNames = rawAssets
        .map(a => typeof a.name === 'string' ? a.name.trim() : '')
        .filter(Boolean)

    // Group asset names by character prefix (e.g. "Alice_smile", "Bob_casual_angry", "YoonGaram angry")
    const groups = new Map<string, { emotions: Set<string>, outfits: Set<string>, total: number }>()
    for (const raw of cleanNames) {
        const tokens = raw.split(/[_\-\s/]+/).filter(Boolean)
        const first = tokens[0] || ''
        const rest = tokens.slice(1).join(' ')
        // Treat first token as character prefix only if it's not itself an emotion/outfit/generic keyword
        const isCharPrefix = tokens.length >= 2
            && first.length >= 2 && first.length <= 24
            && !/^(?:bg|background|cg|event|ui|icon|img|image|asset|sprite|face|emo|emotion|ch|char|c\d+|\d+)$/i.test(first)
            && !EMOTION_RE.test(first) && !OUTFIT_RE.test(first)
        const key = isCharPrefix ? first.toLowerCase() : '__main__'
        let g = groups.get(key)
        if (!g) { g = { emotions: new Set(), outfits: new Set(), total: 0 }; groups.set(key, g) }
        g.total++
        const target = isCharPrefix ? rest : raw
        const em = target.match(EMOTION_RE)
        if (em) g.emotions.add(em[0].toLowerCase())
        const of = target.match(OUTFIT_RE)
        if (of) g.outfits.add(of[0].toLowerCase())
    }

    // Keep character groups that appear at least twice (reduces noise from one-off event CGs)
    const charGroups = [...groups.entries()].filter(([k, v]) => k !== '__main__' && v.total >= 2)
    const hasSimTag = tags.some(t => SIM_TAG_RE.test(t.trim())) || /시뮬|simulator|rpg/i.test(name)
    const hasMultiTag = tags.some(t => MULTI_TAG_RE.test(t.trim()))

    // Estimate character count from asset prefixes, or fallback to 1 (or >1 for multi/sim)
    let characterCount = charGroups.length >= 2 ? charGroups.length : 1
    if (characterCount === 1 && (hasMultiTag || hasSimTag)) {
        // Count distinct character-like lore entries if available
        const loreChars = loreEntries.filter(e => {
            if (!e || typeof e !== 'object') return false
            const n = String((e as Record<string, unknown>).name || (e as Record<string, unknown>).comment || '')
            return /(?:character|npc|인물|캐릭터|프로필|profile)/i.test(n)
        }).length
        if (loreChars >= 2) characterCount = Math.min(loreChars, 20)
        else if (hasMultiTag) characterCount = 2
    }

    const botType: CharacterAnalysis['botType'] = hasSimTag
        ? 'simulation'
        : (characterCount >= 2 || hasMultiTag) ? 'multi' : 'single'

    const activeGroups = charGroups.length ? charGroups.map(([, v]) => v) : [...groups.values()]
    const totalEmotions = activeGroups.reduce((s, g) => s + g.emotions.size, 0)
    const totalOutfits = activeGroups.reduce((s, g) => s + g.outfits.size, 0)
    const divisor = Math.max(1, charGroups.length || 1)
    const emotionsPerChar = totalEmotions > 0
        ? Math.max(1, Math.round(totalEmotions / divisor))
        : (rawAssets.filter(a => String(a.type || '').toLowerCase() === 'emotion').length > 0
            ? Math.round(rawAssets.filter(a => String(a.type || '').toLowerCase() === 'emotion').length / divisor)
            : 0)
    const outfitsPerChar = totalOutfits > 0 ? Math.max(1, Math.round(totalOutfits / divisor)) : 0
    const detectedNames = charGroups.slice(0, 8).map(([k]) => k)

    return { botType, characterCount, emotionsPerChar, outfitsPerChar, detectedNames }
}

// Only requested by the user. Never put a response body, prompts or assets into the library.
export function summarizeCard(json: unknown) {
    const card = json as { spec?: string, data?: Record<string, unknown>, name?: unknown }
    const data = card?.data && typeof card.data === 'object' && (!card.spec || ['chara_card_v2', 'chara_card_v3'].includes(card.spec))
        ? card.data
        : (typeof card?.name === 'string' ? card as Record<string, unknown> : null)
    if (!data || typeof data.name !== 'string') throw Error('format')
    const text = (s: unknown) => typeof s === 'string' ? s : ''
    const array = (v: unknown) => Array.isArray(v) ? v : []
    const notes = text(data.creator_notes).slice(0, 12000)
    const lore = data.character_book as { entries?: unknown[] }
    const rawAssets = array(data.assets).filter((a): a is Record<string, unknown> => !!a && typeof a === 'object' && typeof a.type === 'string' && a.type !== 'icon')
    const assetBreakdown: AssetBreakdown = { image: 0, audio: 0, video: 0, other: 0 }
    const assetNames: string[] = []
    const seenNames = new Set<string>()
    for (const a of rawAssets) {
        const ext = text(a.ext).toLowerCase()
        const kind = text(a.type).toLowerCase()
        if (['mp3', 'wav', 'ogg', 'flac', 'm4a'].includes(ext) || kind === 'audio') {
            assetBreakdown.audio++
        } else if (['mp4', 'webm', 'mov'].includes(ext) || kind === 'video') {
            assetBreakdown.video++
        } else if (['png', 'webp', 'jpg', 'jpeg', 'gif', 'avif', 'svg'].includes(ext) || ['emotion', 'background', 'x-risu-asset', 'image', 'user_icon'].includes(kind)) {
            assetBreakdown.image++
        } else {
            assetBreakdown.other++
        }
        const name = text(a.name).trim().slice(0, 60)
        if (name && !seenNames.has(name) && assetNames.length < 30) {
            seenNames.add(name)
            assetNames.push(name)
        }
    }
    const tags = array(data.tags).filter(tag => typeof tag === 'string').slice(0, 32) as string[]
    const loreEntries = array(lore?.entries)
    const analysis = analyzeBot(data.name.slice(0, 140), tags, notes, rawAssets, loreEntries)
    return {
        name: data.name.slice(0, 140),
        creator: text(data.creator).slice(0, 140),
        version: text(data.character_version).slice(0, 70),
        tags,
        notes, links: externalLinks(notes),
        assets: rawAssets.length,
        assetBreakdown,
        assetNames,
        analysis,
        lore: loreEntries.length,
        greetings: array(data.alternate_greetings).length + (data.first_mes ? 1 : 0)
    }
}

async function inflateRaw(bytes: Uint8Array): Promise<string> {
    if (typeof DecompressionStream === 'undefined') throw Error('format')
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return await new Response(stream).text()
}

async function fetchRange(url: string, start: number, end: number, signal: AbortSignal): Promise<Uint8Array> {
    const res = await fetch(url, {
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        headers: { Range: `bytes=${start}-${end}` },
        signal,
    })
    if (res.status !== 206 && res.status !== 200) throw Error(String(res.status))
    return new Uint8Array(await res.arrayBuffer())
}

// Reads ONLY card.json from a .charx (ZIP) archive via HTTP Range requests without downloading image assets.
async function loadCharxOverview(id: string, signal: AbortSignal) {
    const url = downloadUrl(id, 'dynamic') + '?cors=true'
    const head = await fetch(url, {
        method: 'HEAD',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal,
    })
    if (!head.ok) throw Error(String(head.status))
    const total = Number(head.headers.get('content-length') || 0)
    if (!Number.isFinite(total) || total < 22) throw Error('format')

    const tailSize = Math.min(total, 65536)
    const tailStart = total - tailSize
    const tail = await fetchRange(url, tailStart, total - 1, signal)
    const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength)

    // Find End of Central Directory (0x06054b50)
    let eocd = -1
    for (let i = tail.length - 22; i >= 0; i--) {
        if (tailView.getUint32(i, true) === 0x06054b50) { eocd = i; break }
    }
    if (eocd < 0) throw Error('format')

    const cdSize = tailView.getUint32(eocd + 12, true)
    const cdOffset = tailView.getUint32(eocd + 16, true)
    // Support JPEG+ZIP polyglot CHARX files where a JPEG thumbnail is prepended before the ZIP archive.
    const eocdAbs = tailStart + eocd
    const zipBase = Math.max(0, eocdAbs - cdSize - cdOffset)
    const realCdOffset = zipBase + cdOffset
    if (!cdSize || cdSize > 4 * 1024 * 1024 || realCdOffset + cdSize > total) throw Error('format')

    let cd: Uint8Array
    if (realCdOffset >= tailStart && realCdOffset + cdSize <= total) {
        cd = tail.subarray(realCdOffset - tailStart, realCdOffset - tailStart + cdSize)
    } else {
        cd = await fetchRange(url, realCdOffset, realCdOffset + cdSize - 1, signal)
    }
    const cdView = new DataView(cd.buffer, cd.byteOffset, cd.byteLength)
    const decoder = new TextDecoder()

    let pos = 0
    while (pos + 46 <= cd.length) {
        if (cdView.getUint32(pos, true) !== 0x02014b50) break
        const method = cdView.getUint16(pos + 10, true)
        const compSize = cdView.getUint32(pos + 20, true)
        const nameLen = cdView.getUint16(pos + 28, true)
        const extraLen = cdView.getUint16(pos + 30, true)
        const commentLen = cdView.getUint16(pos + 32, true)
        const localOffset = zipBase + cdView.getUint32(pos + 42, true)
        const name = decoder.decode(cd.subarray(pos + 46, pos + 46 + nameLen))
        if (name === 'card.json') {
            if (compSize > 4 * 1024 * 1024 || (method !== 0 && method !== 8)) throw Error('size')
            const end = Math.min(total - 1, localOffset + 30 + nameLen + 512 + compSize - 1)
            const chunk = await fetchRange(url, localOffset, end, signal)
            if (chunk.length < 30) throw Error('format')
            const lv = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength)
            if (lv.getUint32(0, true) !== 0x04034b50) throw Error('format')
            const lNameLen = lv.getUint16(26, true)
            const lExtraLen = lv.getUint16(28, true)
            const dataStart = 30 + lNameLen + lExtraLen
            let payload: Uint8Array
            if (dataStart + compSize <= chunk.length) {
                payload = chunk.subarray(dataStart, dataStart + compSize)
            } else {
                payload = await fetchRange(url, localOffset + dataStart, localOffset + dataStart + compSize - 1, signal)
            }
            const jsonText = method === 0 ? decoder.decode(payload) : await inflateRaw(payload)
            return summarizeCard(JSON.parse(jsonText))
        }
        pos += 46 + nameLen + extraLen + commentLen
    }
    throw Error('format')
}

export async function loadOverview(id: string, signal: AbortSignal) {
    if (!validId(id)) throw Error('id')
    const response = await fetch(downloadUrl(id, 'json-v3') + '?cors=true', {
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal
    })
    if (!response.ok) {
        // CHARX-only cards return 400 on json-v3; fall back to Range-reading card.json from the dynamic ZIP.
        if (response.status === 400) {
            return await loadCharxOverview(id, signal)
        }
        throw Error(String(response.status))
    }
    // Some exports include embedded files. Cap work before parsing on mobile.
    const limit = 8 * 1024 * 1024
    const contentLength = Number(response.headers.get('content-length') || 0)
    if (contentLength > limit) {
        await response.body?.cancel().catch(() => {})
        try {
            return await loadCharxOverview(id, signal)
        } catch {
            throw Error('size')
        }
    }
    const reader = response.body?.getReader()
    if (!reader) throw Error('format')
    const decoder = new TextDecoder()
    let size = 0
    let content = ''
    while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > limit) {
            await reader.cancel()
            throw Error('size')
        }
        content += decoder.decode(value, { stream: true })
    }
    return summarizeCard(JSON.parse(content + decoder.decode()))
}
