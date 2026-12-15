import { describe, it, expect } from 'vitest'
import { keyboardFrame } from './composerViewport'

describe('mobile pinned composer', () => {
    it('compensates for Safari keyboard occlusion and panning', () => {
        expect(keyboardFrame(791, {height:431.8,scale:1,pageTop:64.3})).toEqual({height:431,top:64})
        expect(keyboardFrame(765, {height:440,scale:1,pageTop:-25})).toEqual({height:440,top:0})
    })
    it('does not double-resize a native web view or follow URL bars or zoom', () => {
        for (const height of [430,469,510]) expect(keyboardFrame(height,{height:430,pageTop:0,scale:1})).toBeNull()
        expect(keyboardFrame(800,{height:400,pageTop:120,scale:2})).toBeNull()
    })
})
