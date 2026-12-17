import { afterEach, expect, it, vi } from 'vitest'
import { offerRegionLink, receiveRegionLinks } from './relay'

class TestChannel {
    static open = new Set<TestChannel>()
    onmessage: (event: { data: unknown }) => void
    constructor(readonly name: string) { TestChannel.open.add(this) }
    postMessage(data: unknown) {
        for (const peer of TestChannel.open) {
            if (peer !== this && peer.name === this.name) peer.onmessage?.({data})
        }
    }
    close() { TestChannel.open.delete(this) }
}
afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    TestChannel.open.clear()
})

it('offers only canonical searches and character IDs to the open app and acknowledges each once', () => {
    vi.stubGlobal('BroadcastChannel', TestChannel)
    const offer = vi.fn(), received = vi.fn()
    const close = receiveRegionLinks(offer)
    const stop = offerRegionLink('#risuregion?character=iris&token=ignore-me',received)
    expect(offer).toHaveBeenLastCalledWith('#risuregion?character=iris')
    expect(received).toHaveBeenCalledOnce()
    expect(TestChannel.open.size).toBe(1)
    stop()
    offerRegionLink('#risuregion?q=name%3AIris&sort=downloads',received)
    expect(offer).toHaveBeenLastCalledWith('#risuregion?q=name%3AIris&sort=downloads')
    expect(received).toHaveBeenCalledTimes(2)
    close()
    expect(TestChannel.open.size).toBe(0)
})

it('does not offer unrelated anchors, unsupported app links or unsafe card identifiers', () => {
    vi.stubGlobal('BroadcastChannel', TestChannel)
    const offer = vi.fn(), received = vi.fn()
    const close = receiveRegionLinks(offer)
    for (const bad of ['','#settings','#risuregion?character=../x','#risuregion?url=bad','#risuregion?q='+'z'.repeat(501)]) {
        offerRegionLink(bad, received)()
    }
    expect(offer).not.toHaveBeenCalled()
    expect(received).not.toHaveBeenCalled()
    close()
})

it('stops waiting for a receipt with no listener, and leaves unsupported browsers alone', () => {
    vi.useFakeTimers()
    vi.stubGlobal('BroadcastChannel', TestChannel)
    const received = vi.fn()
    offerRegionLink('#risuregion?explore=1', received)
    expect(TestChannel.open.size).toBe(1)
    vi.advanceTimersByTime(5100)
    expect(TestChannel.open.size).toBe(0)
    vi.stubGlobal('BroadcastChannel', undefined)
    receiveRegionLinks(vi.fn())()
    offerRegionLink('#risuregion?explore=1', received)()
    expect(received).not.toHaveBeenCalled()
})
