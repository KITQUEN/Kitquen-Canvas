import { expect,test,vi } from 'vitest'
import { mkdtemp,readFile,rm } from 'node:fs/promises'
import { join,resolve } from 'node:path'
import { sessions } from '../src/main/agents/sessions'
import { setToolProject } from '../src/main/tools'
import { createRoom,postToRoom,prepareRoomRemoval,updateRoom } from '../src/main/rooms'
import { loadProject,listSessions } from '../src/main/store'
import { splitAssignments } from '../src/main/agents/room-work'

const state=vi.hoisted(()=>({home:'',turn:vi.fn(),confirm:vi.fn()}))
vi.mock('electron',()=>({app:{getPath:()=>state.home},dialog:{showMessageBox:state.confirm}}))
vi.mock('../src/main/agents/cli-adapters',()=>({cliAdapters:{codex:{runTurn:state.turn},claude:{runTurn:state.turn}}}))
vi.mock('../src/main/attachments',()=>({}))
vi.mock('../src/main/vault/vault',()=>({}))
vi.mock('../src/main/browser',()=>({}))
vi.mock('../src/main/pty',()=>({}))
vi.mock('../src/main/bus',()=>({broadcast:vi.fn(),activity:{upsert:vi.fn(),remove:vi.fn()}}))
vi.mock('../src/main/marketplace',()=>({listSkills:async()=>[],getSecret:()=>undefined}))

test('manager delegates distinct assignments and a summary cannot restart workers',()=>{
  const text='ASSIGN @Codex2: implement logic\nadd tests\nASSIGN @Claude1: implement styles'
  expect([...splitAssignments(text,m=>[m])]).toEqual([['@Codex2','implement logic\nadd tests'],['@Claude1','implement styles']])
  expect(splitAssignments('FINAL: @Codex2 and @Claude1 finished',m=>[m]).size).toBe(0)
})

test('room workers save files in project, report to manager and can be removed without deleting code',async()=>{
  state.home=await mkdtemp(resolve('out','room-test-'))
  const root=await mkdtemp(join(state.home,'work-'))
  const p=loadProject(root)
  sessions.loadProject(p)
  setToolProject(p)
  const chats=['Codex 1','Codex 2','Claude 1'].map((name,i)=>sessions.create({
    name,model:'default',provider:i===2?'claude':'codex',cwd:i===2?state.home:root,projectId:p.id
  }))
  const room=createRoom(p.id,{mode:'leader',members:chats.map(c=>({sessionId:c.id,role:''}))})
  const [manager,coder,designer]=chats
  const calls:{name:string;prompt:string;cwd:string}[]=[]
  state.confirm.mockResolvedValue({response:1})
  state.turn.mockImplementation((s,prompt,h)=>{
    const previous=calls.filter(c=>c.name===s.name).length
    calls.push({name:s.name,prompt,cwd:s.cwd})
    const fence=String.fromCharCode(96).repeat(3)
    const path=s.id===coder.id?'src/logic.js':'src/style.css'
    const text=s.id===manager.id ? (previous?'FINAL: @Codex2 and @Claude1 finished':'ASSIGN @Codex2: Implement logic.js\nASSIGN @Claude1: Implement style.css') :
      previous?'Checked '+path:fence+'canvas\n'+JSON.stringify({action:'write',path,text:s.id===coder.id?'export const n=1':'body{color:red}'})+'\n'+fence
    queueMicrotask(()=>{h.onText(text);h.onDone({ok:true})})
    return {cancel:async()=>{}}
  })
  try {
    postToRoom(room.id,'Have @Codex2 and @Claude1 build the project')
    expect(()=>prepareRoomRemoval(p.id,coder.id)).toThrow('Stop')
    await vi.waitFor(()=>expect(room.status).toBe('idle'),{timeout:4000})
    expect(calls.map(c=>c.name)).toEqual(['Codex 1','Codex 2','Codex 2','Claude 1','Claude 1','Codex 1'])
    expect(calls.every(c=>c.cwd===root)).toBe(true)
    expect(calls[1].prompt).not.toContain('Implement style.css')
    expect(calls[3].prompt).not.toContain('Implement logic.js')
    expect(designer.cwd).toBe(state.home)
    expect(await readFile(join(root,'src/logic.js'),'utf8')).toBe('export const n=1')
    expect(await readFile(join(root,'src/style.css'),'utf8')).toBe('body{color:red}')
    expect(calls.at(-1)?.prompt).toContain('Canvas saved: src/style.css')
    expect(calls.at(-1)?.prompt).toContain('Canvas saved: src/logic.js')
    expect(state.confirm).toHaveBeenCalledTimes(2)
    updateRoom(room.id,{leader:manager.id})
    const detach=prepareRoomRemoval(p.id,manager.id)
    sessions.deletePermanently(manager.id,p.id)
    detach()
    expect(room.leader).toBe(coder.id)
    expect(listSessions(p.id).map(s=>s.id)).toEqual([coder.id,designer.id])
    expect(sessions.get(manager.id)).toBeUndefined()
    expect(await readFile(join(root,'src/logic.js'),'utf8')).toBe('export const n=1')
  }finally {
    await new Promise(resolve=>setTimeout(resolve,450))
    await rm(state.home,{recursive:true,force:true})
  }
})
