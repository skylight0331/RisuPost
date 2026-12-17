import { parseHandoff } from './handoff'
import { paramsFor } from './search'

// RisuPost web keeps a single tab in charge of the chat database. A second
// tab can offer it a Region link without reading the database or taking over.
function safeLink(input: unknown) {
    if (typeof input !== 'string' || input.length > 4096) return null
    const target = parseHandoff(input)
    if (!target) return null
    return '#risuregion?' + (target.id ? 'character=' + target.id : paramsFor(target.query) || 'explore=1')
}

function openChannel() {
    try { return new BroadcastChannel('risupost:region:' + import.meta.env.BASE_URL) }
    catch { return null }
}

export function offerRegionLink(input: string, onReceipt: () => void) {
    const link = safeLink(input)
    const channel = link && openChannel()
    if (!channel) return () => {}
    const id = crypto.getRandomValues(new Uint32Array(4)).join('-')
    const stop = () => {
        clearTimeout(timer)
        channel.close()
    }
    const timer = setTimeout(stop, 5000)
    channel.onmessage = ({ data }) => {
        if (data?.type !== 'received' || data.id !== id) return
        stop()
        onReceipt()
    }
    channel.postMessage({type:'offer', id, link})
    return stop
}

export function receiveRegionLinks(offer: (link: string) => void) {
    const channel = openChannel()
    if (!channel) return () => {}
    channel.onmessage = ({ data }) => {
        if (data?.type !== 'offer' || typeof data.id !== 'string' || data.id.length > 64) return
        const link = safeLink(data.link)
        if (!link) return
        offer(link)
        channel.postMessage({type:'received', id:data.id})
    }
    return () => channel.close()
}
