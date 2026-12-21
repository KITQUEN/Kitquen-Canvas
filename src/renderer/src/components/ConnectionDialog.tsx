import { useEffect, useState } from 'react'
import { Trash2, Workflow } from 'lucide-react'
import type { Connection } from '@shared/types'
import { uid, useStore } from '../store'

export function ConnectionDialog() {
  const id = useStore((s) => s.editingConnection)
  const board = useStore((s) => s.activeBoard())
  const sessions = useStore((s) => s.sessions)
  const conn = board?.connections.find((c) => c.id === id)
  const [draft, setDraft] = useState<Connection | null>(null)
  const [extra,setExtra] = useState<string[]>([])
  useEffect(() => {setExtra([]);setDraft(conn ? { ...conn } : null)}, [id])
  if (!id || !draft || !board) return null

  const name = (cardId: string): string => {
    const c = board.cards.find((x) => x.id === cardId)
    return c?.kind === 'agent' ? (sessions[c.sessionId]?.name ?? c.title) : (c?.title ?? '?')
  }
  const close = (): void => useStore.setState({ editingConnection: null })
  const blocked = new Set([draft.from,...board.connections.filter(e=>e.from===draft.from).map(e=>e.to)])
  const ancestors = new Set([draft.from])
  for (const target of ancestors) for (const e of board.connections) if(e.to===target) ancestors.add(e.from)
  const available = board.cards.filter(c=>c.kind==='agent' && !blocked.has(c.id) && !ancestors.has(c.id))
  const save = (): void => {
    useStore.getState().updateBoard(b=>{
      b.connections = b.connections.map(c=>c.id===draft.id ? draft : c)
      if(draft.mode==='team') for(const card of available) if(extra.includes(card.id))
        b.connections.push({...draft,id:uid(),to:card.id,instruction:''})
    })
    close()
  }
  const remove = (): void => {
    useStore.getState().updateBoard((b) => void (b.connections = b.connections.filter((c) => c.id !== draft.id)))
    close()
  }
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog" role="dialog" aria-label="Connection" onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div className="dialog-head">
          <Workflow size={15} /> {name(draft.from)} {draft.mode === 'dialog' ? '⇄' : '→'} {name(draft.to)}
        </div>
        <div className="dialog-body">
           {draft.mode === 'tool' ? <p>{board.cards.find(c=>c.id===draft.from)?.kind==='room'?'All members during room turns':'This session'} can request access to the linked card. Remove this connection to revoke access.</p> : <>
          <label className="field">
            {draft.mode==='team'?'Developer role or scope (optional)':'Instruction for the receiving agent'}
            <textarea className="textarea" rows={3} value={draft.instruction} onChange={(e) => setDraft({ ...draft, instruction: e.target.value })} autoFocus />
          </label>
          {draft.mode!=='team' && <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={draft.includeGitDiff} onChange={(e) => setDraft({ ...draft, includeGitDiff: e.target.checked })} />
            Include the current Git diff of the source session’s folder
          </label>}
          <div className="field">
            Mode
            <div className="seg" role="radiogroup">
              <button role="radio" aria-checked={draft.mode === 'manual'} onClick={() => setDraft({ ...draft, mode: 'manual' })}>
                Manual
              </button>
              <button role="radio" aria-checked={draft.mode === 'auto'} onClick={() => setDraft({ ...draft, mode: 'auto' })}>
                Automatic
              </button>
              <button role="radio" aria-checked={draft.mode === 'dialog'} onClick={() => setDraft({...draft, mode:'dialog', replies:draft.replies ?? 4})}>Two-way</button>
              <button role="radio" aria-checked={draft.mode==='team'} onClick={()=>setDraft({...draft,mode:'team',includeGitDiff:false,instruction:draft.instruction==='Review this result.'?'':draft.instruction})}>Team</button>
            </div>
            {draft.mode==='team' ? <span className="hint">{name(draft.from)} manages the project. {name(draft.to)} receives coding tasks and reports back. Connect more developers from the same manager. Approve each batch before work starts.</span> : draft.mode === 'dialog' ? <label className="field">Extra replies · {draft.replies ?? 4}
              <input type="range" min={2} max={12} value={draft.replies ?? 4} onChange={e=>setDraft({...draft,replies:Number(e.target.value)})}/>
              <span className="hint">Message either agent to start. Replies alternate until Stop, agreement or the limit.</span>
            </label> : <span className="hint">
              Automatic handoff waits for the provider’s completion event, fires once per reply, and stops on errors or when you press Stop.
            </span>}
          </div>
          {draft.mode==='team' && available.length>0 && <div className="field">
            Add more developers
            {available.map(c=><label key={c.id} className="row">
              <input type="checkbox" checked={extra.includes(c.id)} onChange={e=>setExtra(e.target.checked?[...extra,c.id]:extra.filter(x=>x!==c.id))}/>
              {name(c.id)}
            </label>)}
          </div>}
          </> }
        </div>
        <div className="dialog-foot">
          <button className="btn ghost danger" onClick={remove} style={{ marginRight: 'auto' }}>
            <Trash2 size={13} /> Remove
          </button>
          <button className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            {draft.mode==='team' && extra.length ? 'Save '+(extra.length+1)+' links' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
