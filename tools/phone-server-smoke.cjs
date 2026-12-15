// Optional Rust browser_server test helper. Requires Chrome and playwright-core on NODE_PATH.
const { chromium, webkit, devices }=require('playwright-core')
const assert = require('node:assert/strict')
;(async()=>{
 const url=process.env.TEST_URL
 assert(new URL(url).hostname==='127.0.0.1')
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  if (process.env.RISUPOST_BROWSER_HANDOFF === '1') return await exerciseHandoff(url, browser)
  const page=await browser.newPage({ignoreHTTPSErrors:true})
  await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort())
  const failed=[]
  page.on('pageerror',e=>console.log('page error',e.message.slice(0,150)))
  page.on('response',r=>{if(r.status()>=400) failed.push([r.status(),new URL(r.url()).pathname])})
  await page.goto(url,{timeout:60000})
  await page.fill('input[name=password]',process.env.TEST_PASSWORD)
  const login=page.waitForResponse(r=>r.url().endsWith('/api/test_auth'),{timeout:60000})
  await page.click('button')
  assert.equal((await login).status(),200)
  await page.waitForFunction(()=>globalThis.__NODE__ && !document.querySelector('input[name=password]'))
  const result=await page.evaluate(async()=>{
   const {token}=await (await fetch('/api/test_auth')).json()
   const headers={'risu-auth':token,'file-path':'62726f777365722d74657374','content-type':'application/octet-stream'}
   const res=await fetch('/api/write',{method:'POST',headers,body:'Chrome smoke'})
   return [res.status,await (await fetch('/api/read',{headers})).text()]
  })
  assert.deepEqual(result,[200,'Chrome smoke'])
  await page.waitForTimeout(2000)
  assert.deepEqual(failed,[])
  console.log('Chrome login, shared storage and bundle OK')
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})

// With RISUPOST_BROWSER_HANDOFF=1, exercise a full Chrome to mobile WebKit
// switch. The Rust harness provides a throwaway library on loopback only.
// Wait past the five-second boot cleanup in *both* inactive screens.
async function exerciseHandoff(url, chrome) {
    const errors = []
    const rest = '[data-testid=screen-resting]'
    const active = '[data-device-role=active]:visible'
    async function open(browser, mobile) {
        const context = await browser.newContext({
            ...(mobile ? devices['iPhone 13'] : {}),
            ignoreHTTPSErrors: true, locale: 'ko-KR',
        })
        await context.route('**/*', r => r.request().url().startsWith(url) ? r.continue() : r.abort())
        const page = await context.newPage()
        const sweeps = []
        page.on('response', r => {
            const route = new URL(r.url()).pathname
            if (r.status() >= 400) errors.push([r.status(), route])
            if (route === '/api/db/assets/auto-sweep') sweeps.push(r.status())
        })
        page.on('pageerror', e => errors.push(e.message))
        await page.goto(url)
        await page.fill('input[name=password]', process.env.TEST_PASSWORD)
        await page.click('button')
        return {page, sweeps}
    }

    const safari = await webkit.launch({headless: true})
    try {
        const desktop = await open(chrome, false)
        await desktop.page.getByRole('button', { name: /새로 시작|Start fresh/ }).first().click()
        await desktop.page.getByRole('button', { name: /기기 연결|Connect a device/ }).first().click()
        await desktop.page.locator('.connections [data-device-role=unassigned] button').click()
        await desktop.page.locator(active).first().waitFor()
        const phone = await open(safari, true)
        await phone.page.locator(rest).waitFor()
        await phone.page.waitForTimeout(5600)
        assert.deepEqual(phone.sweeps, [], 'inactive visitor started library maintenance')
        assert.ok(desktop.sweeps.includes(200), 'active desktop skipped maintenance')
        const completed = desktop.sweeps.length
        await phone.page.locator(rest + ' button').first().click()
        await desktop.page.locator(rest).waitFor()
        await desktop.page.locator(rest + ' button').last().click()
        await desktop.page.locator('[data-testid=inactive-banner]').waitFor()
        await phone.page.locator(active).first().waitFor()
        await phone.page.waitForTimeout(5600)
        assert.deepEqual(phone.sweeps, [200], 'new owner did not run exactly one cleanup')
        assert.equal(desktop.sweeps.length, completed, 'inactive desktop wrote after handoff')
        assert.deepEqual(errors, [])
        console.log('Phone handoff, continued browsing and active-only maintenance OK')
    } finally {
        await safari.close()
    }
}
