/** Only the static build uses this backend. Visiting a regular server in a
 * browser (including an installed PWA) must keep using its server. */
export const standaloneWeb = import.meta.env?.VITE_RISUPOST_STANDALONE === '1'
export const webBase = standaloneWeb ? import.meta.env.BASE_URL : '/'

export function publicResource(path: string) {
    return webBase + path.replace(/^\/+/, '')
}

export const webError = () => /^ko/i.test(globalThis.navigator?.language ?? '')
    ? '이 기능은 서버가 연결된 RisuPost에서 사용할 수 있습니다.'
    : 'This feature requires a RisuPost server.'
export const directHint = () => /^ko/i.test(globalThis.navigator?.language ?? '')
    ? '모델에 직접 연결할 수 없어요. 인터넷과 API 주소를 확인하고 브라우저의 HTTPS 요청(CORS)을 허용하는 제공자를 사용하세요.'
    : 'Cannot connect directly. Check your connection and API URL. Use a provider that allows HTTPS browser requests (CORS).'
