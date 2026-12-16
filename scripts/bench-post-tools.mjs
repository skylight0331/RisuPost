// Opt-in integration test. Build with VITE_RISUPOST_TEST_HOOKS=1 and pass
// --app <directory containing dist>. No real provider, profile or saved chat.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { args, packr, RISUSAVE_MAGIC, startServer, shellLogin, writeDb, startBrowser, connect, shellInjection, rmrf, sleep } from './bench-lib.mjs'

const { opt, flag } = args()
const port = Number(opt('port', 7212))
const appRoot = path.resolve(opt('app', '.'))
const shots = opt('shots', '')
// Also cover the narrowest supported phone. A sticky status once covered
// the gallery reference button after starring an image on this viewport.
const smallPhone = flag('small')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'risupost-tools-'))
const source = '해가 기울 때 서쪽 문 앞에서 기다릴게.'
const message = Array.from({length: 80}, (_, i) => ({
    chatId: 'mid-' + i, role: i % 2 ? 'char' : 'user', time: 1700000000000 + i,
    data: i === 79 ? source : '정원에는 길고 조용한 비가 내렸다. ' + (i + 1)
}))
const character = {
    chaId: 'cha-test', name: '정원사 은서', type: 'character', image: '', firstMessage: 'Hi', desc: 'A gardener',
    personality: '', scenario: '', alternateGreetings: [], tags: [], chatPage: 0, chatFolders: [],
    emotionImages: [], additionalAssets: [], globalLore: [], customscript: [], triggerscript: [],
    chats: [{ id: 'chat-test', name: '유리 온실', message, note: '', localLore: [], lastDate: 1800000000000,
        fmIndex: -1, hypaV3Data: { summaries: [] } }], lastInteraction: 1800000000000,
}
const db = { characters: [character], botPresets: [], botPresetsId: 0, modules: [], enabledModules: [],
    username: 'private-persona-9217', personas: [], pluginCustomStorage: {}, language: 'ko', didFirstSetup: true,
    aiModel: 'echo_model', subModel: 'echo_model', echoDelay: 0, chatLoadInitialPages: 40, chatLoadAdditionalPages: 20, streamingDisplayOptimizationMode: 'off', usePlainFetch: true, zoomsize: 100,
    echoMessage: JSON.stringify({answer: '화면 크기를 110%로 제안합니다.', changes: [{ action: 'setting', field: 'zoomsize', value: 110 }], draft: '서쪽 문으로 갈게.'}),
    sdProvider: 'webui', webUiUrl: 'http://127.0.0.1:' + (port + 2),
}
const artCalls = [], completionCalls = []
const imageServer = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:' + port)
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    if (req.method === 'OPTIONS') { res.writeHead(204).end(); return }
    if (req.method !== 'POST' || !['/v1/completions', '/sdapi/v1/txt2img', '/sdapi/v1/img2img'].includes(req.url)) { res.writeHead(400).end(); return }
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) body += chunk
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/v1/completions') {
        completionCalls.push(JSON.parse(body))
        res.end(JSON.stringify({ choices: [{ text: JSON.stringify({ answer: '자료 범위 확인 완료' }) }] }))
        return
    }
    artCalls.push(JSON.parse(body))
    res.end(JSON.stringify({images: ['iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=']}))
})
let server, browser, page
const errors = []
const current = 'globalThis.__risupostTest.DBState.db'
const room = current + '.characters[0].chats[0]'
const visible = 'document.querySelector(".rp-panel:not([hidden])")'
async function ready(condition, attempts = 180) {
    for (let i = 0; i < attempts; i++) {
        if (await page.evaluate(condition, 5000).catch(() => false)) return
        await sleep(100)
    }
    throw new Error('Timed out ' + condition + '\n' + await page.evaluate('(document.querySelector(".rp-tools")?.innerText || document.body.innerText).slice(-750)'))
}
function textButton(text, selector = 'button,[role=menuitem]') {
    return '[...document.querySelectorAll(' + JSON.stringify(selector) + ')].find(b=>b.getClientRects().length && b.innerText.trim().includes(' + JSON.stringify(text) + '))'
}
async function press(ref) {
    await ready('!!(' + ref + ')')
    // Classic slides the sidebar open during first paint. Wait for the
    // actual hit target and stable coordinates instead of clicking the gap.
    const point = '(() => { const e=' + ref + '; if (!e) return; e.scrollIntoView({block:"nearest"}); const r=e.getBoundingClientRect(); const x=r.left+r.width/2,y=r.top+r.height/2; return e.contains(document.elementFromPoint(x,y)) ? {x,y} : null })()'
    let last = null, stable = false
    for (let i=0; i<60; i++) {
        const next = await page.evaluate(point)
        if (last && next && last.x === next.x && last.y === next.y) { stable = true; break }
        last = next
        await sleep(65)
    }
    if (!stable) throw new Error('No stable hit target: ' + ref)
    const { x, y } = last
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    for (const type of ['mousePressed','mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, x, y })
    await sleep(160)
}
async function fill(selector, text) {
    const ref = visible + '.querySelector(' + JSON.stringify(selector) + ')'
    await ready('!!' + ref)
    await page.evaluate('(() => {const el=' + ref + ';el.value=' + JSON.stringify(text) + ';el.dispatchEvent(new Event("input",{bubbles:true}));})()')
    await sleep(100)
}
async function shot(name) {
    await sleep(350)
    const overflow = await page.evaluate('Array.from(document.querySelectorAll(".rp-panel:not([hidden]), .rp-panel:not([hidden]) .studio, .pm-body, .pm-content")).some(p => p.scrollWidth > p.clientWidth + 2)')
    if (overflow) errors.push('Horizontal overflow: ' + name)
    const clipped = await page.evaluate(`(() => {
        const a = document.querySelector('.rp-panel:not([hidden]) .assistant')
        if (!a || innerHeight <= 520) return false
        const submit = a.querySelector('.composer .input button')
        const bar = a.querySelector('.modes')
        const bounds = a.closest('.rp-panel').getBoundingClientRect()
        return !!submit && (submit.getBoundingClientRect().bottom > bounds.bottom + 2 ||
            bar.getBoundingClientRect().top < bounds.top - 2)
    })()`)
    if (clipped) errors.push('Assistant input or mode switch clipped: ' + name)
    if (!shots) return
    fs.mkdirSync(shots, { recursive: true })
    const r = await page.send('Page.captureScreenshot', {format:'png'})
    fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(r.data, 'base64'))
}
const button = text => press(textButton(text, '.rp-tools button'))
const check = text => ready(visible + '.innerText.includes(' + JSON.stringify(text) + ')')
const viewport = (width, height) => page.send('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:width < 500})
async function openChat() {
    await ready('!!globalThis.__risupostTest && document.body.innerText.includes("정원사 은서")')
    await sleep(800)
    if (!await page.evaluate('document.body.innerText.includes(' + JSON.stringify(source) + ')')) {
        await page.evaluate('(() => {const el=document.querySelector("button[data-cha-id=cha-test],.nu-continue button") ?? [...document.querySelectorAll("*")].find(e=>e.offsetParent && e.innerText?.trim()==="정원사 은서"); (el.closest("button,[role=button],a")||el).click()})()')
    }
    await ready('document.body.innerText.includes(' + JSON.stringify(source) + ')')
    await sleep(700)
}
async function tools() {
    await press('[...document.querySelectorAll("[data-post-assistant]")].find(el=>el.getClientRects().length)')
    await check('무엇을 도와')
}
async function closeTool() {
    if (!await page.evaluate('!!document.querySelector(".rp-tools")')) return
    await press('document.querySelector(".rp-head button")')
    await ready('!document.querySelector(".rp-tools")')
}
async function openTool(name) {
    await closeTool()
    await press('document.querySelector(".plugin-compat-items-stretch button[aria-label=menu]")')
    await press(textButton(name, '[role=menuitem]'))
    await ready('!!' + visible)
    assert.equal(await page.evaluate('!!document.querySelector(".rp-tabs")'), false)
}
async function memoryPage(name) {
    const link = key => '[...document.querySelectorAll(".pm-frame nav button[data-page=' + key +
        ']")].find(el => el.getClientRects().length)'
    if (!await page.evaluate('!!' + link(name))) {
        const parent = ({ search: 'cards', review: 'cards', people: 'chapters', story: 'chapters', receipt: 'preview' })[name]
        if (parent) await press(link(parent))
    }
    await press(link(name))
    await ready('!!document.querySelector(".pm-body[data-page=' + name + ']")')
}
async function byFile() {
    await viewport(...(smallPhone ? [320,568] : [390,840]))
    const composer = 'document.querySelector(".text-input-area")'
    const bot = current + '.characters[0]'
    const writing = async value => page.evaluate('(() => {const el=' + composer + ';el.value=' + JSON.stringify(value) + ';el.dispatchEvent(new Event("input",{bubbles:true}));})()')
    async function transfer() {
        await press('document.querySelector(".plugin-compat-items-stretch button[aria-label=menu]")')
        await press(textButton('파일로 이어가기','[role=menuitem]'))
        await check('암호화 파일 만들기')
    }
    await page.send('Browser.setDownloadBehavior', {behavior:'allow', downloadPath:temp})
    await ready('!!' + composer)
    await writing('옮길 초안')
    await transfer()
    await press('document.querySelector(".transfer input[type=checkbox]")')
    await shot('file-export')
    await button('암호화 파일 만들기')
    const key = 'document.querySelector("[data-testid=offline-key]")'
    await ready('!!' + key)
    const code = await page.evaluate(key + '.textContent')
    assert.match(code, /^[0-9A-F-]{39}$/)
    await button('대화 파일 저장')
    await button('열쇠 QR')
    await ready('!!document.querySelector(".transfer img")?.naturalWidth')
    const downloaded = () => fs.readdirSync(temp).find(n=>n.endsWith('.risuchat'))
    for (let i=0; i<50 && !downloaded(); i++) await sleep(100)
    assert.ok(downloaded(), 'Encrypted export did not download')
    const copy = path.join(temp, downloaded())
    const bytes = fs.readFileSync(copy)
    assert.ok(!bytes.includes(source) && !bytes.includes(code), 'Plaintext or key leaked into file')
    await press('document.querySelector(".rp-head button")')
    await writing('남겨 둘 초안')
    await transfer()
    await button('이어받기')
    const {root} = await page.send('DOM.getDocument')
    const {nodeId} = await page.send('DOM.querySelector', { nodeId:root.nodeId, selector:'.transfer input[type=file]' })
    await page.send('DOM.setFileInputFiles', {nodeId, files:[copy]})
    await fill('input[type=password]', 'wrong')
    await button('내용 확인')
    await check('열쇠가 맞는지')
    assert.equal(await page.evaluate(bot+'.chats.length'), 1)
    await fill('input[type=password]', code)
    await button('내용 확인')
    await check('새 대화로 이어받기')
    await shot('file-preview')
    await button('새 대화로 이어받기')
    await ready('!' + visible + ' && ' + bot + '.chats.length === 2 && ' + bot + '.chatPage === 1 && ' + composer + '?.value === "옮길 초안"')
    const second = bot + '.chats[1]'
    assert.equal(await page.evaluate(second+'.message[79].data'),source)
    assert.notEqual(await page.evaluate(second+'.message[79].chatId'),'mid-79')
    if (!flag('file-only')) {
        assert.equal(await page.evaluate(second+'.postMemory.cards[0].title'), '열쇠')
        assert.equal(await page.evaluate(second+'.postMemory.reviewed.id===' + second + '.message[23].chatId'),true)
        assert.equal(await page.evaluate('!!'+second+'.postArt'),false)
    }
    await page.evaluate('(async()=>{const {globalApi} = await __risupostTest.golden();globalApi.changeChatTo("chat-test");await globalApi.flushSaves()})()')
    await ready(composer+'.value === "남겨 둘 초안"')
    await page.send('Page.reload')
    await sleep(900)
    await openChat()
    await ready(bot+'.chats.length === 2')
    await page.evaluate('(async()=>{const {globalApi} = await __risupostTest.golden();globalApi.changeChatTo(1)})()')
    await ready(composer+'?.value === "옮길 초안" && '+second+'.message[79]?.data === '+JSON.stringify(source))
    console.log('File transfer: wrong key refused, independent chat and both drafts restored after reload.')
}
try {
    await new Promise((resolve,reject) => imageServer.once('error',reject).listen(port+2,'127.0.0.1',resolve))
    server = await startServer({port, data: path.join(temp, 'db'), appRoot})
    await writeDb(port, await shellLogin(port, server.shellToken), Buffer.concat([RISUSAVE_MAGIC, packr().pack(db)]))
    browser = await startBrowser({cdpPort: port+1, profile: path.join(temp, 'profile'),
        // Only --meaning exercises the explicit public download button.
        extraArgs: flag('meaning') ? [
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE huggingface.co, EXCLUDE *.huggingface.co, EXCLUDE *.hf.co',
        ] : [] })
    page = await connect((await browser.pageTarget()).webSocketDebuggerUrl)
    await page.send('Runtime.enable')
    page.on('Runtime.exceptionThrown', ({exceptionDetails:e}) => errors.push(e.exception?.description ?? e.text))
    page.on('Page.javascriptDialogOpening', ({type}) => {
        if (type !== 'beforeunload') errors.push('Unexpected dialog: ' + type)
        page.send('Page.handleJavaScriptDialog', { accept: type === 'beforeunload' }).catch(() => {})
    })
    await page.send('Page.enable')
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: shellInjection(server.shellToken) +
        (opt('ui', 'new') === 'classic' ? ';localStorage.setItem("risupost-ui-mode","classic")' : '') })
    await viewport(1280, 860)
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/' })
    if (!flag('file-only')) {
        await ready('!!globalThis.__risupostTest && document.body.innerText.includes("정원사 은서")')
        await press(textButton('AI 도우미', 'button'))
        await check('무엇을 도와')
        assert.equal(await page.evaluate('!!document.querySelector(".rp-tabs button:nth-child(2)")'), false)
        await button('앱에서 찾기')
        await fill('textarea','초안과 함께 넘기기')
        await press('document.querySelector(".rp-tools [aria-label=검색]")')
        await check('입력하던 문장')
        await shot('home-search')
        await press('document.querySelector(".rp-head button")')
        await ready('!document.querySelector(".rp-tools")')
        console.log('Assistant works from Home without an active conversation')
    }
    await openChat()
    if (!flag('file-only')) {
    await tools()
    await shot('assistant')
    await button('성능 점검')
    await check('이번 실행 시간')
    const display = current + '.chatLoadInitialPages'
    await shot('performance')
    await button('추천 설정 보기')
    await check('수정안 검토')
    assert.equal(await page.evaluate(display), 40)
    await button('3건 적용')
    await check('저장했습니다')
    assert.equal(await page.evaluate(display), 20)
    assert.equal(await page.evaluate(current+'.streamingDisplayOptimizationMode'), 'strong')
    await button('되돌리기')
    await check('되돌렸습니다')
    assert.equal(await page.evaluate(display), 40)
    console.log('Offline performance review, apply and undo OK')
    await button('앱에서 찾기')
    await fill('textarea','PostMemory')
    await press('document.querySelector(".rp-tools [aria-label=검색]")')
    await check('PostMemory')
    await fill('textarea','{{getvar::door}}')
    await press('document.querySelector(".rp-tools [aria-label=\\"검색\\"]")')
    await check('CBS · getvar')
    await press('Array.from(document.querySelectorAll(".rp-tools summary")).find(e => e.innerText.includes("CBS · getvar"))')
    await check('{{getvar::variableName}}')
    await shot('syntax')
    await button('대화')
    await page.evaluate(current + '.echoDelay=2')
    await fill('textarea','화면 크기를 110%로 바꿔 줘')
    await press('document.querySelector(".rp-tools [aria-label=\\"질문 보내기\\"]")')
    await press('document.querySelector(".rp-head button")')
    await button('계속 기다리기')
    await check('수정안 검토')
    await page.evaluate(current + '.echoDelay=0')
    await shot('proposal')
    assert.equal(await page.evaluate(current+'.zoomsize'),100)
    await button('1건 적용')
    await check('저장했습니다')
    assert.equal(await page.evaluate(current+'.zoomsize'),110)
    await button('되돌리기')
    await check('되돌렸습니다')
    assert.equal(await page.evaluate(current+'.zoomsize'),100)
    console.log('Assistant: offline help, model proposal, guarded apply and undo OK')

    // A real legacy completion request, captured on loopback. Both Jinja
    // substitutions and stop strings could otherwise expose the active names.
    const completion = {
        subModel: 'ooba', aiModel: 'ooba', textgenWebUIBlockingURL: db.webUiUrl,
        instructChatTemplate: 'jinja', localStopStrings: ['private-sentinel {{char}} {{user}}'],
        JinjaTemplate: '{{ risu_char }}|{{ risu_user }}|{% for message in messages %}{{ message.content }}{% endfor %}',
        reverseProxyOobaArgs: {},
    }
    await page.evaluate('Object.assign(' + current + ',' + JSON.stringify(completion) + '), true')
    await fill('textarea', '기기 간 동기화는 어떻게 해?')
    await press('document.querySelector(".rp-tools [aria-label=\\"질문 보내기\\"]")')
    await check('자료 범위 확인 완료')
    assert.equal(completionCalls.length, 1)
    assert.match(completionCalls[0].prompt, /^Assistant\|User\|/)
    assert.match(completionCalls[0].prompt, /기기 간 동기화는 어떻게 해/)
    assert.ok(completionCalls[0].stop.includes('User:'))
    const sent = JSON.stringify(completionCalls)
    for (const secret of [db.username, character.name, source, character.desc, 'private-sentinel']) {
        assert.equal(sent.includes(secret), false, 'guide-only prompt contains private source ' + secret)
    }
    console.log('Assistant: guides-only legacy completion kept both names, text and custom stops private')
    const create = {
        answer: '도서관 사서를 제안합니다.',
        changes: [{ action: 'newCharacter', name: '도서관 사서', desc: 'Books', firstMessage: '어서 와.' }],
    }
    await page.evaluate('Object.assign(' + current + ',' + JSON.stringify({
        subModel: 'echo_model', aiModel: 'echo_model', echoMessage: JSON.stringify(create),
    }) + '), true')
    await fill('textarea', '사서 캐릭터 만들어 줘')
    await press('document.querySelector(".rp-tools [aria-label=\\"질문 보내기\\"]")')
    await check('수정안 검토')
    await button('1건 적용')
    await check('저장했습니다')
    assert.equal(await page.evaluate(current+'.characters[1]?.name'), '도서관 사서')
    const createdId = await page.evaluate(current+'.characters[1].chaId')
    await button('되돌리기')
    await check('되돌렸습니다')
    assert.equal(await page.evaluate(current+'.characters.length'), 1)
    assert.equal(await page.evaluate(current+'.characterOrder.includes('+JSON.stringify(createdId)+')'), false)
    console.log('Assistant: character creation and undo after save OK')
    await openTool('PostMemory')
    await check('이 채팅에 균형 적용')
    await shot('memory')
    await button('이 채팅에 균형 적용')
    await page.evaluate(room + '.bookmarks = ["mid-79"]')
    await button('긴 대화 한 번에 정리')
    await button('전체에서 찾기')
    await check('검토함에 담기')
    await shot('sweep')
    assert.equal(await page.evaluate(room+'.postMemory?.pending?.length ?? 0'), 0)
    await page.evaluate(room + '.bookmarks = []')
    await memoryPage('settings')
    await check('이야기 흐름 자동 회상')
    await shot('preferences')
    await memoryPage('chapters')
    await check('이 장을 줄거리로 저장')
    await shot('chapters')
    await press(textButton('이 장을 줄거리로 저장', '.pm-frame summary'))
    await button('원문으로 초안 만들기')
    await check('과거 사건 기록')
    await button('취소')
    await memoryPage('home')
    await button('직접 쓰기')
    await fill('input[aria-label=제목]', '열쇠')
    await fill('textarea','유리 온실 열쇠는 은서가 보관한다.')
    await press('document.querySelector(".rp-head button")')
    await press(textButton('계속 쓰기', '.rp-tools button'))
    assert.equal(await page.evaluate(visible + '.querySelector("textarea").value'), '유리 온실 열쇠는 은서가 보관한다.')
    await button('기억 저장')
    await check('열쇠는')
    await button('변경 기록')
    await fill('textarea','열쇠는 서쪽 문 경비에게 맡겼다.')
    await button('기억 저장')
    await check('변경 이력')
    await press(textButton('변경 이력', '.rp-tools summary'))
    await shot('timeline')
    assert.equal(await page.evaluate(room+'.postMemory.cards.length'), 2)
    await page.evaluate(current + '.echoMessage = "[]"')
    await button('AI로 정리')
    await button('순서대로 정리')
    await check('기억 후보 찾기')
    await page.evaluate('(() => {const e=' + visible + '.querySelector(\'select[aria-label="요청 한도"]\'); e.selectedIndex=1; e.dispatchEvent(new Event("change",{bubbles:true}))})()')
    await check('2회 요청')
    await shot('forward')
    await button('기억 후보 찾기')
    await check('여기까지 확인')
    await button('여기까지 확인')
    await check('정리한 위치를 저장했습니다')
    assert.equal(await page.evaluate(current+'.characters.length'), 1)
    assert.equal(await page.evaluate(current+'.characterOrder.includes('+JSON.stringify(createdId)+')'), false)
    assert.equal(await page.evaluate(room+'.postMemory.reviewed.id'), 'mid-23')
    await viewport(...(smallPhone ? [320,568] : [390,844]))
    await check('최근 대화')
    await button('과거 사건 보충')
    await check('기억에 연결한 답변')
    const goToReply = async n => {
        await fill('input[aria-label="답변 번호"]', String(n))
        await press(visible + '.querySelector(\'form button[type="submit"]\')')
        await ready('!!' + visible + '.querySelector(\'input[aria-label="사건 선택 #' + n + '"]\')')
    }
    await goToReply(76)
    await shot('event-jump')
    await goToReply(2)
    await press(visible + '.querySelector(\'input[aria-label="사건 선택 #2"]\')')
    await check('기기에서 사건 추리기')
    await shot('events')
    await button('기기에서 사건 추리기')
    await check('일괄 승인')
    await button('일괄 승인')
    await check('되돌리기')
    assert.equal(await page.evaluate(room+'.postMemory.cards.at(-1).pastEvent'), true)
    assert.equal(await page.evaluate(room+'.postMemory.cards.at(-1).sources[0].id'), 'mid-1')
    assert.equal(await page.evaluate(room+'.postMemory.reviewed.id'), 'mid-23')
    await button('방금 승인한 항목')
    await check('일괄 승인')
    await button('검토함 비우기')
    await button('후보 전체 비우기 확인')
    await button('최근 대화')
    assert.equal(await page.evaluate(room+'.postMemory.cards.length'), 2)
    const proposal = [{ kind: 'promise', title: '기다릴 곳', text: '해 질 무렵 서쪽 문 앞에서 기다린다.',
        keywords: ['만날 곳'], people: ['은서'], phase: 'open', evidence: [{ turn: 80, quote: source }] }]
    await page.evaluate(current + '.echoMessage = ' + JSON.stringify(JSON.stringify(proposal)))
    await button('기억 후보 찾기')
    await check('원문 대조 필요')
    await check('후보 더 찾기')
    assert.equal(await page.evaluate(visible + '.innerText.includes("일괄 승인")'), false)
    assert.equal(await page.evaluate(visible + '.querySelector(".pm-quote[open] p")?.innerText'), source)
    await shot('review')
    if (smallPhone) {
        const visibleSave = await page.evaluate('(() => {const e = ' + visible +
            '.querySelector(".pm-proposal .rp-primary"); const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left+r.width/2, r.top+r.height/2))})()')
        assert.equal(visibleSave, true, 'Review action should be visible without scrolling on a short first quote')
    }
    assert.equal(await page.evaluate(room+'.postMemory.pending[0].sources[0].span[1]'),source.length)
    await button('확인 후 저장')
    assert.equal(await page.evaluate(room+'.postMemory.cards.length'), 3)
    await memoryPage('people')
    await check('이 인물 시점으로')
    await shot('people')
    await memoryPage('cards')
    await button('직접 쓰기')
    await fill('input[aria-label=제목]', '편지')
    await fill('textarea', '당근색 우표가 붙어 있었다.')
    await press(textButton('등장인물 · 시간', '.rp-tools summary'))
    await fill('input[placeholder*="비우면"]', '은서')
    await fill('details input[maxlength="100"]','봄비가 내린 날')
    await press(textButton('장 제목 · 장소', '.rp-tools summary'))
    await fill('.pm-field-grid input', '온실의 편지')
    await shot('editor')
    await button('기억 저장')
    await check('현재 시점에서는')
    await memoryPage('story')
    await check('누구의 시점')
    await shot('story')
    const select = async (name, value) => page.evaluate('(() => {const el=' + visible + '.querySelector(' +
        JSON.stringify('select[aria-label="' + name + '"]') + '); el.value=' + JSON.stringify(value) +
        '; el.dispatchEvent(new Event("change",{bubbles:true}))})()')
    await select('시점 선택', '은서')
    await ready(room+'.postMemory.viewpoint === "은서"')
    await memoryPage('preview')
    await fill('input[aria-label="회상 질문"]', '편지')
    await button('미리 보기')
    await check('당근색')
    await button('공유 기억만')
    await ready('!' + room + '.postMemory.viewpoint')
    await button('미리 보기')
    await ready('!' + visible+'.innerText.includes("당근색")')
    if (flag('meaning')) {
        // Explicit opt-in: downloads and verifies the pinned public model.
        await press(textButton('기기 내 의미 검색', '.rp-tools summary'))
        assert.equal(await page.evaluate(visible + '.querySelector(\'select[aria-label="의미 검색 범위"]\').value'), 'preview')
        await button('모델 받기')
        await ready(visible + '.innerText.includes("준비됨") || ' + visible + '.innerText.includes("일반 검색 사용 중")', 3600)
        await shot('meaning')
        await check('준비됨')
        assert.equal(await page.evaluate('Object.values(JSON.parse(localStorage.getItem("risupost.postmemory.meaning.v1")))[0]'), 'preview')
        await fill('input[aria-label="회상 질문"]', '어느 방향의 입구에서 만날까?')
        await button('미리 보기')
        await check('의미가 비슷함')
        await shot('meaning-results')
        await button('강한 단서만')
        await check('넓게 보기')
        await button('넓게 보기')
        await check('의미가 비슷함')
        await press(textButton('기기 내 의미 검색', '.rp-tools summary'))
        await press(textButton('저장 위치와 삭제', '.rp-tools summary'))
        await button('모델과 전체 색인 삭제')
        await button('삭제 확인')
        await ready('!localStorage.getItem("risupost.postmemory.meaning.v1")')
        await check('모델 받기')
        assert.equal(await page.evaluate(room+'.postMemory.cards.length'), 4)
        console.log('On-device multilingual search: model, preview and removal OK')
    }
    console.log('Review queue, atomic approval/undo, story, viewpoint and preview OK')
    await fill('input[aria-label="회상 질문"]', '열쇠')
    await button('미리 보기')
    await check('경비에게 맡겼다')
    assert.equal(await page.evaluate(visible+'.innerText.includes("은서가 보관한다")'), false)
    await shot('preview')
    await button('이 질문에 연결')
    await ready(visible + '.querySelector(\'textarea[aria-label="연결할 질문"]\')?.value === "열쇠"')
    const learned = '어느 수호자를 찾아가야 하지?'
    await fill('textarea[aria-label="연결할 질문"]', learned)
    await shot('correction')
    await button('기억 저장')
    await ready(room+'.postMemory.cards[1].recallQuestions?.length === 1')
    await memoryPage('preview')
    await fill('input[aria-label="회상 질문"]', learned)
    await button('미리 보기')
    await check('직접 연결한 질문')
    await check('경비에게 맡겼다')
    await shot('learned')
    await fill('input[aria-label="회상 질문"]', '서쪽')
    await button('미리 보기')
    await check('회상 제외')
    await button('회상 제외')
    await check('원문은 대화에 남아요')
    await shot('excluded')
    assert.equal(await page.evaluate(room+'.postMemory.excluded.includes("mid-79")'), true)
    assert.equal(await page.evaluate(room+'.message[79].data'), source)
    await button('실행 취소')
    await check('회상 제외')
    assert.equal(await page.evaluate(room+'.postMemory.excluded.includes("mid-79")'), false)
    console.log('Past event review, cursor, original message and exclusion undo OK')
    await memoryPage('search')
    await check('서쪽 문')
    await shot('sources')
    await viewport(...(smallPhone ? [320,568] : [390,844]))
    await memoryPage('home')
    await check('이어지는 이야기')
    await shot('phone-memory')
    await openTool('삽화 만들기')
    await check('어떤 순간')
    await shot('phone-art')
    await fill('textarea','Rain over a glass greenhouse')
    await button('화풍과 연출')
    await shot('art-direction')
    await button('수채 동화')
    await button('화풍과 연출')
    await fill('input[inputmode=numeric]', '314159')
    await button('한 장 생성')
    await check('원본 저장')
    await ready('!!document.querySelector(".rp-tools img")?.naturalWidth')
    assert.equal(artCalls.length, 1)
    assert.equal(artCalls[0].seed, 314159)
    assert.match(artCalls[0].prompt, /watercolor/)
    assert.equal(await page.evaluate(room+'.message.at(-1).data'), source)
    await button('새 삽화')
    await fill('textarea', 'On the orchard path')
    await fill('input[type=number]', '78')
    await button('목록에 담기')
    await fill('textarea', 'By the west gate')
    await fill('input[type=number]', '79')
    await button('목록에 담기')
    await shot('phone-storyboard')
    await button('이 채팅에 목록 저장')
    await check('이 채팅에 저장했습니다')
    assert.equal(await page.evaluate(room+'.postArt.board.scenes.length'), 2)
    assert.equal(artCalls.length, 1)
    await closeTool()
    await tools()
    await shot('phone-assistant')
    await button('성능 점검')
    await shot('phone-performance')
    await button('추천 설정 보기')
    await check('수정안 검토')
    await shot('phone-tune')
    await press('document.querySelector(".rp-head button")')
    await ready('!!document.querySelector(".post-inline-art img")?.naturalWidth')
    console.log('Image attached. Reloading with the synthetic profile.')
    await page.send('Page.reload')
    await sleep(900)
    await openChat()
    await ready('!!document.querySelector(".post-inline-art img")?.naturalWidth')
    assert.equal(await page.evaluate(current+'.characters.length'), 1)
    assert.equal(await page.evaluate(current+'.characterOrder.includes('+JSON.stringify(createdId)+')'), false)
    assert.equal(await page.evaluate(room+'.postMemory.reviewed.id'), 'mid-23')
    assert.equal(await page.evaluate(room+'.postMemory.cards[0].title'), '열쇠')
    assert.equal(await page.evaluate(room+'.postArt.items[0].seed'), 314159)
    assert.equal(await page.evaluate(room+'.postMemory.cards[1].text'), '열쇠는 서쪽 문 경비에게 맡겼다.')
    assert.equal(await page.evaluate(room+'.postMemory.cards[3].chapter'), '온실의 편지')
    const questions = room+'.postMemory.cards[1].recallQuestions'
    assert.equal(await page.evaluate('Array.isArray(' + questions + ')'), true)
    assert.deepEqual(await page.evaluate('[...' + questions + ']'), [learned])
    console.log('Memory timeline and illustration: save, render and reload OK. No message modification.')
    await openTool('삽화 만들기')
    await check('어떤 순간')
    await button('장면 목록')
    await check('순서대로 생성')
    await button('순서대로 생성')
    await check('보관함에 저장한 삽화')
    await shot('gallery')
    await ready('!!document.querySelector(".rp-tools .compact img")?.naturalWidth')
    const thumbnail = await page.evaluate('document.querySelector(".rp-tools .compact img").getAttribute("src")')
    assert.ok(thumbnail.startsWith('/api/asset/' + Buffer.from('inlay_thumb/').toString('hex')), 'Missing direct thumbnail ' + thumbnail)
    assert.equal(artCalls.length, 3)
    assert.match(artCalls[1].prompt, /orchard/)
    assert.match(artCalls[2].prompt, /west gate/)
    assert.deepEqual(await page.evaluate(room+'.postArt.items.map(i => i.source.id)'), ['mid-79','mid-77','mid-78'])
    assert.equal(await page.evaluate('!!'+room+'.postArt.board'),false)
    console.log('Storyboard: two reviewed frames restored and rendered in order.')
    await press('document.querySelector(".gallery button")')
    await button('즐겨찾기')
    await check('이 채팅에 저장했습니다')
    const overlap = await page.evaluate(`(() => {
        const studio = document.querySelector(".rp-panel:not([hidden]) .studio")
        const notice = document.querySelector(".rp-panel:not([hidden]) .notice")
        return !studio || !notice || studio.getBoundingClientRect().bottom > notice.getBoundingClientRect().top + 1
    })()`)
    assert.equal(overlap, false, 'Gallery save notice covers controls')
    await button('이 그림을 참조')
    await check('변화 강도')
    await fill('textarea', 'green, moon')
    await fill('input[inputmode=numeric]', '0')
    await page.evaluate('(() => { const s = document.querySelector(".art-options label:last-child select"); s.selectedIndex = 1; s.dispatchEvent(new Event("change",{bubbles:true})) })()')
    await check('시안 생성')
    await shot('art-reference')
    await button('시안 생성')
    await ready(room + '.postArt.items.length === 5')
    await check('보관함에 저장한 삽화')
    assert.deepEqual(artCalls.slice(3).map(i=>i.seed), [0,1])
    assert.ok(artCalls.slice(3).every(i=>i.init_images?.[0]?.startsWith('iVBOR') && i.denoising_strength === 0.6))
    assert.equal(await page.evaluate(room+'.postArt.items.filter(i=>i.favorite).length'), 1)
    assert.equal(await page.evaluate(room+'.postArt.items.filter(i=>i.attached && i.source.id === "mid-79").length'), 1)
    assert.equal(await page.evaluate(room+'.message.at(-1).data'), source)
    console.log('Gallery: favorite, explicit image reference, two distinct seeds and a single attached variant OK.')
    await press('document.querySelector(".rp-head button")')
    }
    await byFile()
    assert.deepEqual(errors, [])
} catch (error) {
    console.error(error, errors)
    if (page) await shot('failure').catch(()=>{})
    process.exitCode = 1
} finally {
    page?.close()
    await browser?.close()
    await server?.stop()
    imageServer.close()
    rmrf(temp)
    process.exit(process.exitCode ?? 0)
}
