// Disposable profile, no requests to model providers. See bench-story.mjs --chat-find.
import assert from 'node:assert/strict'

async function seed(page) {
    await page.evaluate(() => {
        const db = window.__risupostTest.DBState.db
        const char = db.characters.at(-1)
        const chat = char.chats[0]
        const book = (comment, content, extra = {}) => ({
            mode: 'normal',
            key: '',
            secondkey: '',
            insertorder: 100,
            selective: false,
            alwaysActive: true,
            comment,
            content,
            ...extra
        })
        const paragraphs = [
            '선착장으로 내려가는 계단은 이끼로 덮여 있었다. 서윤이 한 걸음 먼저 발을 디뎠다. 생각보다 길이 미끄러웠다.',
            '“이쪽으로 와요. 물이 빠지기 전에 건너야 하거든요.”',
            '나는 접어 두었던 해도를 꺼냈다. 종이 한가운데에 그려진 섬의 모양은 어릴 적 기억과 조금도 달라지지 않았다.',
            '“그러고 보니 그 열쇠, 아직 갖고 있어요?”',
            '코트 안주머니에서 작은 쇳조각이 손에 잡혔다. 소금기가 남은 손잡이에 손끝이 스쳤다.',
            '멀리서 부표 하나가 파도를 타고 기울었다. 섬 쪽으로 이어진 얕은 물길을 따라 작은 물고기 떼가 흩어졌다.',
            '서윤은 잠시 숨을 가다듬고 등대가 있는 언덕을 바라봤다. 비가 그친 뒤라 그런지 평소보다 가까워 보였다.',
            '“기억나요? 비가 오면 저 꼭대기에서 항구가 어떻게 보이는지.”'
        ]
        const passage = Array.from({ length: 800 }, (_, i) => paragraphs[i % paragraphs.length])
        passage[178] = '저녁 기차는 한 번 지나갔고, 저녁 기차는 다시 돌아오지 않았다.'
        passage[179] = '창틀의 작은 표식 옆에는 {{user}}라는 이름이 적혀 있었다.'
        passage[31] = '낯익은 표지판에는 은색 **나침반** 그림이 새겨져 있었다.'
        passage[375] = '“여기예요.” 서윤이 가리킨 돌담 틈에 **은색 나침반** 하나가 비스듬히 박혀 있었다.'
        passage[761] = '등대의 문이 열리자 은색 나침반의 가느다란 바늘이 드디어 북쪽을 가리켰다.'
        chat.message[6].data = passage.join('\n\n')
        const rows = Array.from(
            { length: 340 },
            (_, i) =>
                [
                    '원래 마을 이름은 물안개를 뜻하는 옛말에서 왔다.',
                    '매년 가을 축제를 열어 배의 무사 귀환을 기원한다.',
                    '등대는 동이 틀 때까지 일정한 간격으로 신호를 보낸다.',
                    '항구의 서쪽에는 해도에 없는 작은 섬이 하나 있다.'
                ][i % 4]
        )
        rows[53] = '북쪽 절벽에는 푸른 등불을 지키는 등대지기와 가족이 살았다.'
        rows[202] = '서윤만이 푸른 등불을 다시 밝힐 수 있다. 열쇠는 선장의 제복 안주머니에 있다.'
        rows[307] = '폭풍이 멈춘 날, 푸른 등불은 제 역할을 다하고 꺼진다.'
        char.globalLore = [
            book('지도와 지명', '', { mode: 'folder', key: 'parent-folder' }),
            book('새벽섬', '', { mode: 'folder', key: 'child-folder', folder: 'parent-folder' }),
            book('등대의 약속', rows.join('\n'), {
                key: '북쪽 절벽',
                secondkey: '선장의 암호',
                folder: 'child-folder'
            }),
            book('사라진 표지판', '푸른 등불이 들어오면 길잡이의 편지를 전달한다.', { disabled: true }),
            book('항구의 풍습', '항구의 축제에는 별 모양의 종이배가 쓰인다.')
        ]
        chat.localLore = [book('여행 중 메모', '푸른 등불이 꺼지기 전에 서윤에게 돌아가서 편지를 건넨다.')]
        db.loreBook = [{ name: '세계 설정', data: [book('섬의 역사', '푸른 등불이 처음 켜진 해는 1904년이다.')] }]
        db.loreBookPage = 0
        const mod = {
            id: 'island-rules',
            name: '등대지기 일지',
            description: '열쇠와 편지',
            lorebook: [book('해안 경계', '푸른 등불과 금빛 신호기를 차례로 확인한다.')],
            regex: [],
            trigger: [],
            assets: []
        }
        db.modules = [mod]
        db.enabledModules = [mod.id]
        chat.bookmarks = [chat.message[6].chatId]
    })
    await page.waitForTimeout(350)
}

export async function chatFind({ page, shot, flag, phone }) {
    await seed(page)
    const dialog = page.locator('[data-rp-chat-find]')
    const local = page.locator('[data-rp-lore-finder=editor]:visible').last()
    const press = (key) => page.keyboard.press(key)
    const find = (el) => el.locator('[data-rp-find-bar] input').first()
    const count = async (el, v) => {
        await page.waitForFunction(
            ([q, v]) =>
                Array.from(document.querySelectorAll(q + ' [data-rp-find-count]')).some(
                    (x) => x.offsetWidth && x.textContent.trim() === v
                ),
            [el === dialog ? '[data-rp-chat-find]' : '[data-rp-lore-finder=editor]', v],
            { timeout: 4500 }
        )
        await page.waitForTimeout(220)
    }
    const query = async (el, q, n) => {
        await find(el).fill(q)
        await count(el, n ? '1/' + n : '0/0')
    }
    const focused = (locator) => locator.evaluate((el) => el === document.activeElement)
    const checkMark = async (expected, word = '은색 나침반') => {
        const value = await page.evaluate(() => {
            const range = Array.from(CSS.highlights?.get('rp-find-chat') || [])[0]
            if (!range) return null
            const box = range.getBoundingClientRect()
            const vp = document.querySelector('.default-chat-screen').getBoundingClientRect()
            return {
                found: range.toString(),
                context: range.startContainer.parentElement.closest('p')?.textContent,
                top: box.top,
                bottom: box.bottom,
                start: vp.top,
                end: vp.bottom,
                scroll: window.scrollY
            }
        })
        console.log('chat', JSON.stringify(value))
        assert.equal(value?.found, word)
        assert.ok(value.context?.includes(expected))
        assert.ok(value.top >= value.start - 1 && value.bottom <= value.end + 1)
        assert.equal(value.scroll, 0)
    }
    const selected = async (el, expected) => {
        const info = await el.evaluate((node) => {
            const el = node.querySelector('input,textarea,[contenteditable=true]')
            const r = el.getBoundingClientRect()
            const text =
                'selectionStart' in el
                    ? el.value.slice(el.selectionStart, el.selectionEnd)
                    : window.getSelection()?.toString()
            return {
                text,
                pos: el.selectionStart,
                active: el === document.activeElement,
                y: r.top,
                end: r.bottom,
                height: innerHeight,
                inside: el.scrollTop,
                page: scrollY
            }
        })
        console.log('editor', JSON.stringify(info))
        assert.equal(info.text, expected)
        assert.equal(info.active, true)
        assert.equal(info.page, 0)
        assert.ok(info.y > 0 && info.end <= info.height + 1)
        return info
    }
    const lore = '[data-rp-lore-entry="2"]'
    if (flag('find-persistence')) {
        await press('Control+f')
        await dialog.locator('[data-rp-find-lore]').click()
        // Reopen after editing the only occurrence in four different stores.
        const values = [
            ['선장의 암호', '선장의 서명'],
            ['서윤에게', '서윤 일행에게'],
            ['1904년', '1905년'],
            ['금빛 신호기', '연두색 신호기']
        ]
        for (const [q, replace] of values) {
            await query(dialog, q, 1)
            await dialog.locator('[data-rp-find-edit]').click()
            await selected(dialog.locator('[data-rp-lore-field]'), q)
            await page.keyboard.insertText(replace)
            await count(dialog, '0/0')
            assert.ok(await dialog.locator('[data-rp-lore-field]').isVisible())
        }
        await press('Escape')
        await dialog.waitFor({ state: 'detached' })
        const saved = await page.evaluate(async () => {
            const api = window.__risupostTest
            if (!(await api.flushSaves())) throw Error('Cannot save test profile')
            return api.DBState.db.characters.length
        })
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.waitForFunction((n) => window.__risupostTest?.DBState?.db?.characters?.length === n, saved)
        await page.evaluate(() => (window.__risupostTest.DBState.db.language = 'ko'))
        const composer = page.locator('[data-composer] textarea.text-input-area:visible').first()
        if (!(await composer.isVisible())) {
            const card = page.getByText('한서윤', { exact: true }).filter({ visible: true }).first()
            if (phone) {
                const pick = page.getByRole('button', { name: '캐릭터 고르기' })
                const resume = page.getByRole('button', { name: '이어서 대화' })
                await pick.or(resume).first().waitFor()
                if (await resume.isVisible()) await resume.click()
                else {
                    await pick.click()
                    await card.click()
                }
            } else await card.click()
        }
        await page.waitForFunction(
            () => window.__risupostTest.DBState.db.characters.at(-1)?.chats?.[0]?.message?.length === 9
        )
        const result = await page.evaluate(() => {
            const db = window.__risupostTest.DBState.db
            const ch = db.characters.at(-1)
            return [
                ch.globalLore?.[2]?.secondkey,
                db.loreBook?.[0]?.data?.[0]?.content,
                db.modules.find((m) => m.id === 'island-rules')?.lorebook?.[0]?.content
            ]
        })
        console.log('persisted fields', result)
        assert.equal(result[0], '선장의 서명')
        assert.match(result[1], /1905년/)
        assert.match(result[2], /연두색 신호기/)
        await page.waitForFunction(() =>
            window.__risupostTest.DBState.db.characters
                .at(-1)
                ?.chats?.[0]?.localLore?.[0]?.content.includes('서윤 일행에게')
        )
        return
    }
    if (flag('edit-found')) {
        const raw = () =>
            page.evaluate(() => window.__risupostTest.DBState.db.characters.at(-1).chats[0].message[6].data)
        const original = await raw()
        await press('Control+f')
        await query(dialog, '{{user}}', 1)
        await page.getByText(/원문에서만 찾았어요/).waitFor()
        assert.ok(await page.evaluate(() => !CSS.highlights.has('rp-find-chat')))
        assert.equal(await dialog.locator('[data-rp-find-edit]').count(), 0)
        await shot('find-source')
        await query(dialog, '저녁 기차', 2)
        await press('Enter')
        await count(dialog, '2/2')
        await checkMark('다시 돌아오지', '저녁 기차')
        await shot('find-repeat')
        await dialog.locator('[data-rp-find-edit]').click()
        const editor = page
            .locator('[data-rp-editor]')
            .filter({ has: page.locator('textarea') })
            .last()
        await editor.waitFor()
        await dialog.waitFor({ state: 'detached' })
        await page.waitForTimeout(160)
        await selected(editor, '저녁 기차')
        const text = editor.locator('textarea')
        const line = await text.inputValue()
        assert.equal(await text.evaluate((el) => el.selectionStart), line.lastIndexOf('저녁 기차'))
        await shot('find-paragraph')
        await page.keyboard.insertText('막차')
        await press('Control+Enter')
        await editor.waitFor({ state: 'detached' })
        await page.waitForTimeout(350)
        assert.equal(await raw(), original.replace('저녁 기차는 다시', '막차는 다시'))
        await press('Control+f')
        await query(dialog, '은색 나침반', 3)
        await dialog.locator('[data-rp-find-filter]').click()
        await dialog.locator('.filters button').first().click()
        await count(dialog, '1/3')
        await shot('find-filter')
        await dialog.locator('[data-rp-find-edit]').click()
        await editor.waitFor()
        await selected(editor, '은색 **나침반**')
        await shot('find-markup-edit')
        await page.keyboard.insertText('**금색 나침반**')
        await press('Control+Enter')
        await editor.waitFor({ state: 'detached' })
        assert.equal(
            await raw(),
            original.replace('저녁 기차는 다시', '막차는 다시').replace('은색 **나침반**', '**금색 나침반**')
        )
        await press('Control+f')
        await query(dialog, '나침반', 3)
        await dialog.locator('[data-rp-find-filter]').click()
        await dialog.locator('.filters button').first().click()
        await count(dialog, '1/3')
        await find(dialog).fill('')
        await count(dialog, '1/1')
        await dialog.locator('[data-rp-find-close]').click()
        return
    }
    if (flag('find-history')) {
        await page.evaluate(() => {
            const db = window.__risupostTest.DBState.db
            const char = db.characters.at(-1)
            const chat = char.chats[0]
            const row = chat.message[6]
            chat.message = Array.from({ length: 10000 }, (_, i) => ({
                ...row,
                chatId: 'long-dialog-' + i,
                data: '항해 일지 ' + (i + 1) + ' · 갑판에 바람이 불었다. 해가 기울기 전에 항구에 도착할 수 있을까.'
            }))
            const phrase = '은빛해안'
            chat.message[20].data = '이른 아침, 첫 기항지는 ' + phrase + '이었다.'
            chat.message[5234].data = '항해 일지 중간에 ' + phrase + '이 한 번 더 나온다.'
            chat.message[9974].data = '폭풍이 걷히고 우리는 마침내 ' + phrase + '에 도착했다.'
            char.alternateGreetings = ['작은 역에는 고양이 한 마리가 앉아 있었다.']
            chat.fmIndex = 0
        })
        await page.waitForTimeout(750)
        await press('Control+f')
        const t0 = Date.now()
        await find(dialog).fill('은빛해안')
        for (let i = 0; i < 3; i++) {
            if (i) await press('Enter')
            const expected = ['첫 기항지', '일지 중간', '폭풍이'][i]
            await page.waitForFunction(
                (word) => {
                    const range = Array.from(CSS.highlights.get('rp-find-chat') || [])[0]
                    return range?.startContainer?.parentElement?.textContent?.includes(word)
                },
                expected,
                { timeout: 6500 }
            )
            const t1 = Date.now()
            await page.waitForTimeout(370)
            await checkMark(expected, '은빛해안')
            const rows = await page.locator('[data-risu-row]').count()
            console.log('history', i + 1, 'time from search', t1 - t0, 'rows', rows)
            assert.ok(rows < 300)
            if (i === 1) {
                await shot('find-history')
                const delta = await page.evaluate(async () => {
                    const view = document.querySelector('.default-chat-screen')
                    const slot = window.__risupostTest.DBState.db.characters.at(-1).chats[0]
                    const getY = () => Array.from(CSS.highlights.get('rp-find-chat'))[0].getBoundingClientRect().top
                    const start = getY()
                    view.dispatchEvent(new WheelEvent('wheel', { deltaY: -138, bubbles: true }))
                    view.scrollTop -= 138
                    await new Promise((resolve) => setTimeout(resolve, 90))
                    const manual = getY()
                    slot.isStreaming = true
                    slot.message.at(-1).data += ' 마지막 항목에 새 문장이 도착했다.'
                    await new Promise((resolve) => setTimeout(resolve, 260))
                    slot.isStreaming = false
                    return { manual: manual - start, final: getY() - start }
                })
                console.log('manual scroll while streaming', delta)
                assert.ok(delta.manual > 100)
                assert.ok(Math.abs(delta.final - delta.manual) < 4)
            }
        }
        await query(dialog, '작은 역에는', 1)
        await page.waitForTimeout(350)
        await checkMark('고양이', '작은 역에는')
        await query(dialog, '갑판에', 9997)
        await page.waitForTimeout(350)
        await dialog.locator('[data-rp-find-results]').click()
        await dialog.locator('[aria-label="다음 페이지"]').click({ clickCount: 1 })
        assert.match(await dialog.locator('[data-rp-find-list] button').first().innerText(), /9 · #9/)
        await dialog.locator('[data-rp-find-list] button').last().click()
        await count(dialog, '16/9997')
        await press('Escape')
        await dialog.waitFor({ state: 'detached' })
        return
    }
    if (flag('settings-find')) {
        const settings = async (i) =>
            page.evaluate(async (i) => {
                const { stores } = await window.__risupostTest.golden()
                stores.SettingsMenuIndex.set(i)
                stores.settingsOpen.set(true)
                stores.disableHighlight.set(false)
            }, i)
        await settings(8)
        await local.waitFor()
        await press('Control+f')
        assert.ok(await focused(find(local)))
        await query(local, '1904년', 1)
        await local.locator('[data-rp-find-edit]').click()
        await selected(local.locator('[data-rp-lore-field=content]'), '1904년')
        await shot('find-global')
        await press('Escape')
        await settings(14)
        const settingsEl = page.locator('[data-settings-layout]').last()
        await settingsEl.getByText('등대지기 일지', { exact: true }).first().click()
        await settingsEl.getByText('로어북', { exact: true }).last().click()
        await local.waitFor()
        await press('Control+f')
        assert.ok(await focused(find(local)))
        await query(local, '금빛 신호기', 1)
        await local.locator('[data-rp-find-edit]').click()
        await selected(local.locator('[data-rp-lore-field=content]'), '금빛 신호기')
        await shot('find-module')
        await press('Escape')
        assert.ok(!(await dialog.isVisible()))
        return
    }
    if (!flag('only-editor')) {
        await press('Control+f')
        await dialog.waitFor()
        assert.ok(await focused(find(dialog)))
        await query(dialog, '은색 나침반', 3)
        await checkMark('표지판')
        await shot('find-emphasis')
        await press('Enter')
        await count(dialog, '2/3')
        await checkMark('돌담')
        await shot('find-passage')
        await dialog.locator('[data-rp-find-results]').click()
        await page.locator('[data-rp-find-list]').waitFor()
        await shot('find-list')
        await page.locator('[data-rp-find-list] button').last().click()
        await count(dialog, '3/3')
        await checkMark('바늘')
        await press('F3')
        await count(dialog, '1/3')
        await press('Shift+F3')
        await count(dialog, '3/3')
        await press('Control+f')
        assert.ok(await focused(find(dialog)))
        await press('Shift+Enter')
        await count(dialog, '2/3')
        await checkMark('돌담')
        await query(dialog, '작은 섬에', 0)
        assert.ok(await page.evaluate(() => !CSS.highlights.has('rp-find-chat')))
        await query(dialog, '바닷가의 기차역', 1)
        await checkMark('아무도 없었다', '바닷가의 기차역')
        await query(dialog, '푸른 등불', 0)
        await dialog.locator('[data-rp-find-lore]').click()
        await count(dialog, '1/7')
        await press('Enter')
        await count(dialog, '2/7')
        await shot('find-lore')
        await dialog.locator('[data-rp-find-results]').click()
        await page.waitForTimeout(110)
        await shot('find-lore-list')
        await dialog.locator('[data-rp-find-list] button').last().click()
        await count(dialog, '7/7')
        assert.match(await dialog.locator('[data-rp-find-location]').innerText(), /등대지기 일지/)
        await dialog.locator('[data-rp-lore-source]').selectOption({ index: 2 })
        await count(dialog, '1/1')
        await dialog.locator('[data-rp-find-edit]').click()
        await selected(dialog.locator('[data-rp-lore-field]'), '푸른 등불')
        await page.keyboard.insertText('달빛 신호')
        await count(dialog, '0/0')
        assert.ok(await dialog.locator('textarea').isVisible())
        assert.ok(
            await page.evaluate(() =>
                window.__risupostTest.DBState.db.characters.at(-1).chats[0].localLore[0].content.startsWith('달빛 신호')
            )
        )
        await press('Escape')
        await dialog.waitFor({ state: 'detached' })
        assert.ok(await page.evaluate(() => !CSS.highlights.has('rp-find-chat')))
        if (flag('classic') || flag('only-chat')) return
    }
    const panel = page.locator('[data-nu-inspector-tab="character"]').first()
    if (!(await panel.isVisible())) await page.locator('.nu-chat-topbar [aria-pressed]').last().click()
    await panel.click()
    await page.evaluate(async () => (await window.__risupostTest.golden()).stores.CharConfigSubMenu.set(3))
    await local.waitFor()
    await press('Control+f')
    assert.ok(await focused(find(local)))
    await query(local, '푸른 등불', 4)
    await press('Enter')
    await count(local, '2/4')
    await shot('find-folders')
    await local.locator('[data-rp-find-edit]').click()
    const body = local.locator(lore + ' [data-rp-lore-field=content]')
    const info = await selected(body, '푸른 등불')
    assert.ok(info.inside > 100)
    await shot('find-edit')
    await press('F3')
    await count(local, '3/4')
    const next = await selected(body, '푸른 등불')
    assert.ok(next.inside > info.inside)
    await page.keyboard.insertText('하얀 등불')
    await page.waitForTimeout(180)
    assert.ok(await body.isVisible())
    await count(local, '–/3')
    await shot('find-resume')
    await press('F3')
    await count(local, '3/3')
    await selected(local.locator('[data-rp-lore-entry="3"] [data-rp-lore-field=content]'), '푸른 등불')
    await shot('find-after-edit')
    await press('Control+f')
    await query(local, '선장의 암호', 1)
    await local.locator('[data-rp-find-edit]').click()
    await selected(local.locator(lore + ' [data-rp-lore-field=secondkey]'), '선장의 암호')
    await shot('find-secondary')
    await press('Escape')
    await page.waitForTimeout(150)
    assert.equal(await local.locator('[data-rp-lore-field]').count(), 0)
    const original = await page.evaluate(() => window.__risupostTest.DBState.db.characters.at(-1).globalLore[2])
    assert.equal(original.selective, false)
    assert.equal(original.alwaysActive, true)
    assert.ok(original.content.includes('하얀 등불'))
    await query(local, '등대의 약속', 1)
    await local.locator('[data-rp-find-edit]').click()
    await selected(local.locator(lore + ' [data-rp-lore-field=comment]'), '등대의 약속')
    await press('Escape')
    assert.ok(!(await dialog.isVisible()))
    if (flag('only-editor')) {
        const openEntry = async (idx) => {
            const button = local.locator('[data-rp-lore-entry="' + idx + '"] button[aria-expanded]').first()
            await button.click()
            assert.equal(await button.getAttribute('aria-expanded'), 'true')
        }
        await openEntry(0)
        await openEntry(1)
        await openEntry(2)
        const text = local.locator('[data-rp-lore-entry="2"] [data-rp-lore-field=content] textarea')
        await text.evaluate((el) => {
            el.focus()
            const start = el.value.indexOf('북쪽 절벽')
            el.setSelectionRange(start, start + 5)
        })
        await press('Control+f')
        assert.equal(await find(local).inputValue(), '북쪽 절벽')
        await count(local, '1/2')
        await query(local, '항구의 풍습', 1)
        assert.equal(await local.locator('[data-rp-lore-entry="2"]').count(), 0)
        await press('Escape')
        await text.waitFor()
        assert.equal(await local.locator('[data-rp-lore-entry] button[aria-expanded=true]').count(), 3)
        const host = local.locator('..')
        await host.getByRole('button', { name: '챗', exact: true }).first().click()
        await local.waitFor()
        await press('Control+f')
        assert.ok(await focused(find(local)))
        await query(local, '서윤에게', 1)
        await local.locator('[data-rp-find-edit]').click()
        await selected(local.locator('[data-rp-lore-field=content]'), '서윤에게')
        await shot('find-local')
        await page.keyboard.insertText('그에게')
        await press('Escape')
        assert.ok(
            await page.evaluate(() =>
                window.__risupostTest.DBState.db.characters.at(-1).chats[0].localLore[0].content.includes('그에게')
            )
        )
    }
}
