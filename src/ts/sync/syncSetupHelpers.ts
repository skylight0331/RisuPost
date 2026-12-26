export type FirstSyncMode = 'adopt-remote' | 'adopt-local' | 'merge-local' | 'merge-remote'

export interface NormalizedSyncAddress {
    /** Normalized http(s)://host:port URL ready for `/api/sync/peers` or `/api/sync/probe`, or empty if invalid. */
    url: string
    /** True when normalization auto-added `http://` or `:16100`. */
    changed: boolean
    /** Set when the user pasted a BrowserServer (`:6137`) address or malformed input. */
    warning?: 'browser-server-port' | 'invalid'
    /** Suggested `:16100` alternative when `warning === 'browser-server-port'`. */
    suggestedUrl?: string
}

const DEFAULT_SYNC_PORT = 16100
const BROWSER_SERVER_PORT = '6137'

function isBareIpv4(host: string): boolean {
    const parts = host.split('.')
    if (parts.length !== 4) return false
    return parts.every(p => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255)
}

/**
 * Normalizes user-typed sync addresses so entering `192.168.0.10`,
 * `192.168.0.10:16100`, `http://192.168.0.10`, or `100.64.0.5` works
 * smoothly without failing on missing scheme or default port.
 */
export function normalizeSyncAddress(raw: string): NormalizedSyncAddress {
    const trimmed = raw.trim().replace(/\/+$/, '')
    if (!trimmed) return { url: '', changed: false }
    if (/[\r\n\t\\]/.test(trimmed)) return { url: '', changed: false, warning: 'invalid' }

    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    let candidate = trimmed
    let changed = false

    if (!hasScheme) {
        candidate = `http://${trimmed}`
        changed = true
    }

    let parsed: URL
    try {
        parsed = new URL(candidate)
    } catch {
        return { url: '', changed: false, warning: 'invalid' }
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { url: '', changed: false, warning: 'invalid' }
    }
    if (!parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash) {
        return { url: '', changed: false, warning: 'invalid' }
    }

    // Warn when someone pastes a Phone Server / Browser Server URL (port 6137)
    // into Two-Device Sync (default port 16100).
    if (parsed.port === BROWSER_SERVER_PORT) {
        const hostPart = parsed.hostname.includes(':') ? `[${parsed.hostname}]` : parsed.hostname
        const suggestedUrl = `http://${hostPart}:${DEFAULT_SYNC_PORT}`
        return {
            url: `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`,
            changed,
            warning: 'browser-server-port',
            suggestedUrl,
        }
    }

    // Auto-append default sync port 16100 when omitted on http:// IPv4 or bare host input.
    if (!parsed.port && parsed.protocol === 'http:' && (isBareIpv4(parsed.hostname) || !hasScheme)) {
        const hostPart = parsed.hostname.includes(':') ? `[${parsed.hostname}]` : parsed.hostname
        const pathPart = parsed.pathname.replace(/\/+$/, '')
        return {
            url: `http://${hostPart}:${DEFAULT_SYNC_PORT}${pathPart}`,
            changed: true,
        }
    }

    const cleanPath = parsed.pathname.replace(/\/+$/, '')
    const finalUrl = `${parsed.protocol}//${parsed.host}${cleanPath}`
    return {
        url: finalUrl,
        changed: changed || finalUrl !== trimmed,
    }
}

/**
 * Picks a safe non-destructive default merge strategy when the device already
 * holds characters, or `adopt-remote` when setting up a fresh empty device.
 */
export function defaultFirstSyncMode(characterCount: number): FirstSyncMode {
    return characterCount > 0 ? 'merge-local' : 'adopt-remote'
}

export interface SyncErrorDiagnosis {
    title: string
    hints: string[]
}

/**
 * Translates raw server/network sync error codes and English transport errors
 * into clear, actionable guidance for Korean and English users.
 */
export function describeSyncSetupError(
    code: string | undefined,
    rawError: string | undefined,
    ko: boolean,
): SyncErrorDiagnosis {
    const err = (rawError ?? '').trim()
    const isTimeout = code === 'TIMEOUT' || /timeout|timed out|aborted due to timeout/i.test(err)
    const isUnreachable = code === 'UNREACHABLE' || /fetch failed|econnrefused|network|unreachable/i.test(err)

    if (code === 'BAD_PASSWORD') {
        return {
            title: ko ? '비밀번호가 맞지 않습니다.' : 'The password was not accepted.',
            hints: ko
                ? ['상대 기기에서 설정한 동기화(앱 잠금) 비밀번호와 동일한지 확인하세요.']
                : ['Check that the password matches the one configured on the other device.'],
        }
    }
    if (code === 'RATE_LIMITED') {
        return {
            title: ko ? '비밀번호 시도가 너무 많아 잠시 차단되었습니다.' : 'Too many login attempts.',
            hints: ko
                ? ['약 30초 기다린 뒤 다시 시도해 주세요.']
                : ['Please wait about 30 seconds and try again.'],
        }
    }
    if (code === 'NOT_A_DEVICE') {
        return {
            title: ko ? '해당 주소에서 RisuPost 동기화 서버가 응답하지 않았습니다.' : 'No compatible RisuPost sync server answered at that address.',
            hints: ko
                ? [
                    '휴대폰 서버 포트(6137)가 아니라 두 기기 동기화 주소(기본 포트 16100)인지 확인하세요.',
                    '상대 기기에서 「이 기기를 연결 받게 하기」가 켜져 있는지 확인하세요.',
                ]
                : [
                    'Make sure you entered the Two-Device Sync address (default port 16100), not Phone Server (port 6137).',
                    'Check that "Let other devices sync with this one" is turned on on the other device.',
                ],
        }
    }
    if (code === 'PROTOCOL_MISMATCH') {
        return {
            title: ko ? '두 기기의 RisuPost 버전이 호환되지 않습니다.' : 'The two devices run incompatible versions.',
            hints: ko
                ? ['양쪽 기기를 모두 최신 버전으로 업데이트한 뒤 다시 시도하세요.']
                : ['Update RisuPost to the latest version on both devices and try again.'],
        }
    }
    if (code === 'FIRST_SYNC_FAILED') {
        return {
            title: isTimeout
                ? (ko ? '기기 등록은 완료되었지만 첫 동기화가 시간 초과로 중단되었습니다.' : 'The device was paired, but the first sync timed out.')
                : (ko ? `기기 등록은 완료되었지만 첫 동기화에 실패했습니다${err ? `: ${err}` : '.'}` : `Paired, but the first sync failed${err ? `: ${err}` : '.'}`),
            hints: ko
                ? [
                    '이미 전송된 파일은 그대로 유지됩니다. 위 「등록된 기기」에서 「지금 동기화」를 누르면 이어서 진행됩니다.',
                    '데이터 용량이 크면 두 기기를 같은 Wi-Fi에 연결하고 화면을 켜 둔 상태로 진행하면 훨씬 빠릅니다.',
                ]
                : [
                    'Already copied files are preserved. Press "Sync now" in Paired devices above to resume.',
                    'For large libraries, keep both devices on the same Wi-Fi and awake during the first sync.',
                ],
        }
    }
    if (/that address is this device/i.test(err) || code === 'SELF_DEVICE') {
        return {
            title: ko ? '이 기기 자신의 주소는 등록할 수 없습니다.' : 'That address belongs to this device.',
            hints: ko
                ? ['상대 기기에 표시된 주소를 입력해 주세요.']
                : ['Enter the address shown on the other device instead.'],
        }
    }
    if (isTimeout) {
        return {
            title: ko ? '상대 기기 응답 시간 초과 (연결되지 않음)' : 'Connection timed out (no response from the other device)',
            hints: ko
                ? [
                    '상대 기기에서 「다른 기기가 이 기기와 동기화하도록 허용」이 켜져 있는지 확인하세요.',
                    '두 기기가 같은 Wi-Fi(또는 같은 Tailscale 계정)에 연결되어 있는지 확인하세요.',
                    '상대 기기가 Windows PC라면 방화벽에서 RisuPost(포트 16100) 개인 네트워크 접근을 허용해 주세요.',
                ]
                : [
                    'Verify "Let other devices sync with this one" is enabled on the other device.',
                    'Verify both devices are on the same Wi-Fi network (or signed into the same Tailscale tailnet).',
                    'If the host is a Windows PC, allow RisuPost (port 16100) on Private networks in Windows Firewall.',
                ],
        }
    }
    if (isUnreachable) {
        return {
            title: ko ? '상대 기기에 연결할 수 없습니다.' : 'Could not connect to the other device.',
            hints: ko
                ? [
                    '상대 기기에서 「허용 켜기」가 켜져 있고 앱이 실행 중인지 확인하세요.',
                    '입력한 IP 주소와 포트(기본 16100)가 상대 기기 화면과 일치하는지 확인하세요.',
                ]
                : [
                    'Make sure the other device is running RisuPost with sync hosting turned on.',
                    'Verify the IP address and port (default 16100) match what is shown on the other device.',
                ],
        }
    }
    return {
        title: err ? (ko ? `등록 실패: ${err}` : `Pairing failed: ${err}`) : (ko ? '등록에 실패했습니다.' : 'Pairing failed.'),
        hints: [],
    }
}
