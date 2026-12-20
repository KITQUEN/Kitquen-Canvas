import { useEffect, useRef, useState } from 'react'
import { Clock, FolderOpen, FolderPlus, LayoutDashboard, Plus, X } from 'lucide-react'
import { navigateTo, closeProject, createProject, openProjectFolder } from '../App'
import { ProviderIcon } from './icons'
import { useStore } from '../store'

export function ProjectMenu({addBoard}:{addBoard:()=>Promise<void>}) {
  const project=useStore(s=>s.project)
  const recent=useStore(s=>s.settings?.recentProjects)
  const others=recent?.filter(p=>p!==project?.root).slice(0,5) ?? []
  const [mode,setMode]=useState<'menu'|'new'|null>(null)
  const sessions=useStore(s=>s.sessions)
  const closed=project && mode==='menu' ? Object.values(sessions).filter(s=>s.projectId===project.id && !project.boards.some(b=>b.cards.some(c=>c.kind==='agent' && c.sessionId===s.id))) : []
  useEffect(()=>{useStore.setState({projectMenuOpen:!!mode})},[mode])
  const [name,setName]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const ref=useRef<HTMLDivElement>(null)
  function start() {setName('');setError('');setMode('new')}
  useEffect(()=>{
    function outside(e:PointerEvent){if(!ref.current?.contains(e.target as Node)) setMode(null)}
    function escape(e:KeyboardEvent){if(e.key==='Escape')setMode(null)}
    document.addEventListener('pointerdown',outside)
    document.addEventListener('keydown',escape)
    window.addEventListener('kq:new-project',start)
    return ()=>{
      document.removeEventListener('pointerdown',outside)
      document.removeEventListener('keydown',escape)
      window.removeEventListener('kq:new-project',start)
    }
  },[])
  const choose=(action:()=>Promise<void>)=>{setMode(null); void action()}
  return <div ref={ref} className="project-actions">
    <button className="icon-btn" aria-label="Projects and boards" aria-expanded={!!mode} data-tip="Projects and boards" onClick={()=>setMode(mode?null:'menu')}><Plus size={17}/></button>
    {mode==='menu' && <div className="project-menu">
      {project && <button onClick={()=>choose(addBoard)}><LayoutDashboard/>New board</button>}
      <button onClick={start}><FolderPlus/>New project</button>
      <button onClick={()=>choose(()=>openProjectFolder())}><FolderOpen/>Open project…</button>
      {closed.length>0 && <div className="palette-group">Reopen session</div>}
      {closed.map(s=><button key={s.id} onClick={()=>{setMode(null);navigateTo({sessionId:s.id})}}><ProviderIcon id={s.provider} size={15}/><span>{s.name}</span></button>)}
      {others.length>0 && <div className="palette-group">Recent</div>}
      {others.map(path=><button key={path} title={path} onClick={()=>choose(()=>openProjectFolder(path))}><Clock/><span>{path}</span></button>)}
      {project && <><hr/><button onClick={()=>choose(closeProject)}><X/>Close project</button></>}
    </div>}
    {mode==='new' && <form className="project-menu project-create" onSubmit={async e=>{
      e.preventDefault()
      if(!name.trim() || busy)return
      setBusy(true);setError('')
      try { if(await createProject(name.trim()))setMode(null) }
      catch(e){setError(String(e).replace(/^.*Error: /,''))}
      finally {setBusy(false)}
    }}>
      <label htmlFor="project-folder-name">New project</label>
      <input id="project-folder-name" autoFocus maxLength={120} value={name} onChange={e=>setName(e.target.value)} placeholder="Project name"/>
      <span className="hint">A new folder will be created in the location you choose.</span>
      {error && <span role="alert">{error}</span>}
      <button className="btn primary" disabled={!name.trim() || busy}>Choose location…</button>
    </form>}
  </div>
}
