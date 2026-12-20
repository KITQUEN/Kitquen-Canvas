import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { promote, portCount } from '@shared/links'
import { Handle, useUpdateNodeInternals, Position, type NodeProps } from '@xyflow/react'
import {
  Clock3, Plug, Send, Copy, ChevronRight, Network, Wrench, AlertTriangle, ShieldCheck, TerminalSquare, Laptop, RotateCcw, FileText, Paperclip, Check
} from 'lucide-react'
import type { AgentCard as AgentCardT, AgentSession, ChatMessage, ContextSource, ImageAttachment, TerminalCard } from '@shared/types'
import { AgentAccess, type Observation } from '../AgentAccess'
import { Checks } from '../Checks'
import { parseCheck } from '@shared/checks'
import { flushAll, kq, uid, useStore, PROVIDER_LABEL } from '../../store'
import { CardFrame, useCard } from './CardFrame'
import { Markdown } from '../Markdown'
import { Composer, ImageLightbox, imageUrl } from '../Composer'
import { ProviderIcon } from '../icons'
import { SkillIcon } from '../SkillIcon'

export const AgentCardView = memo(function AgentCardView({ id, selected }: NodeProps) {
  const card = useCard<AgentCardT>(id)
  const session = useStore((s) => (card ? s.sessions[card.sessionId] : undefined))
  if (!card) return null
  if (!session)
    return (
      <CardFrame card={card} selected={selected} icon={<ProviderIcon id="claude" />}>
        <div className="file-msg">
          <p>Session history could not be loaded.</p>
        </div>
      </CardFrame>
    )
  return <AgentInner card={card} session={session} selected={selected} />
})

function AgentInner({ card, session, selected }: { card: AgentCardT; session: AgentSession; selected: boolean }) {
  const providers = useStore((s) => s.providers)
  const mcp = useStore((s) => s.mcp)
  const provider = providers.find((p) => p.id === session.provider)
  const [checks, setChecks] = useState<ReturnType<typeof parseCheck> | null>(null)
  const [observe,setObserve] = useState<Observation>(null)
  const [showMcp, setShowMcp] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const running = session.state === 'running'

  useEffect(() => {
    const el = list.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [session.messages])

  const send = async (p: { text: string; skills: string[]; attachments: ContextSource[]; images: ImageAttachment[] }): Promise<void> => {
    stick.current = true
    try {
      const draft = parseCheck(p.text)
      if(draft) { setChecks(draft); return }
      await flushAll()
      await kq.invoke('session:send', session.id, { text: p.text, useWeb:observe==='web', useScreen:observe==='screen', skills: p.skills, attachments: p.attachments, images: p.images })
      setObserve(null)
    } catch (e) {
      useStore.getState().toast(String((e as Error).message ?? e).replace(/^Error invoking remote method 'kq': Error: /, ''), 'error')
      throw e // the composer keeps the draft so it can be sent again
    }
  }

  const models = useMemo(() => {
    const m = provider?.models ?? []
    return m.some((x) => x.id === session.model) ? m : [...m, { id: session.model, label: session.model + (session.provider === 'ollama' ? ' (not installed)' : '') }]
  }, [provider, session.model, session.provider])

  const setModel = (v: string): void => {
    if (v === '__custom') {
      const custom = window.prompt('Model id', session.model === 'default' ? '' : session.model)
      if (custom?.trim()) void kq.invoke('session:update', session.id, { model: custom.trim() })
      return
    }
    void kq.invoke('session:update', session.id, { model: v })
  }

  const openInteractive = (): void => {
    if (!provider?.path) return useStore.getState().toast(`${provider?.name ?? session.provider} CLI was not found`, 'error')
    const exe = provider.path.replace(/'/g, "''")
    const resume =
      session.provider === 'claude' ? (session.nativeSessionId ? ` --resume ${session.nativeSessionId}` : '')
        : session.provider === 'antigravity' ? (session.nativeSessionId ? ' --conversation '+session.nativeSessionId : '')
        : session.provider === 'codex' ? (session.nativeSessionId ? ` resume ${session.nativeSessionId}` : '')
          : session.nativeSessionId ? ` --resume ${session.nativeSessionId}` : ''
    const t: TerminalCard = {
      id: uid(),
      kind: 'terminal',
      title: `${session.name} · interactive`,
      x: card.x + card.w + 40,
      y: card.y,
      w: 760,
      h: card.h,
      cwd: session.cwd,
      shell: 'powershell',
      command: `& '${exe}'${resume}`
    }
    useStore.getState().addCard(t)
    useStore.getState().toast('Interactive CLI opened. Use “Ask with context” at the bottom of the terminal for @Graf and $skills.')
  }

  const activeMcp = session.mcpServers.map((m) => mcp.find((x) => x.id === m)).filter(Boolean)
  const lastUser = [...session.messages].reverse().find((m) => m.role === 'user')

  return (
    <CardFrame
      card={card}
      selected={selected}
      minW={360}
      minH={260}
      icon={<ProviderIcon id={session.provider} size={15} />}
      status={<span className={'status-dot ' + session.state} role="img" aria-label={`Status: ${session.state}`} />}
      titleSuffix={
        <>
          {session.local && (
            <span className="pill green" data-tip="Runs on this computer, no cloud">
              <Laptop size={11} /> Local
            </span>
          )}
          {session.resumable === 'no' && session.messages.length > 0 && (
            <span className="pill red" data-tip={session.resumeNote}>
              Not resumable
            </span>
          )}
          {session.resumable === 'unknown' && session.messages.length > 0 && (
            <span className="pill" data-tip={session.resumeNote}>
              Resume unverified
            </span>
          )}
        </>
      }
      actions={
        <>
          <button className="icon-btn" aria-label="Daily checks" data-tip="Daily browser checks" aria-pressed={checks!==null} onClick={()=>setChecks(checks===null ? undefined : null)}>
            <Clock3 size={15}/>{!!session.checks?.length && <span className="mini-count">{session.checks.length}</span>}
          </button>
          {session.provider !== 'ollama' && (
            <button className="icon-btn" aria-label="Open interactive CLI in a terminal" data-tip="Interactive CLI" onClick={openInteractive}>
              <TerminalSquare size={14} />
            </button>
          )}
          <div style={{ position: 'relative' }}>
            <button className="icon-btn" aria-pressed={activeMcp.length > 0} aria-label={`MCP servers: ${activeMcp.length} active`} data-tip="MCP servers" onClick={() => setShowMcp(!showMcp)}>
              <Plug size={14} />
              {activeMcp.length > 0 && <span className="mini-count">{activeMcp.length}</span>}
            </button>
            {showMcp && <McpPopover session={session} onClose={() => setShowMcp(false)} />}
          </div>
        </>
      }
    >
      <AgentPorts id={card.id}/>
      <div className="agent" style={{borderTop:'2px solid '+(session.color ?? 'var(--amber)')}}>
        {session.computerAccess && <div className="banner nodrag">
          <AlertTriangle size={14}/> Computer access · Experimental
          <button className="btn sm" onClick={()=>void kq.invoke('session:revoke-computer',session.id)}>Revoke</button>
        </div>}
        <TeamStatus card={card}/>
        {checks!==null && <Checks session={session} initial={checks} close={()=>setChecks(null)}/>}
        <div
          className="messages"
          ref={list}
          onScroll={(e) => {
            const el = e.currentTarget
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
          }}
          aria-live="polite"
        >
          {session.messages.length === 0 && (
            <div className="agent-empty">
              <ProviderIcon id={session.provider} size={28} />
              <div className="t">{session.name}</div>
              <div className="hint">
                {PROVIDER_LABEL[session.provider]} · {session.cwd}
              </div>
              <div className="hint">Use Web to search, !site: for a page or Screen to share a window. Drag the right connector to an agent and choose Team to manage it.</div>
            </div>
          )}
          {session.resumable === 'no' && session.messages.length > 0 && <div className="banner">{session.resumeNote}. Earlier messages stay here as history.</div>}
          {session.messages.map((m) => (
            <MessageView key={m.id} m={m} session={session} />
          ))}
          {session.state === 'needs-input' && (
            <div className="banner violet" role="alert">
              <ShieldCheck size={15} />
              <div style={{ flex: 1 }}>
                <b>{PROVIDER_LABEL[session.provider]} needs input.</b> {session.pendingInput}
              </div>
              {lastUser && (
                <button
                  className="btn sm"
                  onClick={async () => {
                    await kq.invoke('session:update', session.id, { permissionMode: 'acceptEdits' })
                    void send({ text: 'Permission granted for file edits. Please continue with the previous request.', skills: [], attachments: [], images: [] })
                  }}
                >
                  Allow edits & continue
                </button>
              )}
              <button className="btn sm ghost" onClick={openInteractive}>
                Answer in terminal
              </button>
            </div>
          )}
        </div>
        <AgentAccess id={session.id} mode={observe} change={setObserve} running={running}/>
        <Composer
          sessionKey={session.id}
          images
          running={running}
          onStop={() => void kq.invoke('session:cancel', session.id)}
          onSubmit={send}
          placeholder={observe==='web'?'Search the web...':observe==='screen'?'What should I do with this screen?':`Message ${session.name}…  @ for context, $ for skills`}
          footerLeft={
            <>
              <select className="model-select nodrag" value={session.model} onChange={(e) => setModel(e.target.value)} aria-label="Model" data-tip="Model for the next message">
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                {session.provider !== 'ollama' && <option value="__custom">Custom model id…</option>}
              </select>
              {session.provider === 'claude' && (
                <select
                  className="model-select nodrag"
                  value={session.permissionMode ?? 'default'}
                  onChange={(e) => void kq.invoke('session:update', session.id, { permissionMode: e.target.value })}
                  aria-label="Permission mode"
                  data-tip="What Claude may do without asking"
                >
                  <option value="default">Ask before edits</option>
                  <option value="acceptEdits">Accept edits</option>
                  <option value="plan">Plan only</option>
                </select>
              )}
            </>
          }
        />
      </div>
    </CardFrame>
  )
}

function McpPopover({ session, onClose }: { session: AgentSession; onClose: () => void }) {
  const mcp = useStore((s) => s.mcp)
  const statuses = useStore((s) => s.mcpStatus)
  const provider = useStore((s) => s.providers.find((p) => p.id === session.provider))
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const h = (e: MouseEvent): void => void (!ref.current?.contains(e.target as Node) && onClose())
    window.addEventListener('mousedown', h)
    return () => window.removeEventListener('mousedown', h)
  }, [onClose])
  const toggle = (id: string): void => {
    const on = session.mcpServers.includes(id)
    void kq.invoke('session:update', session.id, { mcpServers: on ? session.mcpServers.filter((x) => x !== id) : [...session.mcpServers, id] })
  }
  return (
    <div className="popover nodrag" ref={ref} role="dialog" aria-label="MCP servers for this session">
      <div className="mention-head">MCP servers for this session</div>
      {mcp.length === 0 && <div className="mention-empty">No servers configured. Open Marketplace → MCP Servers.</div>}
      {mcp.map((m) => {
        const st = statuses.find((s) => s.id === m.id)
        const unsupported = provider && !provider.capabilities.mcpTransports.includes(m.transport)
        return (
          <label key={m.id} className="pop-row">
            <input type="checkbox" checked={session.mcpServers.includes(m.id)} disabled={!!unsupported} onChange={() => toggle(m.id)} />
            <span style={{ flex: 1 }}>
              {m.name}
              <span className="hint" style={{ display: 'block', fontSize: 11 }}>
                {unsupported ? `${provider?.name} does not support ${m.transport} servers` : `${m.transport} · ${st?.state ?? 'configured'}${st?.tools.length ? ` · ${st.tools.length} tools` : ''}`}
              </span>
            </span>
          </label>
        )
      })}
      <div className="hint" style={{ padding: '6px 8px', fontSize: 11.5 }}>
        {session.provider === 'ollama'
          ? 'Ollama calls tools only with models that support tool calling.'
          : session.provider === 'antigravity' ? 'Antigravity uses the MCP servers configured in its CLI.'
          : session.provider === 'gemini'
            ? 'Gemini CLI reads MCP servers from its own settings.json; per-session servers are not passed.'
            : 'Changes apply from the next message (each turn starts the CLI with this server list).'}
      </div>
    </div>
  )
}

function MessageView({ m, session }: { m: ChatMessage; session: AgentSession }) {
  const [copied, setCopied] = useState(false)
  if (m.role === 'tool')
    return (
      <div className="tool-row">
        <Wrench size={12} /> <b>{m.toolName}</b> <span>{m.text}</span>
      </div>
    )
  if (m.canvasResult!==undefined) return <details className="canvas-result"><summary>Tool result</summary>{m.images?.length ? <MessageImages images={m.images}/> : null}<pre>{m.canvasResult}</pre></details>
  if (m.role === 'user')
    return (
      <div className="msg user">
        {m.handoffFrom && <div className="hint" style={{ fontSize: 11 }}>Handed off from {m.handoffFrom}</div>}
        {m.images?.length ? <MessageImages images={m.images} /> : null}
        <div className="bubble selectable-text">{m.text}</div>
        <ContextUsed m={m} session={session} />
      </div>
    )
  return (
    <div className={'msg assistant ' + (m.state ?? '')}>
      {m.text ? <Markdown text={m.text} /> : m.state === 'streaming' ? <div className="typing" aria-label="Working"><span /><span /><span /></div> : null}
      {m.state === 'error' && (
        <div className="banner red">
          <AlertTriangle size={14} /> {m.error ?? 'The turn failed.'}
        </div>
      )}
      {m.state === 'cancelled' && <div className="hint">Stopped.</div>}
      {m.state !== 'streaming' && m.text && (
        <div className="msg-actions">
          <button
            className="icon-btn"
            aria-label="Copy reply"
            data-tip="Copy"
            onClick={() => {
              void kq.invoke('clipboard:write', m.text)
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1200)
            }}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
          </button>
          <button
            className="icon-btn"
            aria-label="Send to…"
            data-tip="Send to…"
            onClick={() =>
              useStore.getState().set({
                sendDraft: { title: 'Send reply', text: m.text, sourceSessionId: session.id, sourceLabel: session.name, sourceIsLocal: session.provider === 'ollama' }
              })
            }
          >
            <Send size={13} />
          </button>
          {m.model && <span className="hint" style={{ fontSize: 11 }}>{m.model}</span>}
        </div>
      )}
    </div>
  )
}

function ContextUsed({ m, session }: { m: ChatMessage; session: AgentSession }) {
  const [open, setOpen] = useState(false)
  const [showPrompt, setShowPrompt] = useState(false)
  const vault = (m.context ?? []).filter((c) => c.kind === 'vault')
  const attached = (m.context ?? []).filter((c) => c.kind !== 'vault')
  const skills = m.skills ?? []
  if (!vault.length && !attached.length && !skills.length && !m.graf) return null
  const parts = [m.graf ? (m.graf.empty ? 'no vault matches' : `${vault.length} vault excerpt${vault.length === 1 ? '' : 's'}`) : '', attached.length ? `${attached.length} attached` : '', skills.length ? `${skills.length} skill${skills.length === 1 ? '' : 's'}` : '']
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="ctx">
      <button className="ctx-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={12} className={open ? 'rot' : ''} /> Context used <span>· {parts}</span>
      </button>
      {open && (
        <div className="ctx-body">
          {m.graf && (
            <div className="ctx-sec">
              <div className="ctx-h">
                <Network size={12} /> @Graf · query “{m.graf.query}” · {m.graf.chars}/{m.graf.limit} chars
              </div>
              {m.graf.empty && <div className="ctx-empty">No notes in the linked vault matched this question. The agent was told that no notes were found.</div>}
              {vault.map((c, i) => (
                <div key={i} className="ctx-item">
                  <button className="ctx-src" onClick={() => useStore.setState({ view: 'graph', graphFocus: { path: c.path!, heading: c.heading } })} data-tip={c.path}>
                    <FileText size={12} /> [{i + 1}] {c.title}
                    {c.heading ? ` › ${c.heading}` : ''}
                  </button>
                  <span className="hint" style={{ fontSize: 11 }}>
                    {c.reason} · score {c.score}
                  </span>
                  <pre className="ctx-excerpt">{c.excerpt}</pre>
                </div>
              ))}
            </div>
          )}
          {attached.length > 0 && (
            <div className="ctx-sec">
              <div className="ctx-h">
                <Paperclip size={12} /> Attached
              </div>
              {attached.map((c, i) => (
                <div key={i} className="ctx-item">
                  <span className="ctx-src static">
                    {c.title}
                    {c.heading ? ` › ${c.heading}` : ''}
                  </span>
                  <pre className="ctx-excerpt">{c.excerpt.slice(0, 1200)}</pre>
                </div>
              ))}
            </div>
          )}
          {skills.length > 0 && (
            <div className="ctx-sec">
              <div className="ctx-h">Skills passed with this message</div>
              {skills.map((s) => (
                <div key={s.id} className="ctx-item row">
                  <SkillIcon size={12} /> <code>${s.id}</code> {s.name} <span className="pill">{s.mode === 'inline' ? 'instructions included in prompt' : 'native'}</span>
                  {s.missing && (
                    <span className="pill red" data-tip="This skill needs something this session does not have">
                      missing: {s.missing.join(', ')}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
          <button className="btn sm ghost" onClick={() => setShowPrompt(!showPrompt)}>
            <RotateCcw size={11} style={{ transform: 'scaleX(-1)' }} /> {showPrompt ? 'Hide' : 'Show'} exact text sent to {PROVIDER_LABEL[session.provider]}
            {m.sentToCloud === false && ' (stayed on this computer)'}
          </button>
          {showPrompt && <pre className="ctx-excerpt prompt">{m.prompt}</pre>}
        </div>
      )}
    </div>
  )
}

function MessageImages({ images }: { images: ImageAttachment[] }) {
  const [viewing, setViewing] = useState<ImageAttachment | null>(null)
  return (
    <div className="msg-images">
      {viewing && <ImageLightbox image={viewing} onClose={() => setViewing(null)} />}
      {images.map((a) => (
        <button key={a.id} className="img-thumb" aria-label={`View ${a.name}`} onClick={() => setViewing(a)}>
          <img src={imageUrl(a)} alt={a.name} loading="lazy" />
        </button>
      ))}
    </div>
  )
}

function TeamStatus({card}:{card:AgentCardT}) {
  const board = useStore(s=>s.activeBoard())
  const sessions = useStore(s=>s.sessions)
  const links = board?.connections.filter(e=>e.mode==='team' && (e.from===card.id || e.to===card.id)) ?? []
  if (!links.length) return null
  return <div className="row wrap nodrag nowheel" style={{padding:'6px 10px',gap:4,maxHeight:88,overflowY:'auto',borderBottom:'1px solid var(--border)'}}>
    <Network size={13}/>
    {Array.from(new Set(links.map(e=>e.from)),manager=>{
      const team = board!.connections.filter(e=>e.mode==='team' && e.from===manager)
      const members = [manager,...team.map(e=>e.to)].map(id=>board!.cards.find(c=>c.id===id)).flatMap(c=>c?.kind==='agent' && sessions[c.sessionId]?[{id:c.id,s:sessions[c.sessionId]}]:[])
      return <label key={manager} className="row">Manager
        <select className="model-select" aria-label="Team manager" value={manager}
          disabled={members.some(m=>['running','needs-input'].includes(m.s.state))}
          onChange={event=>{
            const next=event.target.value
            try {
              useStore.getState().updateBoard(b=>{b.connections=promote(b.connections,manager,next)})
            } catch(e){useStore.getState().toast((e as Error).message,'error')}
          }}>
          {members.map(m=><option key={m.id} value={m.id}>{m.s.name}</option>)}
        </select>
      </label>
    })}
    {links.map(e=>{
      const worker = e.from===card.id
      const other = board?.cards.find(c=>c.id===(worker?e.to:e.from))
      const s = other?.kind==='agent' && sessions[other.sessionId]
      return s && <button className="pill" key={e.id} title={e.instruction || 'Edit team connection'} onClick={()=>useStore.setState({editingConnection:e.id})}>
        <span style={{width:7,height:7,borderRadius:'50%',background:s.color || 'var(--amber)'}}/>
        {worker?'':'Reports to '}{s.name} · {s.state}
      </button>
    })}
  </div>
}

function AgentPorts({id}:{id:string}) {
  const links=useStore(s=>s.activeBoard()?.connections)
  const left=portCount(links?.filter(e=>e.to===id).length ?? 0)
  const right=portCount(links?.filter(e=>e.from===id).length ?? 0)
  const refresh=useUpdateNodeInternals()
  useEffect(()=>{refresh(id)},[id,left,right,refresh])
  return <>{(['source','target'] as const).map(type=>{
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
