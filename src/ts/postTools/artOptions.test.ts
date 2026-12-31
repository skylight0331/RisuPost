import { describe, expect, it } from 'vitest'
import type { Chat, Database, character, loreBook } from '../storage/databaseTypes'
import { reissueMessageIds } from '../chatClone'
import { artOptions, appearanceNotes, appearanceSources, appearanceTags, readAppearance, splitCards,
    effectiveCards, isAuto, scopedCards, setAuto, settingLook } from './artOptions'
import { normalizeLook, type IllustrationLook } from './illustrations'
import { inputForArt, pendingRun, planImages } from './artPlan'
import { comicPage, dialogue, dialogueLines, panelGrid, type ComicPage } from './comic'
import { sourceOf } from './sceneSources'
import { comicLayout, normalizePanels, panelLabel, readingOrder } from './panelOptions'

const cast = (name:string, description:string, enabled=true) => ({name,description,enabled})
const setup = () => {
    const chat: Chat = { id:'chat',name:'water',note:'',localLore:[],message:[
        {role:'user',chatId:'one',data:'From the tower.'},
        {role:'char',chatId:'two',data:'<think>secret</think>서하가 하늘을 보았다.\n\n“정말 멋지네.”\n\n「내일 또 오자.」'},
    ] }
    const char = { name:'서하',chaId:'host',chats:[chat],globalLore:[] } as character
    const db = { characters:[char],loreBook:[],loreBookPage:0 } as Database
    return {db,char,chat}
}
const note = (key:string, content:string, more:Partial<loreBook>={}) => ({key,content,...more} as loreBook)

describe('illustration settings and cast scopes', () => {
    it('keeps opt-in local to an exact chat and character and never in a chat export', () => {
        const {db,char,chat} = setup()
        const before = JSON.stringify(chat)
        setAuto(db,char,chat,true)
        setAuto(db,char,chat,true)
        expect(db.illustrationAuto).toHaveLength(1)
        expect(isAuto(db,char,chat)).toBe(true)
        expect(isAuto(db,char,{...chat,id:'different'})).toBe(false)
        expect(isAuto(db,{...char,chaId:'another'},chat)).toBe(false)
        expect(JSON.stringify(chat)).toBe(before)
        setAuto(db,char,chat,false)
        expect(isAuto(db,char,chat)).toBe(false)
    })
    it('resolves overrides including disabled cards and handles collisions without changing original scopes', () => {
        const {db,char,chat} = setup()
        chat.postArt = {items:[],look:{...normalizeLook(),characters:[cast('서하','local'),cast('Rain','disabled',false)]}}
        char.illustrationCast = [cast('서하','shared'),cast('River','river')]
        db.illustrationCast = [cast('rain','global'),cast('Sky','sky')]
        const all = scopedCards(db,char,chat)
        expect(new Set(all.map(c=>c.id)).size).toBe(6)
        expect(effectiveCards(all).map(c=>c.description)).toEqual(['local','river','sky'])
        all[0].scope='character'
        const part=splitCards(all)
        expect(part.chat).toHaveLength(1)
        expect(part.global).toHaveLength(2)
        expect(part.character).toHaveLength(3)
        expect(part.character[0]).not.toHaveProperty('scope')
        expect(chat.postArt.look.characters).toHaveLength(2)
    })
    it('searches the full roster before limiting matches for a single request', () => {
        const {db,char,chat} = setup()
        char.illustrationCast = Array.from({length:6},(_,i)=>cast('name'+i,'a'))
        db.illustrationCast = [cast('Orchid','purple')]
        expect(effectiveCards(scopedCards(db,char,chat),'Orchid walked by.').map(c=>c.name)).toEqual(['Orchid'])
        expect(effectiveCards(scopedCards(db,char,chat),'No one present.')).toEqual([])
    })
    it('matches visible local, character and active shared lore and hides inactive folder trees and regex entries', () => {
        const {db,char,chat} = setup()
        chat.localLore = [note('서하','외모: silver hair\n성격: shy'),note('별','private',{disabled:true}),
            note('','hidden',{id:'root',mode:'folder',disabled:true}),
            note('','hidden',{id:'leaf',folder:'root',mode:'folder'}),
            note('서하','hidden',{folder:'leaf'}),note('서하','hidden',{useRegex:true})]
        char.globalLore = [note('Mira, Smile','Eyes: green. cheerful.'),note('Someone','unrelated')]
        db.loreBook=[{name:'active',data:[note('서하','머리카락: side braid')]},{name:'other',data:[note('서하','hidden')]}]
        char.desc='<think>private</think>known details'
        const matches=appearanceSources(char,chat,{...cast('서하',''),aliases:'Mira'},db)
        expect(matches.map(m=>m.kind)).toEqual(['chat','character','global','profile'])
        expect(appearanceTags(matches)).toBe('silver hair, green, side braid')
        expect(JSON.stringify(matches)).not.toMatch(/unrelated|private|hidden/)
        expect(appearanceNotes(char,chat,db)).toHaveLength(5)
        expect(readAppearance({tags:'blue, braid'})).toBe('blue, braid')
        expect(readAppearance({tags:'{{asset::hidden}}'})).toBe('')
        expect(readAppearance({tags:'x'.repeat(481)})).toBe('')
    })
    it('migrates preset tags once, preserves the original and bounds imported controls', () => {
        const legacy={style:'ink',extra:'moonlight'} as IllustrationLook
        const converted=settingLook(legacy)
        expect(converted.style).toBe('free')
        expect(converted.extra).toContain('moonlight')
        expect(converted.extra).toContain('manga')
        expect(settingLook(converted)).toEqual(converted)
        expect(legacy.style).toBe('ink')
        expect(artOptions({variants:24,panels:76,context:-10,seed:'-1'})).toMatchObject({variants:1,panels:{min:3,max:3},context:1,seed:''})
    })
})

describe('illustration and comic plans', () => {
    const options=artOptions({output:'comic',panels:3,reading:'rtl',context:2})
    it('keeps old fixed counts, validates ranges and defaults new comics to automatic choices', () => {
        expect(options.panels).toEqual({min:3,max:3})
        expect(options.sequence).toBe('cinema')
        expect(artOptions({output:'comic'})).toMatchObject({panels:'auto',sequence:'auto',layout:'auto',reading:'auto'})
        for (const bad of [null, 0, 7, -2, 4.3, {}, '6', {min:0,max:7}, {min:5,max:4}, {min:1,max:3.4}]) {
            expect(normalizePanels(bad)).toEqual({min:3,max:3})
        }
        expect(panelLabel('auto')).toBe('1–6')
        expect(panelLabel(normalizePanels(1))).toBe('1')
        expect(panelLabel({min:4,max:6})).toBe('4–6')
        expect(comicLayout('auto',2)).toBe('strip')
        expect(comicLayout('auto',3)).toBe('page')
        expect(comicLayout('auto',6)).toBe('vertical')
        expect(comicLayout('page',6)).toBe('page')
        expect(readingOrder('auto','「마지막이야」')).toBe('ltr')
        expect(readingOrder('auto','いつか、海に行こう')).toBe('rtl')
        expect(readingOrder('ltr','いつか、海に行こう')).toBe('ltr')
    })
    it('enforces both bounds before rendering and validates assistant framing', () => {
        const {chat,char}=setup()
        const look=normalizeLook()
        const plan=artOptions({output:'comic',panels:{min:2,max:5}})
        const input=inputForArt(chat,1,plan,true)
        expect(input.system).toContain('between 2 and 5')
        expect(input.system).toContain('shot')
        const assisted=Array.from({length:7},(_,i)=>({scene:'action '+i,shot:i===0?'pov':'bad',ref:'fake'}))
        for (let n=0;n<=7;n++) {
            const frames=planImages(chat,char,1,plan,look,assisted.slice(0,n))
            expect(frames).toHaveLength(n>=2&&n<=5?n:0)
            if (!frames.length) continue
            expect(frames[0].shot).toBe('pov')
            expect(frames.at(-1).shot).toBe('face')
            expect(frames.every(f=>f.ref===undefined)).toBe(true)
        }
        const forced={...plan,sequence:'landscape' as const}
        expect(planImages(chat,char,1,forced,look,assisted.slice(0,2)).map(f=>f.shot)).toEqual(['wide','wide'])
        const adaptive=artOptions({output:'comic'})
        for (const n of [1,6]) expect(planImages(chat,char,1,adaptive,look,assisted.slice(0,n))).toHaveLength(n)
        expect(planImages(chat,char,1,adaptive,look,assisted)).toEqual([])
    })
    it('finds visible beats and local framing without an auxiliary model', () => {
        const {chat,char}=setup()
        const local=artOptions({output:'comic',assist:false})
        const look=normalizeLook()
        const make=() => planImages(chat,char,1,local,look)
        expect(make().map(f=>[f.shot,f.text])).toEqual([['wide',''],['face','정말 멋지네.'],['face','내일 또 오자.']])
        chat.message[1].data='A quiet smile.'
        expect(make().map(f=>f.shot)).toEqual(['face'])
        chat.message[1].data='A view of the sea. Seoha is running. She smiles.'
        expect(make().map(f=>f.shot)).toEqual(['wide','full','face'])
        local.panels={min:1,max:2}
        expect(make()).toHaveLength(2)
        local.panels={min:5,max:6}
        expect(make()).toHaveLength(5)
        chat.message[1].data='“잘 가.”'
        expect(make().filter(f=>f.text)).toHaveLength(1)
        expect(new Set(make().map(f=>f.shot)).size).toBeGreaterThan(1)
        chat.message[1].data='<think>{{image_prompt::private}}</think>{{asset_prompt::sun}}'
        // A plugin-only message is not a comic scene, even when it names an image prompt.
        expect(make()).toEqual([])
        chat.message[1].data='{{asset_prompt::sun}}비가 내렸다.'
        expect(make().map(f=>f.scene)).toEqual(Array(5).fill('비가 내렸다.'))
        chat.message[1].data='어둠이 내렸다.\n\n그가 돌아섰다.\n\n가로등이 켜졌다.\n\n하늘을 바라보았다.\n\n“응.”\n\n그가 웃었다.\n\n“안녕.”'
        expect(make()).toHaveLength(6)
    })
    it('uses visible dialogue only, ignoring arbitrary model text, ids and actions', () => {
        const {chat,char}=setup()
        const input=inputForArt(chat,1,options,true)
        expect(input.data.messages).toHaveLength(2)
        expect(JSON.stringify(input)).not.toContain('secret')
        expect(input.data.quotes).toEqual(['정말 멋지네.','내일 또 오자.'])
        const frames=planImages(chat,char,1,options,normalizeLook(),[
            {scene:'night',line:0,ref:'fake',text:'made up'}, {scene:'moon',line:2,kind:'thought'}, {scene:'sky',line:5},
        ])
        expect(frames.map(f=>f.text)).toEqual(['','내일 또 오자.',''])
        expect(frames.map(f=>f.shot)).toEqual(['wide','half','face'])
        expect(frames[1].kind).toBe('thought')
        expect(frames[0].ref).toBeUndefined()
        expect(planImages(chat,char,1,options,normalizeLook(),[{scene:'just one'}])).toEqual([])
        expect(planImages(chat,char,1,options,normalizeLook(),[{}, {}, {}])).toEqual([])
        expect(planImages(chat,char,1,artOptions({...options,bubbles:false}),normalizeLook()).every(f=>!f.text)).toBe(true)
        chat.message[1].disabled=true
        expect(inputForArt(chat,1,options,false)).toBeUndefined()
    })
    it('resumes only matching sources with valid panel references and discards pending work on branching', () => {
        const {chat,char}=setup()
        const look=normalizeLook()
        const frames=planImages(chat,char,1,options,look)
        chat.postArt={items:[],pending:{source:sourceOf(chat.message[1]),frames,look,options,provider:'webui',usedReference:false}}
        frames[0].ref='{{inlay::8c66be79-33de-4474-8b09-c14d02658711}}'
        expect(pendingRun(chat,1).frames[0].ref).toBe(frames[0].ref)
        frames[0].casting='invalid' as never
        expect(pendingRun(chat,1).frames[0].casting).toBeUndefined()
        frames[1].ref='https://invalid'
        expect(pendingRun(chat,1)).toBeUndefined()
        delete frames[1].ref
        chat.message[1].data+='!'
        expect(pendingRun(chat,1)).toBeUndefined()
        reissueMessageIds(chat,chat.message.map(m=>m.chatId))
        expect(chat.postArt.pending).toBeUndefined()
    })
    it('places a full-width lead, mirrors columns without reversing rows and fits every panel inside the page', () => {
        for (const layout of ['page','vertical','strip'] as const) for (const n of [1,2,3,4,5,6]) {
            const frames = Array.from({length:n},(_,i)=>({ref:'{{inlay::8c66be79-33de-4474-8b09-c14d0265871'+i+'}}'}))
            const page=comicPage({layout,reading:'ltr',frames} as ComicPage)
            const grid=panelGrid(page)
            const rtl=panelGrid({...page,reading:'rtl'})
            expect(grid.boxes).toHaveLength(n)
            expect(Math.max(grid.width,grid.height)).toBeLessThanOrEqual(4096)
            for (const [i,b] of grid.boxes.entries()) for (const other of grid.boxes.slice(i+1)) {
                expect(b.x+b.width < other.x || other.x+other.width < b.x ||
                    b.y+b.height < other.y || other.y+other.height < b.y).toBe(true)
            }
            for (const [i,b] of grid.boxes.entries()) {
                expect(b.y).toBe(rtl.boxes[i].y)
                expect(b.x+rtl.boxes[i].x+b.width).toBe(grid.width)
                expect(b.x+b.width).toBeLessThan(grid.width)
                expect(b.y+b.height).toBeLessThan(grid.height)
            }
            if (layout==='page'&&(n===3||n===5)) expect(grid.boxes[0].width).toBeGreaterThan(grid.boxes[1].width)
        }
        expect(comicPage({frames:[{ref:'bad'}]} as ComicPage)).toBeUndefined()
    })
    it('balances short lines without breaking words and fits long strings', () => {
        expect(dialogue('“Hello.” 「안녕」 『yes』')).toEqual(['Hello.','안녕','yes'])
        expect(dialogueLines('그럼 이번엔 네가 답해 줄래?',12,s=>s.length)).toEqual(['그럼 이번엔 네가','답해 줄래?'])
        expect(dialogueLines('가나다라마바사아자차',4,s=>s.length).every(row=>row.length<=4)).toBe(true)
    })
})
