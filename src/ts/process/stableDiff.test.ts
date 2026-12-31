import { describe, expect, test, vi } from 'vitest'

vi.mock('../alert', () => ({ alertError: vi.fn(), notifyError: vi.fn() }))
vi.mock('../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), readImage: vi.fn() }))
vi.mock('../storage/database.svelte', () => ({ getDatabase: vi.fn() }))
vi.mock('../stores.svelte', () => ({ CharEmotion: { set: vi.fn() } }))
vi.mock('./processzip', () => ({ processZip: vi.fn() }))
vi.mock('./request/request', () => ({ requestChatData: vi.fn() }))
vi.mock('../requestLog', () => ({ recordRequestLog: vi.fn() }))

import { applyImageOrientation, formatNaiPrompt, generateAIImage } from './stableDiff'
import { getDatabase } from '../storage/database.svelte'
import { globalFetch } from '../globalApi.svelte'

describe('applyImageOrientation', () => {
  test('keeps configured dimensions without an orientation', () => {
    expect(applyImageOrientation(1024, 640)).toEqual({ height: 640, width: 1024 })
  })

  test('places the longer edge on the width for landscape', () => {
    expect(applyImageOrientation(640, 1024, 'landscape')).toEqual({ height: 640, width: 1024 })
  })

  test('places the longer edge on the height for portrait', () => {
    expect(applyImageOrientation(1024, 640, 'portrait')).toEqual({ height: 1024, width: 640 })
  })
})

describe('illustration provider options', () => {
  test('WebUI respects seed 0, positive and negative prompts, orientation and abort signal', async () => {
    vi.mocked(getDatabase).mockReturnValue({ sdProvider: 'webui', webUiUrl: 'http://127.0.0.1:1234', sdConfig: {width: 1024, height: 640} } as any)
    vi.mocked(globalFetch).mockResolvedValue({ok:true, data:{images:['abc']},status:200,headers:{}})
    const controller = new AbortController()
    const opts = { seed: 0, signal: controller.signal, orientation: 'portrait' as const }
    expect(await generateAIImage('scene', {} as any, 'avoid', 'inlay', opts)).toBe('data:image/png;base64,abc')
    expect(globalFetch).toHaveBeenCalledWith('http://127.0.0.1:1234/sdapi/v1/txt2img',
      expect.objectContaining({abortSignal: controller.signal, body:expect.objectContaining({
        seed:0, width:640, height:1024, prompt:'scene', negative_prompt:'avoid'
      })}))
    controller.abort()
    await expect(generateAIImage('scene', {} as any, '', 'inlay', opts)).rejects.toMatchObject({name:'AbortError'})
    expect(globalFetch).toHaveBeenCalledTimes(1)
  })
})

describe('one-shot studio controls', () => {
  test('isolates NovelAI cast captions and sends matching positive and negative coordinates only for this request', async () => {
    const config = { sdProvider:'novelai', NAIImgUrl:'https://example.invalid/', NAIImgModel:'nai-diffusion-4-5-full',
      NAIImgConfig:{ width:832, height:1216, reference_mode:'none' } }
    vi.mocked(getDatabase).mockReturnValue(config as any)
    vi.mocked(globalFetch).mockResolvedValue({ok:true,data:new Uint8Array(),status:200,headers:{}})
    const capture = () => (vi.mocked(globalFetch).mock.calls.at(-1)[1].body as any).parameters
    for (const model of ['nai-diffusion-4-5-full', 'nai-diffusion-5-full']) {
      config.NAIImgModel = model
      await generateAIImage('coast', {} as any, 'rain', 'inlay', { portraits: [
        { prompt: '(hair)', negative: 'hat', position: 'left' }, { prompt: 'coat', negative: '', position: 'right' },
      ] })
      expect(capture()).toMatchObject({
        use_coords:true, v4_prompt:{ use_coords:true, caption:{base_caption:'coast', char_captions:[
          {char_caption:'{hair}', centers:[{x:.2,y:.5}]}, {char_caption:'coat', centers:[{x:.8,y:.5}]},
        ]}}, v4_negative_prompt:{ caption:{base_caption:'rain', char_captions:[
          {char_caption:'hat', centers:[{x:.2,y:.5}]}, {char_caption:'', centers:[{x:.8,y:.5}]},
        ]}},
      })
    }
    await generateAIImage('coast', {} as any, '', 'inlay')
    expect(capture()).toMatchObject({use_coords:false, v4_prompt:{caption:{char_captions:[]}}})
  })

  test.each(['nai-diffusion-5-full','nai-diffusion-5-curated'])('builds versioned V5 prompts and one-call references for %s', async (model) => {
    const config = { sdProvider:'novelai',NAIImgUrl:'https://example.invalid/',NAIImgModel:model,
      NAIImgConfig:{ width:832,height:1216,scale:12,sampler:'ddim_v3',reference_mode:'vibe',vibe_data:{encodings:{}} } }
    vi.mocked(getDatabase).mockReturnValue(config as any)
    vi.mocked(globalFetch).mockResolvedValue({ok:true,data:new Uint8Array(),status:200,headers:{}})
    const capture = () => vi.mocked(globalFetch).mock.calls.at(-1)[1].body as any
    await generateAIImage('night',{} as any,'blur','inlay',{
      portraits:[{prompt:'(coat)',negative:'hat',position:'right'}],
      preciseReferences:[{type:'character',strength:3.5,sameOutfit:true,fidelity:.8,png:'portrait'}],
    })
    expect(capture()).toMatchObject({ action:'generate',model,use_new_shared_trial:true,parameters:{
      params_version:4,image_format:'png',n_samples:1,scale:10,sampler:'k_euler_ancestral',
      characterPrompts:[{prompt:'{coat}',uc:'hat',center:{x:.8,y:.5}}],
      director_reference_descriptions:[{caption:{base_caption:'character_mainoutfit'}}],
      director_reference_images:['portrait'],director_reference_strength_values:[3.5],
      director_reference_secondary_strength_values:[0],
    }})
    expect(JSON.stringify(capture())).not.toContain('reference_image_multiple')
    await generateAIImage('new image',{} as any,'','inlay')
    expect(capture().parameters.director_reference_images).toEqual([])
    expect(capture().parameters.characterPrompts).toEqual([])
    Object.assign(config, { NAII2I: true })
    Object.assign(config.NAIImgConfig, { reference_mode: 'character', character_image: true, character_base64image: 'privatePortrait', image:true, base64image:'privateCanvas' })
    await generateAIImage('one page',{} as any,'','inlay',{ listedReferencesOnly:true })
    expect(vi.mocked(globalFetch).mock.calls.at(-1)[1].noProxyRetry).toBe(true)
    expect(capture().parameters.director_reference_images).toEqual([])
    expect(capture().action).toBe('generate')
    expect(JSON.parse(JSON.stringify(capture().parameters))).not.toHaveProperty('image')
    expect(JSON.stringify(capture())).not.toContain('private')
    Object.assign(config,{ NAII2I:false })
    config.NAIImgModel = 'nai-diffusion-4-5-full'
    config.NAIImgConfig.reference_mode = 'none'
    await generateAIImage('old model',{} as any,'','inlay')
    expect(capture().parameters.params_version).toBe(3)
    expect(capture()).not.toHaveProperty('use_new_shared_trial')
  })

  test('applies a square without exceeding the original area, and only uploads references on explicit calls', async () => {
    const config = { sdProvider: 'webui', sdSteps: 20, sdCFG: 8, webUiUrl: 'http://127.0.0.1:1234', sdConfig:{width:1024, height:640, enable_hr:true} }
    vi.mocked(getDatabase).mockReturnValue(config as any)
    vi.mocked(globalFetch).mockResolvedValue({ok:true, data:{images:['abc']},status:200,headers:{}})
    await generateAIImage('city',{} as any,'cars','inlay',{orientation:'square',steps:17,guidance:2.4,reference:{png:'test',strength:.55}})
    expect(globalFetch).toHaveBeenLastCalledWith('http://127.0.0.1:1234/sdapi/v1/img2img',expect.objectContaining({
      body:expect.objectContaining({width:768,height:768,steps:17,cfg_scale:2.4,init_images:['test'],denoising_strength:.55,enable_hr:false})
    }))
    await generateAIImage('city',{} as any,'','inlay', {steps:150, guidance:-1})
    const request = vi.mocked(globalFetch).mock.calls.at(-1)
    expect(request[0]).toContain('/txt2img')
    expect(request[1].body).toMatchObject({steps:20,cfg_scale:8,enable_hr:true})
    expect(request[1].body).not.toHaveProperty('init_images')
  })

  test('NovelAI uses the chosen image alone and drops it on the next call', async () => {
    const config = {sdProvider:'novelai', NAIImgUrl:'https://example.invalid/', NAIImgModel:'nai-diffusion-4-5-full',
      NAIImgConfig:{ width:832,height:1216,steps:26,scale:6,reference_mode:'character' }}
    vi.mocked(getDatabase).mockReturnValue(config as any)
    vi.mocked(globalFetch).mockResolvedValue({ok:true,data:new Uint8Array(),status:200,headers:{}})
    await generateAIImage('night',{} as any,'','inlay',{steps:19,guidance:5,reference:{png:'test',strength:.7}})
    expect(vi.mocked(globalFetch).mock.calls.at(-1)[1].body).toMatchObject({
      action:'img2img',parameters:{steps:19,scale:5,image:'test',strength:.7,director_reference_images:[]}
    })
    config.NAIImgConfig.reference_mode = 'none'
    await generateAIImage('night',{} as any,'','inlay')
    expect(vi.mocked(globalFetch).mock.calls.at(-1)[1].body).toMatchObject({action:'generate',parameters:{image:undefined,steps:26}})
  })

  test('preserves Danbooru tags and V5 weight blocks, supports AI Choice coords, Medium Effort, and prevents global character reference leaks', async () => {
    expect(formatNaiPrompt('0.95::artist:sho (sho lwlw) ::, 1990s (style), toon_(style), (hair), [1boy, solo]', true))
      .toBe('0.95::artist:sho (sho lwlw) ::, 1990s (style), toon_(style), {hair}, [1boy, solo]')
    expect(formatNaiPrompt('(hair), artist:sho (sho lwlw)', false))
      .toBe('{hair}, artist:sho {sho lwlw}')

    const config = {
      sdProvider: 'novelai',
      NAIImgUrl: 'https://example.invalid/',
      NAIImgModel: 'nai-diffusion-5-full',
      NAIImgConfig: {
        width: 832,
        height: 1216,
        steps: 28,
        scale: 5.5,
        cfg_rescale: 0.3,
        sampler: 'k_euler_ancestral',
        noise_schedule: 'karras',
        reference_mode: 'character',
        character_image: true,
        character_base64image: 'globalBotPortrait'
      }
    }
    vi.mocked(getDatabase).mockReturnValue(config as any)
    vi.mocked(globalFetch).mockResolvedValue({ ok: true, data: new Uint8Array(), status: 200, headers: {} })
    const capture = () => vi.mocked(globalFetch).mock.calls.at(-1)[1].body as any

    await generateAIImage('0.95::artist:sho (sho lwlw) ::, bright room', {} as any, 'blur', 'inlay', {
      activity: 'illustration',
      useCoords: false,
      portraits: [
        { prompt: 'boy, short hair', negative: '', position: 'left', center: { x: 0.2, y: 0.5 } },
        { prompt: 'girl, long hair', negative: '', position: 'right', center: { x: 0.8, y: 0.5 } }
      ]
    })
    expect(capture().input).toBe('0.95::artist:sho (sho lwlw) ::, bright room')
    expect(capture().parameters).toMatchObject({
      add_original_image: false,
      use_coords: false,
      director_reference_images: [],
      v4_prompt: {
        use_coords: false,
        caption: {
          base_caption: '0.95::artist:sho (sho lwlw) ::, bright room',
          char_captions: [
            { char_caption: 'boy, short hair', centers: [{ x: 0, y: 0 }] },
            { char_caption: 'girl, long hair', centers: [{ x: 0, y: 0 }] }
          ]
        }
      }
    })

    // V5 Full Medium Effort payload alignment
    config.NAIImgModel = 'nai-diffusion-5-full-medium'
    await generateAIImage('sunny park', {} as any, 'worst quality', 'inlay', {
      activity: 'illustration',
      useCoords: false,
      portraits: [{ prompt: 'girl, smiling', negative: 'hat', position: 'auto' }]
    })
    const medium = capture()
    expect(medium.model).toBe('nai-diffusion-5-full-medium')
    expect(medium.parameters).toMatchObject({
      params_version: 4,
      steps: 14,
      sampler: 'k_euler_ancestral',
      negative_prompt: '',
      ucPresetId: 'heavy',
      qualityPresetId: 'standard',
      tag_hint_qt: 1,
      tag_hint_uc_preset: 2,
      straight_alpha: true,
      image_format: 'png',
      v4_negative_prompt: {
        caption: {
          base_caption: '',
          char_captions: [{ char_caption: '', centers: [{ x: 0, y: 0 }] }]
        }
      }
    })
    expect(medium.parameters).not.toHaveProperty('cfg_rescale')
    expect(medium.parameters).not.toHaveProperty('qualityToggle')
    expect(medium.parameters).not.toHaveProperty('skip_cfg_above_sigma')
  })
})
