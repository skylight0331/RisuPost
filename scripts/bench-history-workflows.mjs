// Imported by bench-history only when explicitly testing UI paths.
// These routines run in an isolated synthetic profile with test hooks.
import fs from 'node:fs'
import path from 'node:path'
import { unzipSync } from 'fflate'
import { sleep } from './bench-lib.mjs'

async function scrollWorkload() {
    const { stores, database } = await globalThis.__risupostTest.golden()
    const char = database.getShownCharacter()
    const n = char.chats[char.chatPage].message.length
    const container = document.querySelector('.default-chat-screen')
    const composer = document.querySelector('[data-composer][data-pinned=true]')
    const input = composer?.querySelector('.text-input-area')
    if (!input || container.contains(input)) throw Error('Expected pinned composer outside the scroller')
    const send = composer.querySelector('.button-icon-send')
    if (matchMedia('(pointer: coarse), (any-pointer: coarse)').matches && parseFloat(getComputedStyle(input).fontSize) < 16) {
        throw Error('Small touch input triggers focus zoom')
    }
    const checkPin = () => {
        const frame = container.closest('.rp-thread').getBoundingClientRect()
        const c = composer.getBoundingClientRect()
        const t = input.getBoundingClientRect()
        const action = send?.getBoundingClientRect()
        if (!action || action.width < 20 || action.right > innerWidth + 1 || action.left < -1 ||
            Math.abs(frame.bottom - c.bottom) > 2 || t.top < c.top - 1 || t.bottom > c.bottom + 1 ||
            c.bottom > innerHeight + 1 || t.width < 20 || container.getBoundingClientRect().bottom > c.top + 1) {
            throw Error('Composer moved out of place: ' + JSON.stringify({frame, c, t, height: innerHeight}))
        }
    }
    const rows = () => Array.from(container.querySelectorAll('[data-risu-row]'))
    const idx = el => Number(el.dataset.risuRow)
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
    const view = () => {
        checkPin()
        const all = rows().map(idx)
        const consecutive = all.every((index, i) => all[0] - i === index)
        if (!consecutive || all.length > 96 || !all.length) throw Error('Invalid chat viewport ' + all.join(','))
        return [all.at(-1), all[0]]
    }
    async function jump(i) {
        const t = performance.now()
        stores.ScrollToMessageStore.value = i
        let row
        while (!(row = container.querySelector('[data-chat-index="' + i + '"].ring-2'))) {
            if (performance.now() - t > 5000) throw Error('Jump failed ' + i + ' ' + view())
            await wait(16)
        }
        const ms = Math.round(performance.now() - t)
        await wait(200)
        const a = row.getBoundingClientRect()
        const b = container.getBoundingClientRect()
        if (a.bottom <= b.top || a.top >= b.bottom) throw Error('Target out of view ' + JSON.stringify({ i, a, b }))
        return { i, ms, range: view() }
    }
    const first = await jump(1)
    const mid = await jump(Math.floor(n / 2))
    const advance = async older => {
        const [start, last] = view()
        const item = container.querySelector('[data-risu-row="' + (older ? start : last) + '"]')
        const docRect = container.getBoundingClientRect()
        const edge = older ? docRect.top : docRect.bottom
        container.scrollTop = older ? -container.scrollHeight : 0
        const before = item.getBoundingClientRect()
        const y = (older ? before.top : before.bottom) - edge
        await wait(280)
        const after = item.getBoundingClientRect()
        const drift = Math.abs((older ? after.top : after.bottom) - edge - y)
        const [a, b] = view()
        if (!item.isConnected || (older ? a >= start : b <= last)) throw Error('Could not turn page ' + [older, start, last, a, b])
        return Math.round(drift)
    }
    const drift = []
    for (let i = 0; i < 7; i++) drift.push(await advance(true))
    for (let i = 0; i < 7; i++) drift.push(await advance(false))
    if (Math.max(...drift) > 8) throw Error('Reading anchor drifted ' + drift.join(','))
    const history = view()
    document.querySelector('[data-testid="history-latest"]').click()
    await wait(400)
    const latest = view()
    if (latest[1] !== n - 1 || document.querySelector('[data-testid="history-latest"]')) throw Error('No return to live view')
    return {first, mid, drift, history, latest, pinned: true}
}

export async function testWindow(page) {
    return page.evaluate('(' + scrollWorkload.toString() + ')()')
}

export async function testCapture(page, temp, cancelFirst) {
    const dir = path.join(temp, 'captures')
    fs.mkdirSync(dir)
    await page.send('Browser.setDownloadBehavior', {behavior: 'allow', downloadPath: dir})
    async function click(selector) {
        const {x, y} = await page.evaluate('(() => { const el = ' + selector + '; if (!el) throw Error("button not found"); el.scrollIntoView({block:"nearest"}); const r=el.getBoundingClientRect(); return {x:r.left + r.width / 2,y:r.top + r.height / 2} })()')
        for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', {type, x, y, button:'left', clickCount:1})
        await sleep(240)
    }
    async function begin() {
        await click('document.querySelector(\'[data-composer] [aria-label="menu"]\')')
        await click('document.querySelector("[data-menu-item=composer-input]")')
        await click('[...document.querySelectorAll(\'[role=menuitem]\')].find(b=>b.textContent.includes("스크린샷"))')
    }
    const tail = () => page.evaluate(`document.querySelector('[data-risu-row]')?.dataset.risuRow`)
    const last = await tail()
    if (cancelFirst) {
        await begin()
        await click('document.querySelector(\'[role=dialog] button\')')
        await sleep(550)
        if (await tail() !== last || fs.readdirSync(dir).length !== 0) throw Error('Failed to cancel cleanly')
    }
    await begin()
    const started = Date.now()
    let file
    while (!(file = fs.readdirSync(dir).find(f => /\.(png|zip)$/.test(f)))) {
        if (Date.now() - started > 90000) throw Error('Export timeout ' + await page.evaluate('document.body.innerText.slice(-230)'))
        await sleep(150)
    }
    const data = fs.readFileSync(path.join(dir, file))
    const pngs = file.endsWith('.zip') ? Object.values(unzipSync(data)) : [data]
    const sizes = pngs.map(png => {
        const b = Buffer.from(png)
        const w = b.readUInt32BE(16), h = b.readUInt32BE(20)
        if (b.toString('ascii', 1, 4) !== 'PNG' || !h || !w || w * h > 6000000 || b.length < 1000) throw Error('Invalid PNG')
        return [w,h]
    })
    await sleep(300)
    if (!pngs.length || await tail() !== last) throw Error('Missing pages or viewport was not restored')
    return {bytes: data.length, sizes}
}
