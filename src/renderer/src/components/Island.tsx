import { useEffect, useRef, useState } from 'react'
import { Pin, PinOff, Square, MessageSquareWarning, ArrowUpRight, Network, Loader2, CheckCircle2, AlertTriangle, ChevronDown } from 'lucide-react'
import type { IslandEvent } from '@shared/types'
import { KitquenMark, ProviderIcon } from './icons'

const kq = window.kq

function eventIcon(e: IslandEvent) {
  if (e.priority >= 3) return <MessageSquareWarning size={14} color="#b28cff" />
  if (e.priority === 2) return <AlertTriangle size={14} color="#ef6b62" />
  if (e.kind === 'index') return <Network size={14} color="#f2a93b" />
  if (e.priority === 1) return <Loader2 size={14} className="spin" color="#f2a93b" />
  return <CheckCircle2 size={14} color="#5ccf8f" />
}

const ACTION_LABEL: Record<string, string> = { review: 'Review request', open: 'Open session', stop: 'Stop', graph: 'Show graph' }

export function Island({ onActivate, desktop = false }: { onActivate: (e: IslandEvent) => void; desktop?: boolean }) {
  const [events, setEvents] = useState<IslandEvent[]>([])
  const [open, setOpen] = useState(false)
  const pinned = desktop
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void kq.invoke<IslandEvent[]>('island:events').then(setEvents)

    return kq.on('island:events', setEvents)
  }, [])
  useEffect(() => {
    if (!open || desktop) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open, desktop])

  useEffect(()=>{
    if(!desktop) return
    const panel=ref.current?.querySelector('.island-panel-inner')
    const pill=ref.current?.querySelector('.island-pill')
    if(!panel || !pill) return
    const resize=()=>void kq.invoke('island:size',open ? (panel as HTMLElement).offsetHeight+16 : 46, open ? 380 : (pill as HTMLElement).offsetWidth+24)
    const observer=new ResizeObserver(resize)
    observer.observe(open ? panel : pill)
    const timer=setTimeout(resize,0)
    return ()=>{clearTimeout(timer);observer.disconnect()}
  },[desktop,open])

  const top = events[0]
  const active = events.filter((e) => e.priority === 1).length
  const attention = events.filter(e=>e.priority>=2).length
  const pct = top?.progress && top.progress.total ? Math.round((top.progress.done / top.progress.total) * 100) : null

  // Desktop overlay: drag anywhere on the pill (the window never takes focus, so move it via IPC).
  const dragged = useRef(false)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const onPointerDown = (e: React.PointerEvent): void => {
    dragged.current=false
    if (!desktop || e.button !== 0) return
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    drag.current = { x: e.screenX, y: e.screenY, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent): void => {
    const d = drag.current
    if (!d || !(e.buttons & 1)) return
    const dx = e.screenX - d.x
    const dy = e.screenY - d.y
    if (!d.moved && Math.hypot(dx,dy) < 6) return
    dragged.current=true
    d.moved = true
    d.x = e.screenX
    d.y = e.screenY
    void kq.invoke('island:move', dx, dy)
  }
  const onPointerUp = (): void => {
    const d = drag.current
    drag.current = null
    if (d?.moved) void kq.invoke('island:drag-end')

  }

  const activate = (e: IslandEvent, action?: string): void => {
    const ev = { ...e, action: (action ?? e.action) as IslandEvent['action'] }
    if (desktop) void kq.invoke('island:activate', { sessionId: ev.sessionId, action: ev.action })
    else onActivate(ev)
    if (ev.action === 'stop' && ev.sessionId && desktop) void kq.invoke('session:cancel', ev.sessionId)
    setOpen(false)
  }

  const togglePin = async (): Promise<void> => {
    await kq.invoke('island:pin', !pinned)

  }

  return (
    <div className={'island' + (open ? ' open' : '') + (desktop ? ' desktop' : '') + (top && top.priority >= 3 ? ' attention' : '')} ref={ref} onKeyDown={e=>{if(e.key==='Escape'){setOpen(false);ref.current?.querySelector('button')?.focus()}}}>
      <button
        className="island-pill" title={desktop ? 'Drag anywhere to move · Click to expand or collapse' : undefined}
        aria-expanded={open}
        aria-label={top ? `Activity: ${top.label}` : 'Kitquen Island: no activity'}
        onClick={()=>{if(!dragged.current) setOpen(o=>!o); dragged.current=false}}
        onPointerCancel={()=>{drag.current=null}}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <span className="island-brand" title={desktop ? 'Drag to move' : undefined}><KitquenMark size={22}/></span>
        {top ? (
          <>
            <span key={top.id+top.label} className="island-label" aria-live="polite">{top.label}</span>
            <span className="island-icon">{top.priority===1 && top.kind!=='index' ? <span className="signal-bars" aria-hidden><i/><i/><i/></span> : eventIcon(top)}</span>
            {pct !== null && (
              <span className="island-progress" aria-hidden="true">
                <span style={{ transform:'scaleX('+Math.min(1,pct/100)+')' }} />
              </span>
            )}
            {active > 1 && <span className="island-count">+{active - 1}</span>}
          </>
        ) : (
          <>

            <span className="island-label idle">Kitquen Canvas</span>
          </>
        )}
        <ChevronDown className="island-caret" size={14} />
      </button>
      <div className="island-panel" aria-hidden={!open}>
        <div className="island-panel-inner">
          <div className="activity-head"><strong>Activity</strong><span>{attention ? attention+' need attention' : active ? active+' active' : 'Idle'}</span></div>
          {events.length === 0 && <div className="island-empty">Agent replies, browser checks and project updates will appear here.</div>}
          <div className="activity-list">
          {events.map((e) => (
            <div key={e.id} className="island-item">
              <span className="island-icon">{e.kind === 'agent' || e.kind === 'ollama' ? <ProviderIcon id={e.kind === 'ollama' ? 'ollama' : providerFromLabel(e.label)} size={15} /> : eventIcon(e)}</span>
              <div className="island-text">
                <div className="t">{e.label}</div>
                <div className="s">
                  {[e.projectName, e.detail].filter(Boolean).join(' · ')}
                </div>
              </div>
              {e.action && (
                <button className="btn sm act" onClick={() => activate(e)} disabled={!open}>
                  {e.action === 'stop' ? <Square size={11} /> : e.action === 'graph' ? <Network size={12} /> : <ArrowUpRight size={12} />}
                  {ACTION_LABEL[e.action]}
                </button>
              )}
              {e.action === 'stop' && (
                <button className="btn sm ghost act" onClick={() => activate(e, 'open')} disabled={!open}>
                  Open
                </button>
              )}
            </div>
          ))}
          </div>
          <div className="island-foot">
            <button className="btn sm ghost act" onClick={() => void togglePin()} disabled={!open}>
              {pinned ? <PinOff size={12} /> : <Pin size={12} />}
              {pinned ? 'Unpin desktop island' : 'Pin as desktop island'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function providerFromLabel(label: string): string {
  const l = label.toLowerCase()
  if (l.startsWith('claude')) return 'claude'
  if (l.startsWith('codex')) return 'codex'
  if (l.startsWith('antigravity')) return 'antigravity'
  if (l.startsWith('gemini')) return 'gemini'
  return 'ollama'
}
