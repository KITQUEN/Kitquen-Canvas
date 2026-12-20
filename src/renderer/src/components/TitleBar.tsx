import { useState } from 'react'
import { ProjectMenu } from './ProjectMenu'
import { Folder, X } from 'lucide-react'
import type { Board } from '@shared/types'
import { kq, useStore } from '../store'
import { KitquenMark } from './icons'
import { Island } from './Island'
import { closeProject, navigateTo } from '../App'

export function TitleBar() {
  const pinned = useStore(s => s.settings?.islandPinned)
  const project = useStore((s) => s.project)
  const [renaming, setRenaming] = useState<string | null>(null)

  const setActive = (id: string): void => {
    const p = useStore.getState().project
    if (!p || p.activeBoardId === id) return
    const next = { ...p, activeBoardId: id }
    useStore.setState({ project: next, view: 'canvas', focus: null })
    void kq.invoke('project:save', next)
  }
  const addBoard = async (): Promise<void> => {
    const p = useStore.getState().project
    if (!p) return
    const b = await kq.invoke<Board>('project:new-board', `Board ${p.boards.length + 1}`)
    const next = { ...p, boards: [...p.boards, b], activeBoardId: b.id }
    useStore.setState({ project: next, view: 'canvas' })
    void kq.invoke('project:save', next)
    setRenaming(b.id)
  }
  const rename = (id: string, name: string): void => {
    const p = useStore.getState().project
    if (!p) return
    const next = { ...p, boards: p.boards.map((b) => (b.id === id ? { ...b, name: name.trim() || b.name } : b)) }
    useStore.setState({ project: next })
    void kq.invoke('project:save', next)
    setRenaming(null)
  }
  const closeBoard = (id: string): void => {
    const p = useStore.getState().project
    if (!p || p.boards.length < 2) return
    const b = p.boards.find((x) => x.id === id)
    if (b && b.cards.length && !window.confirm(`Delete board “${b.name}” and its ${b.cards.length} cards? Files on disk are not touched.`)) return
    const boards = p.boards.filter((x) => x.id !== id)
    const next = { ...p, boards, activeBoardId: p.activeBoardId === id ? boards[0].id : p.activeBoardId }
    useStore.setState({ project: next })
    void kq.invoke('project:save', next)
  }

  return (
    <header className="titlebar">
      <div className="brand">
        <KitquenMark size={22} />
        <b>KITQUEN</b>
        <span>Canvas</span>
      </div>
      {project && (
        <>
          <div className="project-chip" data-tip={project.root} title="">
            <Folder size={13} />
            <span>{project.name}</span>
            <button type="button" className="icon-btn" aria-label="Close project" data-tip="Close project" onClick={()=>void closeProject()}><X size={13}/></button>
          </div>
          <div className="board-tabs" role="tablist" aria-label="Boards">
            {project.boards.map((b) => (
              <div key={b.id} className="row" style={{ gap: 0 }}>
                {renaming === b.id ? (
                  <span className="board-tab">
                    <input
                      autoFocus
                      defaultValue={b.name}
                      aria-label="Board name"
                      onBlur={(e) => rename(b.id, e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') rename(b.id, e.currentTarget.value)
                        if (e.key === 'Escape') setRenaming(null)
                      }}
                    />
                  </span>
                ) : (
                  <button
                    role="tab"
                    className="board-tab"
                    aria-selected={b.id === project.activeBoardId}
                    onClick={() => setActive(b.id)}
                    onDoubleClick={() => setRenaming(b.id)}
                    onKeyDown={(e) => e.key === 'F2' && setRenaming(b.id)}
                    data-tip="Double-click or F2 to rename"
                  >
                    {b.name}
                  </button>
                )}
                {b.id === project.activeBoardId && project.boards.length > 1 && renaming !== b.id && (
                  <button className="icon-btn" style={{ width: 20, height: 20 }} aria-label={`Delete board ${b.name}`} onClick={() => closeBoard(b.id)}>
                    <X size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <ProjectMenu addBoard={addBoard}/>
      <div className="drag" />
      {pinned === false && <Island onActivate={(e) => navigateTo({ sessionId: e.sessionId, action: e.action, cardId: e.cardId })} />}
      <div className="drag" />
    </header>
  )
}
