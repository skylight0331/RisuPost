// @vitest-environment node
import { expect, test } from 'vitest'
import { openBootView, sealBootView } from './bootView'

test('only a verified startup view from this shell launch is reusable', async () => {
    const view = { data: new Uint8Array([0, 122, 128, 255]), epoch: '8', etag: 'db-v1' }
    const stored = await sealBootView(view, 'test-launch-a')
    expect(stored).not.toHaveProperty('data')
    expect(await openBootView(stored, 'test-launch-a')).toEqual(view)
    await expect(openBootView(stored, 'test-launch-b')).rejects.toThrow()
    await expect(openBootView({ ...stored, etag: 'another' }, 'test-launch-a')).rejects.toThrow()
    await expect(openBootView({ ...stored, epoch: '9' }, 'test-launch-a')).rejects.toThrow()
    new Uint8Array(stored.bytes)[1] ^= 1
    await expect(openBootView(stored, 'test-launch-a')).rejects.toThrow()
})
