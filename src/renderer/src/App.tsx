import { AccessDialog } from './components/AccessDialog'
import type { AccessRequest } from '@shared/types'
import { useEffect, useState } from 'react'
import { ReactFlowProvider } from '@xyflow/react'
import type { AgentSession, AppSettings, IndexProgress, IslandEvent, McpStatus, ProjectState, Room, VaultGraph } from '@shared/types'
import { flushAll, kq, useStore } from './store'
import { Rail } from './components/Rail'
import { Explorer } from './components/Explorer'
import { TitleBar } from './components/TitleBar'
import { Canvas } from './components/Canvas'
import { CommandPalette } from './components/CommandPalette'
import { RoomPicker } from './components/RoomPicker'
import { NewSessionDialog } from './components/NewSessionDialog'
import { SendToDialog } from './components/SendToDialog'
import { ConnectionDialog } from './components/ConnectionDialog'
import { ProvidersPage } from './components/ProvidersPage'
import { GraphView } from './components/GraphView'
import { Marketplace } from './components/Marketplace'
import { SettingsPage } from './components/SettingsPage'
import { EmptyState } from './components/EmptyState'
import { Tooltips } from './components/Tooltips'
import { applyCursorSetting } from './cursors'

export function App() {
  const [requests,setRequests]=useState<AccessRequest[]>([])
  useEffect(()=>{
    const off=kq.on('access:request',(r:AccessRequest)=>setRequests(list=>[...list,r]))
    const done=kq.on('access:done',(id:string)=>setRequests(list=>list.filter(r=>r.id!==id)))
    return ()=>{off();done()}
  },[])
  const project = useStore((s) => s.project)
  const view = useStore((s) => s.view)
  const toasts = useStore((s) => s.toasts)
  const [booted, setBooted] = useState(false)

  useEffect(() => {
    const st = useStore.getState()
    const offs = [
      kq.on('island:pinned', (islandPinned:boolean) => useStore.setState(s=>s.settings ? { settings:{...s.settings,islandPinned} } : {})),
      kq.on('agent:session', (s: AgentSession) => {if(s.projectId===useStore.getState().project?.id) useStore.getState().upsertSession(s)}),
      kq.on('agent:delta', (d: { sessionId: string; messageId: string; delta: string }) => {
        const cur = useStore.getState().sessions[d.sessionId]
        if (!cur) return
        const messages = cur.messages.map((m) => (m.id === d.messageId ? { ...m, text: m.text + d.delta } : m))
        useStore.getState().upsertSession({ ...cur, messages })
      }),
      kq.on('room:update', (r: Room) => {
        if (r.projectId === useStore.getState().project?.id) useStore.setState({ rooms: { ...useStore.getState().rooms, [r.id]: r } })
      }),
      kq.on('vault:error', (message:string)=>useStore.getState().toast('Graf: '+message,'error')),
      kq.on('vault:graph', (g: VaultGraph) => useStore.setState({ graph: g, indexProgress:{} })),
      kq.on('vault:progress', (p: IndexProgress) => useStore.setState({ indexProgress: { ...useStore.getState().indexProgress, [p.vault]: p } })),
      kq.on('mcp:status', (m: McpStatus[]) => useStore.setState({ mcpStatus: m })),
      kq.on('island:events', (e: IslandEvent[]) => useStore.setState({ island: e })),
      kq.on('island:navigate', (t: { sessionId?: string; action?: string }) => navigateTo(t)),
      kq.on('flow:event', (e: { kind: string; reason?: string }) => {
        if (e.kind === 'error') useStore.getState().toast('Flow stopped: ' + e.reason, 'error')
        if (e.kind === 'skipped') useStore.getState().toast('Flow skipped a connection that would loop', 'error')
      }),
      kq.on('browser:open-request', (r: { from: string; url: string }) => window.dispatchEvent(new CustomEvent('kq:open-browser', { detail: r })))
    ]
    void (async () => {
      const settings = await kq.invoke<AppSettings>('settings:get')
      applyCursorSetting(settings.cursor)
      st.set({ settings })
      if (settings.updateRepo) {
        void kq.invoke<{version:string}|null>('updates:check',settings.updateRepo).then(release=>{
          if (release) st.toast('Canvas '+release.version+' available in Settings → Updates')
        }).catch(()=>{}) // Offline startup
      }
      try {
        const r = await kq.invoke<{ project: ProjectState; sessions: AgentSession[] } | null>('project:restore')
        if (r) loadProjectResult(r)
      } catch (e) {
        st.toast(String(e), 'error')
      }
      setBooted(true)
      void refreshProviders()
      void refreshMarketplace()
      kq.invoke<IslandEvent[]>('island:events').then((e) => useStore.setState({ island: e }))
    })()
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        useStore.setState({ paletteOpen: !useStore.getState().paletteOpen })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      offs.forEach((o) => o())
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  // WebContentsView browser cards sit above the DOM; hide them while any overlay is open.
  const otherOverlay = useStore((s) => s.paletteOpen || !!s.roomPicker || s.projectMenuOpen || !!s.newSession || !!s.sendDraft || !!s.editingConnection || s.view !== 'canvas')
  const overlay = otherOverlay || requests.length>0
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('kq:overlay', { detail: overlay }))
  }, [overlay])

  return (
    <ReactFlowProvider>
      <div className="app">
        <TitleBar />
        <Rail />
        <Explorer key={project?.id}/>
        <main className="main" aria-label="Workspace">
          {!booted ? null : !project ? (
            <EmptyState />
          ) : (
            <>
              <Canvas key={project.activeBoardId} hidden={view !== 'canvas'} />
              {view === 'graph' && <GraphView />}
              {view === 'providers' && <ProvidersPage />}
              {view === 'marketplace' && <Marketplace />}
              {view === 'settings' && <SettingsPage />}
            </>
          )}
          {booted && !project && view !== 'canvas' && (
            <>
              {view === 'providers' && <ProvidersPage />}
              {view === 'marketplace' && <Marketplace />}
              {view === 'settings' && <SettingsPage />}
            </>
          )}
        </main>
      </div>
      <CommandPalette />
      <NewSessionDialog />
      <RoomPicker/>
      <SendToDialog />
      <ConnectionDialog />
      {requests[0]&&<AccessDialog key={requests[0].id} request={requests[0]}/>}
      <Tooltips />
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={'toast ' + (t.kind ?? '')}>
            {t.text}
          </div>
        ))}
      </div>
    </ReactFlowProvider>
  )
}

function clearWorkspace() {
  useStore.setState({project:null, roomPicker:null, sessions:{}, rooms:{}, view:'canvas', graph:{nodes:[],edges:[],unresolved:[],version:0},
    graphFocus:null,indexProgress:{},pendingAttach:{},focus:null,flyTo:null,editingConnection:null,newSession:null,sendDraft:null,paletteOpen:false})
}

async function prepareSwitch() {
  const {project,sessions}=useStore.getState()
  if(project && (Object.values(sessions).some(s=>s.state==='running') || project.boards.some(b=>b.cards.some(c=>c.kind==='terminal')))){
    if(!window.confirm('Closing this project stops running agents and terminals. Continue?')) return false
  }
  await flushAll()
  return true
}

export async function closeProject() {
  try {
    if(!await prepareSwitch()) return
    await kq.invoke('project:close')
    clearWorkspace()
    useStore.setState({settings:await kq.invoke<AppSettings>('settings:get')})
  } catch(e) {useStore.getState().toast(String(e),'error')}
}

export async function createProject(name:string) {
  const parent=await kq.invoke<string|null>('dialog:pick-folder','Choose where to create '+name)
  if(!parent || !await prepareSwitch()) return false
  loadProjectResult(await kq.invoke('project:create',parent,name))
  useStore.setState({settings:await kq.invoke<AppSettings>('settings:get')})
  return true
}

export function loadProjectResult(r: { project: ProjectState; sessions: AgentSession[] }): void {
  const sessions: Record<string, AgentSession> = {}
  for (const s of r.sessions) sessions[s.id] = s
  clearWorkspace()
  useStore.setState({ project: r.project, sessions, view: 'canvas', graph: { nodes: [], edges: [], unresolved: [], version: 0 } })
  void kq.invoke<VaultGraph>('vault:graph').then((g) => g.version && useStore.getState().project?.id===r.project.id && useStore.setState({ graph: g }))
  void kq.invoke<Room[]>('room:list', r.project.id).then((list) => useStore.getState().project?.id===r.project.id && useStore.setState({ rooms: Object.fromEntries(list.map((x) => [x.id, x])) }))
}

export async function openProjectFolder(root?: string): Promise<void> {
  const st = useStore.getState()
  const dir = root ?? (await kq.invoke<string | null>('dialog:pick-folder'))
  if (!dir) return
  try {
    // Save pending note and layout edits of the current project before switching away from it.
    if(!await prepareSwitch()) return
    loadProjectResult(await kq.invoke('project:open', dir))
    const settings = await kq.invoke<AppSettings>('settings:get')
    st.set({ settings })
  } catch (e) {
    st.toast(String((e as Error).message ?? e), 'error')
  }
}

export async function refreshProviders(): Promise<void> {
  useStore.setState({ providersLoading: true })
  try {
    useStore.setState({ providers: await kq.invoke('providers:detect') })
  } finally {
    useStore.setState({ providersLoading: false })
  }
}

export async function refreshMarketplace(): Promise<void> {
  const [skills, mcp, mcpStatus] = await Promise.all([kq.invoke('skills:list'), kq.invoke('mcp:list'), kq.invoke('mcp:status')])
  useStore.setState({ skills: skills as never, mcp: mcp as never, mcpStatus: mcpStatus as never })
}

// Jump to the card that hosts a session (used by Kitquen Island and the palette).
export function navigateTo(t: { sessionId?: string; action?: string; cardId?: string }): void {
  const st = useStore.getState()
  if (t.action === 'graph') return st.set({ view: 'graph' })
  const p = st.project
  if (!p) return
  for (const b of p.boards) {
    const c = b.cards.find((x) => (t.cardId ? x.id === t.cardId : x.kind === 'agent' && x.sessionId === t.sessionId))
    if (c) {
      useStore.setState({ view: 'canvas', project: { ...p, activeBoardId: b.id }, flyTo: { cardId: c.id, n: Date.now() } })
      if (t.action === 'stop' && t.sessionId) void kq.invoke('session:cancel', t.sessionId)
      return
    }
  }
  if(t.sessionId && st.sessions[t.sessionId]?.projectId===p.id) {
    if(t.action==='stop') {void kq.invoke('session:cancel',t.sessionId);return}
    useStore.setState({view:'canvas',focus:null})
    window.dispatchEvent(new CustomEvent('kq:restore-agent',{detail:t.sessionId}))
    return
  }
  st.toast('That session is no longer on a board')
}
