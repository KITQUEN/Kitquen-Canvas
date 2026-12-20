import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Trash2, ChevronRight, ChevronDown, FileText, Folder, FolderOpen, FileCode, Image as ImageIcon, RefreshCw, BookMarked, X, Plus } from 'lucide-react'
import type { DirEntry, ProjectState } from '@shared/types'
import { flushAll, kq, useStore } from '../store'
import { navigateTo } from '../App'
import { ProviderIcon } from './icons'
import { importVault, removeVault } from '../vault'

const CODE = /\.(ts|tsx|js|jsx|json|css|html|py|rs|go|cs|java|c|cpp|h|lua|luau|ps1|sh|yml|yaml|toml)$/i
const IMG = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i

function fileIcon(name: string) {
  if (IMG.test(name)) return <ImageIcon size={14} />
  if (CODE.test(name)) return <FileCode size={14} />
  return <FileText size={14} />
}

function Node({ entry, depth, version }: { entry: DirEntry; depth: number; version: number }) {
  const [open, setOpen] = useState(false)
  const [children, setChildren] = useState<DirEntry[] | null>(null)
  const load = useCallback(async () => {
    try {
      setChildren(await kq.invoke<DirEntry[]>('fs:list', entry.path))
    } catch {
      setChildren([])
    }
  }, [entry.path])
  useEffect(() => {
    if (open) void load()
  }, [open, load, version])

  if (!entry.dir)
    return (
      <button
        className="tree-row"
        style={{ paddingLeft: 8 + depth * 14 + 16 }}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('application/x-kq-path', entry.path)
          e.dataTransfer.effectAllowed = 'copy'
        }}
        onClick={()=>{
          const st=useStore.getState()
          if(st.view==='graph' && /\.md$/i.test(entry.name)) st.set({graphFocus:{path:entry.path}})
        }}
        onDoubleClick={() => window.dispatchEvent(new CustomEvent('kq:open-file', { detail: entry.path }))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') window.dispatchEvent(new CustomEvent('kq:open-file', { detail: entry.path }))
        }}
        data-tip="Drag onto the canvas, or double-click"
        aria-label={`File ${entry.name}`}
      >
        {fileIcon(entry.name)}
        <span className="name">{entry.name}</span>
      </button>
    )
  return (
    <>
      <button className="tree-row" style={{ paddingLeft: 8 + depth * 14 }} onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Folder ${entry.name}`}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        {open ? <FolderOpen size={14} /> : <Folder size={14} />}
        <span className="name">{entry.name}</span>
      </button>
      {open && children?.map((c) => <Node key={c.path} entry={c} depth={depth + 1} version={version} />)}
    </>
  )
}

export function Explorer() {
  const open = useStore((s) => s.explorerOpen)
  const project = useStore((s) => s.project)
  const progress = useStore((s) => s.indexProgress)
  const sessions=useStore(s=>s.sessions)
  const [menu,setMenu]=useState<{id:string;x:number;y:number}|null>(null)
  useEffect(()=>{
    if(!menu)return
    const dismiss=()=>setMenu(null)
    const outside=(e:PointerEvent)=>{if(!(e.target as Element).closest('.session-context'))dismiss()}
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')dismiss()}
    window.addEventListener('pointerdown',outside,true)
    window.addEventListener('keydown',escape)
    window.addEventListener('blur',dismiss)
    return ()=>{
      window.removeEventListener('pointerdown',outside,true)
      window.removeEventListener('keydown',escape)
      window.removeEventListener('blur',dismiss)
    }
  },[menu])
  const deleteSession=async(id:string)=>{
    const chat=sessions[id]
    setMenu(null)
    if(!chat || !window.confirm('Delete "'+chat.name+'" and its local chat history?\n\nThis removes its cards, connections and room membership. Project files and shared room messages stay. This cannot be undone.'))return
    try {
      await flushAll()
      const next=await kq.invoke<ProjectState>('session:delete',id)
      const st=useStore.getState()
      if(st.project?.id!==next.id)return
      const sessions={...st.sessions},pendingAttach={...st.pendingAttach}
      delete sessions[id]
      delete pendingAttach[id]
      st.set({project:next,sessions,pendingAttach,focus:null,flyTo:null})
      st.toast('Deleted '+chat.name)
    } catch(e){useStore.getState().toast(String(e).replace(/^.*Error: /,''),'error')}
  }
  const saved=Object.values(sessions).filter(s=>s.projectId===project?.id).sort((a,b)=>b.createdAt-a.createdAt)
  const [entries, setEntries] = useState<DirEntry[]>([])
  const [version, setVersion] = useState(0)

  const refresh = useCallback(async () => {
    if (!project) return setEntries([])
    try {
      setEntries(await kq.invoke<DirEntry[]>('fs:list', project.root))
    } catch {
      setEntries([])
    }
    setVersion((v) => v + 1)
  }, [project?.root])

  useEffect(() => {
    void refresh()
  }, [refresh])
  useEffect(() => {
    let t: number | undefined
    return kq.on('tree:changed', () => {
      window.clearTimeout(t)
      t = window.setTimeout(() => void refresh(), 150)
    })
  }, [refresh])

  return (
    <aside className={'explorer' + (open ? ' open' : '')} aria-label="Explorer" aria-hidden={!open}>
      <div className="explorer-head">
        <span>{project ? project.name : 'Explorer'}</span>
        {project && (
          <button className="icon-btn" aria-label="Refresh" data-tip="Refresh" onClick={() => void refresh()}>
            <RefreshCw size={13} />
          </button>
        )}
      </div>
      <div className="tree" role="tree">
        {!project && <div className="hint" style={{ padding: '6px 10px' }}>Open a project folder to browse its files.</div>}
        {entries.map((e) => (
          <Node key={e.path} entry={e} depth={0} version={version} />
        ))}
      </div>
      {menu && sessions[menu.id] && createPortal(<div role="menu" aria-label="Session actions" className="session-context" style={{left:menu.x,top:menu.y}}>
        <button role="menuitem" autoFocus onClick={()=>void deleteSession(menu.id)}><Trash2 size={15}/>Delete session</button>
      </div>,document.body)}
      {!!saved.length && <section className="saved-sessions">
        <div className="explorer-head">Sessions <span>{saved.length}</span></div>
        <div>{saved.map(s=>{
          const shown=project?.boards.some(b=>b.cards.some(c=>c.kind==='agent' && c.sessionId===s.id))
          return <button key={s.id} className="tree-row" title={s.name} onClick={()=>navigateTo({sessionId:s.id})}
            aria-haspopup="menu" aria-expanded={menu?.id===s.id}
            onContextMenu={e=>{
              e.preventDefault();e.stopPropagation()
              const rect=e.currentTarget.getBoundingClientRect()
              setMenu({id:s.id,x:Math.min(e.clientX||rect.left,innerWidth-205),y:Math.min(e.clientY||rect.top,innerHeight-62)})
            }}>
            <ProviderIcon id={s.provider} size={14}/><span className="name">{s.name}</span>
            {shown?<span className={'status-dot '+s.state}/>:<small>Reopen</small>}
          </button>
        })}</div>
      </section>}
      {project && (
        <div style={{ borderTop: '1px solid var(--border)', minWidth: 264 }}>
          <div className="explorer-head">
            <span>Docs vaults</span>
            <button className="icon-btn" aria-label="Import Markdown Folder" data-tip="Import Markdown Folder" onClick={() => void importVault()}>
              <Plus size={14} />
            </button>
          </div>
          <div style={{ padding: '0 6px 10px' }}>
            {project.vaults.length === 0 && (
              <button className="tree-row" onClick={() => void importVault()}>
                <BookMarked size={14} />
                <span className="name">Import Markdown Folder…</span>
              </button>
            )}
            {project.vaults.map((v) => {
              const p = progress[v]
              return (
                <div key={v} className="tree-row" style={{ cursor: 'default' }}>
                  <BookMarked size={14} />
                  <span className="name" title={v}>
                    {v.split(/[\\/]/).pop()}
                  </span>
                  <span className="hint" style={{ marginLeft: 'auto' }}>
                    {p && p.phase !== 'ready' ? `${p.done}/${p.total || '…'}` : p ? `${p.total}` : ''}
                  </span>
                  <button className="icon-btn" style={{ width: 20, height: 20 }} aria-label={`Disconnect vault ${v}`} data-tip="Disconnect (files stay on disk)" onClick={() => removeVault(v)}>
                    <X size={12} />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </aside>
  )
}
