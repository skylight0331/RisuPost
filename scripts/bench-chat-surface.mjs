// Disposable chat, no private conversations, providers or generated art.
import assert from 'node:assert/strict'

const before = [
    '바람이 한 차례 플랫폼을 훑고 지나갔다. 시간표의 작은 전구 하나가 깜빡였다.',
    '서윤이 창구에서 받아 온 표에는 출발 시각만 적혀 있었다. 나는 엄지로 희미한 잉크를 문질러 보았다.',
    '“돌아오는 표는 따로 안 파나요?”',
    '그는 매표소 쪽을 힐끗 보더니 고개를 저었다. 문 안쪽에는 벌써 마감 팻말이 걸려 있었다.',
    '기적이 울렸다. 서윤은 두 손으로 표를 꼭 쥐고 내 쪽으로 반걸음 다가섰다.',
    '“아직 늦지 않았어요. 얼른 타요.”',
    '차장이 마지막 칸의 문을 열어 두고 우리를 기다리고 있었다. 발을 올리자 낡은 철판이 낮게 울렸다.',
    '우리는 빈자리를 찾아 나란히 앉았다. 아무도 말을 꺼내지 않았지만, 그 짧은 침묵이 싫지 않았다.'
]
const after = [
    '갑판의 종소리가 세 번 울렸다. 정박한 배들 사이로 붉은 빛이 길게 흔들렸다.',
    '작은 여객선의 난간에는 소금이 하얗게 맺혀 있었다. 그 너머로 우리를 부르는 소리가 들렸다.',
    '“거기 두 사람, 표는 챙겨 왔나?”',
    '나는 주머니를 뒤졌다. 분명히 넣어 두었던 종이 대신 낯선 열쇠 하나가 손에 걸렸다.',
    '서윤이 내 손바닥 위의 열쇠를 가만히 집어 들었다. 손잡이에 새겨진 숫자는 등대의 문패와 같았다.',
    '“이걸 어디서 찾은 거예요?”',
    '대답을 꺼내기도 전에 선장이 손짓했다. 배와 부두를 잇는 좁은 발판이 천천히 올라갔다.',
    '수평선 위에 작은 흰 점이 깜박였다. 하나, 둘, 다시 하나. 서윤은 그 빛에서 좀처럼 눈을 떼지 못했다.'
]
export const storySample = [
    '불이 꺼진 도서관에서 빌린 지도를 접었다.\n\n<bg>library/clear/afternoon</bg>',
    '“막차를 탈 수 있을까?”',
    '서윤이 손목시계를 확인했다. “아직 오 분 남았어요.”',
    '“그럼 뛰어야겠네.”',
    ['<bg>station/snow/blue</bg>', ...before, '<bg>harbor/clear/golden</bg>', ...after].join('\n\n'),
    '나는 낯선 열쇠를 꺼내 그에게 건넸다.',
    '시계탑의 불빛이 완전히 꺼지고 나서야 우리는 길을 나섰다.\n\n“내일 아침에 한 번 더 와 봐요.”',
    '“그 메모, 누가 남긴 건지 알아?”',
    '서윤은 식어 버린 찻잔을 내려놓고 종이를 뒤집어 보았다.\n\n“선장님이 남긴 거야. 이 필체는 틀림없어.”\n\n창밖에 빗방울이 맺혔다.\n\n<bg>cafe/rain/night</bg>'
]

async function prepare(page) {
    await page.evaluate(() => {
        const db = window.__risupostTest.DBState.db
        Object.assign(db, {
            nodeOnlyScrollButtonType: 'four',
            nodeOnlyStandardChatWidth: 'normal',
            sideMenuRerollButton: true,
            showMenuChatList: true
        })
    })
    await page
        .locator('.default-chat-screen')
        .first()
        .evaluate((el) => (el.scrollTop = 0))
    await page.waitForTimeout(450)
}

export async function chatActions({ page, shot, flag, phone }) {
    await prepare(page)
    const baseline = flag('baseline')
    const menu = page
        .locator('[data-composer] [aria-label="menu"]:visible, [data-composer] [data-nu-tools]:visible')
        .first()
    const action = page.locator('[data-chat-index="8"] .chattext p').last()
    if (baseline) {
        await shot('old-header')
        await menu.click()
        await page.waitForTimeout(180)
        await shot('old-hamburger')
        await page.keyboard.press('Escape')
        await action.click({ button: 'right' })
        await page.locator('[data-rp-menu]').first().waitFor()
        await shot('old-right')
        await page.keyboard.press('Escape')
        await page
            .locator('.default-chat-screen')
            .first()
            .evaluate((el) => (el.scrollTop = -310))
        await page.waitForTimeout(210)
        await shot('old-rail')
        return
    }
    // All extra actions are enabled only in this disposable profile.
    await page.evaluate(() => {
        const db = window.__risupostTest.DBState.db
        db.enableBookmark = true
        db.translator = 'google'
        db.characters.at(-1).ttsMode = 'webspeech'
    })
    const vp = page.locator('.default-chat-screen').first()
    const root = page.locator('[data-rp-menu]:not([data-rp-menu="sub"])')
    const sub = page.locator('[data-rp-menu="sub"]')
    const entry = (id) => page.locator('[data-menu-item="' + id + '"]')
    const open = async () => {
        await menu.click()
        await root.waitFor()
    }
    async function onScreen(el) {
        await el.waitFor()
        const dims = await el.evaluate((el) => {
            const r = el.getBoundingClientRect()
            return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom, el.scrollWidth - el.clientWidth]
        })
        assert.ok(dims.slice(0, 4).every((x) => x >= -1) && dims[4] <= 1, 'fit ' + dims)
    }
    async function shotMenu(key, el = root) {
        await page.waitForTimeout(150)
        await onScreen(el)
        await shot(key)
    }
    const list = (el) => el.locator('[data-menu-item]').evaluateAll((els) => els.map((el) => el.dataset.menuItem))
    const dismiss = async () => {
        if (await sub.count()) await page.keyboard.press('Escape')
        await page.keyboard.press('Escape')
        await root.waitFor({ state: 'detached' })
    }
    const child = async (id, key) => {
        await entry(id).click()
        await shotMenu(key, sub)
        assert.equal(await root.isVisible(), !phone)
        if (phone) assert.equal((await list(sub))[0], 'menu-back')
        return await list(sub)
    }
    const back = async () => {
        if (phone) await entry('menu-back').click()
        else await page.keyboard.press('ArrowLeft')
        await sub.waitFor({ state: 'detached' })
        await root.waitFor()
    }
    await page.waitForTimeout(1400)
    await shot('new-header')
    if (!flag('classic')) {
        const head = page.locator('.nu-chat-topbar').first()
        const more = head.locator('[data-nu-chat-actions]')
        await onScreen(head)
        console.log('title width', await head.locator('.nu-topbar-title').evaluate((el) => el.offsetWidth))
        if (phone) {
            assert.equal(await head.locator('button.nu-btn-icon:visible').count(), 4)
            assert.ok(await head.locator('.nu-topbar-title').evaluate((el) => el.offsetWidth > 108))
            await more.click()
            await shotMenu('new-header-more')
            assert.deepEqual(await list(root), ['find-text', 'assistant', 'model', 'notifications'])
            await entry('model').click()
            await page.locator('.nu-popup-sheet').waitFor()
            await page.keyboard.press('Escape')
            await page.locator('.nu-popup-sheet').waitFor({ state: 'detached' })
            await more.click()
            await entry('notifications').click()
            await page.locator('[data-notification-panel]').waitFor()
            await page.keyboard.press('Escape')
            await page.locator('[data-notification-panel]').waitFor({ state: 'detached' })
            await more.click()
            await entry('find-text').click()
            await page.locator('[placeholder^="현재 채팅 메시지 검색"]').waitFor()
            await page.keyboard.press('Escape')
        } else {
            assert.equal(await more.count(), 0)
            await head.locator('[data-nu-model-button]').waitFor()
        }
    }
    await open()
    await shotMenu('new-hamburger')
    const actions = await list(root)
    assert.deepEqual(actions, ['continue', 'reroll', 'story', 'composer-ai', 'composer-chat', 'composer-input'])
    assert.ok(await root.evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
    const ai = await child('composer-ai', 'new-ai')
    assert.ok(ai.includes('assistant') && ai.includes('illustration-gallery') && ai.includes('inspector'))
    await back()
    const controls = await child('composer-chat', 'new-chat-controls')
    for (const key of ['find', 'jump', 'modules', 'chat-list', 'transfer', 'rpg-state'])
        assert.ok(controls.includes(key), key)
    await back()
    const input = await child('composer-input', 'new-input')
    for (const key of ['file', 'screenshot', 'input-translate', 'auto-suggest', 'stop-tts', 'quick-menu'])
        assert.ok(input.includes(key), key)
    await entry('input-translate').click()
    await root.waitFor({ state: 'detached' })
    const read = () => page.evaluate(() => !!window.__risupostTest.DBState.db.useAutoTranslateInput)
    assert.equal(await read(), true)
    await open()
    await entry('composer-input').click()
    assert.equal(await entry('input-translate').getAttribute('aria-checked'), 'true')
    await entry('input-translate').click()
    assert.equal(await read(), false)
    // Use arrows through the shared menus and restore focus on return.
    await menu.focus()
    await page.keyboard.press('ArrowDown')
    await root.waitFor()
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowRight')
    await sub.waitFor()
    assert.equal(await page.evaluate(() => document.activeElement.dataset.menuItem), 'file')
    await page.keyboard.press('ArrowLeft')
    await sub.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement.dataset.menuItem), 'composer-input')
    await dismiss()
    await open()
    await entry('composer-chat').click()
    await entry('jump').click()
    const jump = page.getByLabel('턴 번호', { exact: true })
    await jump.fill('5')
    await jump.press('Enter')
    await page.waitForFunction(() => document.querySelector('.default-chat-screen').scrollTop < -60)
    await page.waitForTimeout(350)
    await vp.evaluate((el) => (el.scrollTop -= 120))
    const rail = page.locator('[data-scroll-controls].is-visible')
    await rail.waitFor()
    await page.waitForTimeout(240)
    await shot('new-rail')
    await onScreen(rail)
    assert.ok(
        await rail.evaluate(
            (el) =>
                el.closest('[data-composer]') &&
                el.getBoundingClientRect().top >=
                    document.querySelector('.default-chat-screen').getBoundingClientRect().bottom - 1
        )
    )
    assert.equal(await rail.locator('button').count(), 4)
    assert.ok(await rail.evaluate((el) => el.getBoundingClientRect().width > el.getBoundingClientRect().height * 3))
    await rail.getByRole('button', { name: '맨 아래로', exact: true }).click()
    await page.waitForFunction(() => Math.abs(document.querySelector('.default-chat-screen').scrollTop) < 2)
    await rail.waitFor({ state: 'hidden' })
    await action.click({ button: 'right' })
    await shotMenu('new-right')
    assert.equal(await rail.count(), 0)
    const messages = await list(root)
    assert.deepEqual(messages, [
        'copy',
        'edit',
        'edit-paragraph',
        'illustration',
        'reroll',
        'message-reading',
        'message-manage',
        'delete'
    ])
    const reading = await child('message-reading', 'new-reading')
    for (const key of ['story-tools', 'review-passage', 'illustration-paragraph', 'translate', 'tts', 'bookmark'])
        assert.ok(reading.includes(key), key)
    await back()
    const manage = await child('message-manage', 'new-manage')
    for (const key of ['branch', 'toggle-disabled', 'cut-above']) assert.ok(manage.includes(key), key)
    await dismiss()
    await action.click({ button: 'right' })
    await entry('message-reading').click()
    await entry('story-tools').click()
    await page.locator('.story-frame [data-pixel-settings]').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.story-frame').waitFor({ state: 'detached' })
    if (phone && !flag('classic')) {
        await page.setViewportSize({ width: 844, height: 390 })
        await page.waitForTimeout(450)
        await onScreen(page.locator('.nu-chat-topbar').first())
        await page.locator('.nu-chat-topbar [data-nu-model-button]').waitFor()
        await shot('new-landscape')
    }
    console.log(
        'Checked desktop and compact action lists, switches, hotkeys, focus, header sheets, turn jump, scroll controls, and story entry'
    )
}

export async function chatPixels({ page, shot, hub, close, flag }) {
    await prepare(page)
    const art = page.locator('.rp-chat-scene')
    const menu = page.locator('.story-frame [data-pixel-settings]')
    const toggle = (scope, parent = menu) => parent.getByRole('switch', { name: scope + ' 픽셀 배경', exact: true })
    const normal = toggle('일반 채팅'),
        novel = toggle('비주얼노벨')
    const choice = (name) => menu.getByRole('button', { name, exact: true })
    const check = async (code) => {
        await page.waitForFunction((code) => {
            const root = document.querySelector('.rp-chat-scene')
            const last = root?.querySelector('canvas:last-child')
            return (
                root?.dataset.scene === code &&
                last &&
                last.style.opacity === '1' &&
                last.width > 250 &&
                last.height > 150
            )
        }, code)
        console.log('scene', code)
    }
    const live = async () =>
        page.evaluate(() => window.__risupostTest.DBState.db.characters.at(-1).chats[0].message[8].data)
    const pageAt = async (line, code, key) => {
        const paragraph = page.getByText(line, { exact: false }).last()
        // WebKit starts distant messages with an estimated height. Approach
        // the paragraph the way a reader scrolls, then verify its real position.
        const trace = await paragraph.evaluate(async (el) => {
            const vp = el.closest('.default-chat-screen')
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
            const trace = []
            const delta = () => {
                const stub = el.closest('[data-offscreen-skip]')
                const rect = (stub ?? el).getBoundingClientRect()
                return rect.top + (stub ? rect.height / 2 : 0) - vp.getBoundingClientRect().top - vp.clientHeight * 0.35
            }
            for (let i = 0; i < 18; i++) {
                const step = Math.min(vp.clientHeight * 0.85, Math.max(-vp.clientHeight * 0.85, delta()))
                trace.push([vp.scrollTop, Math.round(delta()), !!el.closest('[data-offscreen-skip]')])
                vp.scrollTop += step
                await frame()
                await frame()
                if (Math.abs(delta()) < 3 && !el.closest('[data-offscreen-skip]')) {
                    await new Promise((resolve) => setTimeout(resolve, 130))
                    if (Math.abs(delta()) < 3) break
                }
            }
            trace.push([vp.scrollTop, Math.round(delta()), !!el.closest('[data-offscreen-skip]')])
            return trace
        })
        console.log('scroll to', code, JSON.stringify(trace))
        assert.ok(Math.abs(trace.at(-1)[1]) < 4 && !trace.at(-1)[2])
        await check(code)
        await page.waitForTimeout(1700)
        if (key) await shot(key)
    }
    const beforeRaw = await live()
    assert.match(beforeRaw, /cafe\/rain\/night/)
    assert.equal(await art.count(), 0)
    await shot('px-off')
    await hub('')
    await normal.waitFor()
    assert.equal(await normal.getAttribute('aria-checked'), 'false')
    assert.equal(await novel.getAttribute('aria-checked'), 'true')
    await normal.click()
    await check('cafe/rain/night')
    await shot('px-switches')
    await close()
    await page.waitForTimeout(350)
    await shot('px-cafe')
    assert.equal(await live(), beforeRaw)
    assert.equal(
        (await page.locator('[data-chat-index="8"] .chattext').first().innerText()).includes('cafe/rain/night'),
        false
    )
    await pageAt(after[4], 'harbor/clear/golden', 'px-harbor')
    await pageAt(before[1], 'station/snow/blue', 'px-station')
    await pageAt(after[1], 'harbor/clear/golden')
    await page
        .locator('.default-chat-screen')
        .first()
        .evaluate((el) => (el.scrollTop = 0))
    await check('cafe/rain/night')
    await hub('')
    await choice('픽셀 배경').click()
    await choice('태그만').click()
    await menu.locator('summary').click()
    await shot('px-choice')
    await choice('고정').click()
    await menu.getByLabel('장소 검색').fill('도서관')
    await choice('도서관').click()
    await menu.locator('select:has(option[value="dusk"])').selectOption('dusk')
    await menu.locator('select:has(option[value="snow"])').selectOption('snow')
    await check('library/snow/dusk')
    await page.waitForTimeout(350)
    await shot('px-fixed')
    await novel.click()
    assert.equal(await novel.getAttribute('aria-checked'), 'false')
    await close()
    await shot('px-library')
    assert.equal(await art.evaluate((el) => getComputedStyle(el, '::after').backgroundColor), 'rgba(0, 0, 0, 0.64)')
    async function setChatDim(value) {
        await hub('')
        await choice('픽셀 배경').click()
        await menu.getByRole('slider', { name: '일반 채팅 배경 어둡기' }).fill(String(value))
        await close()
        await page.waitForTimeout(220)
    }
    await setChatDim(0)
    await shot('px-library-clear')
    await setChatDim(64)
    await shot('px-library-dark')
    await pageAt(before[4], 'library/snow/dusk')
    await hub('vn')
    const vn = page.locator('.novel')
    await vn.locator('.vn-speech p').first().waitFor()
    assert.equal(await vn.locator('.vn-scene canvas').count(), 0)
    await shot('px-novel-off')
    await vn.locator('.vn-location').click()
    await toggle('비주얼노벨', vn).click()
    await vn.locator('.vn-scene canvas').first().waitFor()
    await shot('px-novel-toggle')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(480)
    await shot('px-novel')
    const dimValue = async () => vn.evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--vn-dim')))
    assert.equal(await dimValue(), 0.36)
    await vn.locator('.vn-location').click()
    await vn.getByRole('slider', { name: '배경 어둡기', exact: true }).fill('0')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(320)
    assert.equal(await dimValue(), 0)
    await shot('px-novel-clear')
    await vn.locator('.vn-location').click()
    await vn.getByRole('slider', { name: '배경 어둡기', exact: true }).fill('36')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(320)
    assert.equal(await dimValue(), 0.36)
    await shot('px-novel-dark')
    await close()
    await check('library/snow/dusk')
    await hub('')
    await normal.click()
    await art.waitFor({ state: 'detached' })
    assert.equal(await novel.getAttribute('aria-checked'), 'true')
    await normal.click()
    await check('library/snow/dusk')
    await close()
    await page.evaluate(() => {
        window.__risupostTest.DBState.db.hideAllImages = true
    })
    await art.waitFor({ state: 'detached' })
    await page.evaluate(() => {
        window.__risupostTest.DBState.db.hideAllImages = false
    })
    await check('library/snow/dusk')
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('risupost.story.preferences.2')))
    assert.equal(saved.chatPixels.fallback, 'library/snow/dusk')
    assert.equal(saved.chatPixels.mode, 'fixed')
    assert.equal(saved.vnPixels, true)
    await hub('')
    await choice('픽셀 배경').click()
    await choice('본문 자동').click()
    await close()
    await page
        .locator('.default-chat-screen')
        .first()
        .evaluate((el) => (el.scrollTop = 0))
    await check('cafe/rain/night')
    await page.evaluate(() => {
        const chat = window.__risupostTest.DBState.db.characters.at(-1).chats[0]
        chat.message[8].data = '한밤중, 학교 복도에 빗소리가 울렸다.'
    })
    await check('school-hallway/rain/midnight')
    await page.waitForTimeout(1650)
    await shot('px-words')
    await hub('')
    await normal.click()
    await close()
    assert.equal(await art.count(), 0)
    console.log(
        'Verified two independent switches, source retention, multi-scene scrolling, manual selection, hide-images, editing and preference persistence'
    )
}
