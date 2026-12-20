import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/react'
import { Play, Zap, Hand } from 'lucide-react'
import type { Connection } from '@shared/types'
import { useStore } from '../store'
import { runConnection } from '../handoff'

export function FlowEdge(p: EdgeProps) {
  const conn = (p.data as { connection: Connection }).connection
  const [path, lx, ly] = getBezierPath(p)
  return (
    <>
      <BaseEdge id={p.id} path={path} markerStart={p.markerStart} markerEnd={p.markerEnd} style={{ stroke: conn.mode === 'auto' ? '#c88a33' : '#6b6457', strokeWidth: 1.8, strokeDasharray: conn.mode === 'auto' ? undefined : '6 5' }} />
      <EdgeLabelRenderer>
        <div className="edge-label nodrag nopan" style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}>
          <button
            className="edge-chip"
            onClick={() => useStore.setState({ editingConnection: p.id })}
            aria-label={`Connection, ${conn.mode} mode. Edit`}
            data-tip={conn.instruction || 'Edit connection'}
          >
            {conn.mode === 'auto' ? <Zap size={11} /> : <Hand size={11} />}
            {conn.mode === 'team' ? 'Team' : conn.mode === 'dialog' ? '⇄ '+(conn.replies ?? 4) : conn.mode === 'tool' ? 'Tool' : conn.mode === 'auto' ? 'Auto' : 'Manual'}
            {conn.includeGitDiff && <span className="pill" style={{ padding: '0 5px' }}>diff</span>}
          </button>
          {conn.mode === 'manual' && (
            <button className="edge-chip run" aria-label="Hand off now" data-tip="Hand off the latest reply now" onClick={() => void runConnection(conn)}>
              <Play size={11} />
            </button>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  )
}

// Room -> member link (faint) and live message transfer (animated: a dot travels along the path).
export function RoomEdge(p: EdgeProps) {
  const d = p.data as { live?: boolean; transfer?: boolean; role?: string }
  const [path] = getBezierPath(p)
  return (
    <>
      <BaseEdge id={p.id} path={path} markerEnd={p.markerEnd} className={'room-edge' + (d.live ? ' live' : '') + (d.transfer ? ' transfer' : '')} />
      {d.live && (
        <circle r={4} className="room-edge-dot">
          <animateMotion dur="1.4s" repeatCount="indefinite" path={path} />
        </circle>
      )}
    </>
  )
}
