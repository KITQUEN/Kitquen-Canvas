import { expect,test,vi,afterEach } from 'vitest'
import type { AgentSession } from '../src/shared/types'
import { grokAdapter } from '../src/main/agents/grok'
vi.mock('../src/main/marketplace',()=>({getSecret:()=> 'fake-key'}))
afterEach(()=>vi.unstubAllGlobals())

function request(scheduled=false){
  const messages=Array.from({length:24},(_,i)=>({role:'user',text:'turn '+i}))
  const s={messages,model:'default'} as AgentSession
  const onText=vi.fn()
  return new Promise<{ok:boolean;text?:string;error?:string}>(resolve=>{
    grokAdapter.runTurn(s,'current',{
      onText,onDone:r=>resolve({...r,text:onText.mock.calls[0]?.[0]}),
      onTool:vi.fn(),onWarning:vi.fn(),onSessionId:vi.fn(),onNeedsInput:vi.fn()
    },{scheduled,mcp:[]})
  })
}
test('Grok replays at most 16 messages and isolates scheduled jobs',async()=>{
  for(const scheduled of [false,true]){
    const fetch=vi.fn(async(_url:string,_init:RequestInit)=>Response.json({output:[{type:'message',content:[{type:'output_text',text:'answer'}]}]}))
    vi.stubGlobal('fetch',fetch)
    expect(await request(scheduled)).toMatchObject({ok:true,text:'answer'})
    const [url,init]=fetch.mock.calls[0]
    expect(url).toBe('https://api.x.ai/v1/responses')
    const body=JSON.parse(String(init.body))
    expect(body.store).toBe(false)
    expect(body.input.length).toBe(scheduled?1:17)
    expect(body.input.at(-1).content[0].text).toBe('current')
  }
})
test('Grok rejects HTTP errors without echoing the provider body',async()=>{
  vi.stubGlobal('fetch',async()=>new Response('private text',{status:401}))
  const result=await request()
  expect(result.ok).toBe(false)
  expect(result.error).toContain('401')
  expect(result.error).not.toContain('private text')
})
