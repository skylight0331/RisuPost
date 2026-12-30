import {it, expect, vi} from 'vitest'
import {prefetchChapter, splitChapters, chapterTurns, visibleChapters, initialChapterIndex} from './chapters'
import {anchor, storyLines, readSlices, readEnd, linesForTurns} from './passages'
import type {Chat} from '../storage/databaseTypes'
const names = {user:'U',char:'C'}
function room(...roles: string[]) {
    return { id: 'synthetic', message: roles.map((role,i)=>({chatId:'m'+i, role, data: 'sample-'+i})) } as Chat
}
it('groups leading replies, consecutive users and continuations',()=>{
    const chat = room('char','char','user','user','char','char','user')
    const ch = splitChapters(chat,names)
    expect(ch.map(c=>c.turns)).toEqual([[0,1],[2,3,4,5],[6]])
    expect(visibleChapters(ch,true).map(c=>[c.number,...chapterTurns(c,true)])).toEqual([[1,0,1],[2,4,5]])
})
it('respects restrictions, duplicates, cutoffs and live drafts',()=>{
    const chat = room('char','user','char','user','char','char','char','char')
    chat.message[1].disabled='allBefore'
    chat.toolHiddenTurns=['m2']
    chat.message[5].chatId='m4'
    chat.isStreaming=true
    expect(splitChapters(chat,names).flatMap(c=>c.turns)).toEqual([3,6])
})
it('does not silently confirm a skipped user turn',()=>{
    const chat = room('user','char')
    const p = storyLines(chat,names)[1]
    const mark = readSlices(chat,{},[{p,start:0,end:p.text.length,last:true}])
    expect(readEnd(chat,mark)).toBe(-1)
})
it('retains explicit route precedence over a cursor',()=>{
    const chat = room('user','char','user','char')
    const ch = splitChapters(chat,names)
    const cursor = anchor(storyLines(chat,names)[3])
    expect(initialChapterIndex(chat,ch,{mode:'reader',chatId:chat.id,at:1},cursor,-1)).toBe(0)
    expect(initialChapterIndex(chat,ch,{mode:'reader',chatId:chat.id},cursor,-1)).toBe(1)
})

it('falls back to the next unread visible chapter', () => {
    const chat = room('user', 'char', 'user', 'char')
    const chapters = splitChapters(chat, names)
    expect(initialChapterIndex(chat, chapters, {mode:'reader', chatId:chat.id}, undefined, 1)).toBe(1)
    expect(linesForTurns(chat, names, chapters[1].turns)).toEqual(storyLines(chat, names).slice(2))
})
it('cancels idle work on navigation and runs a single fallback task', () => {
    vi.useFakeTimers()
    const work = vi.fn()
    try {
        const cancel = prefetchChapter(work)
        cancel()
        vi.runAllTimers()
        expect(work).not.toHaveBeenCalled()
        prefetchChapter(work)
        vi.runAllTimers()
        expect(work).toHaveBeenCalledTimes(1)
    } finally {
        vi.useRealTimers()
    }
})
