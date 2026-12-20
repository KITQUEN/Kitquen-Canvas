import { expect,test } from 'vitest'
import { planChats,roomHandles } from '../src/shared/room-members'

const codex={provider:'codex',model:'default'} as const
const claude={provider:'claude',model:'sonnet'} as const
test('a mixed batch creates numbered chats with individual models',()=>{
  const plan=planChats([], [codex,codex,claude])
  expect(plan.map(p=>p.name)).toEqual(['Codex 1','Codex 2','Claude 1'])
  expect(plan[2].model).toBe('sonnet')
  expect(new Set(plan.map(p=>p.color)).size).toBe(3)
})
test('repeat additions reserve names across the project',()=>{
  const list=planChats([{id:'a',provider:'codex',name:'Codex 2'}],Array(101).fill(codex))
  expect(list[0].name).toBe('Codex 3')
  expect(list.at(-1)?.name).toBe('Codex 103')
})
test('mentions follow chat numbers when the order changes or the first chat leaves',()=>{
  const chats=planChats([], [codex,codex,claude]).map((p,i)=>({...p,id:String(i)}))
  const members=chats.map(c=>({sessionId:c.id,role:''})).reverse()
  const lookup=(id:string)=>chats.find(c=>c.id===id)
  expect([...roomHandles(members,lookup).values()]).toEqual(['Claude1','Codex2','Codex1'])
  expect(roomHandles(members.slice(0,2),lookup).get('1')).toBe('Codex2')
})
test('invalid plans are rejected before creating any sessions',()=>{
  expect(()=>planChats([],[codex,{provider:'ollama',model:''}])).toThrow()
})
