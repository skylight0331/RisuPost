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
