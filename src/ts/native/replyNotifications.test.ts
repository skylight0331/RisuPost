import { describe, it, expect, vi, afterEach } from 'vitest'
import { replyAlerts, completionSummary, progressReporter, progressSummary, notifyMobileReply, askReplyPermission } from './replyNotifications'
import type { GenerationRecord } from '../notifications/generationSummary'

const one: GenerationRecord = {
    id: 'private-id', charName: 'Secret character', chatKey: 'room name', model: 'private model',
    receivedChars: 100, phase: 'responding', startedAt: 1000,
}
const ko = { language: 'ko' }
afterEach(() => { vi.unstubAllGlobals() })

describe('background reply notifications', () => {
    it('respects opt-out and defaults to alerts on mobile only', () => {
        expect(replyAlerts({}, true)).toBe(true)
        expect(replyAlerts({notification: false}, true)).toBe(false)
        expect(replyAlerts({}, false)).toBe(false)
        expect(replyAlerts({notification: true}, false)).toBe(true)
    })
    it('shows observed quantities, never the chat, model, or a guessed percentage', () => {
        expect(progressSummary([{rec: one}], true)).toEqual({text:'답변 작성 중 · 100자 수신', count:1, startedAt:1000})
        const waiting = {...one, receivedChars:0, phase: 'waiting' as const, outputTokens: 14, outputEstimated: true}
        expect(progressSummary([{rec:waiting}],false)?.text).toBe('Waiting for model')
        expect(progressSummary([{rec:{...waiting, outputEstimated: false}}],false)?.text).toContain('14 tokens')
        expect(progressSummary([{rec:{...waiting, receivedBytes:2048}}],false)?.text).toContain('2 KB')
        const second = {...one, receivedChars:45, startedAt:500}
        expect(progressSummary([{rec:one},{rec:second},{rec:{...one,phase:'failed'}}],true)).toEqual({
            text:'답변 2개 생성 중 · 145자 수신', count:2, startedAt:500,
        })
        for (const phase of ['done','failed','aborted'] as const) expect(progressSummary([{rec:{...one,phase}}],false)).toBeNull()
    })
    it('coalesces chunks and clears promptly on abort, completion and disabling alerts', () => {
        const send = vi.fn()
        const report = progressReporter(send)
        for (let i=0;i<3000;i++) report(i,[{rec:{...one,receivedChars:i}}],ko)
        expect(send).toHaveBeenCalledTimes(1)
        report(3000,[{rec:one}],ko)
        expect(send).toHaveBeenCalledTimes(2)
        report(3001,[{rec:one}],{...ko,replyProgress:false})
        expect(send).toHaveBeenLastCalledWith(null)
        report(3002,[{rec:one}],ko,true)
        report(3003,[],ko,true)
        report(3004,[],ko,true)
        expect(send).toHaveBeenCalledTimes(5)
        expect(send).toHaveBeenLastCalledWith(null)
    })
    it('keeps content private unless the user specifically opts in', () => {
        const done = {...one,phase:'done' as const,endedAt:9300}
        expect(completionSummary(done, ko, 'private reply')).toEqual({title:'RisuPost',body:'답변 생성 완료 · 8초 · 100자'})
        expect(completionSummary(done, {...ko,replyPreview:true}, 'hello\nworld')).toEqual({
            title:one.charName,body:'답변 생성 완료 · 8초 · 100자\nhello world',
        })
        const failed = {...done,phase:'failed' as const}
        expect(completionSummary(failed,{...ko,replyPreview:true}, 'error with password')).toEqual({title:'RisuPost',body:'답변 생성 실패 · 8초'})
    })
    it('sends only one prompt for permission and never chimes for cancel or disabled alerts', () => {
        const notify = vi.fn(), requestNotificationPermission = vi.fn()
        vi.stubGlobal('RisuPostApp',{setBusy: vi.fn(),notify,requestNotificationPermission})
        const map = new Map<string,string>()
        vi.stubGlobal('localStorage',{getItem:(k:string)=>map.get(k),setItem:(k:string,v:string)=>map.set(k,v)})
        askReplyPermission()
        askReplyPermission()
        expect(requestNotificationPermission).toHaveBeenCalledTimes(1)
        askReplyPermission(true)
        expect(requestNotificationPermission).toHaveBeenCalledTimes(2)
        notifyMobileReply({...one,phase:'aborted'},ko)
        notifyMobileReply({...one,phase:'done'},{notification:false})
        notifyMobileReply({...one,phase:'done',endedAt:3800},ko,'private')
        expect(notify).toHaveBeenCalledTimes(1)
        expect(notify).toHaveBeenCalledWith('RisuPost','답변 생성 완료 · 3초 · 100자')
    })
    it('uses the main-frame iOS handler without exposing the prompt', () => {
        const postMessage = vi.fn()
        vi.stubGlobal('webkit',{messageHandlers:{risupostIOS:{postMessage}}})
        notifyMobileReply({...one,phase:'done',endedAt:7100},ko,'private')
        expect(postMessage).toHaveBeenCalledWith({type:'replyFinished',title:'RisuPost',body:'답변 생성 완료 · 6초 · 100자'})
    })
})
