import { describe, expect, test, vi } from 'vitest'

vi.mock('../alert', () => ({ alertError: vi.fn(), notifyError: vi.fn() }))
vi.mock('../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), readImage: vi.fn() }))
vi.mock('../storage/database.svelte', () => ({ getDatabase: vi.fn() }))
vi.mock('../stores.svelte', () => ({ CharEmotion: { set: vi.fn() } }))
vi.mock('./processzip', () => ({ processZip: vi.fn() }))
vi.mock('./request/request', () => ({ requestChatData: vi.fn() }))
vi.mock('../requestLog', () => ({ recordRequestLog: vi.fn() }))

import { applyImageOrientation, generateAIImage } from './stableDiff'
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
})
