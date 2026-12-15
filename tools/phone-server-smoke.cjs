// Optional Rust browser_server test helper. Requires Chrome and playwright-core on NODE_PATH.
const { chromium }=require('playwright-core')
const assert = require('node:assert/strict')
;(async()=>{
 const url=process.env.TEST_URL
 assert(new URL(url).hostname==='127.0.0.1')
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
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
