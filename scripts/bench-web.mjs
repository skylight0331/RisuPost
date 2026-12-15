// Exercise a packaged web edition with no shell token or test hooks.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { args, startBrowser, connect, rmrf, sleep } from './bench-lib.mjs'

const { opt } = args()
const exe = path.resolve(opt('exe','risupost-web'))
const port = Number(opt('port', 18342))
const shots = opt('shots','')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-web-browser-'))
const local = 'http://127.0.0.1:' + port + '/'
const proc = spawn(exe, ['--no-open','--exit-on-stdin-close'], {
    env: {...process.env, RISUPOST_WEB_DATA:path.join(temp,'data'), RISUPOST_WEB_PORT:String(port), RISUPOST_WEB_ORIGIN:''},
    cwd: temp, stdio:['pipe','pipe','inherit'],
})
let browser, page
async function until(expr) {
    for(let i=0;i<250;i++) {
        if (await page.evaluate('!!(' + expr + ')',3000).catch(()=>false)) return
        if (await page.evaluate('document.URL.startsWith("chrome-error:")',3000).catch(()=>false)) break
        await sleep(100)
    }
    throw Error(expr + ' not found. ' + (await page.evaluate('document.body.innerText.slice(0,360)')))
}
async function press(expr) {
    await until(expr)
    await sleep(300)
    await page.evaluate('(' + expr + ').click()')
}
async function shot(name) {
    if (!shots) return
    fs.mkdirSync(shots,{recursive:true})
    const image = await page.send('Page.captureScreenshot',{format:'png'})
    fs.writeFileSync(path.join(shots, name+'.png'), Buffer.from(image.data,'base64'))
}
const buttons = '[...document.querySelectorAll("button")]'
const fresh = buttons + '.find(b=>/새로 시작|Start fresh/.test(b.innerText))'
const setup = buttons + '.find(b=>/기기 연결|Connect a device|동기화 설정|Sync settings/.test(b.innerText))'
const pw = randomUUID()
try {
    await new Promise((resolve,reject)=>{
        const t = setTimeout(()=>reject(Error('Web launch timeout')),30000)
        proc.on('error',reject)
        proc.once('exit',()=>reject(Error('Web server stopped before startup')))
        proc.stdout.on('data', chunk=>{if (chunk.toString().includes(local)) {clearTimeout(t);resolve()}})
    })
    browser = await startBrowser({cdpPort:port+1,profile:path.join(temp,'profile')})
    page = await connect((await browser.pageTarget()).webSocketDebuggerUrl)
    const errors = []
    page.on('Page.javascriptDialogOpening',({type})=>{
        if (type !== 'beforeunload') errors.push('Unexpected dialog: '+type)
        void page.send('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{})
    })
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    await page.send('Network.enable')
    page.on('Network.responseReceived',({response})=>{
        if (response.status >= 400 && response.url.startsWith(local)) errors.push(response.status + ' ' + new URL(response.url).pathname)
    })
    page.on('Network.requestWillBeSent',({request})=>{
        if (request.url===local+'web/login') console.log('Login form', request.method, request.headers.Origin ?? 'no origin')
    })
    page.on('Runtime.exceptionThrown',({exceptionDetails:e})=>errors.push(e.exception?.description??e.text))
    await page.send('Page.navigate',{url:local})
    await until('document.querySelector("[data-mode=setup] form")')
    await shot('setup')
    await page.evaluate('(()=>{const f=document.forms[0]; f.password.value=f.repeat.value='+JSON.stringify(pw)+'; f.requestSubmit()})()')
    await press(fresh)
    await until(setup)
    assert.equal(await page.evaluate('!!(window.__risupostTest||window.__RISUPOST_SHELL__)'),false)
    await shot('home')
    await press(setup)
    await until('document.querySelector("[data-connection=phone][aria-pressed=true]")')
    await until('document.querySelector("[data-testid=web-logout]")')
    await shot('web')
    await press('document.querySelector("[data-testid=web-logout]")')
    await press(buttons + '.find(b=>/^(Yes|예|확인|OK)$/i.test(b.innerText.trim()))')
    await until('document.querySelector("[data-mode=login] form")')
    // The login document disallows fetch via CSP. Verify the browser lost
    // the host session without trying to run a request from this document.
    const cleared = await page.send('Network.getCookies',{urls:[local]})
    assert.ok(!cleared.cookies.some(c=>c.name==='rp-web-'+port),'Web session cookie still present')
    assert.equal(await page.evaluate('!!document.querySelector("#app")'),false)
    await page.evaluate('(()=>{const f=document.forms[0]; f.password.value='+JSON.stringify(pw)+'; f.requestSubmit()})()')
    await until(setup)
    await sleep(600)
    assert.equal(await page.evaluate('!!('+fresh+')'),false)
    assert.deepEqual(errors,[])
    console.log('Web password setup → first-run → phone mode → sign out → sign in OK')
} catch (e) {
    if (page) await shot('failure').catch(()=>{})
    console.error(e)
    process.exitCode = 1
} finally {
    page?.close()
    await browser?.close()
    if (proc.exitCode === null) {
        const closed = new Promise(resolve=>proc.once('exit',resolve))
        proc.stdin.end()
        await Promise.race([closed,sleep(15000)])
        if(proc.exitCode === null) proc.kill()
    }
    if(proc.exitCode !== 0) process.exitCode=1
    rmrf(temp)
    process.exit(process.exitCode??0)
}
