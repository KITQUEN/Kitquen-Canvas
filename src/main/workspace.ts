import { lstat, realpath, readdir, readFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import type { AgentSession } from '@shared/types'

type Scope = Pick<AgentSession,'cwd'|'computerAccess'|'permissionMode'>
export async function workspacePath(s:Scope, input:string) {
  if (!input || /[\x00-\x1f]/.test(input) || /^(?:[\\/]{2}|[a-z]:(?![\\/]))/i.test(input) || input.replace(/^[a-z]:/i,'').includes(':'))
    throw Error('Use a local file or folder path.')
  const root=await realpath(s.cwd)
  const target=resolve(root,input)
  const rel=relative(root,target)
  const outside=rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)
  if(outside && s.computerAccess!==true) throw Error('Outside the working folder. Computer access is off.')
  let path=target
  let exists=true
  for (;;) {
    try {
      const st=await lstat(path)
      if(st.isSymbolicLink() || (!st.isDirectory() && (!st.isFile() || st.nlink>1))) throw Error('Linked or special files are not supported.')
      break
    } catch(e) {
      if((e as NodeJS.ErrnoException).code!=='ENOENT'||dirname(path)===path) throw e
      exists=false
      path=dirname(path)
    }
  }
  if(relative(path,await realpath(path))!=='') throw Error('Use a direct path without links.')
  return {target,outside,exists}
}

export async function workspaceAction(s:Scope,a:Record<string,string>) {
  const op=a.action
  if(a.card || !['list','read','write','mkdir','run'].includes(op)) return
  if(s.permissionMode==='plan' && !['list','read'].includes(op)) throw Error('Plan mode is read-only.')
  if(op==='write' && typeof a.text!=='string') throw Error('Missing file content.')
  const input=a.path ?? (op==='list'||op==='run'?'.':'')
  const initial=await workspacePath(s,input)
  const {target,exists,outside}=initial
  const verify=async()=>{
    const now=await workspacePath(s,input)
    if(now.target!==target || now.exists!==exists || now.outside!==outside) throw Error('Destination changed. Try again.')
  }
  return {
    target,verify,outside,
    detail:(outside?'Outside working folder · ':'')+(op==='write' ? (exists?'Replace existing file · ':'Create file and missing parent folders · ') : '')+target,
    async execute() {
      await verify()
      if(op==='run') throw Error('Run requires command approval.')
      if(op==='list') return (await readdir(target,{withFileTypes:true})).slice(0,250).map(d=>d.name+(d.isDirectory()?'/':'')).join('\n')
      if(op==='read') {
        const info=await lstat(target)
        if(!info.isFile() || info.size>1024*1024) throw Error('Choose a text file up to 1 MB.')
        const content=await readFile(target,'utf8')
        return content.length>24000?content.slice(0,24000)+'\n[truncated]':content
      }
      if(op==='mkdir') { await mkdir(target,{recursive:true}); return 'Folder ready: '+target }
      if (!exists) {
        await mkdir(dirname(target),{recursive:true})
        await verify()
      }
      await writeFile(target,a.text,{encoding:'utf8',flag:exists?'w':'wx'})
      return 'Saved '+target
    }
  }
}
