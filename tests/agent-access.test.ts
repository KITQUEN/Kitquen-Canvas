import { describe, expect, it, vi } from 'vitest'
import type { AgentSession } from '../src/shared/types'
import { firstAction } from '../src/shared/checks'
import { desktopArgs, desktopStatus, prepareDesktop, revokeDesktop, shareDesktop } from '../src/main/desktop'
import { prepareWeb } from '../src/main/agent-web'

vi.mock('electron',()=>({
  BrowserWindow:{getAllWindows:()=>[]},
  desktopCapturer:{getSources:async()=>[{id:'screen:1:0',name:'Display'}]}
}))
vi.mock('../src/main/attachments',()=>({saveImage:vi.fn()}))
vi.mock('../src/main/agents/ollama',()=>({modelInfo:async()=>({vision:false})}))

const s={id:'a',provider:'codex',model:'test'} as AgentSession

describe('Web and screen access',()=>{
  it('only prefills explicit requests',()=>{
    expect(firstAction('Can you search?')).toBeUndefined()
    expect(firstAction('!search:MDN Web API')).toEqual({action:'search',query:'MDN Web API'})
    expect(firstAction('sprawdź w internecie: pogoda')).toEqual({action:'search',query:'pogoda'})
    expect(firstAction('question',true)).toEqual({action:'search',query:'question'})
    expect(firstAction('read !site:example.org.',true)).toEqual({action:'browse',url:'example.org'})
    expect(firstAction('!screen click')).toEqual({action:'desktop_read'})
    expect(firstAction('check',false,true)).toEqual({action:'desktop_read'})
  })
  it('prepares an encoded query and does not open a window before approval',()=>{
    const request=prepareWeb(s,{action:'search',query:'A&B + C'})
    expect(request?.detail).toContain('A%26B%20%2B%20C')
    expect(()=>prepareWeb(s,{action:'web_read'})).toThrow('No open page')
    expect(()=>prepareWeb(s,{action:'search',query:'  '})).toThrow()
    expect(()=>prepareWeb(s,{action:'browse',url:'https://bob:pass@example.org'})).toThrow()
    expect(prepareWeb(s,{action:'browse',card:'linked',url:'example.org'})).toBeUndefined()
  })
  it('rejects invalid input and sends text separately from arguments',()=>{
    expect(desktopArgs({action:'desktop_click',x:'0',y:'999'}).slice(1,3)).toEqual(['0','999'])
    for(const x of ['1000','-1','1.5','2 3','']) expect(()=>desktopArgs({action:'desktop_click',x,y:'50'})).toThrow()
    expect(()=>desktopArgs({action:'desktop_key',key:'Win'})).toThrow()
    expect(()=>desktopArgs({action:'desktop_scroll',x:'50',y:'42',direction:'left'})).toThrow()
    expect(desktopArgs({action:'desktop_fill',text:'words'})).toEqual(['desktop_fill'])
  })
  it('requires an active per-session grant and never sends input to a monitor',async()=>{
    const read={action:'desktop_read'}
    await expect(prepareDesktop(s,read)).rejects.toThrow('Choose a window')
    await expect(shareDesktop(s.id,'screen:1:0',()=>false)).rejects.toThrow('Session changed')
    await shareDesktop(s.id,'screen:1:0',()=>true)
    expect(desktopStatus(s.id)?.screen).toBe(true)
    expect(desktopStatus('b')).toBeNull()
    await expect(prepareDesktop(s,{action:'desktop_key',key:'Tab'})).rejects.toThrow('read only')
    await expect(prepareDesktop({...s,provider:'ollama'},read)).rejects.toThrow('image support')
    const action=await prepareDesktop(s,read)
    revokeDesktop(s.id)
    await expect(action!.run(new AbortController().signal,vi.fn())).rejects.toThrow()
    expect(desktopStatus(s.id)).toBeNull()
  })
})
