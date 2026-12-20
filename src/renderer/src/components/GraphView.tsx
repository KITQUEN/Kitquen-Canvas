import { Component, useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, RefreshCw, ArrowLeft, Crosshair, FileText, FolderPlus, Link2, MessageSquarePlus, Network, PanelRightClose, Search, X } from 'lucide-react'
import type { ContextSource, NoteDetail, VaultGraph, VaultNode } from '@shared/types'
import { kq, useStore } from '../store'
import { importVault } from '../vault'
import { Markdown } from './Markdown'

/**
 * Graf: a dark, force-laid-out graph of the indexed Markdown vaults.
 * Rendered on a 2D canvas (hundreds to a few thousand notes) with a simple
 * grid-accelerated force simulation. Positions survive graph updates so
 * edits on disk don't reshuffle the layout.
 */

interface Pos {
  x: number
  y: number
  vx: number
  vy: number
  fixed?: boolean
}
interface Cam {
  x: number
  y: number
  k: number
}

const radius = (n: VaultNode): number => 3.2 + Math.sqrt(n.degree) * 2.1
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function GraphView() {
  const project = useStore((s) => s.project)
  // ---------- empty states ----------
  if (!project) return null
  if (!project.vaults.length)
    return (
      <div className="page graph-empty">
        <div className="empty-card">
          <Network size={30} aria-hidden />
          <h1>No notes connected yet</h1>
          <p className="lead">Import a folder of Markdown notes (an Obsidian vault works). Kitquen indexes it locally — nothing leaves your machine.</p>
          <button className="btn primary" onClick={() => void importVault()}>
            <FolderPlus size={15} /> Import Markdown Folder
          </button>
        </div>
      </div>
    )

  return <GraphBoundary key={project.id} />
}

class GraphBoundary extends Component<object, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return <GraphCanvas />
    return (
      <div className="page graph-empty" role="alert">
        <div className="empty-card">
          <AlertTriangle size={30} />
          <h1>Graf could not load</h1>
          <p className="lead">Try opening the graph again or return to your board.</p>
          <button className="btn primary" onClick={() => this.setState({ failed: false })}>Retry</button>
          <button className="btn ghost" onClick={() => useStore.setState({ view: 'canvas' })}>Back to Canvas</button>
        </div>
      </div>
    )
  }
}

function GraphCanvas() {
  const graph = useStore((s) => s.graph)
  const progress = useStore((s) => s.indexProgress)
  const graphFocus = useStore((s) => s.graphFocus)

  const [selected, setSelected] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [local, setLocal] = useState(false)
  const [depth, setDepth] = useState(1)
  const [showFiles, setShowFiles] = useState(true)
  const [fileLimit, setFileLimit] = useState(100)
  const [panelOpen, setPanelOpen] = useState(true)
  const [heading, setHeading] = useState<string | undefined>()

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const pos = useRef(new Map<string, Pos>())
  const cam = useRef<Cam>({ x: 0, y: 0, k: 1 })
  const alpha = useRef(1)
  const raf = useRef(0)
  const dirty = useRef(true)
  const fitted = useRef(false)

  const indexing = Object.values(progress).filter((p) => p.phase !== 'ready')

  // ---------- derived graph (full or local) ----------
  const adj = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const n of graph.nodes) m.set(n.id, new Set())
    for (const e of graph.edges) {
      m.get(e.source)?.add(e.target)
      m.get(e.target)?.add(e.source)
    }
    return m
  }, [graph])

  const visible = useMemo(() => {
    if (!local || !selected || !adj.has(selected)) return null
    const keep = new Set<string>([selected])
    let frontier = [selected]
    for (let d = 0; d < depth; d++) {
      const next: string[] = []
      for (const id of frontier) for (const nb of adj.get(id) ?? []) if (!keep.has(nb)) (keep.add(nb), next.push(nb))
      frontier = next
    }
    return keep
  }, [local, selected, depth, adj])

  const view = useMemo((): VaultGraph => {
    if (!visible) return graph
    return {
      ...graph,
      nodes: graph.nodes.filter((n) => visible.has(n.id)),
      edges: graph.edges.filter((e) => visible.has(e.source) && visible.has(e.target))
    }
  }, [graph, visible])

  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph])

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return null
    return new Set(
      graph.nodes
        .filter((n) => n.title.toLowerCase().includes(q) || n.rel.toLowerCase().includes(q) || n.aliases.some((a) => a.toLowerCase().includes(q)))
        .map((n) => n.id)
    )
  }, [query, graph])

  const files = useMemo(()=>graph.nodes.filter(n=>!matches || matches.has(n.id))
    .sort((a,b)=>a.rel.localeCompare(b.rel)),[graph,matches])

  // ---------- seed positions for new nodes, keep old ones ----------
  useLayoutEffect(() => {
    const P = pos.current
    const ids = new Set(graph.nodes.map((n) => n.id))
    for (const id of [...P.keys()]) if (!ids.has(id)) P.delete(id)
    let added = 0
    for (const n of graph.nodes) {
      if (P.has(n.id)) continue
      const anchor = [...(adj.get(n.id) ?? [])].map((id) => P.get(id)).find(Boolean)
      const a = Math.random() * Math.PI * 2
      const r = anchor ? 30 : 120 + Math.random() * 220
      P.set(n.id, { x: (anchor?.x ?? 0) + Math.cos(a) * r, y: (anchor?.y ?? 0) + Math.sin(a) * r, vx: 0, vy: 0 })
      added++
    }
    alpha.current = Math.max(alpha.current, added > 0 ? (added > 5 ? 1 : 0.4) : 0.15)
    dirty.current = true
  }, [graph, adj])

  useEffect(() => {
    alpha.current = Math.max(alpha.current, 0.5)
    fitted.current = false
    dirty.current = true
  }, [visible])

  // ---------- external focus (from "Context used", palette, wikilinks) ----------
  useEffect(() => {
    if (!graphFocus) return
    const id = graph.nodes.find((n) => n.id.toLowerCase() === graphFocus.path.toLowerCase())?.id
    if (!id) return
    setSelected(id)
    setHeading(graphFocus.heading)
    setPanelOpen(true)
    flyTo(id)
    useStore.setState({ graphFocus: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphFocus, graph])

  const flyTo = useCallback((id: string) => {
    const p = pos.current.get(id)
    const c = canvasRef.current
    if (!p || !c) return
    const target = { x: p.x, y: p.y, k: Math.max(cam.current.k, 1.4) }
    if (reduceMotion) {
      cam.current = target
      dirty.current = true
      return
    }
    const from = { ...cam.current }
    const t0 = performance.now()
    const step = (t: number): void => {
      const u = Math.min(1, (t - t0) / 420)
      const e = 1 - Math.pow(1 - u, 3)
      cam.current = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, k: from.k + (target.k - from.k) * e }
      dirty.current = true
      if (u < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }, [])

  const fit = useCallback(() => {
    const c = canvasRef.current
    if (!c || view.nodes.length === 0) return
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const n of view.nodes) {
      const p = pos.current.get(n.id)
      if (!p) continue
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y)
    }
    const w = c.clientWidth, h = c.clientHeight
    const k = Math.min(2.2, Math.max(0.15, Math.min(w / (x1 - x0 + 160), h / (y1 - y0 + 160))))
    cam.current = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k }
    dirty.current = true
  }, [view])

  // ---------- simulation + render loop ----------
  const stateRef = useRef({ view, hover, selected, matches, adj, byId })
  stateRef.current = { view, hover, selected, matches, adj, byId }
  useEffect(() => {
    dirty.current = true
  }, [hover, selected, matches])

  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) throw new Error('Graf requires a 2D canvas context')
    let lastW = 0, lastH = 0

    const tick = (): void => {
      const { view } = stateRef.current
      const P = pos.current
      const a = alpha.current
      if (a < 0.005) return
      const nodes = view.nodes
      // repulsion via a coarse grid (only nearby cells)
      const cell = 140
      const grid = new Map<string, string[]>()
      for (const n of nodes) {
        const p = P.get(n.id)!
        const key = Math.floor(p.x / cell) + ':' + Math.floor(p.y / cell)
        ;(grid.get(key) ?? grid.set(key, []).get(key)!).push(n.id)
      }
      for (const n of nodes) {
        const p = P.get(n.id)!
        const gx = Math.floor(p.x / cell), gy = Math.floor(p.y / cell)
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++) {
            const bucket = grid.get(gx + dx + ':' + (gy + dy))
            if (!bucket) continue
            for (const oid of bucket) {
              if (oid <= n.id) continue
              const q = P.get(oid)!
              let ddx = p.x - q.x, ddy = p.y - q.y
              let d2 = ddx * ddx + ddy * ddy
              if (d2 < 0.01) (ddx = Math.random() - 0.5), (ddy = Math.random() - 0.5), (d2 = 0.25)
              if (d2 > cell * cell) continue
              const f = (900 / d2) * a
              const fx = ddx * f, fy = ddy * f
              p.vx += fx; p.vy += fy; q.vx -= fx; q.vy -= fy
            }
          }
      }
      // springs
      for (const e of view.edges) {
        const p = P.get(e.source), q = P.get(e.target)
        if (!p || !q) continue
        const ddx = q.x - p.x, ddy = q.y - p.y
        const d = Math.sqrt(ddx * ddx + ddy * ddy) || 1
        const f = ((d - 70) / d) * 0.06 * a
        p.vx += ddx * f; p.vy += ddy * f; q.vx -= ddx * f; q.vy -= ddy * f
      }
      // gravity + integrate
      for (const n of nodes) {
        const p = P.get(n.id)!
        const g = n.degree === 0 ? 0.004 : 0.012
        p.vx -= p.x * g * a
        p.vy -= p.y * g * a
        if (!p.fixed) {
          p.vx = Math.max(-40, Math.min(40, p.vx))
          p.vy = Math.max(-40, Math.min(40, p.vy))
          p.x += p.vx
          p.y += p.vy
        }
        p.vx *= 0.55
        p.vy *= 0.55
      }
      alpha.current *= 0.985
      dirty.current = true
    }

    const draw = (): void => {
      const dpr = window.devicePixelRatio || 1
      const w = c.clientWidth, h = c.clientHeight
      if (w !== lastW || h !== lastH) {
        c.width = Math.round(w * dpr)
        c.height = Math.round(h * dpr)
        lastW = w
        lastH = h
      }
      const { view, hover, selected, matches, adj, byId } = stateRef.current
      const P = pos.current
      const { x: cx, y: cy, k } = cam.current
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const sx = (x: number): number => (x - cx) * k + w / 2
      const sy = (y: number): number => (y - cy) * k + h / 2
      const focusId = hover ?? selected
      const nbs = focusId ? adj.get(focusId) : undefined
      const lit = (id: string): boolean => !focusId || id === focusId || !!nbs?.has(id)

      // edges
      ctx.lineWidth = Math.max(0.6, Math.min(1.4, 0.9 * k))
      for (const e of view.edges) {
        const p = P.get(e.source), q = P.get(e.target)
        if (!p || !q) continue
        const hot = focusId && (e.source === focusId || e.target === focusId)
        ctx.strokeStyle = hot ? 'rgba(242,169,59,0.75)' : focusId ? 'rgba(150,150,160,0.07)' : 'rgba(160,160,172,0.22)'
        ctx.beginPath()
        ctx.moveTo(sx(p.x), sy(p.y))
        ctx.lineTo(sx(q.x), sy(q.y))
        ctx.stroke()
      }
      // nodes
      const order = [...view.nodes].sort((a, b) => a.degree - b.degree)
      for (const n of order) {
        const p = P.get(n.id)
        if (!p) continue
        const x = sx(p.x), y = sy(p.y)
        const r = radius(n) * Math.max(0.6, Math.min(1.6, k))
        if (x < -r || y < -r || x > w + r || y > h + r) continue
        const on = lit(n.id)
        const match = matches ? matches.has(n.id) : true
        let fill = n.orphan ? '#5b5d66' : '#c9c6bd'
        if (n.id === selected) fill = '#f2a93b'
        else if (focusId && nbs?.has(n.id)) fill = '#e8d3a8'
        ctx.globalAlpha = (on ? 1 : 0.16) * (match ? 1 : 0.18)
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        if (n.orphan && n.id !== selected) {
          ctx.strokeStyle = fill
          ctx.lineWidth = 1.4
          ctx.stroke()
        } else {
          ctx.fillStyle = fill
          ctx.fill()
        }
        if (matches?.has(n.id)) {
          ctx.strokeStyle = '#f2a93b'
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.arc(x, y, r + 3, 0, Math.PI * 2)
          ctx.stroke()
        }
      }
      ctx.globalAlpha = 1
      // labels: important first, skip overlaps
      ctx.font = '500 12px "Inter Variable", system-ui, sans-serif'
      ctx.textBaseline = 'top'
      ctx.textAlign = 'center'
      const placed: [number, number, number, number][] = []
      const prio = (n: VaultNode): number =>
        (n.id === focusId ? 1e6 : 0) + (n.id === selected ? 1e5 : 0) + (nbs?.has(n.id) ? 1e4 : 0) + (matches?.has(n.id) ? 1e3 : 0) + n.degree
      const labelled = [...view.nodes].sort((a, b) => prio(b) - prio(a))
      for (const n of labelled) {
        const p = P.get(n.id)
        if (!p) continue
        const important = prio(n) >= 1e3
        if (!important && k < 0.55) continue
        if (focusId && !lit(n.id) && !matches?.has(n.id)) continue
        const x = sx(p.x), y = sy(p.y) + radius(n) * Math.max(0.6, Math.min(1.6, k)) + 4
        if (x < -80 || x > w + 80 || y < -20 || y > h + 20) continue
        const label = n.title.length > 34 ? n.title.slice(0, 32) + '…' : n.title
        const tw = ctx.measureText(label).width
        const box: [number, number, number, number] = [x - tw / 2 - 3, y - 1, x + tw / 2 + 3, y + 15]
        if (!important && placed.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue
        placed.push(box)
        ctx.fillStyle = 'rgba(20,21,24,0.78)'
        ctx.fillRect(box[0], box[1], box[2] - box[0], box[3] - box[1])
        ctx.fillStyle = n.id === selected ? '#f6c77e' : important ? '#ece9e2' : '#a9a69e'
        ctx.fillText(label, x, y)
      }
      void byId
    }

    const loop = (): void => {
      if (alpha.current >= 0.005) tick()
      if (!fitted.current && stateRef.current.view.nodes.length && alpha.current < 0.35) {
        fitted.current = true
        fit()
      }
      if (dirty.current) {
        dirty.current = false
        draw()
      }
      raf.current = requestAnimationFrame(loop)
    }
    // warm up a little so the first frame isn't a cloud
    for (let i = 0; i < (reduceMotion ? 260 : 60); i++) tick()
    raf.current = requestAnimationFrame(loop)
    const ro = new ResizeObserver(() => (dirty.current = true))
    ro.observe(c)
    return () => {
      cancelAnimationFrame(raf.current)
      ro.disconnect()
    }
  }, [fit])

  // ---------- pointer interaction ----------
  const hit = (clientX: number, clientY: number): string | null => {
    const c = canvasRef.current!
    const rect = c.getBoundingClientRect()
    const { x: cx, y: cy, k } = cam.current
    const wx = (clientX - rect.left - c.clientWidth / 2) / k + cx
    const wy = (clientY - rect.top - c.clientHeight / 2) / k + cy
    let best: string | null = null
    let bd = Infinity
    for (const n of view.nodes) {
      const p = pos.current.get(n.id)
      if (!p) continue
      const d = Math.hypot(p.x - wx, p.y - wy)
      const r = radius(n) * Math.max(0.6, Math.min(1.6, k)) / k + 4 / k
      if (d < r && d < bd) (bd = d), (best = n.id)
    }
    return best
  }

  const drag = useRef<{ id: string | null; x: number; y: number; moved: boolean } | null>(null)
  const onPointerDown = (e: React.PointerEvent): void => {
    if (e.button !== 0) return
    ;(e.target as Element).setPointerCapture(e.pointerId)
    const id = hit(e.clientX, e.clientY)
    drag.current = { id, x: e.clientX, y: e.clientY, moved: false }
    if (id) pos.current.get(id)!.fixed = true
  }
  const onPointerMove = (e: React.PointerEvent): void => {
    const d = drag.current
    if (!d) {
      const id = hit(e.clientX, e.clientY)
      if (id !== hover) setHover(id)
      return
    }
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    d.x = e.clientX
    d.y = e.clientY
    const k = cam.current.k
    if (d.id) {
      const p = pos.current.get(d.id)
      if (!p) { drag.current = null; return }
      p.x += dx / k
      p.y += dy / k
      alpha.current = Math.max(alpha.current, 0.25)
    } else {
      cam.current = { ...cam.current, x: cam.current.x - dx / k, y: cam.current.y - dy / k }
    }
    dirty.current = true
  }
  const onPointerUp = (): void => {
    const d = drag.current
    drag.current = null
    if (!d) return
    const point = d.id && pos.current.get(d.id)
    if (point) point.fixed = false
    if (!d.moved) {
      setSelected(d.id)
      setHeading(undefined)
      if (d.id) setPanelOpen(true)
    }
  }
  const onWheel = (e: React.WheelEvent): void => {
    const c = canvasRef.current!
    const rect = c.getBoundingClientRect()
    const { x: cx, y: cy, k } = cam.current
    const mx = e.clientX - rect.left - c.clientWidth / 2
    const my = e.clientY - rect.top - c.clientHeight / 2
    const nk = Math.max(0.08, Math.min(5, k * Math.exp(-e.deltaY * 0.0015)))
    // keep the world point under the cursor fixed
    const wx = mx / k + cx, wy = my / k + cy
    cam.current = { k: nk, x: wx - mx / nk, y: wy - my / nk }
    dirty.current = true
  }
  const onKey = (e: React.KeyboardEvent): void => {
    const pan = 60 / cam.current.k
    const m: Record<string, [number, number, number]> = {
      ArrowLeft: [-pan, 0, 1], ArrowRight: [pan, 0, 1], ArrowUp: [0, -pan, 1], ArrowDown: [0, pan, 1], '+': [0, 0, 1.2], '=': [0, 0, 1.2], '-': [0, 0, 1 / 1.2]
    }
    const v = m[e.key]
    if (v) {
      e.preventDefault()
      cam.current = { x: cam.current.x + v[0], y: cam.current.y + v[1], k: Math.max(0.08, Math.min(5, cam.current.k * v[2])) }
      dirty.current = true
    }
    if (e.key === 'Escape') setSelected(null)
  }

  const submitSearch = (): void => {
    if (!matches || matches.size === 0) return
    const id = [...matches].sort((a, b) => (byId.get(b)?.degree ?? 0) - (byId.get(a)?.degree ?? 0))[0]
    setSelected(id)
    setPanelOpen(true)
    flyTo(id)
  }

  const openNodeByTarget = (target: string): void => {
    const t = target.split('#')[0].trim().toLowerCase()
    const hd = target.includes('#') ? target.split('#').slice(1).join('#') : undefined
    const n =
      graph.nodes.find((x) => x.id.toLowerCase() === t) ??
      graph.nodes.find((x) => x.rel.toLowerCase().replace(/\.md$/, '') === t.replace(/\.md$/, '')) ??
      graph.nodes.find((x) => x.title.toLowerCase() === t || x.aliases.some((a) => a.toLowerCase() === t))
    if (!n) return useStore.getState().toast(`No note named “${target}” in the vault`)
    setSelected(n.id)
    setHeading(hd)
    flyTo(n.id)
  }

  return (
    <div className="graph-view">
      <div className="graph-stage" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="graph-canvas"
          tabIndex={0}
          role="img"
          aria-label={`Note graph with ${graph.nodes.length} notes and ${graph.edges.length} links. Use arrow keys to pan, plus and minus to zoom.`}
          style={{ cursor: hover ? 'var(--cur-pointer, pointer)' : drag.current ? 'var(--cur-grabbing, grabbing)' : 'var(--cur-grab, grab)' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={() => setHover(null)}
          onWheel={onWheel}
          onKeyDown={onKey}
        />
        <div className="graph-toolbar">
          <div className="graph-search">
            <Search size={14} aria-hidden />
            <input
              placeholder="Search notes…"
              aria-label="Search notes in the graph"
              value={query}
              onChange={(e) => {setQuery(e.target.value); setShowFiles(true);setFileLimit(100)}}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitSearch()
                if (e.key === 'Escape') setQuery('')
              }}
            />
            {matches && <span className="graph-count">{matches.size}</span>}
          </div>
          <button className={'btn sm '+(showFiles?'primary':'ghost')} aria-pressed={showFiles} onClick={()=>setShowFiles(v=>!v)}>
            <FileText size={14}/> Files
          </button>
          <button className={'btn sm' + (local ? ' primary' : ' ghost')} aria-pressed={local} disabled={!selected} onClick={() => setLocal((v) => !v)} data-tip="Show only the selected note and its neighbours">
            <Crosshair size={14} /> Local graph
          </button>
          {local && (
            <div className="seg" role="radiogroup" aria-label="Local graph depth">
              {[1, 2, 3].map((d) => (
                <button key={d} role="radio" aria-checked={depth === d} onClick={() => setDepth(d)}>
                  {d}
                </button>
              ))}
            </div>
          )}
          <button className="btn sm ghost" onClick={fit} data-tip="Fit graph">
            Fit
          </button>
          <button className="btn sm ghost" aria-label="Refresh Markdown" data-tip="Refresh Markdown" onClick={()=>void kq.invoke('vault:refresh')}><RefreshCw size={14}/></button>
          <button className="btn sm ghost" onClick={() => void importVault()} data-tip="Import another Markdown folder">
            <FolderPlus size={14} />
          </button>
        </div>
        {showFiles && graph.nodes.length>0 && <div className="graph-files" aria-label="Markdown files">
          <div className="graph-file-title">Markdown <span>{files.length}</span></div>
          {files.slice(0,fileLimit).map(n=><button key={n.id} title={n.id} aria-pressed={selected===n.id} onClick={()=>{
            setSelected(n.id);setPanelOpen(true);setHeading(undefined);setShowFiles(false);flyTo(n.id)
          }}><FileText size={14}/><span>{n.rel}</span></button>)}
          {!files.length && <div className="hint">No matching notes</div>}
          {files.length>fileLimit && <button onClick={()=>setFileLimit(n=>n+100)}>Show more</button>}
        </div>}
        <div className="graph-legend" aria-hidden>
          <span><i className="dot" /> note</span>
          <span><i className="dot hollow" /> orphan</span>
          <span>{graph.nodes.length} notes · {graph.edges.length} links</span>
          {graph.unresolved.length > 0 && <span className="warn">{graph.unresolved.length} unresolved</span>}
        </div>
        {indexing.length > 0 && (
          <div className="graph-progress" role="status">
            Indexing {indexing.map((p) => `${p.vault.split(/[\\/]/).pop()} ${p.done}/${p.total}`).join(', ')}
          </div>
        )}
        {graph.nodes.length === 0 && indexing.length === 0 && (
          <div className="graph-progress" role="status">
            No Markdown files found in the connected folders.
          </div>
        )}
      </div>
      {selected && panelOpen && byId.get(selected) && (
        <NotePanel
          node={byId.get(selected)!}
          heading={heading}
          onClose={() => setPanelOpen(false)}
          onOpenTarget={openNodeByTarget}
          onSelect={(id) => {
            setSelected(id)
            setHeading(undefined)
            flyTo(id)
          }}
          nameOf={(id) => byId.get(id)?.title ?? id.split(/[\\/]/).pop()!}
        />
      )}
    </div>
  )
}

function NotePanel({
  node,
  heading,
  onClose,
  onOpenTarget,
  onSelect,
  nameOf
}: {
  node: VaultNode
  heading?: string
  onClose: () => void
  onOpenTarget: (t: string) => void
  onSelect: (id: string) => void
  nameOf: (id: string) => string
}) {
  const [detail, setDetail] = useState<NoteDetail | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const version = useStore((s) => s.graph.version)
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    setErr(null)
    kq.invoke<NoteDetail | null>('vault:note', node.id)
      .then((d) => live && (d ? setDetail(d) : setErr('This note is no longer on disk.')))
      .catch((e) => live && setErr(String(e)))
    return () => {
      live = false
    }
  }, [node.id, version])

  // jump to heading
  useEffect(() => {
    if (!detail || !bodyRef.current) return
    if (!heading) {
      bodyRef.current.scrollTop = 0
      return
    }
    const want = heading.trim().toLowerCase()
    const el = [...bodyRef.current.querySelectorAll('h1,h2,h3,h4,h5,h6')].find((h) => h.textContent?.trim().toLowerCase() === want)
    if (el) {
      el.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' })
      el.classList.add('flash')
      window.setTimeout(() => el.classList.remove('flash'), 1600)
    }
  }, [detail, heading])

  const missing = detail?.links.filter((l) => !l.target && !(l.ambiguous && l.ambiguous.length > 1)) ?? []
  const ambiguous = detail?.links.filter((l) => l.ambiguous && l.ambiguous.length > 1) ?? []
  const resolved = detail ? [...new Set(detail.links.filter((l) => l.target).map((l) => l.target!))] : []

  return (
    <aside className="note-panel" aria-label={`Note ${node.title}`}>
      <header className="note-panel-head">
        <FileText size={15} aria-hidden />
        <div className="note-panel-title">
          <strong>{node.title}</strong>
          <span className="mono">{node.rel}</span>
        </div>
        <button className="icon-btn" aria-label="Close note panel" onClick={onClose}>
          <PanelRightClose size={15} />
        </button>
      </header>
      <div className="note-panel-actions">
        <AttachButton node={node} detail={detail} heading={heading} />
        <button
          className="btn sm ghost"
          onClick={() => {
            useStore.setState({ view: 'canvas' })
            window.setTimeout(() => window.dispatchEvent(new CustomEvent('kq:open-file', { detail: node.id })), 30)
          }}
        >
          Open as card
        </button>
        <button className="btn sm ghost" onClick={() => void kq.invoke('shell:open-path', node.id)}>
          Open in editor
        </button>
      </div>
      <div className="note-panel-body" ref={bodyRef}>
        {err && <p className="muted">{err}</p>}
        {detail && <Markdown text={detail.markdown} onWikiLink={onOpenTarget} />}
      </div>
      {detail && (
        <div className="note-panel-links">
          <section>
            <h4>
              <Link2 size={13} /> Links ({resolved.length})
            </h4>
            {resolved.length === 0 && <p className="muted">No outgoing links.</p>}
            {resolved.map((id) => (
              <button key={id} className="link-chip" onClick={() => onSelect(id)}>
                {nameOf(id)}
              </button>
            ))}
            {ambiguous.map((l, i) => (
              <div key={'a' + i} className="link-warn">
                <AlertTriangle size={13} aria-hidden /> <span className="mono">[[{l.raw}]]</span> is ambiguous:
                {l.ambiguous!.map((c) => (
                  <button key={c} className="link-chip" onClick={() => onSelect(c)} data-tip={c}>
                    {c.split(/[\\/]/).slice(-2).join('/')}
                  </button>
                ))}
              </div>
            ))}
            {missing.map((l, i) => (
              <div key={'m' + i} className="link-warn">
                <X size={13} aria-hidden /> <span className="mono">{l.raw}</span> — no matching note
              </div>
            ))}
          </section>
          <section>
            <h4>
              <ArrowLeft size={13} /> Backlinks ({detail.backlinks.length})
            </h4>
            {detail.backlinks.length === 0 && <p className="muted">Nothing links here yet.</p>}
            {detail.backlinks.map((id) => (
              <button key={id} className="link-chip" onClick={() => onSelect(id)}>
                {nameOf(id)}
              </button>
            ))}
          </section>
        </div>
      )}
    </aside>
  )
}

function AttachButton({ node, detail, heading }: { node: VaultNode; detail: NoteDetail | null; heading?: string }) {
  const sessions = useStore((s) => s.sessions)
  const [open, setOpen] = useState(false)
  const list = Object.values(sessions).sort((a, b) => b.createdAt - a.createdAt)

  const attach = async (sessionId: string): Promise<void> => {
    setOpen(false)
    let excerpt = detail?.markdown ?? ''
    if (heading) {
      const chunk = await kq.invoke<{ text: string } | null>('vault:chunk', node.id, heading).catch(() => null)
      if (chunk?.text) excerpt = chunk.text
    }
    if (excerpt.length > 4000) excerpt = excerpt.slice(0, 4000) + '\n…'
    const src: ContextSource = { kind: 'vault', title: node.title, path: node.id, heading, excerpt, reason: 'attached from Graf' }
    const st = useStore.getState()
    const cur = st.pendingAttach[sessionId] ?? []
    if (!cur.some((c) => c.path === src.path && c.heading === src.heading))
      useStore.setState({ pendingAttach: { ...st.pendingAttach, [sessionId]: [...cur, src] } })
    const card = st.project?.boards.flatMap((b) => b.cards.map((c) => ({ b, c }))).find(({ c }) => c.kind === 'agent' && c.sessionId === sessionId)
    if (card) {
      if (st.project && card.b.id !== st.project.activeBoardId) st.setProject({ ...st.project, activeBoardId: card.b.id })
      useStore.setState({ view: 'canvas', flyTo: { cardId: card.c.id, n: Date.now() } })
    }
    st.toast(`Attached “${node.title}” to ${sessions[sessionId]?.name ?? 'chat'}`)
  }

  if (list.length === 0)
    return (
      <button className="btn sm primary" disabled data-tip="Start an agent session on the canvas first">
        <MessageSquarePlus size={14} /> Attach to chat
      </button>
    )
  return (
    <div className="attach-wrap">
      <button className="btn sm primary" aria-haspopup="menu" aria-expanded={open} onClick={() => (list.length === 1 ? void attach(list[0].id) : setOpen((v) => !v))}>
        <MessageSquarePlus size={14} /> Attach to chat
      </button>
      {open && (
        <div className="popover attach-menu" role="menu">
          {list.map((s) => (
            <button key={s.id} role="menuitem" className="menu-item" onClick={() => void attach(s.id)}>
              {s.name}
              <span className="muted"> · {s.provider}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
