import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import {expect, test, vi} from 'vitest'
import {askAccess,answerAccess} from '../src/main/access-request'

function fixture(){
  const send=vi.fn()
  const win=Object.assign(new EventEmitter(),{
    isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>false,isFocused:()=>true,webContents:{send}
  })
  const controller=new AbortController()
  const result=askAccess(win as unknown as BrowserWindow,{
    kind:'screen',agent:'Test',provider:'codex',model:'default',reason:'test',room:false
  },controller.signal)
  return {win,controller,result,id:send.mock.calls[0][1].id,send}
}

test('simultaneous agent requests receive only their own decisions',async()=>{
  const a=fixture(),b=fixture()
  answerAccess(b.id,'screen:1:0')
  answerAccess(b.id,'screen:2:0')
  answerAccess(a.id)
  await expect(a.result).rejects.toThrow('denied')
  await expect(b.result).resolves.toBe('screen:1:0')
  expect(b.send).toHaveBeenLastCalledWith('access:done',b.id)
  expect(b.win.listenerCount('closed')).toBe(0)
})
test('stop, window close and timeout invalidate outstanding requests',async()=>{
  vi.useFakeTimers()
  try{
    for(const mode of ['stop','close','timeout']){
      const a=fixture()
      if(mode==='stop')a.controller.abort()
      if(mode==='close')a.win.emit('closed')
      if(mode==='timeout')vi.advanceTimersByTime(180001)
      answerAccess(a.id,'allow')
      await expect(a.result).rejects.toThrow('expired')
      expect(a.win.listenerCount('closed')).toBe(0)
    }
  }finally{vi.useRealTimers()}
})
