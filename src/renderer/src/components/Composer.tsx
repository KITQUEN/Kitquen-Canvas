import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Square, X, Network, FileText, Paperclip, ImagePlus, Loader2, Mic } from 'lucide-react'
import type { ContextSource, ImageAttachment, NoteDetail, SkillInfo, VoiceModelState } from '@shared/types'
import { startRecording, transcribe, voiceSettings, VOICE_MODEL_INFO, type Recording } from '../voice'
import { findSkillTokens, hasGrafToken } from '@shared/mdlinks'
import { kq, useStore } from '../store'
import { McpLogo } from './Marketplace'
import type { McpServerConfig } from '@shared/types'
import { apps, type Connection } from '@shared/apps'
import { SkillIcon } from './SkillIcon'

interface Trigger {
  ch: '@' | '$'
  query: string
  start: number // index of the trigger char
}

type Item =
  | {kind:'entry';key:string;title:string;description:string;group:string;insert:string;logo?:McpServerConfig}
  | { kind: 'graf'; key: string }
  | { kind: 'note'; key: string; title: string; rel: string; path: string }
  | { kind: 'skill'; key: string; skill: SkillInfo }

export const imageUrl = (a: ImageAttachment): string => `kqimg://a/${encodeURIComponent(a.file)}`
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

// Full-size view of an attached image. Esc or a click closes it.
export function ImageLightbox({ image, onClose }: { image: ImageAttachment; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    close.current?.focus()
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      } else if (e.key === 'Tab') {
        e.preventDefault() // the only control in the dialog keeps focus
        close.current?.focus()
      }
    }
    window.addEventListener('keydown', k, true)
    return () => {
      window.removeEventListener('keydown', k, true)
      back?.focus?.()
    }
  }, [onClose])
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={image.name} onClick={onClose}>
      <button ref={close} className="icon-btn lightbox-close" aria-label="Close image" onClick={onClose}>
        <X size={16} />
      </button>
      <img src={imageUrl(image)} alt={image.name} />
      <div className="lightbox-cap">{image.name} · {Math.max(1, Math.round(image.size / 1024))} KB</div>
    </div>
  )
}

// Microphone button: click to dictate, click again to transcribe locally, Esc to cancel.
function MicButton({ onText, disabled }: { onText: (t: string) => void; disabled?: boolean }) {
  const [mode, setMode] = useState<'idle' | 'recording' | 'transcribing'>('idle')
  const [secs, setSecs] = useState(0)
  const rec = useRef<Recording | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const starting = useRef(false)
  const alive = useRef(true)

  useEffect(() => {
    if (mode !== 'recording') return
    const t0 = Date.now()
    let raf = 0
    const loop = (): void => {
      btn.current?.style.setProperty('--lvl', String(rec.current?.level() ?? 0))
      setSecs(Math.floor((Date.now() - t0) / 1000))
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      rec.current?.cancel()
      rec.current = null
      setMode('idle')
    }
    window.addEventListener('keydown', esc, true)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', esc, true)
    }
  }, [mode])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      rec.current?.cancel()
      rec.current = null
    }
  }, [])

  const toast = (t: string, k: 'error' | 'info' = 'error'): void => useStore.getState().toast(t, k)

  const click = async (): Promise<void> => {
    if (mode === 'transcribing' || starting.current) return
    if (mode === 'recording') {
      const r = rec.current
      rec.current = null
      if (!r) return setMode('idle')
      setMode('transcribing')
      try {
        const audio = await r.stop()
        if (audio.length < 16000 * 0.4) return toast('Recording was too short.', 'info')
        const v = voiceSettings()
        const text = await transcribe(audio, v.model, v.language)
        if (text) onText(text)
        else toast('No speech recognized.', 'info')
      } catch (e) {
        toast('Voice input failed: ' + String((e as Error).message ?? e))
      } finally {
        setMode('idle')
      }
      return
    }
    const v = voiceSettings()
    const st = (await kq.invoke<VoiceModelState[]>('voice:states')).find((s) => s.id === v.model)
    if (st?.status !== 'ready') {
      toast(
        st?.status === 'downloading' || st?.status === 'paused'
          ? `Whisper ${VOICE_MODEL_INFO[v.model].label} is still downloading. Finish it in Settings → Voice input.`
          : `Voice input needs a speech model. Download one in Settings → Voice input.`
      )
      useStore.setState({ view: 'settings' })
      window.setTimeout(() => document.getElementById('settings-voice')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80)
      return
    }
    starting.current = true
    try {
      const r = await startRecording()
      if (!alive.current) return r.cancel() // the composer went away while the microphone was starting
      rec.current = r
      setSecs(0)
      setMode('recording')
    } catch (e) {
      toast(/denied|NotAllowed/i.test(String(e)) ? 'Microphone access was denied. Allow it in Windows Settings → Privacy → Microphone.' : 'Could not start the microphone: ' + String((e as Error).message ?? e))
    } finally {
      starting.current = false
    }
  }

  return (
    <>
      {mode === 'recording' && (
        <span className="rec-indicator" role="status">
          <span className="dot" aria-hidden /> {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
        </span>
      )}
      {mode === 'transcribing' && (
        <span className="rec-indicator" role="status" style={{ color: 'var(--muted)' }}>
          <Loader2 size={12} className="spin" /> Transcribing…
        </span>
      )}
      <button
        ref={btn}
        className={'icon-btn mic-btn' + (mode === 'recording' ? ' recording' : '')}
        aria-label={mode === 'recording' ? 'Stop and transcribe' : 'Dictate with voice'}
        aria-pressed={mode === 'recording'}
        data-tip={mode === 'recording' ? 'Stop and transcribe · Esc cancels' : 'Dictate (local Whisper)'}
        disabled={disabled || mode === 'transcribing'}
        onClick={() => void click()}
      >
        {mode === 'transcribing' ? <Loader2 size={15} className="spin" /> : <Mic size={15} />}
      </button>
    </>
  )
}

function findTrigger(text: string, caret: number): Trigger | null {
  const before = text.slice(0, caret)
  const m = /(^|[\s(])([@$])([A-Za-z][\w-]*)?$/.exec(before)
  if (!m) return null
  return { ch: m[2] as '@' | '$', query: m[3] ?? '', start: before.length - (m[3]?.length ?? 0) - 1 }
}

export function Composer({
  onSubmit,
  running,
  onStop,
  footerLeft,
  placeholder,
  sessionKey, handles, contextSession,
  disabled,
  images: acceptImages
}: {
  onSubmit: (p: { text: string; skills: string[]; attachments: ContextSource[]; images: ImageAttachment[] }) => void | Promise<void>
  running?: boolean
  onStop?: () => void
  footerLeft?: ReactNode
  placeholder?: string
  handles?:Map<string,string>
  contextSession?:string
  sessionKey?: string // session id: receives "Attach to chat" items
  disabled?: boolean
  images?: boolean // accept pasted / dropped / picked images
}) {
  const [text, setText] = useState('')
  const [skills, setSkills] = useState<string[]>([])
  const [attachments, setAttachments] = useState<ContextSource[]>([])
  const [imgs, setImgs] = useState<ImageAttachment[]>([])
  const [uploading, setUploading] = useState(0)
  const [dragOver, setDragOver] = useState(false)
  const [viewing, setViewing] = useState<ImageAttachment | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [trigger, setTrigger] = useState<Trigger | null>(null)
  const [active, setActive] = useState(0)
  const ta = useRef<HTMLTextAreaElement>(null)
  const allSkills = useStore((s) => s.skills)
  const graph = useStore((s) => s.graph)
  const hasVault = useStore((s) => (s.project?.vaults.length ?? 0) > 0)
  const pending = useStore((s) => (sessionKey ? s.pendingAttach[sessionKey] : undefined))

  // Pick up sources sent here with "Attach to chat"
  useEffect(() => {
    if (!sessionKey || !pending?.length) return
    setAttachments((a) => [...a, ...pending.filter((p) => !a.some((x) => x.path === p.path && x.heading === p.heading && x.excerpt === p.excerpt))])
    const st = useStore.getState()
    const next = { ...st.pendingAttach }
    delete next[sessionKey]
    useStore.setState({ pendingAttach: next })
    ta.current?.focus()
  }, [pending, sessionKey])

  const installed = useMemo(() => allSkills.filter((s) => s.installed && s.enabled), [allSkills])

  const sid=contextSession??sessionKey
  const session=useStore(s=>sid?s.sessions[sid]:undefined)
  const servers=useStore(s=>s.mcp)
  const statuses=useStore(s=>s.mcpStatus)
  const [catalog,setCatalog]=useState<McpServerConfig[]>([])
  const [linked,setLinked]=useState<Connection[]>([])
  const menu=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(trigger?.ch!=='@')return
    let alive=true
    if(!catalog.length)void kq.invoke<McpServerConfig[]>('mcp:catalog').then(v=>{if(alive)setCatalog(v)})
    void kq.invoke<Connection[]>('native:list').then(v=>{if(alive)setLinked(v)})
    return ()=>{alive=false}
  },[trigger?.ch,sid])
  useEffect(()=>{menu.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})},[active])
  const items: Item[] = useMemo(() => {
    if (!trigger) return []
    const q = trigger.query.toLowerCase()
    if (trigger.ch === '$'){
      const list:Item[]=allSkills
        .filter(s=>!q || [s.id,s.name,s.description,s.author].join(' ').toLowerCase().includes(q))
        .sort((a,b)=>Number(b.enabled&&b.installed)-Number(a.enabled&&a.installed))
        .map((s) => ({ kind: 'skill', key: s.id, skill: s }))
      for(const server of servers){
        if(!session?.mcpServers.includes(server.id)||session.provider==='grok')continue
        for(const tool of statuses.find(s=>s.id===server.id)?.tools??[]){
          if(!q||[tool.name,tool.description,server.name].join(' ').toLowerCase().includes(q))
            list.push({kind:'entry',key:server.id+':'+tool.name,title:tool.name,description:tool.description??'',group:server.name,insert:'Use '+server.name+' tool '+tool.name+': ',logo:server})
        }
      }
      return list
    }
    const out: Item[] = []
    function entry(title:string,description:string,group:string,insert:string,logo?:McpServerConfig){
      if(!q||[title,description,group].join(' ').toLowerCase().includes(q))out.push({kind:'entry',key:group+(logo?.id??title),title,description,group,insert,logo})
    }
    if(handles){
      for(const h of handles.values())entry(h,'Address this agent','Agent Room','@'+h+' ')
      entry('All','Address everyone','Agent Room','@All ')
    }
    entry('Files','Attach a text file from your project','Context','file')
    for(const a of apps){
      const assigned=linked.some(l=>l.id===a.id&&sid&&l.sessions.includes(sid))
      entry(a.name,a.description,assigned?'App':'Connect app',assigned?'Use the '+a.name+' app: ':'market',catalog.find(m=>m.id===a.id))
    }
    for(const m of servers){
      const on=session?.provider!=='grok' && session?.mcpServers.includes(m.id)
      entry(m.name,m.description??'',on?'MCP':'Configure MCP',on?'Use '+m.name+': ':'market',m)
    }
    if (hasVault && (!q || 'graf'.startsWith(q))) out.push({ kind: 'graf', key: 'graf' })
    for (const n of graph.nodes) {
      if (out.length >= 80) break
      if (!q || n.title.toLowerCase().includes(q) || n.aliases.some((a) => a.toLowerCase().includes(q)))
        out.push({ kind: 'note', key: n.id, title: n.title, rel: n.rel, path: n.id })
    }
    for(const m of catalog){
      if(out.length>=80)break
      if(!servers.some(s=>s.id===m.id)&&!apps.some(a=>a.id===m.id))entry(m.name,m.description??'','Add MCP','market',m)
    }
    return out
  }, [trigger, allSkills, graph.nodes, hasVault,handles,sid,linked,servers,session,catalog,statuses])

  useEffect(() => setActive(0), [trigger?.ch, trigger?.query])

  const refreshTrigger = (): void => {
    const el = ta.current
    if (!el) return
    setTrigger(findTrigger(el.value, el.selectionStart))
  }

  const replaceTrigger = (insert: string): void => {
    if (!trigger) return
    const el = ta.current!
    const caret = el.selectionStart
    const next = text.slice(0, trigger.start) + insert + text.slice(caret)
    setText(next)
    setTrigger(null)
    requestAnimationFrame(() => {
      el.focus()
      const pos = trigger.start + insert.length
      el.setSelectionRange(pos, pos)
    })
  }

  const choose = async (it: Item): Promise<void> => {
    if(it.kind==='entry'){
      if(it.insert==='market'){replaceTrigger('');useStore.setState({view:'marketplace',marketSearch:{tab:it.group.includes('MCP')?'mcp':'apps',name:it.title}});return}
      if(it.insert!=='file')return replaceTrigger(it.insert)
      replaceTrigger('')
      const path=await kq.invoke<string|null>('dialog:pick-file')
      if(!path)return
      const f=await kq.invoke<import('@shared/types').FileContent>('fs:read',path)
      if(f.kind==='audio'||f.kind==='video')void kq.invoke('media:release',f.dataUrl)
      if(f.text===undefined)return void useStore.getState().toast('Select a text file up to 2 MB.','error')
      setAttachments(a=>[...a,{kind:'attachment',title:path.split(/[\\/]/).pop()!,path,excerpt:f.text!.slice(0,12000)}])
      return
    }
    if (it.kind === 'graf') return replaceTrigger('@Graf ')
    if (it.kind === 'skill') {
      if(!it.skill.installed||!it.skill.enabled){
        if(!confirm('Install or enable '+it.skill.name+' and include its instructions?'))return
        try{
          if(!it.skill.installed)await kq.invoke('skills:install',it.skill.id)
          await kq.invoke('skills:enable',it.skill.id,true)
          useStore.setState({skills:await kq.invoke<SkillInfo[]>('skills:list')})
        }catch(e){useStore.getState().toast(String(e),'error');return}
      }
      setSkills((s) => (s.includes(it.skill.id) ? s : [...s, it.skill.id]))
      return replaceTrigger('')
    }
    replaceTrigger('')
    const d = await kq.invoke<NoteDetail | null>('vault:note', it.path)
    if (d) setAttachments((a) => [...a, { kind: 'attachment', title: d.title, path: d.path, excerpt: d.markdown.slice(0, 6000) }])
  }

  // A manually typed "$skill-id" followed by a space becomes a removable chip; "$20" stays text.
  const onChange = (v: string): void => {
    const tokens = findSkillTokens(v)
    let out = v
    for (const t of [...tokens].reverse()) {
      const after = v[t.end]
      if (after !== ' ' && after !== '\n') continue
      if (installed.some((s) => s.id === t.id.toLowerCase())) {
        out = out.slice(0, t.start) + out.slice(t.end + 1)
        setSkills((s) => (s.includes(t.id.toLowerCase()) ? s : [...s, t.id.toLowerCase()]))
      }
    }
    setText(out)
  }

  const addImages = async (files: File[]): Promise<void> => {
    const list = files.filter((f) => IMAGE_TYPES.includes(f.type))
    if (files.length && !list.length) return useStore.getState().toast('Only PNG, JPEG, GIF and WebP images can be attached.', 'error')
    for (const f of list) {
      setUploading((n) => n + 1)
      try {
        const a = await kq.invoke<ImageAttachment>('attach:save', f.name || 'pasted image', f.type, new Uint8Array(await f.arrayBuffer()))
        setImgs((x) => [...x, a])
      } catch (e) {
        useStore.getState().toast(String((e as Error).message ?? e).replace(/^Error invoking remote method 'kq': Error: /, ''), 'error')
      } finally {
        setUploading((n) => n - 1)
      }
    }
    ta.current?.focus()
  }

  const submit = async (): Promise<void> => {
    if (disabled || running || uploading) return
    const t = text.trim()
    if (!t && !attachments.length && !imgs.length) return
    try {
      await onSubmit({ text: t || 'Look at the attached image.', skills, attachments, images: imgs })
    } catch {
      return // send was rejected: keep the draft and chips
    }
    setText('')
    setSkills([])
    setAttachments([])
    setImgs([])
  }

  const graf = hasGrafToken(text)
  const hasImageFiles = (dt: DataTransfer): boolean => [...dt.items].some((i) => i.kind === 'file' && i.type.startsWith('image/'))
  return (
    <div
      className={'composer' + (dragOver ? ' drag-over' : '')}
      onDragOver={(e) => {
        if (!acceptImages || !hasImageFiles(e.dataTransfer)) return
        e.preventDefault()
        e.stopPropagation()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        setDragOver(false)
        if (!acceptImages || !e.dataTransfer.files.length || !hasImageFiles(e.dataTransfer)) return
        e.preventDefault()
        e.stopPropagation() // keep the canvas from turning the file into a card
        void addImages([...e.dataTransfer.files])
      }}
    >
      {viewing && <ImageLightbox image={viewing} onClose={() => setViewing(null)} />}
      {(imgs.length > 0 || uploading > 0) && (
        <div className="img-chips" aria-label="Attached images">
          {imgs.map((a) => (
            <span key={a.id} className="img-chip">
              <button className="img-thumb" aria-label={`View ${a.name}`} onClick={() => setViewing(a)}>
                <img src={imageUrl(a)} alt="" />
              </button>
              <button className="img-remove" aria-label={`Remove image ${a.name}`} onClick={() => setImgs((x) => x.filter((y) => y.id !== a.id))}>
                <X size={11} />
              </button>
            </span>
          ))}
          {uploading > 0 && (
            <span className="img-chip loading" role="status" aria-label="Adding image">
              <Loader2 size={16} className="spin" />
            </span>
          )}
        </div>
      )}
      {(skills.length > 0 || attachments.length > 0 || graf) && (
        <div className="chips" aria-label="Context for this message">
          {graf && (
            <span className="chip graf">
              <Network size={12} /> Graf
            </span>
          )}
          {skills.map((id) => {
            const sk = installed.find((s) => s.id === id)
            return (
              <span key={id} className="chip skill" title={sk?.description}>
                <SkillIcon name={sk?.icon} size={12} /> ${id}
                <button aria-label={`Remove skill ${id}`} onClick={() => setSkills((s) => s.filter((x) => x !== id))}>
                  <X size={11} />
                </button>
              </span>
            )
          })}
          {attachments.map((a, i) => (
            <span key={i} className="chip attach" title={a.path}>
              <Paperclip size={12} /> {a.title}
              {a.heading ? ` › ${a.heading}` : ''}
              <button aria-label={`Remove attachment ${a.title}`} onClick={() => setAttachments((x) => x.filter((_, j) => j !== i))}>
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="composer-box">
        <textarea
          ref={ta}
          className="composer-input"
          rows={2}
          value={text}
          disabled={disabled}
          placeholder={placeholder ?? 'Message…  @ for context, $ for skills'}
          aria-label="Message"
          aria-autocomplete="list"
          aria-expanded={!!trigger && items.length > 0}
          onChange={(e) => {
            onChange(e.target.value)
            requestAnimationFrame(refreshTrigger)
          }}
          onClick={refreshTrigger}
          onPaste={(e) => {
            if (!acceptImages) return
            const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
            if (!files.length) return
            e.preventDefault()
            void addImages(files)
          }}
          onKeyUp={(e) => ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && refreshTrigger()}
          onBlur={() => window.setTimeout(() => setTrigger(null), 150)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing)return
            if(trigger && e.key==='Escape'){e.preventDefault();setTrigger(null);return}
            if (trigger && items.length) {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                return setActive((a) => (a + 1) % items.length)
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                return setActive((a) => (a - 1 + items.length) % items.length)
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault()
                return void choose(items[active]??items[0])
              }

            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void submit()
            }
          }}
        />
        {trigger && items.length > 0 && (
          <div ref={menu} className="mention-menu nowheel" role="listbox" aria-label={trigger.ch === '$' ? 'Skills' : 'Context'}>
            <div className="mention-head">{trigger.ch === '$' ? 'Skills' : 'Add context'}</div>
            {items.map((it, i) => (
              <button
                key={it.key}
                role="option"
                aria-selected={i === active}
                className="mention-item"
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault()
                  void choose(it)
                }}
              >
                {it.kind==='entry'?<><span className="mi-icon">{it.logo?<McpLogo cfg={it.logo} size={16}/>:trigger.ch}</span><span className="mi-text"><b>{it.title}</b><span>{it.description}</span></span><code>{it.group}</code></>:it.kind === 'graf' ? (
                  <>
                    <span className="mi-icon amber">
                      <Network size={14} />
                    </span>
                    <span className="mi-text">
                      <b>Graf</b>
                      <span>Search the linked vault for this question</span>
                    </span>
                    <code>@Graf</code>
                  </>
                ) : it.kind === 'note' ? (
                  <>
                    <span className="mi-icon">
                      <FileText size={14} />
                    </span>
                    <span className="mi-text">
                      <b>{it.title}</b>
                      <span>{it.rel}</span>
                    </span>
                    <code>attach</code>
                  </>
                ) : (
                  <>
                    <span className="mi-icon amber">
                      <SkillIcon name={it.skill.icon} size={14} />
                    </span>
                    <span className="mi-text">
                      <b>{it.skill.name}</b>
                      <span>{it.skill.description}</span>
                    </span>
                    <code>{it.skill.installed&&it.skill.enabled?it.skill.author:'Add skill'}</code>
                  </>
                )}
              </button>
            ))}
          </div>
        )}
        {trigger && items.length === 0 && (
          <div className="mention-menu">
            <div className="mention-empty">{trigger.ch==='@'?'No matching context':installed.length ? `No skill matches “$${trigger.query}”` : 'No skills installed. Open Marketplace → Skills.'}</div>
          </div>
        )}
      </div>
      <div className="composer-foot">
        <div className="row" style={{ gap: 6, minWidth: 0 }}>
          <MicButton
            disabled={disabled}
            onText={(t) => {
              // Insert into the draft as it is now (the user may have typed while Whisper was working).
              const el = ta.current
              let caret = 0
              setText((cur) => {
                const pos = el && document.activeElement === el ? el.selectionEnd : cur.length
                const before = cur.slice(0, pos)
                const glue = before && !/\s$/.test(before) ? ' ' : ''
                caret = (before + glue + t).length
                return before + glue + t + cur.slice(pos)
              })
              requestAnimationFrame(() => {
                el?.focus()
                el?.setSelectionRange(caret, caret)
              })
            }}
          />
          {acceptImages && (
            <>
              <button className="icon-btn" aria-label="Attach images" data-tip="Attach images (or paste / drop)" onClick={() => picker.current?.click()} disabled={disabled}>
                <ImagePlus size={15} />
              </button>
              <input
                ref={picker}
                type="file"
                accept={IMAGE_TYPES.join(',')}
                multiple
                hidden
                onChange={(e) => {
                  void addImages([...(e.target.files ?? [])])
                  e.target.value = ''
                }}
              />
            </>
          )}
          {footerLeft}
        </div>
        {running ? (
          <button className="btn sm danger" onClick={onStop} aria-label="Stop">
            <Square size={11} fill="currentColor" /> Stop
          </button>
        ) : (
          <button className="send-btn" onClick={() => void submit()} disabled={disabled || uploading > 0 || (!text.trim() && !attachments.length && !imgs.length)} aria-label="Send message" data-tip="Send" data-kbd="Enter">
            <ArrowUp size={16} />
          </button>
        )}
      </div>
    </div>
  )
}
