import { ApprovalSettings } from './ApprovalSettings'
import { Identity } from './Identity'
import { useEffect, useState } from 'react'
import { Check, Download, FolderOpen, Mic, MousePointer2, Pause, Pin, Play, Settings, Trash2, X } from 'lucide-react'
import type { AppSettings, VoiceModelId, VoiceModelState } from '@shared/types'
import { fmtBytes, useVoiceStates, VOICE_LANGUAGES, VOICE_MODEL_INFO } from '../voice'
import { kq, useStore } from '../store'
import { applyCursorSetting, CURSOR_LABELS, CURSOR_NAMES, cursorValue } from '../cursors'

export function SettingsPage() {
  const settings = useStore((s) => s.settings)
  const [info, setInfo] = useState<{ version: string; packaged: boolean; dataDir: string; pty: { ok: boolean; error?: string } } | null>(null)

  useEffect(() => {
    void kq.invoke<AppSettings>('settings:get').then((s) => useStore.setState({ settings: s }))
    void kq.invoke<typeof info>('app:info').then(setInfo)
  }, [])

  const patch = async (p: Partial<AppSettings>): Promise<void> => {
    const s = await kq.invoke<AppSettings>('settings:set', p)
    useStore.setState({ settings: s })
  }

  if (!settings) return null
  return (
    <div className="page settings">
      <h1>
        <Settings size={20} aria-hidden /> Settings
      </h1>
      <p className="lead">Kitquen Canvas {info?.version}</p>

      <Identity />
      <ApprovalSettings settings={settings} patch={patch}/>
      <Updates initial={settings.updateRepo ?? ''} save={updateRepo=>patch({updateRepo})}/>
      <section className="settings-section">
        <h2>Appearance</h2>
        <div className="panel">
          <h3>
            <MousePointer2 size={14} aria-hidden /> Cursor
          </h3>
          <div className="seg" role="radiogroup" aria-label="Cursor style" style={{ margin: '10px 0 12px' }}>
            {(
              [
                ['kitquen', 'Kitquen'],
                ['windows', 'Windows default']
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                role="radio"
                aria-checked={settings.cursor === v}
                onClick={() => {
                  applyCursorSetting(v)
                  void patch({ cursor: v })
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="muted small">Hover a tile to try the cursor. Kitquen cursors ship at 100, 150 and 200 % and follow your Windows display scale.</p>
          <div className="cursor-grid">
            {CURSOR_NAMES.map((n) => (
              <div key={n} className="cursor-tile" style={{ cursor: cursorValue(n, settings.cursor === 'kitquen') }} tabIndex={0} aria-label={`${CURSOR_LABELS[n]} cursor preview`}>
                <span>{CURSOR_LABELS[n]}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="settings-section">
        <h2>Agents & notes</h2>
        <div className="panel">
          <label className="field">
            @Graf context budget (characters per message)
            <input
              className="input"
              type="number"
              min={1000}
              max={40000}
              step={500}
              value={settings.graphContextLimit}
              onChange={(e) => void patch({ graphContextLimit: Math.max(1000, Math.min(40000, Number(e.target.value) || 6000)) })}
              style={{ maxWidth: 160 }}
            />
            <span className="muted small">Kitquen sends at most this many characters of note excerpts. For Ollama it is also capped to fit the model’s context window.</span>
          </label>
        </div>
      </section>

      <VoiceSection settings={settings} patch={patch} />

      <section className="settings-section">
        <h2>Kitquen Island</h2>
        <div className="panel">
          <label className="row">
            <input type="checkbox" checked={settings.islandPinned} onChange={(e) => void kq.invoke('island:pin', e.target.checked).then(() => patch({}))} />
            <Pin size={14} aria-hidden /> Pin as desktop island · stays visible in the background
          </label>
        </div>
      </section>

      <section className="settings-section">
        <h2>Background</h2>
        <div className="panel col">
          <label className="row">
            <input type="checkbox" checked={!!settings.quitOnClose} onChange={e=>void patch({quitOnClose:e.target.checked})}/>
            Quit Canvas when I close the window
          </label>
          <span className="hint">{settings.quitOnClose?'Closing the window stops agents, terminals, scheduled checks and the island.':'Closing hides Canvas in the system tray. Agents, scheduled checks and the pinned island keep running. Right-click the tray icon to quit.'}</span>
        </div>
      </section>
      <section className="settings-section">
        <h2>Data</h2>
        <div className="panel">
          <dl className="kv">
            <dt>Data folder</dt>
            <dd title={info?.dataDir}>{info?.dataDir}</dd>
            <dt>Terminal</dt>
            <dd>{info?.pty.ok ? 'node-pty ready' : `unavailable — ${info?.pty.error ?? ''}`}</dd>
          </dl>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn sm ghost" onClick={() => info && void kq.invoke('shell:open-path', info.dataDir)}>
              <FolderOpen size={14} /> Open data folder
            </button>
          </div>
          <p className="muted small">Layouts, notes, chat history and settings live here — never inside your project folder. Secrets are encrypted with Windows DPAPI.</p>
        </div>
      </section>
    </div>
  )
}

function VoiceSection({ settings, patch }: { settings: AppSettings; patch: (p: Partial<AppSettings>) => Promise<void> }) {
  const states = useVoiceStates()
  const voice = settings.voice ?? { model: 'base' as VoiceModelId, language: 'auto' }
  return (
    <section className="settings-section" id="settings-voice">
      <h2>
        <Mic size={15} aria-hidden /> Voice input
      </h2>
      <div className="panel">
        <p className="muted small" style={{ marginTop: 0 }}>
          Dictate messages with the microphone button in any chat. Speech is recognized on this computer with a Whisper model; audio never leaves it. Download a
          model once — you can pause and resume the download at any time, even after restarting the app.
        </p>
        <div className="voice-models" role="radiogroup" aria-label="Voice model">
          {(Object.keys(VOICE_MODEL_INFO) as VoiceModelId[]).map((id) => (
            <VoiceModelRow
              key={id}
              id={id}
              st={states.find((s) => s.id === id)}
              selected={voice.model === id}
              onSelect={() => void patch({ voice: { ...voice, model: id } })}
            />
          ))}
        </div>
        <label className="field" style={{ marginTop: 12 }}>
          Language
          <select className="input" style={{ maxWidth: 240 }} value={voice.language} onChange={(e) => void patch({ voice: { ...voice, language: e.target.value } })}>
            {VOICE_LANGUAGES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <span className="muted small">Choosing your language is faster and more accurate than automatic detection.</span>
        </label>
      </div>
    </section>
  )
}

function VoiceModelRow({ id, st, selected, onSelect }: { id: VoiceModelId; st?: VoiceModelState; selected: boolean; onSelect: () => void }) {
  const info = VOICE_MODEL_INFO[id]
  const status = st?.status ?? 'none'
  const pct = st && st.total ? Math.min(100, (st.received / st.total) * 100) : 0
  const eta = st?.bytesPerSec ? Math.ceil((st.total - st.received) / st.bytesPerSec) : null
  const act = (ch: string): void => void kq.invoke(ch, id)
  return (
    <div className={'voice-model' + (selected ? ' selected' : '')}>
      <button role="radio" aria-checked={selected} className="voice-pick" onClick={onSelect} aria-label={`Use Whisper ${info.label}`}>
        <span className="radio-dot" aria-hidden />
        <span className="voice-name">
          <b>Whisper {info.label}</b>
          <span className="muted small">
            {info.mb} MB · {info.note}
          </span>
        </span>
      </button>
      <div className="voice-status">
        {status === 'ready' && (
          <span className="pill green">
            <Check size={11} /> Installed
          </span>
        )}
        {(status === 'downloading' || status === 'paused' || status === 'error') && st && (
          <div className="voice-progress" aria-live="polite">
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={`Download of Whisper ${info.label}`}>
              <div className={'progress-fill' + (status === 'downloading' ? ' active' : '')} style={{ width: pct + '%' }} />
            </div>
            <span className="muted small mono">
              {fmtBytes(st.received)} / {fmtBytes(st.total)}
              {status === 'downloading' && st.bytesPerSec ? ` · ${fmtBytes(st.bytesPerSec)}/s${eta !== null ? ` · ${eta < 60 ? eta + ' s' : Math.ceil(eta / 60) + ' min'} left` : ''}` : ''}
              {status === 'paused' ? ' · Paused' : ''}
            </span>
          </div>
        )}
        {status === 'error' && <span className="link-warn small" title={st?.error}>{st?.error}</span>}
      </div>
      <div className="row" style={{ gap: 6 }}>
        {status === 'none' && (
          <button className="btn sm" onClick={() => act('voice:download')}>
            <Download size={13} /> Download
          </button>
        )}
        {status === 'downloading' && (
          <button className="btn sm" onClick={() => act('voice:pause')}>
            <Pause size={13} /> Pause
          </button>
        )}
        {(status === 'paused' || status === 'error') && (
          <button className="btn sm" onClick={() => act('voice:download')}>
            <Play size={13} /> {status === 'error' ? 'Retry' : 'Resume'}
          </button>
        )}
        {(status === 'downloading' || status === 'paused' || status === 'error') && (
          <button className="icon-btn" aria-label={`Cancel download of Whisper ${info.label}`} data-tip="Cancel and delete partial files" onClick={() => act('voice:remove')}>
            <X size={14} />
          </button>
        )}
        {status === 'ready' && (
          <button className="icon-btn" aria-label={`Delete Whisper ${info.label}`} data-tip="Delete model" onClick={() => act('voice:remove')}>
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </div>
  )
}
function Updates({initial,save}:{initial:string;save:(value:string)=>Promise<void>}) {
  const [repo,setRepo]=useState(initial)
  const [release,setRelease]=useState<{version:string;digest:string;size:number}|null>(null)
  const [busy,setBusy]=useState(false)
  const [status,setStatus]=useState('')
  async function check(install:boolean) {
    setBusy(true)
    try {
      if(install && release) {
        setStatus('Downloading and verifying installer…')
        await kq.invoke('updates:install',repo,release.digest)
        setStatus('Installer opened. Follow the setup window.')
        setRelease(null)
      } else {
        setStatus('Checking GitHub Releases…')
        setRelease(null)
        const latest=await kq.invoke<typeof release>('updates:check',repo)
        await save(repo.trim())
        setRelease(latest)
        setStatus(latest?'Canvas '+latest.version+' available · '+fmtBytes(latest.size):'Canvas is up to date.')
      }
    } catch(e) {
      setStatus((e as Error).message.replace(/^Error invoking remote method 'kq': (Error: )?/,''))
    } finally {setBusy(false)}
  }
  return <section className="settings-section">
    <h2>Updates</h2>
    <div className="panel col">
      <label className="field">GitHub release repository
        <input className="input" placeholder="owner/repository" value={repo} disabled={busy}
          onChange={e=>{setRepo(e.target.value);setRelease(null);setStatus('')}}/>
      </label>
      <div className="hint">Canvas checks this public repository at startup. Choose a trusted source for Windows installers.</div>
      <div className="row wrap">
        <button className="btn" disabled={busy || !repo.trim()} onClick={()=>void check(false)}>Save and check</button>
        {release && <button className="btn primary" disabled={busy} onClick={()=>void check(true)}><Download size={14}/> Download and install</button>}
        {initial && <button className="btn ghost" disabled={busy} onClick={async()=>{await save('');setRepo('');setStatus('Checks disabled.');setRelease(null)}}>Disable checks</button>}
      </div>
      <span role="status">{status}</span>
    </div>
  </section>
}
