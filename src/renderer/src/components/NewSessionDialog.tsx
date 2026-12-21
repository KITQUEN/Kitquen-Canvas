import { useEffect, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import type { AgentSession, ProviderId } from '@shared/types'
import { kq, uid, useStore, PROVIDER_LABEL } from '../store'
import { ProviderIcon } from './icons'
import { planChats } from '@shared/room-members'
import { DEFAULT_SIZE } from './Canvas'

export function NewSessionDialog() {
  const req = useStore((s) => s.newSession)
  const providers = useStore((s) => s.providers)
  const project = useStore((s) => s.project)
  const sessions = useStore((s) => s.sessions)
  const [provider, setProvider] = useState<ProviderId>('claude')
  const [name, setName] = useState('')
  const [cwd, setCwd] = useState('')
  const [model, setModel] = useState('default')
  const colors = ['#f2a93b', '#68c7ff', '#67d8a6', '#ea89bd', '#b69bff', '#ff816e']
  const [color, setColor] = useState(colors[0])
  const [computerAccess,setComputerAccess]=useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!req || !project) return
    const first = providers.find((p) => p.available && (p.id !== 'ollama' || p.models.length))?.id ?? 'claude'
    setProvider(first)
    setComputerAccess(false)
    setCwd(project.root)
    setColor(colors[Object.keys(sessions).length % colors.length])
  }, [req])

  const st = providers.find((p) => p.id === provider)
  useEffect(() => {
    setName(planChats(Object.values(sessions),[{provider,model:'default'}])[0].name)
    setModel(provider === 'ollama' ? (st?.models[0]?.id ?? '') : 'default')
  }, [provider, st?.models.length, req])

  if (!req || !project) return null
  const close = (): void => useStore.setState({ newSession: null })
  const create = async (): Promise<void> => {
    setBusy(true)
    try {
      const s = await kq.invoke<AgentSession>('session:create', { provider, name: name.trim(), cwd, model, color, computerAccess })
      useStore.getState().upsertSession(s)
      const main = document.querySelector('.main')?.getBoundingClientRect()
      const board = useStore.getState().activeBoard()
      // With an empty board a single conversation uses most of the window width
      const w = board && board.cards.length === 0 && main ? Math.max(DEFAULT_SIZE.agent.w, Math.min(1100, main.width / (board.viewport.zoom || 1) - 120)) : DEFAULT_SIZE.agent.w
      const cardId = uid()
      useStore.getState().addCard({ id: cardId, kind: 'agent', sessionId: s.id, title: s.name, x: req.x - (w - DEFAULT_SIZE.agent.w) / 2, y: req.y, w, h: DEFAULT_SIZE.agent.h })
      close()
      // Bring the new conversation fully into view.
      useStore.setState({ flyTo: { cardId, n: Date.now() } })
    } catch (e) {
      useStore.getState().toast(String((e as Error).message ?? e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const ok = !!st?.available && (provider !== 'ollama' || !!model)
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form
        className="dialog"
        role="dialog"
        aria-label="New agent session"
        onSubmit={(e) => {
          e.preventDefault()
          if (ok) void create()
        }}
        onKeyDown={(e) => e.key === 'Escape' && close()}
      >
        <div className="dialog-head">New agent session</div>
        <div className="dialog-body">
          <div className="row" style={{ gap: 9 }}>Cursor color
            {colors.map(tone => <button key={tone} type="button" aria-label={'Color '+tone} aria-pressed={tone === color} onClick={() => setColor(tone)} style={{ background: tone, borderRadius: '50%', width: 18, height: 18, outline: tone === color ? '2px solid white' : '', outlineOffset: 2 }} />)}
            <input aria-label="Custom cursor color" type="color" value={color} onChange={e => setColor(e.target.value)} />
          </div>
          <div className="provider-pick" role="radiogroup" aria-label="Provider">
            {(['claude', 'codex', 'antigravity', 'gemini', 'grok', 'ollama'] as ProviderId[]).map((id) => {
              const p = providers.find((x) => x.id === id)
              return (
                <button type="button" key={id} role="radio" aria-checked={provider === id} className="provider-opt" onClick={() => setProvider(id)}>
                  <ProviderIcon id={id} size={20} />
                  <span>{p?.name ?? PROVIDER_LABEL[id]}</span>
                  <span className={'pill ' + (p?.available ? 'green' : '')}>{p ? (p.available ? (id === 'ollama' && !p.models.length ? 'no models' : p.version ?? 'ready') : id === 'ollama' && p.path ? 'not running' : 'not found') : '…'}</span>
                </button>
              )
            })}
          </div>
          {st && !st.available && <div className="banner red">{st.error ?? 'Not available'} — see Providers.</div>}
          {st?.available && st.error && <div className="banner">{st.error}</div>}
          <label className="field">
            Session name
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </label>
          <label className="field">
            Working folder
            <div className="row">
              <input className="input" value={cwd} onChange={(e) => setCwd(e.target.value)} spellCheck={false} />
              <button
                type="button"
                className="btn"
                aria-label="Choose folder"
                onClick={async () => {
                  const d = await kq.invoke<string | null>('dialog:pick-folder', 'Working folder')
                  if (d) setCwd(d)
                }}
              >
                <FolderOpen size={14} />
              </button>
            </div>
          </label>
          <div className="field">
            Canvas file access
            <div className="seg" role="radiogroup" aria-label="Canvas file access">
              <button type="button" role="radio" aria-checked={!computerAccess} onClick={()=>setComputerAccess(false)}>Working folder</button>
              <button type="button" role="radio" aria-checked={computerAccess} onClick={()=>setComputerAccess(true)}>Whole computer · Experimental</button>
            </div>
            <span className="hint">{computerAccess?'Allow requests for files and commands across local drives. Each Canvas action requires approval.':'Read and edit files in this folder. PowerShell, linked tools and provider CLIs have separate permissions.'}</span>
          </div>
          <label className="field">
            Model <span className="hint">(you can change it any time in the chat)</span>
            <select className="input" value={model} onChange={(e) => setModel(e.target.value)}>
              {(st?.models ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={!ok || busy || !name.trim() || !cwd.trim()}>
            Start session
          </button>
        </div>
      </form>
    </div>
  )
}
