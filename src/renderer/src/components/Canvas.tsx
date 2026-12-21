import { ports } from '@shared/links'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ReactFlow, Background, BackgroundVariant, useReactFlow, useViewport,
  type Node, type NodeChangeset, type Edge, type Connection as FlowConnection, type Viewport, MarkerType
} from '@xyflow/react'
import { StickyNote, Bot, SquareTerminal, Globe, Users, Maximize, ZoomIn, ZoomOut, Minimize2, FileText } from 'lucide-react'
import type { Card, CardKind, Room } from '@shared/types'
import { kq, uid, useStore } from '../store'
import { NoteCard } from './cards/NoteCard'
import { FileCard } from './cards/FileCard'
import { AgentCardView } from './cards/AgentCard'
import { TerminalCardView } from './cards/TerminalCard'
import { BrowserCardView } from './cards/BrowserCard'
import { FlowEdge, RoomEdge } from './FlowEdge'
import { RoomCardView } from './cards/RoomCard'
import { importVault } from '../vault'

const nodeTypes = { note: NoteCard, file: FileCard, agent: AgentCardView, terminal: TerminalCardView, browser: BrowserCardView, room: RoomCardView }
const edgeTypes = { flow: FlowEdge, room: RoomEdge }

export const DEFAULT_SIZE: Record<CardKind, { w: number; h: number }> = {
  note: { w: 380, h: 320 },
  file: { w: 560, h: 460 },
  agent: { w: 760, h: 640 },
  terminal: { w: 680, h: 400 },
  browser: { w: 900, h: 620 },
  room: { w: 920, h: 660 }
}

function toNode(c: Card, prev?: Node): Node {
  return {
    ...(prev ?? {}),
    id: c.id,
    type: c.kind,
    position: { x: c.x, y: c.y },
    width: c.w,
    height: c.h,
    data: { cardId: c.id },
    dragHandle: '.card-head'
  } as Node
}

export function emitCanvasMotion(moving: boolean): void {
  window.dispatchEvent(new CustomEvent('kq:canvas-motion', { detail: moving }))
}

export function Canvas({ hidden }: { hidden: boolean }) {
  const board = useStore((s) => s.activeBoard())
  const focus = useStore((s) => s.focus)
  const flyTo = useStore((s) => s.flyTo)
  const updateBoard = useStore((s) => s.updateBoard)
  const rf = useReactFlow()
  const { zoom } = useViewport()
  const wrap = useRef<HTMLDivElement>(null)
  const [nodes, setNodes] = useState<Node[]>([])
  // The card you interact with (click, drag, fly-to) comes to the front.
  const zTop = useRef(1)
  const raise = useCallback((id: string) => setNodes((ns) => ns.map((x) => (x.id === id ? { ...x, zIndex: ++zTop.current } : x))), [])
  const [menu, setMenu] = useState<{ x: number; y: number; fx: number; fy: number } | null>(null)

  // Mirror board cards into React Flow nodes, keeping transient flags (selected, dragging).
  useEffect(() => {
    if (!board) return
    setNodes((prev) => {
      const byId = new Map(prev.map((n) => [n.id, n]))
      return board.cards.map((c) => {
        const p = byId.get(c.id)
        if (p?.dragging || (p && (p as Node & { resizing?: boolean }).resizing)) return p
        return toNode(c, p)
      })
    })
  }, [board?.cards])

  const rooms = useStore((s) => s.rooms)
  const edges: Edge[] = useMemo(() => {
    const agents = new Set(board?.cards.filter(c=>['agent','room','terminal','browser','note'].includes(c.kind)).map(c=>c.id))
    const sources = ports(board?.connections ?? [],'source')
    const targets = ports(board?.connections ?? [],'target')
    const out: Edge[] = (board?.connections ?? []).map((c) => ({
      id: c.id,
      source: c.from,
      target: c.to,
      sourceHandle: agents.has(c.from)?sources.get(c.id):undefined,
      targetHandle: agents.has(c.to)?targets.get(c.id):undefined,
      type: 'flow',
      data: { connection: c },
      markerStart: c.mode === 'dialog' ? { type: MarkerType.ArrowClosed, color: '#f2a93b' } : undefined,
      markerEnd: { type: MarkerType.ArrowClosed, color: c.mode === 'auto' ? '#f2a93b' : '#8d8a83', width: 18, height: 18 }
    }))
    // Agent Rooms: a faint link from the room to each member; it animates while a message is being worked on.
    const cardOf = new Map<string, string>()
    for (const c of board?.cards ?? []) if (c.kind === 'agent') cardOf.set(c.sessionId, c.id)
    for (const c of board?.cards ?? []) {
      if (c.kind !== 'room') continue
      const room: Room | undefined = rooms[c.roomId]
      for (const m of room?.members ?? []) {
        const target = cardOf.get(m.sessionId)
        if (!target) continue
        const live = room!.live.find((l) => l.to === m.sessionId)
        out.push({ id: `room:${c.id}:${m.sessionId}`, source: c.id, target, type: 'room', selectable: false, deletable: false, data: { live: !!live, role: m.role } })
      }
      // agent -> agent hand-offs inside the room
      for (const l of room?.live ?? []) {
        const s = cardOf.get(l.from)
        const t = cardOf.get(l.to)
        if (s && t) out.push({ id: `xfer:${c.id}:${l.from}:${l.to}`, source: s, target: t, type: 'room', selectable: false, deletable: false, data: { live: true, transfer: true }, markerEnd: { type: MarkerType.ArrowClosed, color: '#f2a93b', width: 16, height: 16 } })
      }
    }
    return out
  }, [board?.connections, board?.cards, rooms])

  const onNodesChange = useCallback(
    (changeset: NodeChangeset<Node>) => {
      setNodes((ns) => changeset.applyTo(ns))
      const changes = changeset.toArray()
      const commit: Record<string, Partial<Card>> = {}
      for (const ch of changes) {
        if (ch.type === 'position' && ch.dragging === false && ch.position) commit[ch.id] = { ...commit[ch.id], x: ch.position.x, y: ch.position.y }
        if (ch.type === 'position' && ch.dragging === false && !ch.position) {
          const n = rf.getNode(ch.id)
          if (n) commit[ch.id] = { ...commit[ch.id], x: n.position.x, y: n.position.y }
        }
        if (ch.type === 'dimensions' && ch.resizing === false && ch.dimensions) commit[ch.id] = { ...commit[ch.id], w: ch.dimensions.width, h: ch.dimensions.height }
        if (ch.type === 'position' && ch.dragging) emitCanvasMotion(true)
      }
      if (Object.keys(commit).length) {
        emitCanvasMotion(false)
        updateBoard((b) => {
          for (const c of b.cards) {
            const patch = commit[c.id]
            if (!patch) continue
            const n = rf.getNode(c.id)
            Object.assign(c, patch)
            if (n && patch.w !== undefined) {
              c.x = n.position.x
              c.y = n.position.y
            }
          }
        })
      }
    },
    [updateBoard, rf]
  )

  // Viewport persistence (not while in focus mode, which restores the previous view on exit)
  const onMoveEnd = useCallback(
    (_e: unknown, vp: Viewport) => {
      emitCanvasMotion(false)
      if (useStore.getState().focus) return
      updateBoard((b) => void (b.viewport = { x: vp.x, y: vp.y, zoom: vp.zoom }))
    },
    [updateBoard]
  )

  const addCard = useCallback(
    (kind: CardKind, at?: { x: number; y: number }, extra?: Partial<Card>) => {
      const st = useStore.getState()
      if (kind === 'agent') {
        const pos = at ?? centerPos(rf, wrap.current)
        st.set({ newSession: { x: pos.x, y: pos.y } })
        return
      }
      const size = DEFAULT_SIZE[kind]
      const center = centerPos(rf, wrap.current, size)
      const pos = at ?? freeSpot(center, size, st.activeBoard()?.cards ?? [])
      const moved = !at && (pos.x !== center.x || pos.y !== center.y)
      const base = { id: uid(), x: pos.x, y: pos.y, w: size.w, h: size.h }
      if (kind === 'room') {
        // Start with every agent on this board; the user removes or adds members in the room.
        const members = (st.activeBoard()?.cards ?? []).flatMap((c) => (c.kind === 'agent' ? [{ sessionId: c.sessionId, role: '' }] : []))
        void kq.invoke<Room>('room:create', st.project!.id, { members }).then((room) => {
          useStore.setState({ rooms: { ...useStore.getState().rooms, [room.id]: room } })
          st.addCard({ ...base, kind: 'room', title: 'Agent Room', roomId: room.id })
          if (moved) useStore.setState({ flyTo: { cardId: base.id, n: Date.now() } })
        })
        return
      }
      let card: Card
      if (kind === 'note') card = { ...base, kind, title: 'Note', noteId: uid() }
      else if (kind === 'terminal') card = { ...base, kind, title: 'PowerShell', cwd: st.project!.root, shell: 'powershell' }
      else if (kind === 'browser') card = { ...base, kind, title: 'Browser', url: 'about:blank' }
      else card = { ...base, kind: 'file', title: 'File', path: '' }
      st.addCard({ ...card, ...extra } as Card)
      if (moved || (card.kind==='browser' && extra && 'url' in extra && extra.url?.startsWith('kqpreview:'))) useStore.setState({ flyTo: { cardId: card.id, n: Date.now() } })
      else window.setTimeout(() => setNodes((ns) => ns.map((n) => ({ ...n, selected: n.id === card.id }))), 30)
    },
    [rf]
  )

  // External requests: open file from explorer, open link in a new browser card
  useEffect(() => {
    const openFile = (e: Event): void => {
      const path = (e as CustomEvent<string>).detail
      addCard('file', undefined, { path, title: path.split(/[\\/]/).pop() } as Partial<Card>)
    }
    const openBrowser = (e: Event): void => {
      const { from, url } = (e as CustomEvent<{ from?: string; url: string }>).detail
      if(url.startsWith('kqpreview:')){
        const existing=useStore.getState().activeBoard()?.cards.find(c=>c.kind==='browser'&&c.url===url)
        if(existing){
          void kq.invoke('browser:command',existing.id,'reload')
          useStore.setState({flyTo:{cardId:existing.id,n:Date.now()}})
          return
        }
      }
      const src = from ? rf.getNode(from) : undefined
      const at = src ? { x: src.position.x + (src.width ?? 600) + 40, y: src.position.y } : undefined
      addCard('browser', at, { url, title: url } as Partial<Card>)
    }
    const restoreAgent=(e:Event)=>{
      const sessionId=(e as CustomEvent<string>).detail
      const st=useStore.getState(), board=st.activeBoard(), session=st.sessions[sessionId]
      if(!board || !session || session.projectId!==st.project?.id || board.cards.some(c=>c.kind==='agent' && c.sessionId===sessionId)) return
      const size=DEFAULT_SIZE.agent
      const pos=freeSpot(centerPos(rf,wrap.current,size),size,board.cards)
      const id=uid()
      st.addCard({id,kind:'agent',sessionId,title:session.name,...pos,...size})
      st.set({flyTo:{cardId:id,n:Date.now()}})
    }
    window.addEventListener('kq:restore-agent',restoreAgent)
    const addKind = (e: Event): void => addCard((e as CustomEvent<CardKind>).detail)
    window.addEventListener('kq:open-file', openFile)
    window.addEventListener('kq:open-browser', openBrowser)
    window.addEventListener('kq:add-card', addKind)
    return () => {
      window.removeEventListener('kq:restore-agent',restoreAgent)
      window.removeEventListener('kq:open-file', openFile)
      window.removeEventListener('kq:open-browser', openBrowser)
      window.removeEventListener('kq:add-card', addKind)
    }
  }, [addCard, rf])

  // Fly to a card (palette, island)
  useEffect(() => {
    if (!flyTo) return
    const t = window.setTimeout(() => {
      const n = rf.getNode(flyTo.cardId)
      if (!n) return
      const w = n.width ?? 400
      const h = n.height ?? 300
      const el = wrap.current
      const zoomFit = el ? Math.min(1, (el.clientWidth - 80) / w, (el.clientHeight - 80) / h) : 1
      void rf.setCenter(n.position.x + w / 2, n.position.y + h / 2, { zoom: Math.max(0.3, zoomFit), duration: reduced() ? 0 : 420 })
      setNodes((ns) => ns.map((x) => ({ ...x, selected: x.id === flyTo.cardId, zIndex: x.id === flyTo.cardId ? ++zTop.current : x.zIndex })))
    }, 60)
    return () => window.clearTimeout(t)
  }, [flyTo, rf])

  const exitFocus = useCallback(() => {
    const f = useStore.getState().focus
    if (!f) return
    useStore.setState({ focus: null })
    void rf.setViewport(f.prev, { duration: reduced() ? 0 : 320 })
  }, [rf])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && useStore.getState().focus) exitFocus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [exitFocus])

  useEffect(() => {
    const onFocus = (e: Event): void => {
      const id = (e as CustomEvent<string>).detail
      const n = rf.getNode(id)
      if (!n) return
      const st = useStore.getState()
      if (st.focus?.cardId === id) return exitFocus()
      const prev = st.focus?.prev ?? rf.getViewport()
      useStore.setState({ focus: { cardId: id, prev } })
      void rf.fitBounds({ x: n.position.x, y: n.position.y, width: n.width ?? 400, height: n.height ?? 300 }, { padding: 0.04, duration: reduced() ? 0 : 360 })
    }
    window.addEventListener('kq:focus-card', onFocus)
    return () => window.removeEventListener('kq:focus-card', onFocus)
  }, [rf, exitFocus])

  const onConnect = useCallback(
    (c: FlowConnection) => {
      if (!c.source || !c.target) return
      const b = useStore.getState().activeBoard()
      const src = b?.cards.find((x) => x.id === c.source)
      const dst = b?.cards.find((x) => x.id === c.target)
      if (src?.kind === 'room' && dst?.kind === 'agent') {
        const room = useStore.getState().rooms[src.roomId]
        if (room && !room.members.some((m) => m.sessionId === dst.sessionId))
          void kq.invoke('room:update', room.id, { members: [...room.members, { sessionId: dst.sessionId, role: '' }] })
        return
      }
      const id = uid()
      if (dst && ['note','terminal','browser'].includes(dst.kind)) {
        if (!window.confirm('Share '+dst.title+' with '+(src?.kind==='room'?'all current and future room members during room turns':'this agent')+'? Each agent can request content including private data. Project approval settings apply.')) return
        updateBoard(b => void b.connections.push({ id, sourcePort:c.sourceHandle ?? undefined, targetPort:c.targetHandle ?? undefined, from:c.source!, to:dst.id, instruction:'', mode:'tool', includeGitDiff:false }))
        return
      }
      updateBoard((b) => void b.connections.push({ id, sourcePort:c.sourceHandle ?? undefined, targetPort:c.targetHandle ?? undefined, from: c.source!, to: c.target!, instruction: 'Review this result.', mode: 'manual', includeGitDiff: false }))
      useStore.setState({ editingConnection: id })
    },
    [updateBoard]
  )

  // Dialog replies are bounded by the main process. Keep directed edges acyclic.
  const isValidConnection = useCallback(
    (c: FlowConnection | Edge) => {
      const b = useStore.getState().activeBoard()
      if (!b || c.source === c.target) return false
      const kinds = (id: string): string | undefined => b.cards.find((x) => x.id === id)?.kind
      if (kinds(c.source) === 'room') return kinds(c.target)==='agent' ||
        (['note','terminal','browser'].includes(kinds(c.target)??'') && !b.connections.some(e=>e.from===c.source&&e.to===c.target))
      if (kinds(c.source) !== 'agent' || !['agent','note','terminal','browser'].includes(kinds(c.target) ?? '')) return false
      if (b.connections.some((x) => x.from === c.source && x.to === c.target)) return false
      const reach = (from: string, to: string, seen = new Set<string>()): boolean => {
        if (from === to) return true
        seen.add(from)
        return b.connections.some((x) => x.from === from && !seen.has(x.to) && reach(x.to, to, seen))
      }
      return !reach(c.target, c.source)
    },
    []
  )

  const onDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault()
      const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
      const internal = e.dataTransfer.getData('application/x-kq-path')
      const paths = internal ? [internal] : [...e.dataTransfer.files].map((f) => kq.pathForFile(f)).filter(Boolean)
      let dx = 0
      for (const p of paths) {
        if (await kq.invoke<boolean>('fs:is-dir', p)) {
          await importVault(p)
          continue
        }
        addCard('file', { x: pos.x + dx, y: pos.y + dx }, { path: p, title: p.split(/[\\/]/).pop() } as Partial<Card>)
        dx += 30
      }
    },
    [rf, addCard]
  )

  if (!board) return null
  return (
    <div className="canvas-wrap" ref={wrap} style={{ visibility: hidden ? 'hidden' : 'visible' }} data-hidden={hidden || undefined} onDragOver={(e) => e.preventDefault()} onDrop={(e) => void onDrop(e)}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={(_e, n) => raise(n.id)}
        onNodeDragStart={(_e, n) => raise(n.id)}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        onEdgeDoubleClick={(_e, edge) => useStore.setState({ editingConnection: edge.id })}
        onEdgesDelete={(es) => updateBoard((b) => void (b.connections = b.connections.filter((c) => !es.some((x) => x.id === c.id))))}
        onNodesDelete={(ns) => ns.forEach(n=>{
          window.dispatchEvent(new CustomEvent('kq:card-removed',{detail:n.id}))
          useStore.getState().removeCard(n.id)
        })}
        defaultViewport={board.viewport}
        onMoveStart={() => emitCanvasMotion(true)}
        onMoveEnd={onMoveEnd}
        minZoom={0.1}
        maxZoom={2.5}
        zoomOnDoubleClick={false}
        deleteKeyCode={null}
        noDragClassName="nodrag"
        noPanClassName="nopan"
        noWheelClassName="nowheel"
        selectionKeyCode="Shift"
        multiSelectionKeyCode={['Control', 'Meta']}
        panOnScroll={false}
        zoomOnScroll
        onlyRenderVisibleElements={false}
        proOptions={{ hideAttribution: true }}
        onPaneClick={(e) => {
          if (e.detail === 2) {
            const fp = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
            const r = wrap.current!.getBoundingClientRect()
            setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, fx: fp.x, fy: fp.y })
          } else setMenu(null)
        }}
        onPaneContextMenu={(e) => {
          e.preventDefault()
          const fp = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
          const r = wrap.current!.getBoundingClientRect()
          setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, fx: fp.x, fy: fp.y })
        }}
        aria-label="Canvas"
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="#2e3037" />
      </ReactFlow>

      {menu && (
        <div className="quick-menu" style={{ left: menu.x, top: menu.y }} role="menu" aria-label="Add card here">
          {(
            [
              ['note', StickyNote, 'Note'],
              ['agent', Bot, 'Agent session'],
              ['terminal', SquareTerminal, 'PowerShell'],
              ['browser', Globe, 'Browser']
            ] as const
          ).map(([k, Icon, label]) => (
            <button
              key={k}
              role="menuitem"
              autoFocus={k === 'note'}
              onClick={() => {
                addCard(k, { x: menu.fx, y: menu.fy })
                setMenu(null)
              }}
              onKeyDown={(e) => e.key === 'Escape' && setMenu(null)}
            >
              <Icon size={15} /> {label}
            </button>
          ))}
          <button
            role="menuitem"
            onClick={async () => {
              setMenu(null)
              const f = await kq.invoke<string | null>('dialog:pick-file')
              if (f) addCard('file', { x: menu.fx, y: menu.fy }, { path: f, title: f.split(/[\\/]/).pop() } as Partial<Card>)
            }}
          >
            <FileText size={15} /> File…
          </button>
        </div>
      )}

      {focus && (
        <div className="focus-banner">
          Focus mode
          <button className="btn sm" onClick={exitFocus}>
            <Minimize2 size={12} /> Exit <kbd>Esc</kbd>
          </button>
        </div>
      )}

      {board.cards.length === 0 && !menu && (
        <div className="canvas-hint" aria-hidden="true">
          Double-click anywhere to add a card · drag files from the explorer · <kbd>Ctrl K</kbd> to search
        </div>
      )}

      {!hidden && (<div className="canvas-toolbar" role="toolbar" aria-label="Canvas tools">
        <button className="icon-btn" aria-label="Add note" data-tip="Note" onClick={() => addCard('note')}>
          <StickyNote size={16} />
        </button>
        <button className="icon-btn" aria-label="Add agent session" data-tip="Agent session" onClick={() => addCard('agent')}>
          <Bot size={16} />
        </button>
        <button className="icon-btn" aria-label="Add Agent Room" data-tip="Agent Room: agents talk to each other" onClick={() => addCard('room')}>
          <Users size={16} />
        </button>
        <button className="icon-btn" aria-label="Add PowerShell terminal" data-tip="PowerShell" onClick={() => addCard('terminal')}>
          <SquareTerminal size={16} />
        </button>
        <button className="icon-btn" aria-label="Add browser" data-tip="Browser" onClick={() => addCard('browser')}>
          <Globe size={16} />
        </button>
        <span className="sep" />
        <button className="icon-btn" aria-label="Zoom out" data-tip="Zoom out" onClick={() => void rf.zoomOut({ duration: 160 })}>
          <ZoomOut size={16} />
        </button>
        <button className="zoom-label" aria-label="Reset zoom to 100%" data-tip="Reset to 100%" onClick={() => void rf.zoomTo(1, { duration: 200 })}>
          {Math.round(zoom * 100)}%
        </button>
        <button className="icon-btn" aria-label="Zoom in" data-tip="Zoom in" onClick={() => void rf.zoomIn({ duration: 160 })}>
          <ZoomIn size={16} />
        </button>
        <button className="icon-btn" aria-label="Fit to content" data-tip="Fit to content" onClick={() => void rf.fitView({ padding: 0.12, maxZoom: 1, duration: reduced() ? 0 : 320 })}>
          <Maximize size={15} />
        </button>
      </div>)}
    </div>
  )
}

function reduced(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function centerPos(rf: ReturnType<typeof useReactFlow>, el: HTMLDivElement | null, size = { w: 400, h: 300 }): { x: number; y: number } {
  const r = el?.getBoundingClientRect()
  if (!r) return { x: 0, y: 0 }
  const c = rf.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
  return { x: c.x - size.w / 2, y: c.y - size.h / 2 }
}

// Find the nearest spot (searching outward in rings) where a new card doesn't overlap existing ones.
function freeSpot(p: { x: number; y: number }, size: { w: number; h: number }, cards: { x: number; y: number; w: number; h: number }[]): { x: number; y: number } {
  const gap = 24
  const hits = (x: number, y: number): boolean =>
    cards.some((c) => x < c.x + c.w + gap && x + size.w + gap > c.x && y < c.y + c.h + gap && y + size.h + gap > c.y)
  if (!hits(p.x, p.y)) return p
  const step = 60
  for (let ring = 1; ring < 40; ring++)
    for (let i = -ring; i <= ring; i++)
      for (const [dx, dy] of [[i, -ring], [i, ring], [-ring, i], [ring, i]]) {
        const x = p.x + dx * step * 2, y = p.y + dy * step
        if (!hits(x, y)) return { x, y }
      }
  return { x: p.x + 40, y: p.y + 40 }
}
