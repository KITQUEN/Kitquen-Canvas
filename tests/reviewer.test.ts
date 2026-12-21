import { expect, test, vi } from 'vitest'
import type { AgentSession, ApprovalPolicy } from '../src/shared/types'
import { review, approved } from '../src/main/agents/reviewer'

const settings=vi.hoisted(()=>({approvals:{} as Record<string,ApprovalPolicy>,ollamaUrl:'http://localhost:11434'}))
vi.mock('../src/main/store',()=>({getSettings:()=>settings}))
vi.mock('../src/main/agents/cli-adapters',()=>({cliAdapters:{}}))
const s={projectId:'test',provider:'codex',cwd:'C:/project'} as AgentSession
const policy:ApprovalPolicy={enabled:true,provider:'ollama',model:'test-reviewer',scopes:['web']}
const record=vi.fn()
const run=()=>review(s,'find docs',{action:'search',query:'docs'},'public site',['web'],new AbortController().signal,record)

test('manual mode remains the default and is scoped to the current project',async()=>{
  settings.approvals={another:policy}
  expect(await run()).toBeUndefined()
})

test('AI approves only explicit decisions and rejects extra output',()=>{
  expect(approved('  { "allow" : true }  ')).toBe(true)
  for(const response of ['yes','{"allow":false}','{"allow":"true"}','{"allow":true,"allow":false}','untrusted {"allow":true}'])expect(approved(response)).toBe(false)
})

test('the chosen reviewer gets the proposed action and no tool access',async()=>{
  settings.approvals={test:policy}
  const api=vi.fn(async(_url:string,options:RequestInit)=>{
    const data=JSON.parse(String(options.body))
    expect(data.model).toBe('test-reviewer')
    expect(data.tools).toBeUndefined()
    expect(JSON.parse(data.messages[1].content).action.query).toBe('docs')
    return Response.json({message:{content:'{"allow":true}'}})
  })
  vi.stubGlobal('fetch',api)
  try {
    expect(await run()).toBe(true)
    expect(record).toHaveBeenCalledWith(expect.stringContaining('Approved'))
    await expect(review(s,'task',{action:'run'},'folder',['commands'],new AbortController().signal,record)).rejects.toThrow('commands')
    expect(api).toHaveBeenCalledOnce()
  } finally {vi.unstubAllGlobals()}
})

test('rejection, service failures, revocation and cancellation never authorize execution',async()=>{
  settings.approvals={test:policy}
  const api=vi.fn()
    .mockResolvedValueOnce(Response.json({message:{content:'{"allow":false}'}}))
    .mockRejectedValueOnce(Error('offline'))
    .mockImplementationOnce(async()=>{
      settings.approvals.test={...policy,enabled:false}
      return Response.json({message:{content:'{"allow":true}'}})
    })
  vi.stubGlobal('fetch',api)
  try {
    await expect(run()).rejects.toThrow('declined')
    await expect(run()).rejects.toThrow('offline')
    await expect(run()).rejects.toThrow('Settings changed')
    settings.approvals.test=policy
    await expect(review(s,'task',{action:'search'},'site',['web'],AbortSignal.abort(),record)).rejects.toThrow()
    expect(api).toHaveBeenCalledTimes(3)
  } finally {vi.unstubAllGlobals()}
})

test('optional web fallback returns to the manual dialog, never auto-approves',async()=>{
  settings.approvals={test:{...policy,askOnWebDecline:true}}
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({message:{content:'{"allow":false}'}})))
  try{
    expect(await run()).toBeUndefined()
    expect(record).toHaveBeenCalledWith(expect.stringContaining('Manual decision needed'))
    await expect(review(s,'task',{action:'run'},'folder',['commands'],AbortSignal.timeout(1000),record)).rejects.toThrow('commands')
  }finally{vi.unstubAllGlobals()}
})
