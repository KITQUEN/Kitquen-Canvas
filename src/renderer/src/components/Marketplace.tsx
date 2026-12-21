import { githubMcp, remoteEndpoint } from '@shared/mcp-auth'
import { apps, type Connection } from '@shared/apps'
import { collections } from '@shared/collections'
import { Component, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, CheckCircle2, Database, Download, FolderOpen, Globe, HardDrive, Loader2, Pencil, Plug, Plus, Power, RefreshCw, Search, Server, Sparkles, ChevronLeft, ChevronRight, Ellipsis, Trash2, Unplug, Wrench, X
} from 'lucide-react'
import type { McpServerConfig, McpStatus, SkillInfo } from '@shared/types'
import { kq, useStore } from '../store'
import { refreshMarketplace } from '../App'
import { SkillIcon } from './SkillIcon'
import { Markdown } from './Markdown'

type Tab = 'apps' | 'mcp' | 'skills' | 'installed'
type Entry = { type: 'skill'; skill: SkillInfo } | { type: 'mcp'; cfg: McpServerConfig; configured: boolean }

const MCP_ICONS = { database: Database, globe: Globe, folder: FolderOpen, disk: HardDrive, wrench: Wrench, server: Server }
function McpIcon({ name, size = 16 }: { name?: string; size?: number }) {
  const I = MCP_ICONS[(name ?? 'server') as keyof typeof MCP_ICONS] ?? Server
  return <I size={size} aria-hidden />
}

// Official logos (GitHub, Notion, Sentry, Stripe, Playwright, the MCP mark for reference servers), bundled so
// they work offline. Servers added before logos existed are matched by id.
const LOGOS: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/logos/*.{svg,png}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>).map(([p, url]) => [p.split('/').pop()!.replace(/\.(svg|png)$/, ''), url])
)
const LOGO_BY_ID: Record<string, [string, string]> = {
  filesystem: ['modelcontextprotocol', '#1d1d1f'],
  memory: ['modelcontextprotocol', '#1d1d1f'],
  everything: ['modelcontextprotocol', '#1d1d1f'],
  fetch: ['modelcontextprotocol', '#1d1d1f'],
  github: ['github', '#24292f'],
  playwright: ['playwright', '#1d1d1f'],
  notion: ['notion', '#ffffff'],
  sentry: ['sentry', '#362d59'],
  stripe: ['stripe', '#635bff']
}

export function McpLogo({ cfg, size = 17 }: { cfg: Pick<McpServerConfig, 'id' | 'icon' | 'logo' | 'logoBg'>; size?: number }) {
  const [logo, bg] = cfg.logo ? [cfg.logo, cfg.logoBg ?? 'transparent'] : (LOGO_BY_ID[cfg.id] ?? [])
  const url = logo ? LOGOS[logo] : undefined
  if (!url) return <McpIcon name={cfg.icon} size={size} />
  return (
    <span className="mcp-logo" style={{ background: bg }}>
      <img className={logo?.startsWith('org-') ? 'org-logo' : ''} loading="lazy" src={url} alt="" width={size} height={size} draggable={false} />
    </span>
  )
}

export class Marketplace extends Component {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){
    if(!this.state.failed)return <MarketplaceContent/>
    return <section className="page market" role="alert">
      <h1>Marketplace</h1>
      <p>The catalog could not be displayed. Your workspace is still open.</p>
      <div className="row">
        <button className="btn primary" onClick={()=>this.setState({failed:false})}>Try again</button>
        <button className="btn" onClick={()=>useStore.setState({view:'canvas'})}>Back to Canvas</button>
      </div>
    </section>
  }
}

function MarketplaceContent() {
  const skills = useStore((s) => s.skills)
  const mcp = useStore((s) => s.mcp)
  const mcpStatus = useStore((s) => s.mcpStatus)
  const [tab, setTab] = useState<Tab>(()=>useStore.getState().marketSearch?.tab??'apps')
  const [catalog, setCatalog] = useState<McpServerConfig[]>([])
  const [q, setQ] = useState(()=>useStore.getState().marketSearch?.name??'')
  const [detail, setDetail] = useState<Entry | null>(null)
  const [editing, setEditing] = useState<{ cfg: McpServerConfig; isNew: boolean } | null>(null)

  useEffect(() => {
    useStore.setState({marketSearch:undefined})
    void refreshMarketplace()
    void kq.invoke<McpServerConfig[]>('mcp:catalog').then(setCatalog)
    return kq.on('mcp:status', (s: McpStatus[]) => useStore.setState({ mcpStatus: s }))
  }, [])

  const statusOf = (id: string): McpStatus | undefined => mcpStatus.find((s) => s.id === id)

  const entries = useMemo((): Entry[] => {
    const configuredIds = new Set(mcp.map((m) => m.id))
    const mcpEntries: Entry[] = [
      ...mcp.map((cfg) => ({ type: 'mcp' as const, cfg: {...catalog.find(c=>c.id===cfg.id),...cfg, category:catalog.find(c=>c.id===cfg.id)?.category ?? cfg.category}, configured: true })),
      ...catalog.filter((c) => !configuredIds.has(c.id)).map((cfg) => ({ type: 'mcp' as const, cfg, configured: false }))
    ]
    const skillEntries: Entry[] = skills.map((skill) => ({ type: 'skill' as const, skill }))
    let list: Entry[]
    if (tab === 'mcp') list = mcpEntries
    else if (tab === 'skills') list = skillEntries
    else if (tab === 'installed') list = [...skillEntries.filter((e) => e.type === 'skill' && e.skill.installed), ...mcpEntries.filter((e) => e.type === 'mcp' && e.configured)]
    else list = []
    const needle = q.trim().toLowerCase()
    if (!needle) return list
    return list.filter((e) => {
      const hay = e.type === 'skill' ? `${e.skill.name} ${e.skill.id} ${e.skill.description} ${e.skill.author}` : `${e.cfg.name} ${e.cfg.description} ${e.cfg.author} ${e.cfg.id} ${e.cfg.category ?? ''} ${e.cfg.args?.[2] ?? ''}`
      return hay.toLowerCase().includes(needle)
    })
  }, [tab, skills, mcp, catalog, q])

  const importSkill = async (): Promise<void> => {
    try {
      const s = await kq.invoke<SkillInfo | null>('skills:import')
      if (!s) return
      await refreshMarketplace()
      useStore.getState().toast(`Imported skill ${s.name} ($${s.id})`)
    } catch (e) {
      useStore.getState().toast(errText(e), 'error')
    }
  }

  const live = detail
    ? detail.type === 'skill'
      ? ({ type: 'skill', skill: skills.find((s) => s.id === detail.skill.id) ?? detail.skill } as Entry)
      : ({ type: 'mcp', cfg: mcp.find((m) => m.id === detail.cfg.id) ?? detail.cfg, configured: mcp.some((m) => m.id === detail.cfg.id) } as Entry)
    : null

  const page = useRef<HTMLDivElement>(null)
  const previousScroll = useRef(0)
  const [section, setSection] = useState('')
  const grouped = tab==='mcp' && !q.trim()
  const groups = useMemo(() => {
    const servers = entries.flatMap(e => e.type==='mcp' ? [e.cfg] : [])
    const byId = new Map(entries.flatMap(e => e.type==='mcp' ? [[e.cfg.id,e] as const] : []))
    const result = new Map<string,Entry[]>()
    for(const [title,items] of collections(servers)) {
      if(items.length) result.set(title,items.map(s=>byId.get(s.id)!))
    }
    if(servers.length) result.set('All servers', entries.filter(e=>e.type==='mcp'))
    const skillList = entries.filter(e=>e.type==='skill')
    if(skillList.length) result.set('Skills',skillList)
    return result
  },[entries])

  const enter = (name:string) => {
    previousScroll.current=page.current?.scrollTop ?? 0
    setSection(name)
    page.current?.scrollTo(0,0)
  }
  const back = () => {
    setSection('')
    requestAnimationFrame(()=>page.current?.scrollTo(0,previousScroll.current))
  }
  const [connecting,setConnecting]=useState<string[]>([])
  async function addServer(cfg:McpServerConfig){
    if(githubMcp(cfg)){setDetail({type:'mcp',cfg,configured:false});return}
    if(cfg.command!=='npx'||cfg.args?.[1]!=='mcp-remote@0.18.3'||!cfg.args[2]?.startsWith('https://')||cfg.envKeys?.length){
      setEditing({cfg,isNew:true});return
    }
    if(connecting.includes(cfg.id))return
    setConnecting(old=>[...old,cfg.id])
    const toast=useStore.getState().toast
    toast('Connecting to '+cfg.name+' · Complete sign-in in your browser if prompted.')
    try{
      await kq.invoke('mcp:save',{...cfg,browserAuth:true},{})
      const st=await kq.invoke<McpStatus>('mcp:test',cfg.id)
      await refreshMarketplace()
      if(st.state!=='connected'){setDetail({type:'mcp',cfg,configured:true});throw Error(st.error||'Connection failed')}
      toast(cfg.name+' connected · '+st.tools.length+' tools')
    }catch(e){toast(errText(e),'error')}
    finally{setConnecting(old=>old.filter(id=>id!==cfg.id))}
  }
  const rows = (items:Entry[]) => <div className="catalog-list">
    {items.map(e=><EntryCard key={e.type+':'+(e.type==='skill'?e.skill.id:e.cfg.id)} entry={e}
      status={e.type==='mcp'?statusOf(e.cfg.id):undefined} onOpen={()=>setDetail(e)}
      onAdd={()=>e.type==='mcp' ? void addServer(e.cfg) : setDetail(e)}/>)}
  </div>
  const visible = section ? groups.get(section) ?? [] : entries
  return (
    <div className="page market" ref={page}>
      <div className="catalog-shell">
      <div className="market-head">
        <h1>Marketplace</h1>
        <div className="row wrap">
          <div className="graph-search market-search">
            <Search size={14} aria-hidden />
            <input placeholder="Search this tab" aria-label="Search marketplace" value={q}
              onChange={e=>{setSection('');setQ(e.target.value)}}/>
            {q && <button className="icon-btn" aria-label="Clear search" onClick={()=>setQ('')}><X size={14}/></button>}
          </div>
          <button className="btn sm ghost" onClick={() => void importSkill()}>
            <FolderOpen size={14} /> Import skill
          </button>
          <button className="btn sm ghost"
            onClick={() => setEditing({ isNew: true, cfg: { id: '', name: '', author: 'You', description: '', icon: 'server', source: 'custom', transport: 'stdio', command: '', args: [] } })}>
            <Plus size={14} /> Custom MCP
          </button>
        </div>
      </div>
      {connecting.length>0&&<p role="status">Connecting · {connecting.join(", ")} · Check your browser</p>}
      <div className="tabs" role="tablist">
        {([['apps','Apps'],['mcp','MCP · '+catalog.length],['skills','Skills'],['installed','Installed']] as [Tab,string][]).map(([id,label])=>(
          <button key={id} role="tab" className="tab" aria-selected={tab===id} onClick={()=>{setTab(id);setSection('');setQ('')}}>{label}</button>
        ))}
      </div>
      <p className="muted">{{apps:'Native API integrations · Choose which sessions can use each app.',mcp:'For catalog browser connections, + starts npx mcp-remote and opens provider sign-in when required. Check the service details before connecting.',skills:'Reusable instructions for your agents.',installed:'Connected apps, configured servers and installed skills.'}[tab]}</p>
      {(tab==='apps' || tab==='installed') && <NativeApps catalog={catalog} query={q} installed={tab==='installed'}/>}
      {tab==='apps' ? null : grouped && !section ? Array.from(groups,([title,items])=>(
        <section className="catalog-section" key={title}>
          <h2><button onClick={()=>enter(title)}>{title}<ChevronRight size={15}/></button></h2>
          {title!=='All servers' && rows(items.slice(0,6))}
        </section>
      )) : <section className="catalog-section">
        {section ? <h2><button onClick={back} aria-label="Back to categories"><ChevronLeft size={16}/> {section} <small>{visible.length}</small></button></h2>
          : <h2>{q.trim()?'Search results':tab==='installed'?'Installed':'Skills'} <small>{visible.length}</small></h2>}
        {visible.length ? rows(visible) : <p className="muted">{tab==='installed'?'No matching servers or skills.':'No entries match.'}</p>}
      </section>}
      </div>
      {live && (
        <DetailDrawer key={live.type==='mcp'?live.cfg.id:live.skill.id}
          entry={live}
          status={live.type === 'mcp' ? statusOf(live.cfg.id) : undefined}
          onClose={() => setDetail(null)}
          onEdit={(cfg, isNew) => setEditing({ cfg, isNew })}
        />
      )}
      {editing && (
        <McpForm
          initial={editing.cfg}
          isNew={editing.isNew}
          onClose={() => setEditing(null)}
          onSaved={(cfg) => {
            setEditing(null)
            setDetail({ type: 'mcp', cfg, configured: true })
          }}
        />
      )}
    </div>
  )
}

function errText(e: unknown): string {
  return String((e as Error)?.message ?? e).replace(/^Error invoking remote method 'kq': (Error: )?/, '')
}

function StatePill({ entry, status }: { entry: Entry; status?: McpStatus }) {
  if (entry.type === 'skill') {
    const s = entry.skill as SkillInfo & { update?: string }
    if (!s.installed) return <span className="pill">Available</span>
    if (s.update) return <span className="pill amber">Update {s.update}</span>
    return s.enabled ? <span className="pill green">Enabled</span> : <span className="pill">Disabled</span>
  }
  if (!entry.configured) return <span className="pill">Available</span>
  const st = status?.state ?? 'configured'
  return st === 'connected' ? <span className="pill green">Connected</span> : st === 'error' ? <span className="pill red">Error</span> : <span className="pill blue">Configured</span>
}

const summaries: Record<string,string> = {
  higgsfield:'Generate cinematic images and videos', meshy:'Turn text and images into 3D models',
  telegram:'Send messages and photos with your bot', discord:'Manage channels and threads with a bot',
  github:'Find code, review pull requests and track issues', figma:'Bring design context into your project',
  elevenlabs:'Create speech and audio', canva:'Find and edit designs',
  firecrawl:'Search and extract web content', 'chrome-devtools':'Inspect pages and measure performance',
  linear:'Track projects and issues', openai:'Search API and SDK documentation',
  stripe:'Look up customers, products and payments', slack:'Search and post in your workspace',
  notion:'Search and edit pages and databases', resend:'Send and manage email',
  monday:'Organize boards, projects and tasks', todoist:'Plan tasks and manage projects',
  'atlassian-rovo':'Work with Jira and Confluence', playwright:'Test websites in a real browser',
  supabase:'Manage projects and databases', vercel:'Inspect builds and deployments'
}

function EntryCard({entry,status,onOpen,onAdd}:{entry:Entry;status?:McpStatus;onOpen:()=>void;onAdd:()=>void}) {
  const skill=entry.type==='skill'
  const item=skill?entry.skill:entry.cfg
  const installed=skill?entry.skill.installed:entry.configured
  const desc=(!skill && summaries[item.id]) || item.description || item.author
  const Icon=installed?Ellipsis:Plus
  return <div className="catalog-row">
    <button className="catalog-info" onClick={onOpen} aria-label={(skill?'Skill ':'MCP server ')+item.name} title={item.name+' — '+desc}>
      <span className={'entry-icon '+(skill?'skill':'mcp')}>
        {skill?<SkillIcon name={entry.skill.icon} size={19}/>:<McpLogo cfg={entry.cfg} size={24}/>}
      </span>
      <span className="catalog-copy"><strong>{item.name}</strong><span>{desc}</span></span>
    </button>
    {status?.state==='error' && <AlertTriangle size={14} color="var(--red)" aria-label="Connection error"/>}
    {status?.state==='connected' && <CheckCircle2 size={14} color="var(--green)" aria-label="Connected"/>}
    <button className="catalog-action" onClick={installed?onOpen:onAdd} aria-label={(installed?'Manage ':'Add ')+item.name}>
      <Icon size={19} strokeWidth={1.7}/>
    </button>
  </div>
}

function DetailDrawer({ entry, status, onClose, onEdit }: { entry: Entry; status?: McpStatus; onClose: () => void; onEdit: (c: McpServerConfig, isNew: boolean) => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => void (e.key === 'Escape' && onClose())
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="scrim drawer-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-label="Details">
        <button className="icon-btn drawer-close" aria-label="Close details" onClick={onClose}>
          <X size={16} />
        </button>
        {entry.type === 'skill' ? <SkillDetail skill={entry.skill} /> : <McpDetail cfg={entry.cfg} configured={entry.configured} status={status} onEdit={onEdit} />}
      </aside>
    </div>
  )
}

function SkillDetail({ skill }: { skill: SkillInfo & { update?: string } }) {
  const project = useStore((s) => s.project)
  const mcp = useStore((s) => s.mcp)
  const [busy, setBusy] = useState(false)
  const pinned = project?.assignedSkills.includes(skill.id) ?? false
  const run = async (fn: () => Promise<unknown>, done?: string): Promise<void> => {
    setBusy(true)
    try {
      await fn()
      await refreshMarketplace()
      if (done) useStore.getState().toast(done)
    } catch (e) {
      useStore.getState().toast(errText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const req = (skill.requires ?? []).map((r) => {
    if (r.startsWith('mcp:')) {
      const id = r.slice(4)
      const ok = mcp.some((m) => m.id === id || m.name.toLowerCase() === id.toLowerCase())
      return { r, ok, hint: ok ? 'MCP server configured — enable it on the agent card (Plug icon).' : `Needs the “${id}” MCP server. Configure it in MCP Servers.` }
    }
    if (r === 'tools' || r === 'shell') return { r, ok: true, hint: 'Needs an agent that can run tools (Claude Code, Codex, Gemini CLI or a tool-capable Ollama model).' }
    return { r, ok: true, hint: '' }
  })
  return (
    <div className="drawer-body">
      <div className="entry-top">
        <span className="entry-icon skill big">
          <SkillIcon name={skill.icon} size={22} />
        </span>
        <div className="entry-title">
          <h2>{skill.name}</h2>
          <span className="muted">
            Skill by {skill.author} · v{skill.version}
          </span>
        </div>
      </div>
      <p>{skill.description}</p>
      <dl className="kv">
        <dt>Call with</dt>
        <dd>${skill.id}</dd>
        <dt>Source</dt>
        <dd title={skill.source}>{skill.source}</dd>
        {skill.path && (
          <>
            <dt>Folder</dt>
            <dd title={skill.path}>{skill.path}</dd>
          </>
        )}
      </dl>
      <div className="row wrap">
        {!skill.installed && (
          <button className="btn sm primary" disabled={busy} onClick={() => void run(() => kq.invoke('skills:install', skill.id), `Installed ${skill.name}`)}>
            <Download size={14} /> Install
          </button>
        )}
        {skill.installed && skill.update && (
          <button className="btn sm primary" disabled={busy} onClick={() => void run(() => kq.invoke('skills:install', skill.id), `Updated ${skill.name} to ${skill.update}`)}>
            <RefreshCw size={14} /> Update to {skill.update}
          </button>
        )}
        {skill.installed && (
          <button className="btn sm ghost" disabled={busy} onClick={() => void run(() => kq.invoke('skills:enable', skill.id, !skill.enabled))}>
            <Power size={14} /> {skill.enabled ? 'Disable' : 'Enable'}
          </button>
        )}
        {skill.installed && project && (
          <button
            className={'btn sm ' + (pinned ? 'primary' : 'ghost')}
            aria-pressed={pinned}
            onClick={() => {
              const st = useStore.getState()
              const p = st.project!
              st.setProject({ ...p, assignedSkills: pinned ? p.assignedSkills.filter((x) => x !== skill.id) : [...p.assignedSkills, skill.id] })
            }}
            data-tip="Pinned skills are listed first in the $ picker of every session in this project"
          >
            <Sparkles size={14} /> {pinned ? 'Pinned to project' : 'Pin to project'}
          </button>
        )}
        {skill.installed && (
          <button className="btn sm danger" disabled={busy} onClick={() => void run(() => kq.invoke('skills:remove', skill.id), `Removed ${skill.name}`)}>
            <Trash2 size={14} /> Remove
          </button>
        )}
      </div>
      {req.length > 0 && (
        <section>
          <h4>Requirements</h4>
          {req.map((x) => (
            <div key={x.r} className="link-warn">
              {x.ok ? <CheckCircle2 size={13} className="ok" /> : <AlertTriangle size={13} />} <code>{x.r}</code> {x.hint}
            </div>
          ))}
        </section>
      )}
      {skill.example && (
        <section>
          <h4>Example</h4>
          <Markdown text={skill.example} wikilinks={false} />
        </section>
      )}
      <section>
        <h4>Instructions passed to the agent</h4>
        <div className="skill-instructions">
          <Markdown text={skill.instructions ?? ''} wikilinks={false} />
        </div>
      </section>
    </div>
  )
}

function McpDetail({ cfg, configured, status, onEdit }: { cfg: McpServerConfig; configured: boolean; status?: McpStatus; onEdit: (c: McpServerConfig, isNew: boolean) => void }) {
  const project = useStore((s) => s.project)
  const sessions = useStore((s) => s.sessions)
  const providers = useStore((s) => s.providers)
  const [busy, setBusy] = useState(false)
  const isDefault = project?.assignedMcp.includes(cfg.id) ?? false
  const github=githubMcp(cfg)
  const remote=remoteEndpoint(cfg)
  const [code,setCode]=useState('')
  const [hasClient,setHasClient]=useState(true)
  const [client,setClient]=useState(cfg.oauthClientId??'')
  const [privateRepos,setPrivate]=useState(false)
  const [loginError,setLoginError]=useState('')
  useEffect(()=>{
    if(!github)return
    void kq.invoke<boolean>('github:configured').then(setHasClient)
    const off=kq.on('github:code',(code:string)=>setCode(code))
    return ()=>{off();void kq.invoke('github:cancel')}
  },[github,cfg.id])
  async function signIn(){
    if(busy)return
    setBusy(true);setLoginError('')
    try{
      let result:McpStatus
      if(github){
        result=await kq.invoke<McpStatus>('github:mcp-login',cfg.id,client,privateRepos)
        setHasClient(true)
      }else{
        await kq.invoke('mcp:save',{...cfg,browserAuth:true,oauthClientId:client.trim()}, {})
        result=await kq.invoke<McpStatus>('mcp:test',cfg.id)
      }
      await refreshMarketplace()
      if(result.state!=='connected')throw Error(result.error||'Sign-in failed')
      useStore.getState().toast(cfg.name+' connected · '+result.tools.length+' tools')
    }catch(e){setLoginError(errText(e))}
    finally{setCode('');setBusy(false)}
  }

  const test = async (): Promise<void> => {
    setBusy(true)
    try {
      const st = await kq.invoke<McpStatus>('mcp:test', cfg.id)
      if (st.state === 'connected') useStore.getState().toast(`${cfg.name}: connected, ${st.tools.length} tools`)
      else useStore.getState().toast(`${cfg.name}: ${st.error ?? 'connection failed'}`, 'error')
    } catch (e) {
      useStore.getState().toast(errText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const remove = async (): Promise<void> => {
    await kq.invoke('mcp:remove', cfg.id)
    const st = useStore.getState()
    if (st.project?.assignedMcp.includes(cfg.id)) st.setProject({ ...st.project, assignedMcp: st.project.assignedMcp.filter((x) => x !== cfg.id) })
    await refreshMarketplace()
    st.toast(`Removed ${cfg.name}`)
  }
  const toggleSession = (sid: string): void => {
    const s = sessions[sid]
    const on = s.mcpServers.includes(cfg.id)
    void kq.invoke('session:update', sid, { mcpServers: on ? s.mcpServers.filter((x) => x !== cfg.id) : [...s.mcpServers, cfg.id] })
  }
  const projectSessions = Object.values(sessions).filter((s) => s.projectId === project?.id)
  const transports = (pid: string): string[] => providers.find((p) => p.id === pid)?.capabilities.mcpTransports ?? []

  return (
    <div className="drawer-body">
      <div className="entry-top">
        <span className="entry-icon mcp big">
          <McpLogo cfg={cfg} size={22} />
        </span>
        <div className="entry-title">
          <h2>{cfg.name}</h2>
          <span className="muted">MCP server by {cfg.author}</span>
        </div>
        {configured && <StatePill entry={{ type: 'mcp', cfg, configured }} status={status} />}
      </div>
      <p>{github?'Connect to GitHub repositories, issues and pull requests.':cfg.description}</p>
      {(github||remote)&&<section className="panel col">
        <h4>Browser sign-in</h4>
        {github?<>
          {!hasClient&&<>
            <p className="hint">One-time setup · Register an OAuth App with Device Flow enabled. Use the public Client ID only.</p>
            <button className="btn sm" onClick={()=>void kq.invoke('shell:open-external','https://github.com/settings/applications/new?name=Kitquen%20Canvas&url=https%3A%2F%2Fgithub.com%2FKITQUEN%2FKitquen-Canvas&callback_url=http%3A%2F%2F127.0.0.1%2F')}>Register on GitHub ↗</button>
            <input className="input" placeholder="Public Client ID" value={client} onChange={e=>setClient(e.target.value.trim())}/>
          </>}
          <label className="row"><input type="checkbox" checked={privateRepos} disabled={busy} onChange={e=>setPrivate(e.target.checked)}/>Include private repositories (repo)</label>
          <span className="hint">Requests read and write access to {privateRepos?'public and private':'public'} repositories. Only assign trusted agents.</span>
          {code&&<strong className="selectable-text">Enter this code on GitHub: {code}</strong>}
        </>:<>
          <span className="hint">Connect via npx mcp-remote. Your browser opens if the service requests OAuth. Public servers may connect directly.</span>
          <details><summary>Registered OAuth client (optional)</summary>
            <input className="input" placeholder="Public Client ID" value={client} onChange={e=>setClient(e.target.value)}/>
          </details>
        </>}
        <button className="btn primary" disabled={busy||(github&&!hasClient&&!client)} onClick={()=>void signIn()}>
          {busy?'Connecting…':github?'Sign in with GitHub':'Connect in browser'}
        </button>
        {github&&busy&&<button className="btn sm" onClick={()=>void kq.invoke('github:cancel')}>Cancel</button>}
        {github&&cfg.githubOAuth&&!busy&&<button className="btn sm" onClick={async()=>{
          await kq.invoke('mcp:save',{...cfg,githubOAuth:false},{})
          await refreshMarketplace()
        }}>Forget OAuth sign-in on this PC</button>}
        {loginError&&<span role="alert" className="banner red">{loginError}</span>}
      </section>}
      {cfg.reference && <div><button className="btn sm ghost" onClick={()=>void kq.invoke('shell:open-external',cfg.reference)}>View source ↗</button></div>}
      {cfg.args?.[1]?.startsWith('mcp-remote@') && <p className="hint">Requires Node.js. The first connection runs mcp-remote via npx and may open your browser for sign-in. Check the service address before granting access.</p>}
      <div className="cmd-preview" aria-label="What Kitquen will run">
        <span className="muted">{cfg.transport === 'stdio' ? 'Runs locally:' : `Connects over ${cfg.transport.toUpperCase()} to:`}</span>
        <code>{cfg.transport === 'stdio' ? [cfg.command, ...(cfg.args ?? [])].join(' ') : cfg.url}</code>
        {!cfg.githubOAuth && !cfg.browserAuth && (cfg.envKeys?.length ?? 0) > 0 && (
          <span className="muted">
            Environment: {cfg.envKeys!.map((k) => (cfg.secretKeys?.includes(k) ? `${k} (stored)` : `${k} (not set)`)).join(', ')}
          </span>
        )}
      </div>
      <div className="row wrap">
        {!configured && (
          <button className="btn sm primary" onClick={() => onEdit({ ...cfg }, true)}>
            <Plus size={14} /> {github?'Use token instead':'Configure…'}
          </button>
        )}
        {configured && (
          <>
            <button className="btn sm primary" disabled={busy} onClick={() => void test()}>
              {busy ? <Loader2 size={14} className="spin" /> : status?.state === 'error' ? <RefreshCw size={14} /> : <Plug size={14} />}
              {status?.state === 'error' ? 'Retry' : 'Test connection'}
            </button>
            <button className="btn sm ghost" onClick={() => onEdit({ ...cfg }, false)}>
              <Pencil size={14} /> Edit
            </button>
            {status?.state === 'connected' && (
              <button className="btn sm ghost" onClick={() => void kq.invoke('mcp:disconnect', cfg.id)}>
                <Unplug size={14} /> Disconnect
              </button>
            )}
            <button className="btn sm danger" onClick={() => void remove()}>
              <Trash2 size={14} /> Remove
            </button>
          </>
        )}
      </div>
      {status?.state === 'error' && (
        <div className="banner red" role="alert">
          <AlertTriangle size={14} /> {status.error}
        </div>
      )}
      {configured && (
        <section>
          <h4>Use in this project</h4>
          <label className="row">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={() => {
                const st = useStore.getState()
                const p = st.project!
                st.setProject({ ...p, assignedMcp: isDefault ? p.assignedMcp.filter((x) => x !== cfg.id) : [...p.assignedMcp, cfg.id] })
              }}
            />
            Enable for new sessions in {project?.name}
          </label>
          {projectSessions.length > 0 && <p className="muted small">Sessions:</p>}
          {projectSessions.map((s) => {
            const ok = transports(s.provider).includes(cfg.transport)
            return (
              <label key={s.id} className="row" data-tip={ok ? undefined : `${s.provider} cannot use ${cfg.transport} MCP servers`}>
                <input type="checkbox" checked={s.mcpServers.includes(cfg.id)} disabled={!ok && !s.mcpServers.includes(cfg.id)} onChange={() => toggleSession(s.id)} />
                {s.name} <span className="muted">· {s.provider}</span>
              </label>
            )
          })}
        </section>
      )}
      {status?.state === 'connected' && (
        <section>
          <h4>Tools ({status.tools.length})</h4>
          <ul className="tool-list">
            {status.tools.map((t) => (
              <li key={t.name}>
                <code>{t.name}</code>
                {t.description && <span className="muted"> — {t.description}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function splitArgs(s: string): string[] {
  const out: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) out.push(m[1] ?? m[2] ?? m[3])
  return out
}
const joinArgs = (a: string[]): string => a.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(' ')

function McpForm({ initial, isNew, onClose, onSaved }: { initial: McpServerConfig; isNew: boolean; onClose: () => void; onSaved: (c: McpServerConfig) => void }) {
  const root = useStore((s) => s.project?.root ?? '')
  const [cfg, setCfg] = useState<McpServerConfig>(initial)
  const [args, setArgs] = useState(joinArgs((initial.args ?? []).map((a) => a.replace('{project}', root))))
  const [env, setEnv] = useState<{ key: string; value: string }[]>((initial.envKeys ?? []).map((key) => ({ key, value: '' })))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const save = async (): Promise<void> => {
    setErr(null)
    if (!cfg.name.trim()) return setErr('Give the server a name.')
    if (cfg.transport === 'stdio' && !cfg.command?.trim()) return setErr('Enter the command to run.')
    if (cfg.transport !== 'stdio' && !/^https?:\/\//.test(cfg.url ?? '')) return setErr('Enter an http(s) URL.')
    setBusy(true)
    try {
      const envKeys = env.map((e) => e.key.trim()).filter(Boolean)
      const secrets: Record<string, string> = {}
      for (const e of env) if (e.key.trim() && e.value) secrets[e.key.trim()] = e.value
      const id = isNew ? (initial.source === 'catalog' ? initial.id : '') : cfg.id
      const useBrowser=!!remoteEndpoint(cfg)&&cfg.browserAuth&&!Object.keys(secrets).length
      const saved = await kq.invoke<McpServerConfig>('mcp:save', { ...cfg, browserAuth:useBrowser, id, args: cfg.transport === 'stdio' ? splitArgs(args) : [], envKeys }, secrets)
      await refreshMarketplace()
      if(githubMcp(saved)&&!saved.githubOAuth&&!saved.secretKeys?.length){
        onSaved(saved)
        return
      }
      const st = await kq.invoke<McpStatus>('mcp:test', saved.id)
      useStore.getState().toast(st.state === 'connected' ? `${saved.name}: connected, ${st.tools.length} tools` : `${saved.name}: ${st.error}`, st.state === 'connected' ? 'info' : 'error')
      onSaved(saved)
    } catch (e) {
      setErr(errText(e))
    } finally {
      setBusy(false)
    }
  }

  const preview = cfg.transport === 'stdio' ? [cfg.command ?? '', ...splitArgs(args)].join(' ') : (cfg.url ?? '')
  return (
    <div className="scrim" style={{ zIndex: 260 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-label="MCP server" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div className="dialog-head">
          <span className="entry-icon mcp"><McpLogo cfg={cfg} size={21}/></span> {isNew ? 'Add MCP server' : `Edit ${initial.name}`}
        </div>
        <div className="dialog-body">
          <label className="field">
            Name
            <input className="input" value={cfg.name} onChange={(e) => setCfg({ ...cfg, name: e.target.value })} autoFocus />
          </label>
          <div className="seg" role="radiogroup" aria-label="Transport">
            {(['stdio', 'http', 'sse'] as const).map((t) => (
              <button key={t} role="radio" aria-checked={cfg.transport === t} onClick={() => setCfg({ ...cfg, transport: t })}>
                {t === 'stdio' ? 'Local command' : t === 'http' ? 'Remote (HTTP)' : 'Remote (SSE)'}
              </button>
            ))}
          </div>
          {cfg.transport === 'stdio' ? (
            <>
              <label className="field">
                Command
                <input className="input mono" placeholder="npx" value={cfg.command ?? ''} onChange={(e) => setCfg({ ...cfg, command: e.target.value })} />
              </label>
              <label className="field">
                Arguments
                <input className="input mono" placeholder="-y @modelcontextprotocol/server-filesystem C:\path" value={args} onChange={(e) => setArgs(e.target.value)} />
              </label>
            </>
          ) : (
            <label className="field">
              URL
              <input className="input mono" placeholder="https://example.com/mcp" value={cfg.url ?? ''} onChange={(e) => setCfg({ ...cfg, url: e.target.value })} />
            </label>
          )}
          {cfg.transport!=='stdio'&&remoteEndpoint(cfg)&&<label className="row">
            <input type="checkbox" checked={!!cfg.browserAuth} onChange={e=>setCfg({...cfg,browserAuth:e.target.checked})}/>
            Sign in via browser using npx mcp-remote (OAuth)
          </label>}
          <div className="field">
            Environment variables / secrets
            <span className="muted small">Values are encrypted with Windows DPAPI and never written to project files. Leave a value empty to keep the stored one.</span>
            {env.map((e, i) => (
              <div key={i} className="row">
                <input className="input mono" style={{ flex: 1 }} placeholder="API_KEY" aria-label="Variable name" value={e.key} onChange={(ev) => setEnv(env.map((x, j) => (j === i ? { ...x, key: ev.target.value } : x)))} />
                <input
                  className="input mono"
                  style={{ flex: 1.4 }}
                  type="password"
                  aria-label={`Value for ${e.key || 'variable'}`}
                  placeholder={initial.secretKeys?.includes(e.key) ? '•••••• stored' : 'value'}
                  value={e.value}
                  onChange={(ev) => setEnv(env.map((x, j) => (j === i ? { ...x, value: ev.target.value } : x)))}
                />
                <button className="icon-btn" aria-label="Remove variable" onClick={() => setEnv(env.filter((_, j) => j !== i))}>
                  <X size={14} />
                </button>
              </div>
            ))}
            <button className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => setEnv([...env, { key: '', value: '' }])}>
              <Plus size={13} /> Add variable
            </button>
          </div>
          <div className="cmd-preview">
            <span className="muted">{cfg.transport === 'stdio' ? 'Kitquen will run this command on your machine:' : 'Kitquen will connect to:'}</span>
            <code>{preview || '—'}</code>
          </div>
          {err && (
            <div className="banner red" role="alert">
              <AlertTriangle size={14} /> {err}
            </div>
          )}
        </div>
        <div className="dialog-foot">
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? <Loader2 size={14} className="spin" /> : <Plug size={14} />} Save & test connection
          </button>
        </div>
      </div>
    </div>
  )
}

function NativeApps({catalog,query,installed}:{catalog:McpServerConfig[];query:string;installed:boolean}) {
  const project = useStore(s=>s.project)
  const sessions = useStore(s=>s.sessions)
  const [connections,setConnections] = useState<Connection[]>([])
  const [current,select] = useState<typeof apps[number]>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const connection = connections.find(c=>c.id===current?.id)
  const [code,setCode]=useState('')
  const [client,setClient]=useState('')
  const [configured,setConfigured]=useState(true)
  useEffect(()=>{
    if(current?.id!=='github' || connection)return
    void kq.invoke<boolean>('github:configured').then(setConfigured).catch(e=>setError(errText(e)))
    const off=kq.on('github:code',(code:string)=>setCode(code))
    return ()=>{off();void kq.invoke('github:cancel').catch(()=>{})}
  },[current?.id,!!connection])
  async function login(){
    setBusy(true);setError('')
    try{await kq.invoke('github:login',client);await refresh()}
    catch(e){setError(errText(e))}
    finally{setBusy(false);setCode('')}
  }
  const refresh = async()=>setConnections(await kq.invoke<Connection[]>('native:list'))
  useEffect(()=>{select(undefined);void refresh().catch(e=>setError(errText(e)))},[project?.id,installed])
  async function change(action:string,...args:unknown[]) {
    setBusy(true)
    setError('')
    try {
      await kq.invoke('native:'+action,current?.id,...args)
      await refresh()
      if (action==='disconnect') select(undefined)
    } catch (e) {setError(errText(e))}
    finally {setBusy(false)}
  }
  const visible = apps.filter(a=>(!installed || connections.some(c=>c.id===a.id)) &&
    [a.name,a.description,a.group].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const logo = (id:string)=><span className="entry-icon mcp"><McpLogo cfg={catalog.find(c=>c.id===id) ?? {id,icon:'server'}} size={24}/></span>
  const agents = Object.values(sessions).filter(s=>s.projectId===project?.id)
  function close(){if(!busy){select(undefined);setError('')}}
  return <>
    {!visible.length && !installed && <p className="muted">No matching apps.</p>}
    {!current && error && <p role="alert">{error}</p>}
    {Array.from(new Set(visible.map(a=>a.group)),group=><section className="catalog-section" key={group}>
      <h2>{group}</h2>
      <div className="catalog-list">{visible.filter(a=>a.group===group).map(a=>{
        const linked = connections.find(c=>c.id===a.id)
        const open = ()=>{select(a);setError('')}
        return <div key={a.id} className="catalog-row">
          <button className="catalog-info" onClick={open}>
            {logo(a.id)}
            <span className="catalog-copy"><strong>{a.name}</strong><span>{a.description}</span></span>
          </button>
          {linked && <span className="muted">{agents.filter(s=>linked.sessions.includes(s.id)).length} sessions</span>}
          <button className="catalog-action" onClick={open} aria-label={(linked?'Manage ':'Connect ')+a.name}>{linked?<Ellipsis size={19}/>:<Plus size={19}/>}</button>
        </div>
      })}</div>
    </section>)}
    {current && <div className="scrim" onMouseDown={e=>{if(e.target===e.currentTarget)close()}} onKeyDown={e=>{if(e.key==='Escape')close()}}>
      <form className="dialog" role="dialog" aria-modal="true" aria-label={current.name}
        onSubmit={e=>{e.preventDefault();if(!connection && !busy)void change('connect',String(new FormData(e.currentTarget).get('token')).trim())}}>
        <div className="dialog-head">{logo(current.id)}{current.name}
          <button className="icon-btn" style={{marginLeft:'auto'}} type="button" aria-label="Close" onClick={close}><X size={16}/></button>
        </div>
        <div className="dialog-body">
          <div>{current.description}. Requests follow the project approval settings.</div>
          {current.example.operation==='generate' && <span className="muted">Your provider may charge credits for generation.</span>}
          {!connection ? <>
            {current.id==='github' && <div className="col">
              {!configured&&<label>GitHub OAuth app client ID · Device Flow enabled<input className="input" placeholder="Public client ID" value={client} onChange={e=>setClient(e.target.value)}/></label>}
              {code&&<strong className="selectable-text">Enter this code on GitHub: {code}</strong>}
              <button type="button" className="btn" disabled={!busy&&!configured&&!client.trim()} onClick={()=>busy?void kq.invoke('github:cancel'):void login()}>{busy?'Cancel sign-in':'Sign in with GitHub'}</button>
              <span className="hint">Public issues only · or enter a personal token below</span>
            </div>}
            <label>{current.credential}<input className="input" style={{width:'100%',marginTop:7}} name="token" disabled={busy} autoFocus autoComplete="off" type="password" required minLength={8}/></label>
            <span className="muted">Encrypted on this computer. Credentials are checked on first use.</span>
          </> : <>
            <strong>Session access {project && '· '+project.name}</strong>
            {!agents.length && <span className="muted">Create a session in a project to grant access.</span>}
            {agents.map(s=><label className="row" key={s.id}>
              <input type="checkbox" disabled={busy} checked={connection.sessions.includes(s.id)}
                onChange={e=>void change('assign',s.id,e.target.checked)}/>{s.name} <span className="muted">{s.provider}</span>
            </label>)}
          </>}
          {error && <span role="alert" style={{color:'var(--red)'}}>{error}</span>}
        </div>
        <div className="dialog-foot">{connection ? <>
          <button className="btn ghost" type="button" disabled={busy} onClick={()=>void change('disconnect')}>Disconnect everywhere</button>
          <button className="btn primary" autoFocus type="button" onClick={close}>Done</button>
        </> : <button className="btn primary" disabled={busy}>Save and choose sessions</button>}</div>
      </form>
    </div>}
  </>
}
