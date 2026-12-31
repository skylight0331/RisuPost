// Disposable story fixture. No production endpoint or real account is used.
import assert from 'node:assert/strict'

export function simulateArtPlan(prompt) {
    if (prompt.includes('untrusted set of numbered image prompt fragments'))
        return { ids: [2, 4, 5, 545], tag: 'fake tag' }
    if (prompt.includes('complete clothing combinations'))
        return {
            tags: 'short black hair, amber eyes',
            outfits: [
                { name: '등대 당직복', tags: 'navy duffle coat, knitted scarf' },
                { name: '외출복', tags: 'ivory cardigan, plaid skirt' }
            ]
        }
    if (prompt.includes('Art-direct standalone illustrations')) {
        if (prompt.includes('qa_bad_response')) return { scenes: [{ paragraph: 99, scene: '{{inlay::invalid}}' }] }
        const cells = prompt.includes('Choose exactly 2') && !prompt.includes('qa_partial')
        const revised = prompt.includes('raining heavily')
        const first = {
            paragraph: 1,
            scene: revised
                ? 'A folded letter beside a rain-soaked window, water streaming down the glass.'
                : 'A woman unfolds a folded letter in a lighthouse cabin. Grey afternoon light falls on her face through rain-streaked glass.',
            shot: 'shoulder',
            light: 'day',
            shape: 'portrait',
            people: [
                {
                    actor: 1,
                    form: revised ? 2 : 1,
                    outfit: 1,
                    action: 'eyes lowered toward the paper',
                    x: 0.34,
                    y: 0.47
                }
            ]
        }
        return {
            scenes: cells
                ? [
                      first,
                      {
                          paragraph: 3,
                          scene: 'Dark windows, misty harbor lights refracted in raindrops.',
                          shot: 'insert',
                          light: 'night',
                          shape: 'landscape',
                          people: []
                      }
                  ]
                : [first]
        }
    }
    throw Error('Unknown fixture input')
}

// Synthetic semantic v1 data. No Asset Maid code, images or user data.
export function sampleWardrobe() {
    const outfit = (id, label, top, bottom = '') => ({
        id,
        label,
        description: 'private wardrobe notes',
        parts: { head: '', top, bottom, legs: '', feet: '' }
    })
    const form = (id, label, hair, eyes, clothes) => ({
        id,
        label,
        description: 'private character notes',
        gender: 'female',
        humanlike: true,
        basePromptGroups: { 'hair.color': [hair], 'eyes.color': [eyes] },
        negativePrompt: 'glasses',
        defaultOutfitId: clothes.at(-1).id,
        outfits: clothes
    })
    return {
        schema: 'asset-maid.portable',
        version: 1,
        scope: 'character',
        entities: {},
        features: {
            characters: {
                entries: [
                    {
                        id: 'character_autumn',
                        title: '문가을',
                        recognitionKeys: ['가을', 'Gaeul'],
                        appearanceDescription: 'private synopsis'
                    },
                    {
                        id: 'character_lantern',
                        title: '백유진',
                        recognitionKeys: ['유진'],
                        appearanceDescription: 'private notes'
                    }
                ]
            },
            characterForms: {
                entries: [
                    {
                        target: 'description:self',
                        defaultFormId: 'day',
                        forms: [
                            form('night', '바다의 수호자', 'white hair', 'turquoise eyes', [
                                outfit('rite', '의식용 망토', 'white cape, silver brooch')
                            ]),
                            form('day', '등대지기', 'short black hair', 'amber eyes', [
                                outfit('rest', '외출복', 'ivory cardigan', 'plaid skirt'),
                                outfit('watch', '등대 당직복', 'navy duffle coat, striped scarf', 'dark pants')
                            ])
                        ]
                    },
                    {
                        target: 'custom:character_autumn',
                        defaultFormId: 'fall',
                        forms: [
                            form('fall', '가을 산책', 'brown hair', 'green eyes', [
                                outfit('park', '산책복', 'camel coat', 'blue jeans')
                            ])
                        ]
                    }
                ]
            },
            prompts: {
                entries: [
                    { target: 'custom:character_lantern', positive: { kind: 'text', value: 'red hair, brown eyes' } }
                ]
            },
            outfits: {
                entries: [{ target: 'custom:character_lantern', outfits: [outfit('seaside', '바닷가', 'linen shirt')] }]
            }
        }
    }
}

async function importCastFixture({ page, shot, panel, button, control, providerCalls, artCalls, flag }) {
    const doc = sampleWardrobe()
    if (flag('named-cast')) {
        doc.entities.lorebooks = {
            'lore:2': { name: '백유진', fingerprints: { exact: 'sample-a', content: 'sample-b', anchor: 'sample-c' } }
        }
        doc.features.characters.entries.pop()
        doc.features.prompts.entries[0].target = 'lore:2'
        doc.features.outfits.entries[0].target = 'lore:2'
    }
    if (flag('cast-list')) {
        for (const [i, title] of [
            '서하린',
            '정은서',
            '윤지호',
            '하연우',
            '이다현',
            '이수호',
            '송연우',
            '남유리',
            '김현우',
            '정지원'
        ].entries()) {
            const id = 'character_extra_' + i
            doc.features.characters.entries.push({
                id,
                title,
                recognitionKeys: [title.slice(1), i === 6 ? '바다별' : title],
                appearanceDescription: 'private'
            })
            doc.features.prompts.entries.push({
                target: 'custom:' + id,
                positive: { kind: 'text', value: 'brown hair, green eyes' }
            })
        }
    }
    const content = '@@dont_activate\n' + JSON.stringify(doc)
    await page.evaluate((text) => {
        const db = window.__risupostTest.DBState.db
        const actor = db.characters.find((c) => c.name === '한서윤')
        actor.globalLore = [
            {
                id: 'asset-maid:data',
                comment: '__ASSET_MAID_DATA__',
                content: text,
                key: '',
                mode: 'normal',
                alwaysActive: false,
                selective: false,
                insertorder: 0,
                secondkey: ''
            }
        ]
    }, content)
    const read = () =>
        page.evaluate(() => {
            const db = window.__risupostTest.DBState.db
            const actor = db.characters.find((c) => c.name === '한서윤')
            return JSON.parse(
                JSON.stringify({
                    content: actor.globalLore[0].content,
                    chat: actor.chats[0].postArt?.look?.characters || [],
                    global: db.illustrationCast || [],
                    local: actor.illustrationCast || []
                })
            )
        })
    const open = async () => {
        await button('Asset Maid에서 인물 가져오기').click()
        await control('인물 선택 1').waitFor()
    }
    const frame = panel.locator('.transfer')
    const capture = async (name) => {
        await frame.evaluate((e) => e.scrollIntoView({ block: 'start' }))
        await page.waitForTimeout(150)
        assert.ok(
            await frame.evaluate(
                (e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth + 1
            )
        )
        await shot(name)
    }
    await button('등장인물').click()
    assert.ok(!(await panel.innerText()).includes('__ASSET_MAID_DATA__'))
    const empty = await read()
    await open()
    if (flag('cast-list')) {
        const search = control('가져올 인물 검색')
        await search.fill('없는 이름')
        assert.equal(await frame.locator('.actors button').count(), 0)
        await search.fill('바다별')
        assert.equal(await control('가져올 이름').inputValue(), '송연우')
        await button('검색 결과 선택').click()
        await search.fill('연우')
        assert.equal(await frame.locator('.actors button').count(), 2)
        await button('검색 결과 선택').click()
        await capture('art-wardrobe-search')
        await search.fill('가을')
        await button('검색 밖에서 선택한 인물 2 · 전체 보기').click()
        await button('선택한 인물 가져오기 · 2').click()
        await button('가져오기 되돌리기').waitFor()
        const partial = await read()
        assert.deepEqual(
            partial.chat.map((c) => c.name),
            ['하연우', '송연우']
        )
        await button('가져오기 되돌리기').click()
        await button('닫기').click()
        assert.deepEqual(await read(), empty)
        console.log('Verified alias search, hidden selections and importing only search hits')
        assert.equal(providerCalls.length + artCalls.length, 0)
        return
    }
    await control('인물 선택 1').check()
    await control('의상 선택 1-2').uncheck()
    await button('닫기').click()
    assert.deepEqual(await read(), empty)
    await open()
    assert.equal(await control('의상 선택 1-2').isChecked(), true)
    await button('전체 선택').click()
    assert.match(await frame.locator('.actors').innerText(), /백유진/)
    await control('인물 선택 3').uncheck()
    await frame.locator('.actors button').first().click()
    await control('의상 선택 1-2').uncheck()
    assert.equal(await control('가져올 이름').inputValue(), '한서윤')
    assert.equal(await control('외형 선택 2').isChecked(), true)
    assert.ok(!(await frame.innerText()).includes('private'))
    await capture('art-wardrobe-pick')
    await frame.locator('.detail').evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(140)
    await shot('art-wardrobe-forms')
    await button('선택한 인물 가져오기 · 2').click()
    await button('가져오기 되돌리기').waitFor()
    await capture('art-wardrobe-saved')
    const first = await read()
    assert.equal(first.content, content)
    assert.equal(first.chat.length, 2)
    assert.equal(first.local.length, 0)
    assert.equal(first.global.length, 0)
    assert.equal(first.chat[0].formName, '등대지기')
    assert.equal(first.chat[0].outfits.length, 1)
    assert.equal(first.chat[0].outfits[0].tags, 'navy duffle coat, striped scarf, dark pants')
    assert.equal(first.chat[0].outfits[0].id, first.chat[0].outfit)
    assert.equal(first.chat[0].forms[0].formName, '바다의 수호자')
    assert.equal(first.chat[1].aliases, '가을, Gaeul')
    assert.doesNotMatch(JSON.stringify(first.chat), /private|백유진|외출복|character_autumn/)
    await button('가져오기 되돌리기').click()
    await control('인물 선택 2').waitFor()
    assert.deepEqual(await read(), empty)
    await control('인물 선택 2').uncheck()
    await control('외형 선택 2').uncheck()
    await control('가져올 인물의 저장 범위').selectOption('character')
    await button('선택한 인물 가져오기 · 1').click()
    await button('인물 확인').click()
    const saved = await read()
    assert.equal(saved.chat.length, 0)
    assert.equal(saved.local.length, 1)
    assert.equal(saved.local[0].forms.length, 0)
    await open()
    await control('인물 선택 1').check()
    assert.equal(await button('선택한 인물 가져오기 · 1').isEnabled(), false)
    await control('가져올 인물의 저장 범위').selectOption('character')
    await frame.locator('.extra input').check()
    await control('외형 선택 1').uncheck()
    await capture('art-wardrobe-add')
    await button('선택한 인물 가져오기 · 1').click()
    await button('인물 확인').click()
    const appended = await read()
    assert.equal(appended.local.length, 1)
    assert.equal(appended.local[0].id, saved.local[0].id)
    assert.equal(appended.local[0].outfit, saved.local[0].outfit)
    assert.equal(appended.local[0].forms.length, 1)
    assert.equal(appended.content, content)
    await button('기본 설정').click()
    await button('등장인물').click()
    await button('바다의 수호자').click()
    assert.equal(await control('고정 외형').inputValue(), 'white hair, turquoise eyes')
    assert.equal(await control('의상 이름 1').inputValue(), '의식용 망토')
    await button('등대지기').click()
    assert.equal(await control('고정 외형').inputValue(), 'short black hair, amber eyes')
    assert.deepEqual(await read(), appended)
    await panel.locator('.forms').evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(140)
    await shot('art-wardrobe-after')
    assert.ok(await page.evaluate(() => window.__risupostTest.flushSaves()), 'save imported cast')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() =>
        window.__risupostTest?.DBState?.db?.characters?.some(
            (c) => c.name === '한서윤' && c.illustrationCast?.length === 1
        )
    )
    const reopened = await read()
    assert.equal(reopened.content, content)
    assert.deepEqual(reopened.local, appended.local)
    assert.equal(providerCalls.length, 0)
    assert.equal(artCalls.length, 0)
    console.log(
        'Verified opt-in portable cast, selected forms and clothing, rollback, append, scope and reopening, zero calls'
    )
}

export async function wardrobeFixture({
    page,
    shot,
    providerCalls,
    artCalls,
    setupDrawing,
    useStoryModel,
    flag,
    sampleArt
}) {
    await useStoryModel()
    await page.evaluate(() => {
        const db = window.__risupostTest.DBState.db
        db.username = '지우'
        db.sdProvider = ''
        db.personaPrompt =
            '외형: 흑발에 호박색 눈. 근무할 때는 남색 떡볶이 코트와 목도리, 외출할 땐 아이보리 가디건과 체크무늬 치마를 입는다.'
    })
    await page.locator('[data-chat-index="8"] .button-icon-illustration:visible').first().click()
    const panel = page.locator('.art-settings')
    await panel.waitFor()
    await setupDrawing()
    const button = (name) => panel.getByRole('button', { name, exact: true })
    const control = (name) => panel.getByLabel(name, { exact: true })
    if (flag('portable-cast'))
        return importCastFixture({ page, shot, panel, button, control, providerCalls, artCalls, flag })
    if (flag('metadata'))
        return checkPngTags({ page, shot, panel, button, control, providerCalls, artCalls, sampleArt })
    await panel.locator('.art-route summary').click()
    const routes = control('삽화 분석 모델 선택')
    assert.equal(await routes.inputValue(), 'submodel')
    await routes.selectOption('memory')
    assert.equal(await routes.inputValue(), 'memory')
    await control('삽화 분석 모델 검색').fill('ooba')
    assert.ok((await routes.locator('option').count()) >= 7)
    await routes.selectOption('submodel')
    await routes.scrollIntoViewIfNeeded()
    await shot('art-models')
    await button('등장인물').click()
    await button('지우').click()
    await control('현재 페르소나 설명도 자료에 포함').check()
    await button('외형과 의상 분리해서 읽기 · 1회').click()
    await control('추천 의상 이름 1').waitFor()
    assert.equal(providerCalls.length, 1)
    assert.match(providerCalls[0].prompt, /남색 떡볶이 코트/)
    await control('추천 태그').scrollIntoViewIfNeeded()
    await shot('art-lore')
    await button('옷장에 추가').first().click()
    await button('옷장에 추가').click()
    await button('외형에 적용').click()
    await button('의상 선택 1').click()
    await button('복제').click()
    await control('외형 이름').fill('바다의 수호자')
    await control('고정 외형').fill('long white hair, teal eyes')
    await control('의상 이름 1').fill('의식용 망토')
    await control('의상 묘사 1').fill('white cape, silver brooch')
    await button('기본 외형').click()
    await control('이 채팅의 외형과 의상 고정').check()
    await control('이 채팅에서 쓸 외형').selectOption({ label: '바다의 수호자' })
    await control('이 채팅에서 쓸 의상').selectOption({ label: '의식용 망토' })
    assert.equal(await control('고정 외형').inputValue(), 'short black hair, amber eyes')
    await panel.locator('.forms').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('art-forms')
    assert.equal(artCalls.length, 0)
    const snap = await page.evaluate(() => {
        const c = window.__risupostTest.DBState.db.characters.find((c) => c.name === '한서윤')
        return JSON.parse(JSON.stringify(c.chats[0].postArt))
    })
    assert.equal(snap.look.characters.length, 1)
    const person = snap.look.characters[0]
    assert.equal(person.persona, true)
    assert.equal(person.outfits[0].name, '등대 당직복')
    assert.equal(person.forms[0].form, snap.castPins[0].form)
    assert.equal(person.forms[0].outfits[0].id, snap.castPins[0].outfit)
    assert.equal(person.forms[0].outfits[0].name, '의식용 망토')
    await button('바다의 수호자').click()
    assert.equal(await control('고정 외형').inputValue(), 'long white hair, teal eyes')
    await button('기본 외형').click()
    await button('기본 설정').click()
    await button('등장인물').click()
    assert.equal(await control('이 채팅에서 쓸 의상').inputValue(), snap.castPins[0].outfit)
    console.log('Verified model switch, persona analysis, wardrobe variants and independent chat pin.')
}
export async function deskFixture({
    page,
    shot,
    providerCalls,
    artCalls,
    setupDrawing,
    useStoryModel,
    phone,
    flag,
    sampleArt
}) {
    await useStoryModel()
    await setupDrawing()
    const original = await page.evaluate(() => {
        const db = window.__risupostTest.DBState.db
        const chat = db.characters.find((c) => c.name === '한서윤').chats[0]
        const outfits = [
            { id: 'duty', name: '등대 당직복', tags: 'navy duffle coat, knitted scarf' },
            { id: 'casual', name: '외출복', tags: 'ivory cardigan, plaid skirt' }
        ]
        db.illustrationTagPresets = [
            { name: '수채화', tags: 'watercolor illustration, textured paper' },
            { name: '유화', tags: 'oil colors' }
        ]
        chat.postArt = {
            items: [],
            options: { creation: 'series', moments: 2, output: 'image', context: 1 },
            look: {
                extra: 'graphite sketch',
                subTags: 'detailed scenery',
                negative: 'text, logo',
                characters: [
                    {
                        id: 'luna',
                        enabled: true,
                        name: '한서윤',
                        aliases: '서윤',
                        prompt: 'short black hair, amber eyes',
                        outfits,
                        outfit: 'duty',
                        form: 'base',
                        forms: [
                            {
                                form: 'spirit',
                                formName: '바다의 수호자',
                                outfits: [{ id: 'cloak', name: '의식용 망토', tags: 'white cape, silver brooch' }],
                                outfit: 'cloak',
                                prompt: 'long white hair, teal eyes'
                            }
                        ]
                    }
                ]
            }
        }
        return chat.message[8].data
    })
    const root = page.locator('.rp-tool-illustration')
    const desk = root.locator('.art-desk')
    const button = (area, name) => area.getByRole('button', { name, exact: true })
    const press = async (name) => button(desk, name).click()
    const field = (name) => desk.getByLabel(name, { exact: true })
    const tab = async (n) => {
        if (phone) await desk.locator('.desk-tabs button').nth(n).click()
    }
    const close = async () => {
        await root.locator('.rp-head .rp-icon').last().click()
        await root.waitFor({ state: 'detached' })
    }
    const snap = () =>
        page.evaluate(() => {
            const db = window.__risupostTest.DBState.db
            const chat = db.characters.find((c) => c.name === '한서윤').chats[0]
            return JSON.parse(JSON.stringify({ book: chat.postArt, original: chat.message[8].data }))
        })
    const trace = async (key) => {
        const overflow = await desk.evaluate((el) =>
            Array.from(el.querySelectorAll('.workspace>section,.desk-head,.bottom,.workspace'))
                .filter((o) => o.clientWidth && o.scrollWidth > o.clientWidth + 2)
                .map((o) => [o.className, o.scrollWidth, o.clientWidth])
        )
        await shot(key)
        assert.deepEqual(overflow, [])
    }
    if (flag('artauto')) {
        const set = async (on) =>
            page.evaluate((on) => {
                const db = window.__risupostTest.DBState.db
                const c = db.characters.find((c) => c.name === '한서윤'),
                    chat = c.chats[0]
                db.illustrationAuto = on ? [JSON.stringify([c.chaId, chat.id, db.sdProvider])] : []
                db.echoMessage = on
                    ? '서윤은 봉투를 열었다.\n\n“조용히.”\n\n문틈에 그림자가 비쳤다.\n\n<dm-memo>NOSEND-Q</dm-memo>'
                    : '서윤이 봉투를 내려두었다.'
            }, on)
        const send = async (text) => {
            await page.locator('textarea.text-input-area:visible').first().fill(text)
            await page.locator('.button-icon-send:visible').first().click()
        }
        await set(true)
        await send('편지에는 뭐라고 적혀 있어?')
        await page.waitForFunction(
            () =>
                window.__risupostTest.DBState.db.characters.find((c) => c.name === '한서윤').chats[0].postArt?.studies
                    ?.length === 1
        )
        const snap1 = await snap()
        assert.equal(snap1.book.studies[0].beats.length, 2)
        assert.equal(snap1.book.studies[0].beats[0].people[0].id, 'luna')
        assert.equal(providerCalls.length, 1)
        assert.doesNotMatch(providerCalls[0].prompt, /NOSEND-Q|등대 당직복|navy duffle|한서윤|빗방울이 맺혔다/)
        assert.equal(artCalls.length, 0)
        assert.equal(await root.count(), 0)
        const ready = page.locator('[data-chat-index="10"] .post-art-actions button:visible').first()
        await ready.scrollIntoViewIfNeeded()
        await shot('art-auto')
        assert.match(await ready.innerText(), /연출 확인 · 2장/)
        await ready.click()
        await desk.waitFor()
        assert.match(await field('장면 묘사').inputValue(), /folded letter/)
        assert.equal(artCalls.length, 0)
        await close()
        await set(false)
        await send('그다음에는?')
        await page.waitForFunction(() =>
            window.__risupostTest.DBState.db.characters
                .find((c) => c.name === '한서윤')
                .chats[0].message.at(-1)
                .data.includes('봉투를 내려두었다')
        )
        assert.equal(providerCalls.length, 1)
        assert.equal(artCalls.length, 0)
        console.log('Verified automatic analysis for opt-in only, no roster, local cast and no automatic image calls.')
        return
    }
    const first = page.getByText('서윤은 종이를 뒤집어 보았다.', { exact: true }).last()
    await first.scrollIntoViewIfNeeded()
    if (phone) {
        await first.tap()
        await page.locator('.rp-pencil-art').click()
    } else {
        await first.click({ button: 'right' })
        await page.locator('[data-menu-item=message-reading]').click()
        await page.locator('[data-menu-item=illustration-paragraph]').click()
    }
    await desk.waitFor()
    assert.equal(await field('장면 묘사').inputValue(), '서윤은 종이를 뒤집어 보았다.')
    await tab(0)
    await press('본문에서 고르기')
    assert.equal(await page.locator('.rp-pencil-art:visible').count(), 0)
    await field('문단 찾기').fill('빗방울')
    await press('3문단 추가')
    await tab(0)
    await press('1문단 연출')
    assert.equal(providerCalls.length, 0)
    assert.equal(artCalls.length, 0)
    if (flag('artlayout')) {
        const png = await maidPng(sampleArt)
        const mark = button(desk, '한서윤 위치')
        await tab(2)
        const prior = await mark.getAttribute('title')
        await field('구도를 읽을 PNG').setInputFiles(png)
        await field('원본 인물 2의 위치').selectOption('luna')
        assert.equal(await field('원본 인물 1의 위치').inputValue(), '')
        await desk.getByLabel(/시드도 적용/).check()
        await desk.getByLabel(/비율도 적용/).check()
        await desk.locator('.import-pose').evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await trace('art-maid-blocking')
        await press('이 장면에 적용')
        assert.equal(await field('시드').inputValue(), '0')
        assert.match(await mark.getAttribute('title'), /77%, 35%/)
        assert.equal(await desk.locator('.board').getAttribute('data-shape'), 'landscape')
        await press('구도 가져오기 취소')
        assert.equal(await mark.getAttribute('title'), prior)
        assert.equal(await field('시드').inputValue(), '')
        await field('구도를 읽을 PNG').setInputFiles(png)
        await press('이 장면에 적용')
        assert.match(await mark.getAttribute('title'), /25%, 56%/)
        await press('연출 저장')
        await desk.getByText('연출을 저장했어요.', { exact: true }).waitFor()
        const check = await snap()
        assert.equal(check.original, original)
        const prepared = check.book.studies[0].beats[0]
        assert.equal(prepared.seed, '')
        assert.deepEqual(prepared.people[0].center, { x: 0.25, y: 0.56 })
        assert.doesNotMatch(JSON.stringify(check.book), /NOT FOR EXPORT|maiden|old theme|red glasses|reserve tag/)
        assert.equal(providerCalls.length + artCalls.length, 0)
        await close()
        console.log(
            'Verified offline Asset Maid blocking import, actor reassignment, seed zero, selective apply and undo.'
        )
        return
    }
    if (flag('artrescue')) {
        await field('장면 묘사').fill('A folded letter.')
        await field('시드').fill('4468')
        await page.evaluate(() => {
            const put = IDBObjectStore.prototype.put
            window.artBlockedKeys = []
            IDBObjectStore.prototype.put = function (value, key) {
                if (Array.isArray(key) && String(key[1]).startsWith('file/inlay/')) {
                    window.artBlockedKeys.push(key[1].slice('file/'.length))
                    throw new DOMException('Mock full disk', 'QuotaExceededError')
                }
                return put.call(this, value, key)
            }
            window.artRestore = () => {
                IDBObjectStore.prototype.put = put
            }
        })
        await press('한 장 그리기')
        const retry = button(desk, '저장만 다시 시도')
        await retry.waitFor()
        await desk.locator('.recovery img').evaluate((el) => el.decode())
        assert.equal(artCalls.length, 1)
        assert.equal(providerCalls.length, 0)
        assert.equal((await snap()).book.items.length, 0)
        await shot('art-rescue')
        await press('저장만 다시 시도')
        await desk.getByText(/아직 저장되지 않았어요/).waitFor()
        assert.equal(artCalls.length, 1)
        await close()
        await page.locator('[data-chat-index="8"] .post-art-actions button:visible').first().click()
        await button(root, '저장만 다시 시도').waitFor()
        const keys = await page.evaluate(() => {
            window.artRestore()
            return window.artBlockedKeys
        })
        assert.equal(new Set(keys).size, 1)
        await button(root, '저장만 다시 시도').click()
        await button(root, '프롬프트 수정 · 다시 그리기').waitFor()
        const done = await snap()
        assert.equal(done.book.items.length, 1)
        assert.equal(done.book.items[0].attached, true)
        assert.equal(done.book.items[0].seed, 4468)
        assert.equal(done.book.items[0].ref, '{{inlay::' + keys[0].slice(6) + '}}')
        assert.equal(done.book.studies[0].beats[0].result, keys[0].slice(6))
        assert.equal(done.original, original)
        assert.equal(artCalls.length, 1)
        assert.equal(providerCalls.length, 0)
        await close()
        console.log(
            'Verified repeated write failures, retained bytes after closing panel and a save-only retry with one image request.'
        )
        return
    }
    if (flag('artinterrupt')) {
        await field('연출 메모').fill('qa_partial')
        await tab(0)
        await press('고른 문단만 연출 · 1회')
        await desk.getByText(/유효한 연출만/).waitFor()
        assert.equal(providerCalls.length, 1)
        assert.doesNotMatch(providerCalls[0].prompt, /선장님이 남긴|NEVER-/)
        assert.match(providerCalls[0].prompt, /빗방울이 맺혔다/)
        assert.equal((await snap()).book.studies[0].beats[1].scene, '창밖에 빗방울이 맺혔다.')
        await field('연출 메모').fill('qa_bad_response')
        await press('AI로 이 문단 연출 · 1회')
        await desk.getByText(/쓸 수 있는 연출이 없어/).waitFor()
        assert.match(await field('장면 묘사').inputValue(), /folded letter/)
        await field('연출 메모').fill('too slow')
        await press('AI로 이 문단 연출 · 1회')
        const pending = async (cb) => {
            for (let i = 0; !cb() && i < 120; i++) await page.waitForTimeout(40)
            assert.ok(cb())
        }
        await pending(() => providerCalls.length === 3)
        await press('중지')
        await desk.getByText(/중지했어요/).waitFor()
        assert.equal(artCalls.length, 0)
        await press('한 장 그리기')
        await pending(() => artCalls.length === 1)
        await shot('art-in-progress')
        await press('중지')
        await desk.getByText(/중지했어요/).waitFor()
        assert.equal((await snap()).book.items.length, 0)
        await page.waitForTimeout(1950)
        assert.equal(providerCalls.length, 3)
        assert.equal(artCalls.length, 1)
        await press('한 장 그리기')
        await button(desk, '다시 편집').waitFor()
        assert.equal(artCalls.length, 2)
        assert.equal((await snap()).book.items.length, 1)
        await press('다시 편집')
        await press('다시 그리기')
        await button(desk, '다시 편집').waitFor()
        const slider = field('이전 그림과 비교')
        await slider.press('ArrowRight')
        assert.equal(await slider.inputValue(), '51')
        await desk.locator('[data-risu-art="loaded"]').nth(1).waitFor()
        await shot('art-slider')
        assert.equal(artCalls.length, 3)
        assert.equal((await snap()).original, original)
        await close()
        console.log(
            'Verified selected-only partial, malformed response, cancel AI, cancel image, no auto-retry and comparison slider.'
        )
        return
    }
    await press('AI로 이 문단 연출 · 1회')
    await button(desk, '연출 되돌리기').waitFor()
    assert.equal(providerCalls.length, 1)
    assert.doesNotMatch(
        providerCalls[0].prompt,
        /NEVER-|선장님이 남긴|빗방울이 맺혔다|short black hair|navy duffle|\*fx\*/
    )
    assert.match(providerCalls[0].prompt, /한서윤/)
    assert.match(providerCalls[0].prompt, /등대 당직복/)
    await press('연출 되돌리기')
    assert.equal(await field('장면 묘사').inputValue(), '서윤은 종이를 뒤집어 보았다.')
    await tab(0)
    await press('AI로 장면 고르기 · 1회')
    await button(desk, '연출 되돌리기').waitFor()
    assert.equal(providerCalls.length, 2)
    assert.match(providerCalls.at(-1).prompt, /빗방울이 맺혔다/)
    assert.doesNotMatch(providerCalls.at(-1).prompt, /NEVER-|\*fx\*/)
    assert.equal(artCalls.length, 0)
    assert.match(await field('장면 묘사').inputValue(), /folded letter/)
    await field('연출 메모').fill('시선은 편지에 두고, 창밖은 흐리게')
    await trace('art-desk')
    await tab(2)
    await field('한서윤 외형').selectOption('spirit')
    await field('한서윤 의상').selectOption('cloak')
    await field('한서윤 표정과 동작').fill('looking down, faint smile')
    const mark = button(desk, '한서윤 위치')
    await mark.press('ArrowRight')
    await mark.press('Shift+ArrowDown')
    await trace('art-placement')
    await tab(1)
    await field('시드').fill('16126')
    await field('그림체 프리셋').selectOption({ label: '수채화' })
    await desk.locator('.preview summary').click()
    await desk.locator('.preview').scrollIntoViewIfNeeded()
    await trace('art-send')
    await press('연출 저장')
    await desk.getByText('연출을 저장했어요.', { exact: true }).waitFor()
    await close()
    await page.locator('[data-chat-index="8"] .post-art-actions button:visible').first().click()
    await desk.waitFor()
    assert.equal(await field('시드').inputValue(), '16126')
    assert.equal(await field('그림체 프리셋').inputValue(), 'watercolor illustration, textured paper')
    await press('한 장 그리기')
    await desk.locator('[data-risu-art="loaded"]').first().waitFor()
    await button(desk, '다시 편집').waitFor()
    assert.equal(providerCalls.length, 2)
    assert.equal(artCalls.length, 1)
    const { body, auth } = artCalls[0]
    assert.equal(auth, 'Bearer fixture-only')
    assert.equal(body.model, 'nai-diffusion-5-full')
    assert.equal(body.action, 'generate')
    assert.equal(body.parameters.image, undefined)
    assert.equal(body.parameters.seed, 16126)
    assert.equal(body.parameters.n_samples, 1)
    assert.match(body.input, /watercolor illustration/)
    assert.doesNotMatch(JSON.stringify(body), /NEVER-|시선은 편지에 두고|graphite sketch|navy duffle|선장님|\*fx\*/)
    const people = body.parameters.v4_prompt.caption.char_captions
    assert.equal(people.length, 1)
    assert.match(people[0].char_caption, /long white hair, teal eyes/)
    assert.match(people[0].char_caption, /white cape, silver brooch/)
    assert.match(people[0].char_caption, /looking down, faint smile/)
    assert.deepEqual(people[0].centers, [{ x: 0.36, y: 0.57 }])
    const saved = await snap()
    assert.equal(saved.original, original)
    assert.equal(saved.book.items.length, 1)
    assert.equal(saved.book.items[0].paragraph, 1)
    assert.equal(saved.book.items[0].attached, true)
    assert.equal(saved.book.studies[0].beats.length, 2)
    if (flag('artstyle')) {
        await page.evaluate(() => {
            const db = window.__risupostTest.DBState.db
            const c = db.characters.find((c) => c.name === '한서윤')
            const chat = c.chats[0]
            const ref = chat.postArt.items[0].ref
            db.illustrationTagPresets[0].cover = ref
            const owner = JSON.stringify(['chat', c.chaId, chat.id, 'luna'])
            const settings = {
                type: 'character',
                strength: 0.8,
                fidelity: 1,
                sameOutfit: false,
                form: 'spirit',
                outfit: 'cloak',
                enabled: true
            }
            db.illustrationReferences = [
                { owner, ref, title: '망토 착장', ...settings },
                { owner, ref, title: '보내면 안 됨', ...settings, form: 'base', outfit: 'duty' }
            ]
        })
    }
    await press('그림 상세 보기')
    let copies
    if (flag('sharepng')) {
        copies = await checkSharedPng(page, root, shot, flag)
        assert.deepEqual((await snap()).book.items, saved.book.items)
        assert.equal(artCalls.length, 1)
        assert.equal(providerCalls.length, 2)
    }
    await button(root, '프롬프트 수정 · 다시 그리기').click()
    if (copies) {
        await tab(2)
        await mark.press('ArrowLeft')
        const prior = await mark.getAttribute('title')
        assert.doesNotMatch(prior, /36%, 57%/)
        const upload = field('구도를 읽을 PNG')
        await upload.setInputFiles(copies.plain)
        await desk.getByText(/이 PNG에 사용할 수 있는 위치나 비율/).waitFor()
        await upload.setInputFiles(copies.selected)
        await field('원본 인물 1의 위치').waitFor()
        await desk.getByLabel(/시드도 적용/).check()
        await desk.locator('.import-pose').evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await trace('art-back')
        await press('이 장면에 적용')
        assert.equal(await field('시드').inputValue(), '16126')
        assert.match(await mark.getAttribute('title'), /36%, 57%/)
        await press('구도 가져오기 취소')
        assert.equal(await mark.getAttribute('title'), prior)
        await mark.press('ArrowRight')
        await tab(1)
        assert.equal(artCalls.length, 1)
        assert.equal(providerCalls.length, 2)
        console.log('Read downloaded PNG back into the scene, rejected the plain copy, restored location after undo')
    }
    await field('연출 메모').fill('raining heavily')
    await press('AI로 연출 수정 · 1회')
    await button(desk, '연출 되돌리기').waitFor()
    assert.equal(providerCalls.length, 3)
    assert.match(providerCalls.at(-1).prompt, /raining heavily/)
    assert.doesNotMatch(providerCalls.at(-1).prompt, /빗방울이 맺혔다|NEVER-|long white hair|white cape/)
    if (flag('artstyle')) {
        await tab(2)
        const style = field('대표 이미지를 화풍 참조로 전송')
        assert.equal(await style.isChecked(), false)
        await style.check()
        const userRef = desk.getByRole('checkbox', { name: /망토 착장/ })
        await userRef.uncheck()
        assert.equal(await desk.getByText('보내면 안 됨').count(), 0)
        await style.scrollIntoViewIfNeeded()
        await shot('art-style')
        await tab(1)
    }
    await press('다시 그리기')
    await button(desk, '다시 편집').waitFor()
    await desk.locator('[data-risu-art="loaded"]').nth(1).waitFor()
    assert.equal(artCalls.length, 2)
    assert.match(artCalls[1].body.input, /rain-soaked/)
    const final = await snap()
    if (flag('artstyle')) {
        const params = artCalls[1].body.parameters
        assert.equal(params.director_reference_images.length, 1)
        assert.equal(params.director_reference_descriptions[0].caption.base_caption, 'style')
        assert.equal(final.book.items[1].referenceLog.length, 1)
        assert.equal(final.book.items[1].referenceLog[0].type, 'style')
        assert.ok(!JSON.stringify(final.book.items[1].referenceLog).includes('inlay'))
    }
    assert.equal(final.original, original)
    assert.equal(final.book.items.length, 2)
    assert.equal(final.book.items[0].attached, false)
    assert.equal(final.book.items[1].attached, true)
    assert.ok(final.book.items[0].ref.includes(final.book.items[1].parentImage))
    await trace('art-comparison')
    await close()
    const inline = page.locator('[data-chat-index="8"] .post-inline-art')
    await inline.waitFor()
    const proof = page.locator('[data-chat-index="8"] .post-proof')
    await proof.locator('[data-risu-art="loaded"]').waitFor()
    assert.equal(
        await proof.evaluate((el) => el.previousElementSibling?.textContent?.trim()),
        '서윤은 종이를 뒤집어 보았다.'
    )
    await proof.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('art-inline')
    if (flag('artwidth')) {
        const width = async (percent) => {
            await page.evaluate((size) => {
                const char = window.__risupostTest.DBState.db.characters.find((c) => c.name === '한서윤')
                char.chats[0].postArt.options.inlineWidth = size
            }, percent)
            await page.waitForFunction(
                (n) => document.querySelector('.post-inline-art')?.style.width === n + '%',
                percent
            )
            await proof.evaluate((el) => el.scrollIntoView({ block: 'center' }))
            const bounds = await proof.evaluate((el) => {
                const inner = el.querySelector('.post-inline-art')
                const bar = el.querySelector('.variants')
                const wrap = el.parentElement
                const parent = wrap.getBoundingClientRect()
                const box = el.getBoundingClientRect()
                const picture = inner.getBoundingClientRect()
                const actions = [...bar.querySelectorAll('button')].map((b) => b.getBoundingClientRect())
                return {
                    actual: picture.width,
                    expected: Math.min(
                        (box.width * parseInt(inner.style.width)) / 100,
                        (parseFloat(inner.style.maxWidth) * window.innerHeight) / 100
                    ),
                    overflow: Math.max(
                        el.scrollWidth - el.clientWidth,
                        bar.scrollWidth - bar.clientWidth,
                        wrap.scrollWidth - wrap.clientWidth
                    ),
                    clipped: actions.some(
                        (b) => b.x < box.x - 1 || b.right > box.right + 1 || b.width < 28 || b.height < 28
                    ),
                    outside: Math.max(parent.x - box.x, box.right - parent.right),
                    width: box.width
                }
            })
            assert.ok(Math.abs(bounds.actual - bounds.expected) <= 1.5, JSON.stringify(bounds))
            assert.ok(bounds.overflow <= 2 && bounds.outside <= 1 && !bounds.clipped, JSON.stringify(bounds))
            await shot('art-width-' + percent)
            return bounds
        }
        const small = await width(30)
        const large = await width(100)
        assert.ok(Math.abs(small.width - large.width) < 2)
        assert.ok(small.actual < large.actual)
        await width(30)
    }
    await button(proof, '이전 시안').click()
    await proof.getByText('1 / 2', { exact: true }).waitFor()
    assert.equal((await snap()).book.items[0].attached, true)
    assert.equal((await snap()).book.items[1].attached, false)
    await button(proof, '다음 시안').click()
    await proof.getByText('2 / 2', { exact: true }).waitFor()
    await button(proof, '다시 그리기').click()
    assert.match(await field('장면 묘사').inputValue(), /rain-soaked/)
    if (flag('artstyle')) {
        await tab(2)
        assert.equal(await field('대표 이미지를 화풍 참조로 전송').isChecked(), false)
    }
    assert.equal(artCalls.length, 2)
    assert.equal(providerCalls.length, 3)
    assert.equal((await snap()).original, original)
    await close()
    console.log(
        'Verified paragraph selection, model consent, direct/undo, cast, positions, seed, saved plan, NAI payload, single-frame redraw and preserved originals.'
    )
}
async function checkSharedPng(page, root, shot, flag) {
    const { readFile, writeFile } = await import('node:fs/promises')
    const { join } = await import('node:path')
    const { crc32 } = await import('node:zlib')
    const card = root.locator('details.share')
    const summary = card.locator('summary')
    const button = (name) => card.getByRole('button', { name, exact: true })
    await summary.click()
    const copies = {}
    const capture = async (name, preset) => {
        const next = page.waitForEvent('download', { timeout: 10000 })
        await button(name).click()
        const d = await next
        const bytes = await readFile(await d.path())
        copies[preset] = { name: d.suggestedFilename(), mimeType: 'image/png', buffer: bytes }
        await card.getByRole('status').waitFor()
        assert.equal(d.suggestedFilename(), preset === 'plain' ? 'RisuPost.png' : 'RisuPost-tags.png')
        assert.equal(bytes.readUInt32BE(0), 0x89504e47)
        let offset = 8,
            comment = null,
            software = null
        const w = bytes.readUInt32BE(16),
            h = bytes.readUInt32BE(20)
        while (offset + 12 <= bytes.length) {
            const size = bytes.readUInt32BE(offset)
            const body = bytes.subarray(offset + 4, offset + size + 8)
            assert.equal(bytes.readUInt32BE(offset + size + 8), crc32(body))
            const type = body.toString('ascii', 0, 4)
            if (type === 'iTXt') {
                assert.equal(body.toString('ascii', 4, 16), 'Comment\0\0\0\0\0')
                comment = JSON.parse(body.toString('utf8', 16))
            } else if (type === 'tEXt') software = body.toString('utf8', 4)
            else
                assert.ok(
                    ['IHDR', 'IDAT', 'IEND', 'PLTE', 'tRNS', 'cHRM', 'gAMA', 'sRGB', 'iCCP', 'cICP', 'sBIT'].includes(
                        type
                    ),
                    type
                )
            offset += size + 12
        }
        assert.equal(offset, bytes.length)
        assert.equal(software, preset === 'plain' ? null : 'Software\0RisuPost')
        if (comment) {
            assert.equal(w, comment.width)
            assert.equal(h, comment.height)
            assert.doesNotMatch(
                JSON.stringify(comment),
                /NEVER-|alias-|inlay|chaId|chatId|caption.*NOT FOR EXPORT|ref\.|referenceLog|선장님|망토 착장/
            )
        }
        if (process.env.RP_SHOTS) {
            const key =
                (flag('web') ? 'web' : 'desktop') +
                (flag('webkit') ? '-webkit' : '-chrome') +
                (flag('narrow') ? '-narrow' : flag('phone') ? '-phone' : '')
            await writeFile(join(process.env.RP_SHOTS, key + '-share-' + preset + '.png'), bytes)
        }
        return comment
    }
    assert.equal(await button('그림만').getAttribute('aria-pressed'), 'true')
    assert.equal(await capture('그림만 PNG로 저장', 'plain'), null)
    await button('그림체만').click()
    const tags = card.getByLabel('공유할 그림체 태그')
    assert.match(await tags.inputValue(), /watercolor illustration/)
    await tags.fill('watercolor illustration, pencil linework, 종이 질감')
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('art-share-style')
    const style = await capture('태그를 담아 PNG로 저장', 'style')
    assert.equal(style.v4_prompt.caption.base_caption, 'watercolor illustration, pencil linework, 종이 질감')
    assert.deepEqual(style.v4_prompt.caption.char_captions, [])
    assert.equal(style.v4_negative_prompt.caption.base_caption, '')
    assert.equal(style.seed, undefined)
    await button('직접 선택').click()
    const scene = card.getByLabel('공유할 장면·기본 태그')
    assert.doesNotMatch(await scene.inputValue(), /long white hair|silver brooch|teal eyes/)
    await scene.fill('white lighthouse, rain on glass, cool light')
    await card.getByLabel('인물 1 태그 포함').check()
    await card.getByLabel('선택한 인물 위치 포함').check()
    await card.getByLabel(/시드 포함/).check()
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('art-share-tags')
    const offscreen = await card.evaluate((el) =>
        [el, el.parentElement, el.closest('.info')]
            .filter((x) => x.scrollWidth > x.clientWidth + 2)
            .map((x) => x.className)
    )
    assert.deepEqual(offscreen, [])
    const selected = await capture('태그를 담아 PNG로 저장', 'selected')
    assert.equal(selected.seed, 16126)
    assert.equal(selected.v4_prompt.use_coords, true)
    assert.equal(selected.v4_prompt.caption.base_caption, 'white lighthouse, rain on glass, cool light')
    assert.equal(selected.v4_prompt.caption.char_captions.length, 1)
    assert.match(selected.v4_prompt.caption.char_captions[0].char_caption, /silver brooch/)
    assert.deepEqual(selected.v4_prompt.caption.char_captions[0].centers, [{ x: 0.36, y: 0.57 }])
    assert.equal(selected.v4_negative_prompt.caption.base_caption, '')
    await summary.click()
    await card.locator('.body').waitFor({ state: 'detached' })
    await summary.click()
    assert.equal(await button('그림만').getAttribute('aria-pressed'), 'true')
    await summary.click()
    console.log('PNG copies verified: plain, style-only and hand-picked captions with seed and coordinates')
    return copies
}

async function attachMetadata(sampleArt, name, field, data) {
    const { crc32 } = await import('node:zlib')
    const { readFile } = await import('node:fs/promises')
    const source = process.env.RP_STORY_ALT
        ? await readFile(process.env.RP_STORY_ALT)
        : Buffer.from(await sampleArt(), 'base64')
    const body = Buffer.from('iTXt' + field + '\0\0\0\0\0' + JSON.stringify(data))
    const chunk = Buffer.alloc(body.length + 8)
    chunk.writeUInt32BE(body.length - 4, 0)
    body.copy(chunk, 4)
    chunk.writeUInt32BE(crc32(body), body.length + 4)
    return { name, mimeType: 'image/png', buffer: Buffer.concat([source.subarray(0, 33), chunk, source.subarray(33)]) }
}
function maidPng(sampleArt) {
    return attachMetadata(sampleArt, '해무역-구도.png', 'AssetMaid', {
        schema: 'asset-maid.generation',
        version: 1,
        record: {
            snapshot: { name: 'NOT FOR EXPORT' },
            request: {
                provider: 'novelai',
                seed: '0',
                positive: 'old theme, linework, monochrome',
                negative: 'reserve tag',
                requestedSize: { width: 1248, height: 832 },
                characters: [
                    {
                        actorId: 'actor_1',
                        prompt: 'maiden, blue eyes',
                        negativePrompt: 'red glasses',
                        centerX: 0.25,
                        centerY: 0.56
                    },
                    { actorId: 'actor_2', prompt: 'silver hair, hat', centerX: 0.77, centerY: 0.35 }
                ]
            }
        }
    })
}
async function checkPngTags({ page, shot, panel, button, control, providerCalls, artCalls, sampleArt }) {
    const info = {
        seed: 0,
        v4_prompt: {
            caption: {
                base_caption: 'lighthouse, watercolor, blue coat, pencil linework, soft shading',
                char_captions: [{ char_caption: 'amber eyes, short dark hair, navy coat' }]
            }
        },
        v4_negative_prompt: {
            caption: { base_caption: 'caption, logo, text', char_captions: [{ char_caption: 'glasses' }] }
        },
        secret: 'NOT FOR EXPORT'
    }
    const png = await attachMetadata(sampleArt, '바닷가의-시계공.png', 'Comment', info)
    const maid = await maidPng(sampleArt)
    await button('문단별 삽화').click()
    await panel.getByLabel(/한 답변에서 고를 장면 수/).selectOption({ label: '3장' })
    await control('채팅 삽화 너비').press('ArrowRight')
    await button('문단별 삽화').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('art-setup')
    await panel.locator('.extract summary').click()
    await control('태그를 읽을 PNG').setInputFiles([png, maid])
    await button('watercolor').waitFor()
    const file = panel.locator('.extract .pair select').first()
    const sourcePart = panel.locator('.extract .pair select').last()
    await file.selectOption({ label: maid.name })
    await button('monochrome').waitFor()
    await sourcePart.selectOption({ label: '인물 1 · 네거티브' })
    await button('red glasses').waitFor()
    await sourcePart.selectOption({ label: '인물 2' })
    await button('silver hair').waitFor()
    await panel.locator('.extract').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('art-maid-tags')
    await file.selectOption({ label: png.name })
    assert.equal(await button('watercolor').getAttribute('aria-pressed'), 'true')
    assert.equal(await button('lighthouse').getAttribute('aria-pressed'), 'false')
    assert.equal(providerCalls.length, 0)
    await button('AI로 그림체만 선택 · 1회').click()
    await panel.getByText('추천한 태그를 확인하고 적용하세요.').waitFor()
    assert.equal(providerCalls.length, 1)
    assert.doesNotMatch(providerCalls[0].prompt, /NOT FOR EXPORT|amber eyes|바닷가의|short dark hair|logo/)
    assert.match(providerCalls[0].prompt, /blue coat/)
    await panel.locator('.extract').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('art-metadata')
    await button('선택 태그 추가').click()
    const style = panel.locator('.sections .tags textarea').first()
    assert.equal(await style.inputValue(), 'watercolor, pencil linework, soft shading')
    await button('가져오기 취소').click()
    assert.equal(await style.inputValue(), '')
    await button('선택 태그 추가').click()
    await panel.locator('.extract summary').click()
    await button('저장·관리').click()
    await control('그림체 이름').fill('해무역의 수채화')
    await button('그림체 저장').click()
    await control('대표 이미지 파일').setInputFiles(png)
    await panel.locator('.sample [data-risu-art="loaded"]').waitFor()
    await panel.locator('.styles').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('art-covers')
    await button('등장인물').click()
    await button('한서윤').click()
    await panel.locator('.extract summary').click()
    await control('태그를 읽을 PNG').setInputFiles(png)
    await button('navy coat').click()
    await button('선택 태그 추가').click()
    const text = control('캐릭터 프롬프트')
    assert.equal(await text.inputValue(), 'amber eyes, short dark hair')
    const target = panel.locator('.references')
    await target
        .locator('input[type=file]')
        .setInputFiles(process.env.RP_STORY_CASTPAIR ?? process.env.RP_STORY_ALT ?? png)
    await button('참조 영역 편집 1').click()
    await button('왼쪽 인물').click()
    await button('오른쪽 아래').press('Shift+ArrowLeft')
    await button('오른쪽 아래').press('Shift+ArrowUp')
    await button('잘라낼 영역 이동').press('ArrowRight')
    await target.locator('.crop-editor').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('art-crop')
    await button('선택 영역 저장').click()
    await button('참조 영역 편집 1')
        .getByText('자른 영역')
        .or(button('참조 영역 편집 1').filter({ hasText: '자른 영역' }))
        .first()
        .waitFor()
    const crop = await page.evaluate(() =>
        JSON.parse(JSON.stringify(window.__risupostTest.DBState.db.illustrationReferences[0]))
    )
    assert.ok(crop.sourceRef && crop.sourceRef !== crop.ref)
    assert.equal(crop.crop.w, 0.4)
    assert.equal(crop.crop.h, 0.9)
    assert.equal(crop.crop.x, 0.01)
    await button('참조 영역 편집 1').click()
    await button('전체').click()
    await button('원본으로 복원').click()
    const restored = await page.evaluate(() => window.__risupostTest.DBState.db.illustrationReferences[0].ref)
    assert.equal(restored, crop.sourceRef)
    const saved = await page.evaluate(() => {
        const db = window.__risupostTest.DBState.db
        const chat = db.characters.find((c) => c.name === '한서윤').chats[0]
        return JSON.parse(JSON.stringify([db.illustrationTagPresets, chat.postArt]))
    })
    assert.ok(saved[0][0].cover.startsWith('{{inlay::'))
    assert.equal(saved[1].options.creation, 'series')
    assert.equal(saved[1].options.moments, 3)
    assert.equal(saved[1].options.inlineWidth, 80)
    assert.doesNotMatch(JSON.stringify(saved), /NOT FOR EXPORT|fake tag/)
    assert.equal(providerCalls.length, 1)
    assert.equal(artCalls.length, 0)
    console.log(
        'Verified PNG multi-select, filtered model input, tag undo, actor import, preview inlay and stored widths.'
    )
}
