import { useState } from 'react'
import { RefreshCw, FolderSearch, CheckCircle2, XCircle, KeyRound, Terminal, Undo2 } from 'lucide-react'
import type { AppSettings, ProviderId, ProviderStatus } from '@shared/types'
import { kq, uid, useStore } from '../store'
import { ProviderIcon } from './icons'
import { refreshProviders } from '../App'

const LOGIN: Record<string, string> = {
  claude: 'claude auth login',
  codex: 'codex login',
  antigravity: 'agy',
  gemini: 'gemini'
}

export function ProvidersPage() {
  const providers = useStore((s) => s.providers)
  const loading = useStore((s) => s.providersLoading)
  return (
    <div className="page">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1>Providers</h1>
          <p className="lead">Every provider is optional. Kitquen Canvas uses the CLIs and servers already installed on this computer and their own sign-in.</p>
        </div>
        <button className="btn" onClick={() => void refreshProviders()} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'spin' : ''} /> Detect again
        </button>
      </div>
      <div className="grid-cards">
        {(['claude', 'codex', 'antigravity', 'gemini', 'grok', 'ollama'] as ProviderId[]).map((id) => {
          const p = providers.find((x) => x.id === id)
          return p ? <ProviderPanel key={id} p={p} /> : <div key={id} className="panel hint">Detecting…</div>
        })}
      </div>
    </div>
  )
}

function ProviderPanel({ p }: { p: ProviderStatus }) {
  const settings = useStore((s) => s.settings)
  const [url, setUrl] = useState(settings?.ollamaUrl ?? 'http://localhost:11434')
  const [test, setTest] = useState<string | null>(null)

  const [apiKey,setApiKey]=useState('')
  if(p.id==='grok')return <section className="panel col" aria-label="Grok">
    <strong><ProviderIcon id="grok"/> Grok · xAI API</strong>
    <p className="hint">{p.available?'Key configured · checked on first request':'API key required'} · Usage may cost credits. Chat context and images go to xAI.</p>
    <input type="password" autoComplete="off" className="input" placeholder="xAI API key" value={apiKey} onChange={e=>setApiKey(e.target.value)}/>
    <div className="row"><button className="btn" onClick={()=>void kq.invoke('shell:open-external','https://console.x.ai/')}>Open xAI</button>
    <button className="btn primary" disabled={!apiKey.trim()&&!p.available} onClick={async()=>{
      try{await kq.invoke('grok:key',apiKey.trim());setApiKey('');await refreshOne('grok');setTest(null)}
      catch(e){setTest(String(e))}
    }}>{apiKey.trim()?'Save encrypted key':'Remove saved key'}</button></div>{test}
    <span className="hint">Also supports XAI_API_KEY. Canvas tools only, no native MCP.</span>
  </section>
  const pickPath = async (): Promise<void> => {
    const f = await kq.invoke<string | null>('dialog:pick-file')
    if (!f) return
    const s = await kq.invoke<AppSettings>('settings:set', { providerPaths: { ...settings?.providerPaths, [p.id]: f } })
    useStore.setState({ settings: s })
    await refreshOne(p.id)
  }
  const resetPath = async (): Promise<void> => {
    const paths = { ...settings?.providerPaths }
    delete paths[p.id]
    useStore.setState({ settings: await kq.invoke<AppSettings>('settings:set', { providerPaths: paths }) })
    await refreshOne(p.id)
  }
  const testOllama = async (): Promise<void> => {
    useStore.setState({ settings: await kq.invoke<AppSettings>('settings:set', { ollamaUrl: url.trim() }) })
    setTest('Testing…')
    const r = await kq.invoke<{ kind: string; error?: string; models?: unknown[]; version?: string }>('ollama:test')
    setTest(
      r.kind === 'unreachable'
        ? `Server not reachable: ${r.error}`
        : r.kind === 'empty'
          ? `Connected (Ollama ${r.version}) — no models installed. Run “ollama pull llama3.2”.`
          : `Connected (Ollama ${r.version}) — ${r.models?.length} models.`
    )
    await refreshOne('ollama')
  }
  const loginTerminal = (): void => {
    const st = useStore.getState()
    if (!st.project) return st.toast('Open a project to get a terminal on the canvas', 'error')
    st.set({ view: 'canvas' })
    st.addCard({ id: uid(), kind: 'terminal', title: `${p.name} sign-in`, x: 80, y: 80, w: 720, h: 380, cwd: st.project.root, shell: 'powershell', command: `& '${(p.path ?? p.id).replace(/'/g, "''")}' ${LOGIN[p.id].split(' ').slice(1).join(' ')}`.trim() })
  }

  return (
    <section className="panel col" aria-label={p.name}>
      <div className="row">
        <ProviderIcon id={p.id} size={22} />
        <h3 style={{ flex: 1 }}>{p.name}</h3>
        {p.available ? (
          <span className="pill green">
            <CheckCircle2 size={11} /> {p.id === 'ollama' ? 'Server running' : 'Installed'}
          </span>
        ) : (
          <span className="pill red">
            <XCircle size={11} /> {p.id === 'ollama' ? 'Not reachable' : 'Not found'}
          </span>
        )}
      </div>
      <dl className="kv">
        {p.id !== 'ollama' && (
          <>
            <dt>Path</dt>
            <dd title={p.path}>{p.path ?? '—'}</dd>
          </>
        )}
        <dt>Version</dt>
        <dd>{p.version ?? '—'}</dd>
        <dt>Sign-in</dt>
        <dd style={{ fontFamily: 'var(--font)' }}>
          {p.auth === 'ok' ? <span style={{ color: 'var(--green)' }}>{p.authDetail}</span> : p.authDetail ?? '—'}
        </dd>
        <dt>Models</dt>
        <dd style={{ fontFamily: 'var(--font)' }}>{p.models.length ? `${p.models.length} available` : '—'}</dd>
        <dt>MCP</dt>
        <dd style={{ fontFamily: 'var(--font)' }}>
          {p.capabilities.nativeMcp ? p.capabilities.mcpTransports.join(', ') : p.id === 'ollama' ? 'via tool calling (supported models)' : 'configured in the CLI itself'}
        </dd>
      </dl>
      {p.error && <div className="banner">{p.error}</div>}
      {p.id === 'ollama' ? (
        <div className="col">
          <label className="field">
            Server address
            <div className="row">
              <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
              <button className="btn" onClick={() => void testOllama()}>
                Test connection
              </button>
            </div>
          </label>
          {test && <div className="hint">{test}</div>}
          {p.models.length > 0 && (
            <div className="chips">
              {p.models.map((m) => (
                <span key={m.id} className="chip" style={{ paddingRight: 8 }}>
                  {m.label}
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={() => void pickPath()}>
            <FolderSearch size={13} /> Set path…
          </button>
          {settingsHas(settings, p.id) && (
            <button className="btn sm ghost" onClick={() => void resetPath()}>
              <Undo2 size={13} /> Use PATH
            </button>
          )}
          {p.available && p.auth !== 'ok' && (
            <button className="btn sm" onClick={loginTerminal}>
              <KeyRound size={13} /> Sign in in a terminal
            </button>
          )}
          {!p.available && (
            <span className="hint">
              <Terminal size={12} style={{ verticalAlign: -2 }} /> Install: {p.id === 'claude' ? 'see claude.com/code' : p.id === 'codex' ? 'npm i -g @openai/codex' : p.id === 'antigravity' ? <button className="btn sm" onClick={()=>void kq.invoke('shell:open-external','https://antigravity.google/cli')}>Get Antigravity CLI</button> : 'npm i -g @google/gemini-cli'}
            </span>
          )}
        </div>
      )}
    </section>
  )
}

function settingsHas(s: AppSettings | null, id: ProviderId): boolean {
  return !!s?.providerPaths?.[id]
}

async function refreshOne(id: ProviderId): Promise<void> {
  const st = await kq.invoke<ProviderStatus>('providers:detect-one', id)
  useStore.setState({ providers: useStore.getState().providers.map((p) => (p.id === id ? st : p)) })
}
