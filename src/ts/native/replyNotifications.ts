import type { GenerationRecord, GenerationPhase } from '../notifications/generationSummary'
import { mobileShell } from './mobileWork'

type Preferences = { notification?: boolean, replyProgress?: boolean, replyPreview?: boolean, language?: string }
type Running = Pick<GenerationRecord, 'phase' | 'startedAt' | 'receivedChars' | 'receivedBytes' | 'outputTokens' | 'outputEstimated'>
type Summary = { text: string, startedAt: number, count: number }
type Bridge = {
    RisuPostApp?: {
        replyProgress?: (text: string, since: string, count: number) => void
        requestNotificationPermission?: () => void
        notify?: (title: string, body: string) => void
    }
    webkit?: { messageHandlers?: { risupostIOS?: { postMessage: (data: unknown) => void } } }
}

const labels: Partial<Record<GenerationPhase, [string, string]>> = {
    preparing: ['답변 준비 중', 'Preparing reply'], waiting: ['응답 대기 중', 'Waiting for model'],
    thinking: ['생각 중', 'Thinking'], responding: ['답변 작성 중', 'Writing reply'],
    retrying: ['다시 요청 중', 'Retrying'], stalled: ['다음 응답 대기 중', 'Waiting for more'],
    silent: ['연결 확인 필요', 'Check connection'], finishing: ['마무리 중', 'Finishing'],
}

export function replyAlerts(db: Preferences | undefined, mobile = mobileShell()) {
    return !!db && (db.notification ?? mobile)
}

/** Summarize numbers only. A token limit is not a forecast of the final length.
 * Multiple simultaneous replies share one ongoing system notification. */
export function progressSummary(live: Iterable<{ rec: Running }>, ko: boolean): Summary | null {
    let count = 0, chars = 0, bytes = 0, tokens = 0, startedAt = Infinity
    let current = ''
    for (const { rec } of live) {
        const label = labels[rec.phase]
        if (!label) continue
        count++
        current = label[ko ? 0 : 1]
        chars += rec.receivedChars || 0
        bytes += rec.receivedBytes || 0
        if (!rec.outputEstimated) tokens += rec.outputTokens || 0
        startedAt = Math.min(startedAt, rec.startedAt)
    }
    if (!count) return null
    const detail = chars > 0 ? chars.toLocaleString() + (ko ? '자 수신' : ' chars received')
        : tokens > 0 ? tokens.toLocaleString() + (ko ? ' 토큰' : ' tokens')
        : bytes > 0 ? (Math.round(bytes / 102.4) / 10) + (ko ? ' KB 수신' : ' KB received') : ''
    const phase = count > 1 ? (ko ? '답변 ' + count + '개 생성 중' : count + ' replies in progress') : current
    return { text: [phase, detail].filter(Boolean).join(' · '), startedAt, count }
}

export function progressReporter(post: (summary: Summary | null) => void, interval = 3000) {
    let next = 0
    let previous: Summary | null = null
    return (now: number, live: Iterable<{ rec: Running }>, prefs: Preferences, force = false) => {
        const enabled = replyAlerts(prefs, true) && prefs.replyProgress !== false
        if (enabled && now < next && !force) return
        const summary = enabled ? progressSummary(live, prefs.language === 'ko') : null
        if (summary?.text === previous?.text && summary?.startedAt === previous?.startedAt) return
        post(summary)
        previous = summary
        next = summary ? now + interval : 0
    }
}

const bridge = () => globalThis as Bridge
const sendProgress = progressReporter(summary => {
    const { RisuPostApp, webkit } = bridge()
    const text = summary?.text ?? ''
    const since = summary?.startedAt ?? 0
    const count = summary?.count ?? 0
    if (RisuPostApp) RisuPostApp.replyProgress?.(text, String(since), count)
    else webkit?.messageHandlers?.risupostIOS?.postMessage({ type: 'replyProgress', text, since, count })
})

export function reportReplyProgress(now: number, live: Iterable<{ rec: Running }>, prefs: Preferences, force = false) {
    if (!mobileShell()) return
    try { sendProgress(now, live, prefs, force) } catch { /* a closing view must not interrupt generation */ }
}

/** Ask once on the first send. Explicit opt-in in Settings can ask again. */
export function askReplyPermission(explicit = false) {
    if (!mobileShell()) return
    try {
        const key = 'risupost:asked-reply-permission'
        if (!explicit && localStorage.getItem(key)) return
        const { RisuPostApp, webkit } = bridge()
        if (RisuPostApp) RisuPostApp.requestNotificationPermission?.()
        else webkit?.messageHandlers?.risupostIOS?.postMessage({ type: 'replyPermission' })
        localStorage.setItem(key, '1')
    } catch { /* blocked storage or unavailable shell */ }
}

export function completionSummary(rec: Pick<GenerationRecord, 'phase' | 'receivedChars' | 'endedAt' | 'startedAt' | 'charName'>, prefs: Preferences, preview?: string) {
    const ko = prefs.language === 'ko'
    const failed = rec.phase === 'failed'
    const seconds = Math.max(1, Math.round(((rec.endedAt ?? Date.now()) - rec.startedAt) / 1000))
    const visible = !failed && prefs.replyPreview && !!preview
    const body = [
        failed ? (ko ? '답변 생성 실패' : 'Reply failed') : (ko ? '답변 생성 완료' : 'Reply ready'),
        seconds + (ko ? '초' : 's'),
        !failed && rec.receivedChars ? rec.receivedChars.toLocaleString() + (ko ? '자' : ' chars') : '',
    ].filter(Boolean).join(' · ')
    return {
        title: visible && rec.charName ? rec.charName.slice(0, 80) : 'RisuPost',
        body: visible ? body + '\n' + preview.slice(0, 260).replace(/\s+/g, ' ') : body,
    }
}

export function notifyMobileReply(rec: Parameters<typeof completionSummary>[0], prefs: Preferences, preview?: string) {
    if (!mobileShell() || !replyAlerts(prefs) || (rec.phase !== 'failed' && rec.phase !== 'done')) return
    const { title, body } = completionSummary(rec, prefs, preview)
    try {
        // The native shell knows whether it's in front, even when WebView
        // hasn't dispatched visibilitychange yet.
        const { RisuPostApp, webkit } = bridge()
        if (RisuPostApp) RisuPostApp.notify?.(title, body)
        else webkit?.messageHandlers?.risupostIOS?.postMessage({ type: 'replyFinished', title, body })
    } catch { /* never fail a reply because the OS declined a notification */ }
}
