import { Composer } from '../Composer'
import { AgentAccess, type Observation } from '../AgentAccess'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { type NodeProps } from '@xyflow/react'
import { Users, Pause, Play, Square, Crown, X, ListChecks, Brain, Plus, Check, Settings2, ArrowRight, Loader2 } from 'lucide-react'
import type { Room, RoomCard as RoomCardT, RoomMode } from '@shared/types'
import { roomHandles } from '@shared/room-members'
import { kq, useStore } from '../../store'
import { CardFrame, useCard } from './CardFrame'
import { ProviderIcon } from '../icons'
import { Markdown } from '../Markdown'

const MODES: { id: RoomMode; label: string; hint: string }[] = [
  { id: 'independent', label: 'Independent', hint: 'Every agent answers you on its own' },
  { id: 'collaboration', label: 'Collaboration', hint: 'Agents pass work to each other with @mentions' },
  { id: 'leader', label: 'Manager', hint: 'The manager assigns tasks. Developers edit files in the project folder.' },
  { id: 'review', label: 'Review', hint: 'The first agent writes, the others review until approved' },
  { id: 'debate', label: 'Debate', hint: 'Agents answer each other in turns' }
]

const invoke = (ch: string, ...a: unknown[]): Promise<unknown> =>
  kq.invoke(ch, ...a).catch((e) => useStore.getState().toast(String((e as Error).message ?? e).replace(/^Error invoking remote method 'kq': Error: /, ''), 'error'))

export function useHandles(room: Room | undefined): Map<string, string> {
  const sessions = useStore((s) => s.sessions)
  return useMemo(()=>roomHandles(room?.members??[],id=>sessions[id]),[room?.members,sessions])
}

export const RoomCardView = memo(function RoomCardView({ id, selected }: NodeProps) {
  const card = useCard<RoomCardT>(id)
  const room = useStore((s) => (card ? s.rooms[card.roomId] : undefined))
  const sessions = useStore((s) => s.sessions)
  const handles = useHandles(room)
  const root=useStore(s=>s.project?.root)
  const [panel, setPanel] = useState<'tasks' | 'memory' | 'settings' | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)

  useEffect(() => {
    const el = list.current
    if (el && atBottom.current && (window.getSelection()?.isCollapsed || !el.contains(window.getSelection()?.anchorNode??null))) el.scrollTop = el.scrollHeight
  }, [room?.messages.length])

  if (!card) return null
  if (!room)
    return (
      <CardFrame card={card} selected={selected} icon={<Users size={14} />}>
        <div className="file-msg">
          <p>Loading room…</p>
        </div>
      </CardFrame>
    )

  const active = room.status === 'running' || room.status === 'paused'
  const update = (patch: Partial<Room>): void => void invoke('room:update', room.id, patch)
  const busy = new Set(room.live.map((l) => l.to))

  return (
    <CardFrame
      card={card}
      selected={selected}
      icon={<Users size={14} />}
      minW={520}
      minH={360}
      onClose={() => void invoke('room:stop', room.id)}
      status={<span className={'room-status ' + room.status} aria-label={`Room ${room.status}`} />}
      titleSuffix={
        <span className="room-meta" aria-live="polite">
          {MODES.find((m) => m.id === room.mode)?.label}
          {active && ` · round ${room.round}/${room.maxRounds}`} · ~{(room.tokensUsed / 1000).toFixed(1)}k/{Math.round(room.maxTokens / 1000)}k
        </span>
      }
      actions={
        <>
          {room.status === 'running' && (
            <button className="icon-btn" aria-label="Pause room" data-tip="Pause: let current replies finish, send nothing new" onClick={() => void invoke('room:pause', room.id)}>
              <Pause size={14} />
            </button>
          )}
          {room.status === 'paused' && (
            <button className="icon-btn" aria-label="Resume room" data-tip="Resume" onClick={() => void invoke('room:resume', room.id)}>
              <Play size={14} />
            </button>
          )}
          <button className="icon-btn" aria-label="Stop all agents in this room" data-tip="Stop all" disabled={!active} onClick={() => void invoke('room:stop', room.id)}>
            <Square size={13} />
          </button>
        </>
      }
    >
      <div className="room">
        <div className="room-bar nodrag">
          <select className="model-select" aria-label="Collaboration mode" value={room.mode} disabled={active} onChange={(e) => update({ mode: e.target.value as RoomMode })} data-tip={MODES.find((m) => m.id === room.mode)?.hint}>
            {MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          <button type="button" className="btn sm room-plus" aria-label="Add chats to room" data-tip="Add chats to room" disabled={active} onClick={()=>useStore.setState({roomPicker:room.id})}>
            <Plus size={16}/> Add chats
          </button>
          <div className="room-members nowheel" role="list" aria-label="Agents in this room">
            {room.members.map((m, i) => {
              const s = sessions[m.sessionId]
              const isLeader = room.mode === 'leader' && (room.leader ?? room.members[0]?.sessionId) === m.sessionId
              return (
                <div key={m.sessionId} role="listitem" className={'room-member' + (busy.has(m.sessionId) ? ' busy' : '')}>
                  <ProviderIcon id={s?.provider ?? 'claude'} size={13} />
                  <span className="handle" title={'@'+handles.get(m.sessionId)+' / '+s?.model} style={{color:s?.color}}>{s?.name??handles.get(m.sessionId)}</span>
                  {room.mode === 'review' && <span className="pill">{i === 0 ? 'author' : 'reviewer'}</span>}
                  {isLeader && <span className="manager-label">Manager</span>}
                  <button className={'icon-btn tiny' + (isLeader ? ' on' : '')} aria-pressed={isLeader} aria-label={`Make ${s?.name} the manager`} data-tip={isLeader ? 'Project manager' : 'Make manager'} disabled={active} onClick={() => update({ mode:'leader', leader: m.sessionId })}>
                      <Crown size={11} />
                  </button>
                  <input
                    className="role-input"
                    aria-label={`Role of ${s?.name ?? 'agent'}`}
                    placeholder="role"
                    defaultValue={m.role}
                    onBlur={(e) => e.currentTarget.value !== m.role && update({ members: room.members.map((x) => (x.sessionId === m.sessionId ? { ...x, role: e.currentTarget.value } : x)) })}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  />
                  <button className="icon-btn tiny" aria-label={`Remove ${s?.name} from the room`} disabled={active} onClick={() => update({ members: room.members.filter((x) => x.sessionId !== m.sessionId) })}>
                    <X size={11} />
                  </button>
                </div>
              )
            })}

          </div>
          <div className="room-tabs">
            <button className={'icon-btn' + (panel === 'tasks' ? ' on' : '')} aria-pressed={panel === 'tasks'} aria-label="Shared tasks" data-tip="Shared tasks" onClick={() => setPanel(panel === 'tasks' ? null : 'tasks')}>
              <ListChecks size={14} />
              {room.tasks.some((t) => !t.done) && <span className="dot-badge">{room.tasks.filter((t) => !t.done).length}</span>}
            </button>
            <button className={'icon-btn' + (panel === 'memory' ? ' on' : '')} aria-pressed={panel === 'memory'} aria-label="Shared project memory" data-tip="Shared project memory" onClick={() => setPanel(panel === 'memory' ? null : 'memory')}>
              <Brain size={14} />
            </button>
            <button className={'icon-btn' + (panel === 'settings' ? ' on' : '')} aria-pressed={panel === 'settings'} aria-label="Room limits" data-tip="Limits" onClick={() => setPanel(panel === 'settings' ? null : 'settings')}>
              <Settings2 size={14} />
            </button>
          </div>
        </div>
        {room.mode==='leader' && <div className="room-scope nodrag" title={root}>
          <Crown size={13}/> <b>{sessions[room.leader??room.members[0]?.sessionId]?.name??'Choose a manager'}</b>
          <span>{root}</span>
        </div>}
        <div className="room-main">
          <div
            className="room-log nowheel nodrag nopan selectable-text"
            ref={list}
            role="log"
            aria-label="Room conversation"
            onScroll={(e) => (atBottom.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 40)}
          >
            {!room.messages.length && (
              <div className="room-empty">
                <Users size={22} />
                <p>
                  {room.members.length
                    ? 'Write a task or choose a mention below to address a specific agent. Use @All for everyone.'
                    : 'Drag from the room’s right edge to an agent card, or use + Add chats, to build the group.'}
                </p>
              </div>
            )}
            {room.messages.map((m) => (
              <div key={m.id} className="room-msg" data-kind={m.kind}>
                {m.kind === 'system' || m.kind === 'error' ? (
                  <div className="room-sys">{m.text}</div>
                ) : (
                  <>
                    <div className="room-from">
                      {m.kind === 'agent' ? <ProviderIcon id={sessions[m.from]?.provider ?? 'claude'} size={13} /> : <span className="you-dot" aria-hidden />}
                      <strong style={{color:m.kind === 'agent' ? sessions[m.from]?.color : undefined}}>{m.kind === 'agent' ? `@${handles.get(m.from) ?? m.fromName}` : 'You'}</strong>
                      {m.kind === 'agent' && <span className="muted">{m.fromName}</span>}
                      {m.to.length > 0 && (
                        <span className="room-to">
                          <ArrowRight size={11} aria-label="to" />
                          {m.to.map((t) => '@' + (handles.get(t) ?? '?')).join(' ')}
                        </span>
                      )}
                      <span className="muted room-round">r{m.round}</span>
                    </div>
                    <div className="room-text">
                      <Markdown text={m.text} />
                    </div>
                  </>
                )}
              </div>
            ))}
            {room.live.map((l) => (
              <div key={l.to} className="room-msg working" aria-live="polite">
                <Loader2 size={12} className="spin" aria-hidden /> @{handles.get(l.to)} is working…
              </div>
            ))}
          </div>
          {panel && (
            <aside className="room-side nowheel nodrag">
              {panel === 'tasks' && <Tasks room={room} />}
              {panel === 'memory' && <Memory projectId={room.projectId} />}
              {panel === 'settings' && <Limits room={room} />}
            </aside>
          )}
        </div>
        <RoomComposer room={room} handles={handles} />
      </div>
    </CardFrame>
  )
})

function Tasks({ room }: { room: Room }) {
  const [draft, setDraft] = useState('')
  const save = (tasks: Room['tasks']): void => void invoke('room:update', room.id, { tasks })
  return (
    <div className="room-panel">
      <h4>Shared tasks</h4>
      <p className="muted small">Agents add tasks with “TASK: …” and finish them with “DONE: …”.</p>
      <ul className="room-tasks">
        {room.tasks.map((t) => (
          <li key={t.id} className={t.done ? 'done' : ''}>
            <button className="check" role="checkbox" aria-checked={t.done} aria-label={t.text} onClick={() => save(room.tasks.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))}>
              {t.done && <Check size={11} />}
            </button>
            <span>{t.text}</span>
            <span className="muted small">{t.by}</span>
            <button className="icon-btn tiny" aria-label={`Delete task ${t.text}`} onClick={() => save(room.tasks.filter((x) => x.id !== t.id))}>
              <X size={11} />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="room-add"
        onSubmit={(e) => {
          e.preventDefault()
          if (!draft.trim()) return
          save([...room.tasks, { id: crypto.randomUUID(), text: draft.trim(), done: false, by: 'You' }])
          setDraft('')
        }}
      >
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="New task" aria-label="New task" />
        <button className="icon-btn" aria-label="Add task">
          <Plus size={14} />
        </button>
      </form>
    </div>
  )
}

function Memory({ projectId }: { projectId: string }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    void kq.invoke<string>('room:memory:get', projectId).then(setText)
    return kq.on('room:memory', (m: { projectId: string; text: string }) => m.projectId === projectId && setText(m.text))
  }, [projectId])
  return (
    <div className="room-panel">
      <h4>Shared project memory</h4>
      <p className="muted small">Sent to every agent in every room of this project. Agents add lines with “MEMORY: …”.</p>
      <textarea
        className="room-memory"
        aria-label="Shared project memory"
        value={text ?? ''}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text !== null && void invoke('room:memory:set', projectId, text)}
        placeholder="Facts every agent should know: conventions, decisions, test commands…"
      />
    </div>
  )
}

function Limits({ room }: { room: Room }) {
  const claims = Object.entries(room.fileClaims)
  return (
    <div className="room-panel">
      <h4>Limits</h4>
      <label className="room-field">
        Round limit
        <input type="number" min={1} max={50} defaultValue={room.maxRounds} onBlur={(e) => void invoke('room:update', room.id, { maxRounds: Number(e.currentTarget.value) })} />
      </label>
      <label className="room-field">
        Token budget (estimated, per conversation)
        <input type="number" min={1000} step={1000} defaultValue={room.maxTokens} onBlur={(e) => void invoke('room:update', room.id, { maxTokens: Number(e.currentTarget.value) })} />
      </label>
      <p className="muted small">
        Estimated as characters ÷ 4 of everything sent and received in the room. Total so far: ~{(room.tokensTotal / 1000).toFixed(1)}k. A conversation also stops when an agent repeats itself (loop detection).
      </p>
      <h4>File edits</h4>
      <p className="muted small">Agents that edit files in the same folder take turns, never at the same time. Claimed files:</p>
      {claims.length ? (
        <ul className="room-claims">
          {claims.map(([p, who]) => (
            <li key={p}>
              <code>{p}</code> <span className="muted">{useStore.getState().sessions[who]?.name}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">None.</p>
      )}
    </div>
  )
}

function RoomComposer({ room, handles }: { room: Room; handles: Map<string, string> }) {
  const [chosen,select]=useState('')
  const [mode,change]=useState<Observation>(null)
  const id=handles.has(chosen)?chosen:room.leader && handles.has(room.leader)?room.leader:room.members[0]?.sessionId
  const member=useStore(s=>s.sessions[id])
  const providers=useStore(s=>s.providers)
  const models=providers.find(p=>p.id===member?.provider)?.models??[]
  useEffect(()=>change(null),[id])
  const active=room.status==='running'||room.status==='paused'
  return <div className="room-composer nodrag nopan">
    {member && <AgentAccess key={id} id={id} mode={mode} change={change} running={false}/>}
    <Composer disabled={!member} images contextSession={id} handles={handles}
      placeholder={mode?'Send to '+member?.name+' with '+mode+'…':active?'Join the conversation…':'Give the agents a task…  @ members and apps, $ skills'}
      onSubmit={async p=>{
        try{
          await kq.invoke('room:post',room.id,p.text,{...p,recipient:mode?id:undefined,useWeb:mode==='web',useScreen:mode==='screen'})
          change(null)
        }catch(e){useStore.getState().toast(String(e),'error');throw e}
      }}
      footerLeft={member && <>
        <select className="model-select" aria-label="Agent controls" title="Model and Web/Screen recipient. Use @ to address ordinary messages." value={id} onChange={e=>select(e.target.value)}>
          {[...handles].map(([key,h])=><option key={key} value={key}>{h}</option>)}
        </select>
        <select className="model-select" aria-label="Member model" value={member.model} onChange={e=>void invoke('session:update',id,{model:e.target.value})}>
          {!models.some(m=>m.id===member.model)&&<option value={member.model}>{member.model}</option>}
          {models.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        {member.provider==='claude' && <select className="model-select" aria-label="Permission mode" value={member.permissionMode??'default'} onChange={e=>void invoke('session:update',id,{permissionMode:e.target.value})}>
          <option value="default">Ask before edits</option><option value="acceptEdits">Accept edits</option><option value="plan">Plan only</option>
        </select>}
      </>}/>
  </div>
}
