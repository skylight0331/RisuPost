// The synthetic database of bench-db.mjs (same generator and seed), importable
// without running that benchmark. --chars/--chats/--msgs as there.
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d }
const CHARS = Number(opt('chars', '200')), CHATS = Number(opt('chats', '10')), MSGS = Number(opt('msgs', '100'))
let seed = 7
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const words = ['그녀는', '창밖을', '바라보았다', 'the', 'quiet', 'evening', 'light', '바람이', '불었다', 'and', 'nothing', 'moved', '"안녕"', '하고', '말했다.']
const sentence = (n) => Array.from({ length: n }, () => words[Math.floor(rnd() * words.length)]).join(' ')
export function buildDb() {
    const characters = []
    for (let c = 0; c < CHARS; c++) {
        const chats = []
        for (let h = 0; h < CHATS; h++) {
            const message = []
            for (let m = 0; m < MSGS; m++) {
                message.push({ role: m % 2 ? 'char' : 'user', data: sentence(20 + Math.floor(rnd() * 60)), chatId: `m-${c}-${h}-${m}`, time: 1700000000000 + m * 1000, saying: m % 2 ? `cha-${c}` : undefined })
            }
            chats.push({ id: `chat-${c}-${h}`, name: `Chat ${h + 1}`, message, note: '', localLore: [], lastDate: 1700000000000 + h, fmIndex: -1, hypaV3Data: { summaries: [] } })
        }
        characters.push({
            chaId: `cha-${c}`, name: `캐릭터 ${c}`, type: 'character', image: `assets/img${c}.png`, firstMessage: sentence(40), desc: sentence(300),
            personality: sentence(50), scenario: sentence(50), alternateGreetings: [sentence(30)], tags: ['bench'], chatPage: 0, chatFolders: [],
            emotionImages: [[`e${c}`, `assets/e${c}.png`]], additionalAssets: Array.from({ length: 20 }, (_, i) => [`a${i}`, `assets/c${c}a${i}.png`, 'png']),
            globalLore: Array.from({ length: 10 }, (_, i) => ({ key: `k${i}`, content: sentence(80), comment: '', mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false })),
            chats, lastInteraction: 1700000000000 + c,
        })
    }
    return {
        characters, botPresets: [{ id: 'p1', name: 'Default', temperature: 80, mainPrompt: sentence(200) }], botPresetsId: 0,
        modules: [{ id: 'mod-1', name: 'Mod', assets: Array.from({ length: 200 }, (_, i) => [`m${i}`, `assets/m${i}.webp`]) }],
        personas: [], pluginCustomStorage: {}, language: 'ko', temperature: 80,
    }
}
