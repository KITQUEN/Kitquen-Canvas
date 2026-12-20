import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, test, vi } from 'vitest'
import { sessions } from '../src/main/agents/sessions'
import { setToolProject } from '../src/main/tools'
import { assign, connect, prepareApp, connections, appInstructions } from '../src/main/apps'
import type { ProjectState } from '../src/shared/types'
const {chat,confirm} = vi.hoisted(()=>({chat:vi.fn(),confirm:vi.fn()}))
vi.mock('electron',()=>({dialog:{showMessageBox:confirm}}))
vi.mock('../src/main/agents/ollama',()=>({modelInfo:async()=>({}),ollamaChat:chat}))
vi.mock('../src/main/agents/cli-adapters',()=>({}))
vi.mock('../src/main/attachments',()=>({imageBase64:vi.fn()}))
vi.mock('../src/main/vault/vault',()=>({}))
vi.mock('../src/main/browser',()=>({}))
vi.mock('../src/main/pty',()=>({}))
vi.mock('../src/main/bus',()=>({broadcast:vi.fn(),activity:{upsert:vi.fn(),remove:vi.fn()}}))
vi.mock('../src/main/store',()=>({getSettings:()=>({}),saveSession:vi.fn()}))
vi.mock('../src/main/marketplace',()=>{
  const keys=new Map()
  return {listSkills:async()=>[],setSecret:(k:string,v:string)=>keys.set(k,v),getSecret:(k:string)=>keys.get(k)}
})

function setup() {
  const members=Array.from({length:6},(_,i)=>sessions.create({projectId:'p',name:'agent'+i,model:'model'+i,provider:'ollama',cwd:'.'}))
  const [manager,...workers]=members
  setToolProject({id:'p',boards:[{cards:members.map(s=>({id:s.id,sessionId:s.id,kind:'agent'})),
    connections:workers.map(s=>({from:manager.id,to:s.id,mode:'team',instruction:'coding'}))}]} as unknown as ProjectState)
  const tasks=Object.fromEntries(workers.map(s=>[s.id,'write '+s.name]))
  const delegate='\x60\x60\x60canvas\n'+JSON.stringify({action:'delegate',...tasks})+'\n\x60\x60\x60'
  confirm.mockResolvedValue({response:1})
  chat.mockReset().mockImplementationOnce(async (_m,h,o)=>{
    expect(h.at(-1).content).toContain(workers[4].id)
    o.onDelta('I will assign the work now.\n\n'+delegate)
    return {}
  })
  return {manager,workers}
}
test('manager dispatches five parallel coding tasks and reviews all reports',async()=>{
  const {manager,workers}=setup()
  const finish:Array<()=>void>=[]
  chat.mockImplementation(async (m,h,o)=>{
    if(m==='model0'){
      for(const w of workers) expect(h.at(-1).content).toContain('done '+w.model)
      o.onDelta('reviewed')
    } else {
      expect(h.at(-1).content).toContain('write agent'+m.slice(-1))
      await new Promise<void>(r=>finish.push(r))
      o.onDelta('done '+m)
    }
    return {}
  })
  await sessions.send(manager.id,{text:'build it'})
  await vi.waitFor(()=>expect(finish).toHaveLength(5))
  finish.forEach(f=>f())
  await vi.waitFor(()=>expect(manager.messages.at(-1)?.text).toBe('reviewed'))
  expect(chat).toHaveBeenCalledTimes(7)
})
test('stop manager stops only its dispatched workers',async()=>{
  const {manager,workers}=setup()
  chat.mockImplementation((_m,_h,o)=>new Promise((_,reject)=>o.signal.addEventListener('abort',()=>reject(Error('stop')))))
  await sessions.send(manager.id,{text:'code'})
  await vi.waitFor(()=>expect(chat).toHaveBeenCalledTimes(6))
  await sessions.cancel(manager.id)
  await vi.waitFor(()=>expect([manager,...workers].every(s=>s.state==='cancelled')).toBe(true))
})
test('rejecting a batch starts no workers',async()=>{
  const {manager,workers}=setup()
  confirm.mockResolvedValueOnce({response:0})
  await sessions.send(manager.id,{text:'code'})
  await vi.waitFor(()=>expect(manager.state).toBe('error'))
  expect(workers.every(s=>!s.messages.length)).toBe(true)
})
test.each(['telegram','discord','github','meshy','higgsfield'])('scope, call and revoke %s',async id=>{
  const session={projectId:'p',id:'s'}
  const token='12345:mock_key'
  const action={app:id,operation:id==='github'?'issues':['telegram','discord'].includes(id)?'send':'generate',target:id==='github'?'org/repo':'12345',text:'demo'}
  connect(id,token)
  expect(()=>prepareApp(session,action)).toThrow()
  assign(id,session,true)
  expect(appInstructions(session)).not.toContain(token)
  expect(connections('other').find(c=>c.id===id)?.sessions).toEqual([])
  const api=vi.fn(async()=>Response.json(id==='github'?[]:{id:'ok'}))
  vi.stubGlobal('fetch',api)
  try {
    const call=prepareApp(session,action)
    await call.run(new AbortController().signal)
    assign(id,session,false)
    await expect(call.run(new AbortController().signal)).rejects.toThrow()
    expect(api).toHaveBeenCalledTimes(1)
  } finally {vi.unstubAllGlobals()}
})



test('a progress note followed by a write block saves the file after approval',async()=>{
  const folder=await mkdtemp(resolve('out','check-write-'))
  const worker=sessions.create({projectId:'test-write',name:'Writer',model:'mock',provider:'ollama',cwd:folder})
  setToolProject({id:'test-write',boards:[]} as unknown as ProjectState)
  confirm.mockClear().mockResolvedValue({response:1})
  chat.mockReset().mockImplementationOnce(async (_m,_h,options)=>{
    const fence=String.fromCharCode(96).repeat(3)
    const request=JSON.stringify({action:'write',path:'src/logic.js',text:'export const ready = true'})
    options.onDelta(['Writing the game logic.', '', fence+'canvas', request, fence].join('\n'))
    return {}
  }).mockResolvedValue({})
  try {
    await sessions.send(worker.id,{text:'Write the game logic'})
    await vi.waitFor(async ()=>{
      expect(await readFile(join(folder,'src','logic.js'),'utf8')).toBe('export const ready = true')
      expect(worker.state).toBe('idle')
    })
    expect(confirm).toHaveBeenCalledOnce()
  } finally {await rm(folder,{recursive:true,force:true})}
})
