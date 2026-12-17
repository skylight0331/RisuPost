import { databaseName, vault } from './vault'
import { offerRegionLink } from '../../lib/Region/relay'

const ko = () => /^ko/i.test(navigator.language)
const message = (kr: string, en: string) => ko() ? kr : en

function waitForTab() {
    const el = document.getElementById('startup-progress')
    if (!el) return () => {}
    el.dataset.waitingForTab = 'true'
    el.textContent = message('다른 탭에서 RisuPost를 사용 중이에요. 그 탭을 닫으면 여기서 자동으로 열려요.',
        'RisuPost is open in another tab. Close it to continue here automatically.')
    const stop = offerRegionLink(location.hash, () => {
        el.textContent = message('기존 RisuPost 탭에 보냈어요. 그 탭에서 ‘열기’를 누르세요. 이 탭은 닫아도 돼요.',
            'Sent to the open RisuPost tab. Select Open there. You can close this tab.')
    })
    return () => {
        stop()
        delete el.dataset.waitingForTab
    }
}

/** Claim before reading any data. Browser locks are released on navigation,
 * crash or close. The database guard also protects restored, stale pages. */
export async function enterWebLibrary() {
    let stopWaiting: (() => void) | undefined
    function waiting() { stopWaiting ??= waitForTab() }
    if (navigator.locks?.request) {
        await new Promise<void>((resolve, reject) => {
            const notice = setTimeout(waiting, 650)
            void navigator.locks.request(databaseName, async () => {
                clearTimeout(notice)
                stopWaiting?.()
                if (!await vault.claim(true)) throw Error('Unable to claim storage')
                resolve()
                await new Promise<void>(release => {
                    window.addEventListener('pagehide', () => release(), { once: true })
                })
            }).catch(error => { clearTimeout(notice); stopWaiting?.(); reject(error) })
        })
    } else {
        while (!await vault.claim()) {
            waiting()
            await new Promise(resolve => setTimeout(resolve, 1200))
        }
        stopWaiting?.()
        const keep = setInterval(() => {
            void vault.heartbeat().catch(() => {
                clearInterval(keep)
                window.dispatchEvent(new CustomEvent('risu-session-deactivated'))
            })
        }, 5000)
        window.addEventListener('pagehide', () => clearInterval(keep), { once: true })
    }
    window.addEventListener('pageshow', event => {
        // Never reuse a frozen page after its lock was relinquished.
        if (event.persisted) location.reload()
    })
}

export function reportWebError() {
    const el = document.getElementById('startup-progress')
    if (el) el.textContent = message(
        '앱을 열 수 없어요. 인터넷과 저장 공간을 확인하고 일반 탭에서 다시 열어 주세요. 기기 데이터를 지우면 대화도 사라질 수 있어요.',
        'Unable to open RisuPost. Check the network and storage space and retry in a regular tab. Clearing site data can delete your chats.')
    const button = document.getElementById('startup-retry')
    if (button) {
        button.hidden = false
        button.textContent = message('다시 열기', 'Try again')
        button.onclick = () => location.reload()
    }
}
