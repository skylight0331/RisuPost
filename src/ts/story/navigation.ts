import { get, writable } from 'svelte/store'
import type { Anchor } from './passages'
import type { Chat } from '../storage/databaseTypes'

export type StoryMode = 'menu' | 'reader' | 'vn' | 'wiki' | 'comic' | 'brief' | 'repair'
export interface Destination {
    mode: StoryMode
    at?: number
    paragraph?: number
    spot?: Anchor
    selection?: string
}
export interface StoryRoute extends Destination {
    chatId: string
    back?: StoryRoute
}
export const returnToStory = writable<StoryRoute | null>(null)
export function returnFromSource() {
    const last = get(returnToStory)
    returnToStory.set(null)
    if (last) story.set(last)
}
export const story = writable<StoryRoute | null>(null)
export function enterStory(chat: Chat, mode: StoryMode = 'menu', at?: number, paragraph?: number, selection?: string) {
    if (!chat?.id || chat._placeholder) return
    returnToStory.set(null)
    story.set({ chatId: chat.id, mode, at, paragraph, selection })
}
export function resumeNovel(chat: Chat, spot: Anchor) {
    if (!chat?.id || chat._placeholder || !spot) return
    returnToStory.set(null)
    story.set({ chatId: chat.id, mode: 'vn', spot })
}
export function openMode(dest: Destination, from?: Anchor) {
    story.update((old) => {
        if (!old) return old
        const back =
            old.mode === 'menu' || old.mode === dest.mode
                ? old.back
                : old.back?.mode === dest.mode
                  ? old.back.back
                  : { ...old, spot: from ?? old.spot }
        return { ...dest, chatId: old.chatId, back }
    })
}
export const leaveStory = () => story.set(null)
export function storyBack() {
    const s = get(story)
    if (!s) return false
    const event = new Event('risupost:story-back', { cancelable: true })
    if (typeof window !== 'undefined' && !window.dispatchEvent(event)) return true
    story.set(s.back ?? null)
    return true
}

export type ChatAction = {
    chatId: string
    type: 'focus' | 'edit' | 'show' | 'send' | 'stop' | 'candidate' | 'reroll'
    at?: number
    spot?: Anchor
    text?: string
    direction?: number
}
type Composer = {
    read: () => { draft: string; files: number; busy: boolean }
    perform: (a: ChatAction) => Promise<boolean>
}
let current: Composer
export function storyComposer(composer: Composer) {
    current = composer
    return () => {
        if (current === composer) current = undefined
    }
}
export function composerStatus() {
    return current?.read()
}
export async function inChat(type: ChatAction['type'], extra: Partial<ChatAction> = {}) {
    const page = get(story)
    if (!page || !current) return false
    const ui = current
    if (type === 'edit' || type === 'show') {
        const reading = page.mode === 'reader' || page.mode === 'vn'
        returnToStory.set(reading ? { ...page, at: undefined, paragraph: undefined, spot: extra.spot } : page)
    }
    if (type === 'focus' || type === 'edit' || type === 'show') leaveStory()
    return ui.perform({ ...extra, type, chatId: page.chatId })
}
