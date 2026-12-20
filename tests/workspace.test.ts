import { test,expect } from 'vitest'
import { mkdir,mkdtemp,writeFile,symlink,rm } from 'node:fs/promises'
import { resolve,join } from 'node:path'
import { workspaceAction, workspacePath } from '../src/main/workspace'
import { ports,promote } from '../src/shared/links'
import type {Connection} from '../src/shared/types'

const links:Connection[]=Array.from({length:5},(_,i)=>({id:String(i),mode:'team',from:'lead',to:'worker'+i,instruction:'role'+i,includeGitDiff:false}))
test('promotion preserves the other four roles',()=>{
  const changed=promote(links,'lead','worker0')
  expect(changed.every(e=>e.from==='worker0')).toBe(true)
  expect(changed[0].to).toBe('lead')
  expect(changed[0].instruction).toBe('')
  expect(changed[3].instruction).toBe('role3')
})
test('promotion rejects conflicting links',()=>{
  expect(()=>promote([...links,{...links[1],from:'worker0'}],'lead','worker0')).toThrow()
})
test('separate ports in both directions, including overlapping requested ports',()=>{
  const outgoing=links.map(e=>({...e,sourcePort:'source-3'}))
  expect(new Set(ports(outgoing,'source').values()).size).toBe(5)
  expect(new Set(ports(links.map(e=>({...e,to:e.from,from:e.to})),'target').values()).size).toBe(5)
})
test('files, root checks, junctions and revocation',async()=>{
  const base=await mkdtemp(resolve('out','scope-'))
  try {
    const s={cwd:join(base,'project'),computerAccess:false}
    await mkdir(s.cwd)
    const file=async(action:string,path:string,text='')=>(await workspaceAction(s,{action,path,text}))!.execute()
    await file('write','src/test.py','print(123)')
    expect(await file('read','src/test.py')).toBe('print(123)')
    expect(await file('list','src')).toContain('test.py')
    await writeFile(join(base,'other.txt'),'outside')
    await expect(file('read','../other.txt')).rejects.toThrow()
    await mkdir(join(base,'other'))
    await writeFile(join(base,'other','other.txt'),'test')
    await symlink(join(base,'other'),join(s.cwd,'alias'),'junction')
    await expect(workspacePath(s,'alias/other.txt')).rejects.toThrow()
    s.computerAccess=true
    expect(await file('read',join(base,'other.txt'))).toBe('outside')
    const pending=await workspaceAction(s,{action:'write',path:'../other.txt',text:'replacement'})
    s.computerAccess=false
    await expect(pending!.execute()).rejects.toThrow()
  } finally {await rm(base,{recursive:true,force:true})}
})
