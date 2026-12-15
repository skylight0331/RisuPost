import { describe, it, expect } from 'vitest'
import { artPrompt, gallery, normalizeLook, saveIllustration } from './illustrations'
import { direction, maxCast, replaceTags } from './artDirection'
import { artPresets, embeddedScenes, findArt, maxPresets, presetFile, readPresetFile, variationSeed } from './artStudio'
import type { Chat } from '../storage/databaseTypes'

describe('illustration studio', () => {
    it('combines visible cast, layout and light, and applies whole-tag rules once', () => {
        const look = normalizeLook({
            cast: 'hats', extra: 'stars', negative: 'snow', style: 'pixel',
            characters: [
                { name: 'A', description: 'silver hair', enabled: true },
                { name: 'B', description: 'red hair', enabled: false },
            ],
            composition: 'comic', shot: 'wide', light: 'night', rules: 'stars => glow\nhats =>\nGLOW => fire',
        })
        const text = artPrompt('sky, winter hats',look)
        expect(text).toContain('sky, winter hats, A: silver hair, wide establishing shot')
        expect(text).toContain('moonlight')
        expect(text).toContain('2 by 2')
        expect(text).toContain('pixel art')
        expect(text).toContain('glow')
        expect(text).not.toMatch(/red hair|fire|, hats,|snow/)
        expect(replaceTags('a, A, a*, abc', 'a* => $1\nA => B')).toBe('B, B, $1, abc')
    })
    it('keeps presets bounded, portable, and independent of prompt, seed, images and credentials', () => {
        const source = { ...normalizeLook(), characters: Array(20).fill({ name: 'A', enabled: true, description: 'x'.repeat(512) }),
            extra: 'sky', secret: 'no', seed: 170, scene: 'chat log', ref: 'picture bytes', steps: 24, orientation: 'square' as const }
        const file = presetFile('one', source)
        expect(file).not.toMatch(/secret|picture bytes|chat log|170/)
        const p = readPresetFile(file)
        expect(p.name).toBe('one')
        expect(p.look.characters).toHaveLength(maxCast)
        expect(p.look.characters[0].description).toHaveLength(480)
        expect(p.look.orientation).toBe('square')
        expect(p.look.steps).toBe(24)
        source.characters[0].name = 'changed'
        expect(p.look.characters[0].name).toBe('A')
        expect(readPresetFile('{broken')).toBeUndefined()
        expect(readPresetFile('{"version":1}')).toBeUndefined()
        expect(readPresetFile(file + ' '.repeat(64000))).toBeUndefined()
        expect(artPresets([p,p,null])).toHaveLength(1)
        expect(artPresets(Array.from({length:50},(_,i) => ({name:String(i),look:{}})))).toHaveLength(maxPresets)
        expect(direction({ steps: 10.1, guidance: Infinity, light: 'invalid' })).toMatchObject({steps:undefined, guidance:undefined, light:'auto'})
    })
    it('looks back at most 12 turns, skipping comments, excluded and disabled text, and links one frame per turn', () => {
        const chat = {message: Array.from({length: 16}, (_,i) => ({
            chatId: 'm'+i, data: i === 9 ? 'no tags' : '{{image_prompt::image '+i+'}}', role: 'char', disabled: i === 10, isComment: i===11,
        })), postMemory: { cards: [], excluded: ['m12'] }} as Chat
        chat.message[13].data = '<illustration>sun</illustration> {{asset_prompt::moon}} {{asset_prompt::moon}}'
        let id = 0
        const rows = embeddedScenes(chat,13,() => String(++id))
        expect(rows.map(i=>i.at)).toEqual([5,6,7,8,13,13])
        expect(rows.slice(-2).map(r=>r.attached)).toEqual([true,false])
        expect(rows[5].source.id).toBe('m13')
        expect(embeddedScenes(chat,14.5,()=>'x')).toEqual([])
    })
    it('searches titles, fixed seeds, labels and favorite flags', () => {
        const chat = {message:[]} as Chat
        saveIllustration(chat,{...normalizeLook(),scene:'',caption:'Moon',seed:0,provider:'local',favorite:true,at:0,
            ref:'{{inlay::8c66be79-33de-4474-8b09-c14d02658712}}',attached:false,width:16,height:16})
        const art=gallery(chat)
        expect(findArt(art,'moon','fav')).toHaveLength(1)
        expect(findArt(art,'0','loose')).toHaveLength(1)
        expect(findArt(art,'','attached')).toHaveLength(0)
        expect(variationSeed('4294967295',1,()=>17)).toBe(0)
        expect(variationSeed('0',3,()=>17)).toBe(3)
        expect(variationSeed('',3,()=>17)).toBe(17)
        expect(()=>variationSeed('NaN',1,()=>17)).toThrow()
    })
})
