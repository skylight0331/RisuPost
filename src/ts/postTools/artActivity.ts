import { SvelteMap } from 'svelte/reactivity'
import type { Chat } from '../storage/databaseTypes'
import type { Illustration } from './illustrations'
import { sourceOf } from './sceneSources'
import { readDraft } from './artDraft'
import { artOptions, sceneCountLabel } from './artOptions'
import { writable } from 'svelte/store'

type Job = {
    turn: string
    stage: 'prepare' | 'analyze' | 'draw' | 'compose' | 'save'
    current: number
    total: number
    ctrl: AbortController
}
export const artJobs = new SvelteMap<Chat, Job>()
export const artworkBusy = writable(false)
/** Bytes from a completed single-image request stay in this session until
 * storage acknowledges the write or the user dismisses recovery. */
export type UnsavedArt = {
    owner: string
    room: string
    item: Illustration
    image: { data: Blob; ext: string; width: number; height: number }
    beat?: number
    written?: boolean
}
export const unsavedArt = new SvelteMap<Chat, UnsavedArt>()
/** The same action on the message and in its right-click / long-press menu.
 * Check identity, not the current row number, for a resumed job. */
export function illustrationAction(chat: Chat, at: number, id: string | undefined, provider: string, ko: boolean) {
    const t = (a: string, b: string) => (ko ? a : b)
    const job = artJobs.get(chat)
    const waiting = !job && id && unsavedArt.get(chat)?.item.source?.id === id
    const pending = !job && id && chat.postArt?.pending?.source?.id === id ? chat.postArt.pending : undefined
    const options = artOptions(pending?.options ?? chat.postArt?.options)
    const comic = options.output === 'comic'
    const review = !pending && !comic && (options.creation === 'series' || options.creation === 'review')
    const plans = chat.postArt?.studies
    const plan =
        review && !job && id && chat.message[at]?.chatId === id && Array.isArray(plans)
            ? plans.find((p) => p?.source?.id === id && p.source.hash === sourceOf(chat.message[at]).hash)
            : undefined
    const planned = Array.isArray(plan?.beats) ? plan.beats.slice(0, 6) : []
    const remaining = planned.filter((b) => b && !b.result).length
    const prepared = !review && !job && !pending && provider === 'novelai' ? readDraft(chat, at) : undefined
    const pendingBeats = pending?.mode === 'beats' || !!pending?.frames?.some((f) => f?.paragraph != null)
    const pendingStarted = Array.isArray(pending?.frames) && pending.frames.some((f) => !!f?.ref)
    const action = waiting
        ? t('삽화 저장 대기', 'Finish saving image')
        : pending?.awaiting
          ? comic
              ? t('다음 컷 그리기', 'Draw next panel')
              : pendingBeats
                ? pendingStarted
                    ? t('이어서 그리기', 'Resume illustrations')
                    : t('준비한 삽화 그리기', 'Draw planned illustrations')
                : t('다음 시안 그리기', 'Draw next variation')
          : pending
            ? t('이어서 그리기', 'Resume illustration')
            : remaining
              ? t('연출 확인 · ' + remaining + '장', 'Review ' + remaining + ' planned')
              : review
                ? options.creation === 'series'
                    ? t('문단별 삽화', 'Illustrate paragraphs')
                    : t('구도 보고 그리기', 'Review and draw')
                : prepared
                  ? prepared.comic
                      ? t('첫 컷 그리기', 'Draw first panel')
                      : t('준비한 삽화 그리기', 'Draw prepared illustration')
                  : undefined
    const rangeLabel = sceneCountLabel(options.sceneCount)
    const label = action ?? (comic ? t('만화 생성', 'Generate comic') : t('삽화 생성', 'Generate illustration'))
    const title =
        action ??
        (comic
            ? t('이 메시지로 만화 그리기', 'Draw comic from this message')
            : t(
                  '이 메시지에 자동 삽화 생성 (' + rangeLabel + '장)',
                  'Auto-illustrate this message (' + rangeLabel + ')'
              ))
    return { job, waiting, pending, prepared, remaining, comic, label, title, busy: !!job || !!chat.isStreaming }
}

export function beginDrawing(chat: Chat, turn: string, total: number) {
    if (artJobs.has(chat)) return
    const ctrl = new AbortController()
    function progress(stage: Job['stage'], current = 0, resolvedTotal = total) {
        total = resolvedTotal
        artJobs.set(chat, { turn, total, stage, current, ctrl })
    }
    progress('prepare')
    artworkBusy.set(true)
    const stop = () => ctrl.abort()
    window.addEventListener('risu-session-deactivated', stop)
    return {
        signal: ctrl.signal,
        progress,
        finish() {
            window.removeEventListener('risu-session-deactivated', stop)
            if (artJobs.get(chat)?.ctrl === ctrl) artJobs.delete(chat)
            artworkBusy.set(!!artJobs.size)
        }
    }
}

/** A reference is opt-in and local to the next manual request in this
 * exact room. Automatic generations never use this selection. */
export const nextReference = new SvelteMap<Chat, { item: Illustration; strength: number }>()
