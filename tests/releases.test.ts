import {test, expect, vi} from 'vitest'
import {createHash} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {resolve} from 'node:path'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {installUpdate,selectUpdate,repository} from '../src/main/updates'
import {antigravityAdapter} from '../src/main/agents/cli-adapters'
import type {AgentSession} from '../src/shared/types'
const mocks=vi.hoisted(()=>({launch:vi.fn(),tmp:'',spawn:vi.fn()}))
vi.mock('electron',()=>({app:{getVersion:()=> '0.1.5',getPath:()=>mocks.tmp},shell:{openPath:mocks.launch}}))
vi.mock('../src/main/store',()=>({getSettings:()=>({updateRepo:'owner/canvas'})}))
vi.mock('../src/main/agents/proc',async importOriginal=>({...await importOriginal<object>(),spawnCli:mocks.spawn}))
test('only offer newer installers and refuse altered downloads',async()=>{
  mocks.tmp=await mkdtemp(resolve('out','check-release-'))
  const digest='sha256:'+createHash('sha256').update('test').digest('hex')
  const release={tag_name:'v0.1.10',draft:false,prerelease:false,assets:[{name:'Kitquen-Canvas-Setup-0.1.10-x64.exe',size:4,digest}]}
  expect(selectUpdate(release,'0.2.0')).toBeNull()
  expect(()=>repository('https://example.org/a/b')).toThrow()
  const request=vi.fn().mockResolvedValueOnce(Response.json(release)).mockResolvedValueOnce(new Response('oops'))
    .mockResolvedValueOnce(Response.json(release)).mockResolvedValueOnce(new Response('test'))
  vi.stubGlobal('fetch',request)
  try {
    await expect(installUpdate('owner/canvas',digest)).rejects.toThrow('verification')
    expect(mocks.launch).not.toHaveBeenCalled()
    await installUpdate('owner/canvas',digest)
    expect(mocks.launch).toHaveBeenCalledOnce()
  } finally {vi.unstubAllGlobals();await rm(mocks.tmp,{recursive:true,force:true})}
})
test('Antigravity sends stdin and resumes a conversation with one final response',async()=>{
  const process=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()})
  mocks.spawn.mockReturnValue(process)
  const text=vi.fn(),id=vi.fn(),done=vi.fn()
  antigravityAdapter.runTurn({cwd:'.',nativeSessionId:'abc',model:'default'} as AgentSession,'hello',{
    onDone:done,onText:text,onSessionId:id,onWarning:vi.fn(),onTool:vi.fn(),onNeedsInput:vi.fn()
  },{mcp:[]})
  expect(mocks.spawn.mock.calls[0][0].args).toContain('abc')
  expect(JSON.parse(process.stdin.read().toString()).message.content).toBe('hello')
  process.stdout.end(JSON.stringify({event:'result',result:{conversation_id:'abc',status:'SUCCESS',response:'ok'}})+'\n')
  await new Promise(r=>setImmediate(r))
  process.emit('close',0)
  expect(text).toHaveBeenCalledWith('ok')
  expect(id).toHaveBeenCalledWith('abc')
  expect(done).toHaveBeenCalledWith({ok:true})
})
