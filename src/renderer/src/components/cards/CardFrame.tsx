import { memo, useEffect, useState, type ReactNode } from 'react'
import { Handle, Position, useUpdateNodeInternals, NodeResizer } from '@xyflow/react'
import { MousePointer2, Focus, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import type { Card } from '@shared/types'
import { useStore } from '../../store'
import { emitCanvasMotion } from '../Canvas'

import { portCount } from '@shared/links'
function CardPorts({id,side}:{id:string;side?:"source"|"target"}) {
  const links=useStore(s=>s.activeBoard()?.connections)
  const left=portCount(links?.filter(e=>e.to===id).length ?? 0)
  const right=portCount(links?.filter(e=>e.from===id).length ?? 0)
  const refresh=useUpdateNodeInternals()
  useEffect(()=>{refresh(id)},[id,left,right,refresh])
  return <>{(['source','target'] as const).map(type=>{
    if(side && side!==type)return null
    const count=type==='source'?right:left
    return Array.from({length:count},(_,n)=>{
      const offset=Math.ceil(n/2)*(n%2?-1:1)
      return <Handle key={type+n} type={type} id={type+'-'+n}
        position={type==='source'?Position.Right:Position.Left}
        aria-label={(type==='source'?'Connection output ':'Connection input ')+(n+1)}
        style={{top:(50+offset*90/count)+'%',width:16,height:16}}/>
    })
  })}</>
}

export function useCard<T extends Card = Card>(id: string): T | undefined {
  return useStore(useShallow((s) => s.activeBoard()?.cards.find((c) => c.id === id) as T | undefined))
}

export const CardFrame = memo(function CardFrame({
  card,
  icon,
  selected,
  actions,
  status,
  children,
  minW = 260,
  minH = 160,
  onClose,
  titleSuffix
}: {
  card: Card
  icon: ReactNode
  selected: boolean
  actions?: ReactNode
  status?: ReactNode
  children: ReactNode
  minW?: number
  minH?: number
  onClose?: () => void
  titleSuffix?: ReactNode
}) {
  const [cursor,setCursor] = useState<{name:string;color:string;action:string}>()
  useEffect(()=>{
    let timer:number
    const off=window.kq.on('tool:cursor',(id:string,name:string,color:string,action:string)=>{
      if(id!==card.id) return
      setCursor({name,color:color ?? '#f2a93b',action})
      clearTimeout(timer)
      timer=window.setTimeout(()=>setCursor(undefined),2600)
    })
    return ()=>{off();clearTimeout(timer)}
  },[card.id])
  const [renaming, setRenaming] = useState(false)
  const updateBoard = useStore((s) => s.updateBoard)
  const close = (): void => {
    onClose?.()
    window.dispatchEvent(new CustomEvent('kq:card-removed', { detail: card.id }))
    useStore.getState().removeCard(card.id)
  }
  const rename = (v: string): void => {
    setRenaming(false)
    if(v.trim() && card.kind==='agent') void window.kq.invoke('session:update',card.sessionId,{name:v.trim()})
    if (v.trim()) updateBoard((b) => void b.cards.forEach((c) => c.id === card.id && (c.title = v.trim())))
  }
  return (
    <>
      {['note','terminal','browser','room','agent'].includes(card.kind) && <CardPorts id={card.id} side={card.kind==='room'?'source':card.kind==='agent'?undefined:'target'}/>}
      {cursor && <span className="tool-cursor" style={{color:cursor.color}}><MousePointer2 size={21} fill="currentColor"/><b style={{background:cursor.color}}>{cursor.name} · {cursor.action}</b></span>}
      <NodeResizer
        isVisible={selected}
        minWidth={minW}
        minHeight={minH}
        onResizeStart={() => emitCanvasMotion(true)}
        onResizeEnd={() => emitCanvasMotion(false)}
      />
      <section className="card" aria-label={`${card.kind} card: ${card.title}`}>
        <header className="card-head" onDoubleClick={(e) => (e.target as Element).closest('.card-title') && setRenaming(true)}>
          <span className="kind">{icon}</span>
          {status}
          <div className="card-title">
            {renaming ? (
              <input
                className="nodrag"
                autoFocus
                defaultValue={card.title}
                aria-label="Card title"
                onBlur={(e) => rename(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') rename(e.currentTarget.value)
                  if (e.key === 'Escape') setRenaming(false)
                }}
              />
            ) : (
              <span title={card.title}>{card.title}</span>
            )}
          </div>
          {titleSuffix}
          <div className="card-actions nodrag">
            {actions}
            <button className="icon-btn" aria-label="Focus mode" data-tip="Focus" onClick={() => window.dispatchEvent(new CustomEvent('kq:focus-card', { detail: card.id }))}>
              <Focus size={14} />
            </button>
            <button className="icon-btn danger" aria-label="Close card" data-tip={card.kind==='agent'?'Close card and keep session history':'Close card'} onClick={close}>
              <X size={15} />
            </button>
          </div>
        </header>
        <div className="card-body nodrag nopan nowheel">{children}</div>
      </section>
    </>
  )
})
