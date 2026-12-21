import { answerAccess } from './access-request'
import { previewLink } from './preview'
import { checkUpdate, installUpdate } from './updates'
import { githubMcp } from '@shared/mcp-auth'
import { setSecret } from './marketplace'
import { githubLogin, cancelLogin, canvasGitHubClientId } from './github-login'
import { connections, connect, disconnect, assign } from './apps'
import { installMedia, mediaPreview, releaseMedia } from './media'
import { app, Tray, nativeImage, BrowserWindow, dialog, ipcMain, Menu, shell, nativeTheme, clipboard, protocol, session } from 'electron'
import { saveCode, setToolOwner } from './tools'
import { islandWindow, sizeIsland } from './island'
import { startChecks, addCheck } from './schedule'
import { join, isAbsolute } from 'node:path'
import { existsSync, statSync, mkdirSync } from 'node:fs'
import type { AppSettings, Note, ProjectState, ProviderId, SendOptions, McpServerConfig, VoiceModelId } from '@shared/types'
import { getSettings, loadNote, loadProject, saveNote, saveProject, updateSettings, newBoard, dataDir } from './store'
import { listDir, readFileContent, unwatchFile, watchFile, watchProjectTree } from './files'
import { shutdownTerminals, ptyKill, ptyKillAll, ptyResize, ptyStart, ptyStatus, ptyWrite } from './pty'
import { configureGrok } from './agents/grok'
import { cliAdapters } from './agents/cli-adapters'
import { detectOllama, probeOllama } from './agents/ollama'
import { desktopSources, desktopStatus, revokeDesktop, shareDesktop } from './desktop'
import { closeWeb } from './agent-web'
import { sessions, composeTurn } from './agents/sessions'
import { getGraph, noteDetail, setVaults, getChunk, stopVault } from './vault/vault'
import { setFlowProject, handoffText } from './flows'
import { activity, broadcast } from './bus'
import {
  closeBrowserCards, browserCommand, browserCreate, browserDestroy, browserLayout, browserNavigate, browserSelection, browserSnapshot, initBrowser, probeUrl, browserHideAll
} from './browser'
import {
  installCatalogSkill, installSkill, listSkills, removeSkill, setSkillEnabled, listMcp, mcpCatalog, mcpStatuses, removeMcp, saveMcp, testMcp, disconnectMcp, closeAllMcp
} from './marketplace'
import { handleImageScheme, imageScheme, saveImage } from './attachments'
import { downloadVoiceModel, handleModelScheme, modelScheme, pauseAllVoiceDownloads, pauseVoiceModel, removeVoiceModel, voiceStates } from './voice'
import { prepareRoomRemoval, addRoomChats, createRoom, deleteRoom, getMemory, listRooms, pauseRoom, postToRoom, resumeRoom, setMemory, stopAllRooms, stopRoom, updateRoom } from './rooms'
import { endIslandDrag, initIslandDisplayHandling, moveIsland, setIslandPinned } from './island'

app.setName('Kitquen Canvas')
if (process.platform === 'win32') app.setAppUserModelId('com.kitquen.canvas')
nativeTheme.themeSource = 'dark'

protocol.registerSchemesAsPrivileged([imageScheme(), modelScheme(), {scheme:'kqpreview',privileges:{standard:true,secure:true,stream:true,supportFetchAPI:true,corsEnabled:true}}, {scheme:'kqmedia',privileges:{standard:true,secure:true,stream:true,supportFetchAPI:true}}])
let flushDone: ((r?: { ok: boolean; error?: string }) => void) | null = null
let mainWindow: BrowserWindow | null = null
let project: ProjectState | null = null
const preloadPath = join(__dirname, '../preload/index.js')

let tray:Tray|null=null
let quitRequested=false
function ensureTray():void{
  if(tray)return
  const icon=nativeImage.createFromPath(join(app.getAppPath(),'resources','icon.png')).resize({width:24,height:24})
  const open=()=>handlers['window:focus-main']()
  tray=new Tray(icon)
  tray.setToolTip('Kitquen Canvas')
  tray.on('click',open)
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'Open Kitquen Canvas',click:open},
    {type:'separator'},
    {label:'Quit Kitquen Canvas',click:()=>app.quit()}
  ]))
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#141518',
    title: 'Kitquen Canvas',
    icon: join(app.getAppPath(), 'resources', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#141518', symbolColor: '#c9c7c2', height: 40 },
    webPreferences: { preload: preloadPath, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false }
  })
  setToolOwner(mainWindow)
  mainWindow.webContents.on('context-menu',(event,params)=>{
    if(!params.selectionText || !params.editFlags.canCopy || !mainWindow)return
    event.preventDefault()
    Menu.buildFromTemplate([{role:'copy',label:'Copy selection'}]).popup({window:mainWindow})
  })
  Menu.setApplicationMenu(null)
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', event => event.preventDefault())
  mainWindow.webContents.on('will-redirect', event => event.preventDefault())
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  initBrowser(mainWindow,()=>project)
  // Surface renderer warnings/errors in the main log (useful for support and dev).
  mainWindow.webContents.on('console-message', (e) => {
    const ev = e as unknown as { level: string | number; message: string; sourceId?: string; lineNumber?: number }
    if (ev.level === 'warning' || ev.level === 'error' || (typeof ev.level === 'number' && ev.level >= 2))
      console.log(`[renderer:${ev.level}] ${ev.message} (${ev.sourceId ?? ''}:${ev.lineNumber ?? ''})`)
  })
  mainWindow.webContents.on('render-process-gone', (_e, d) => console.log('[renderer gone]', d.reason))
  // Give the renderer a moment to flush pending note/layout saves before the window goes away.
  let flushed = false
  mainWindow.on('close', (e) => {
    if (flushed || !mainWindow) return
    e.preventDefault()
    if (flushDone) return
    if(!quitRequested && !getSettings().quitOnClose){
      ensureTray()
      mainWindow.hide()
      mainWindow.webContents.send('app:flush')
      return
    }
    let timer: NodeJS.Timeout | undefined
    const done = (r?: { ok: boolean; error?: string }): void => {
      if (flushed || !mainWindow) return
      clearTimeout(timer)
      flushDone = null
      if (r && !r.ok) {
        mainWindow.show()
        // Something could not be saved: let the user decide instead of silently losing it.
        const choice = dialog.showMessageBoxSync(mainWindow, {
          type: 'warning',
          title: 'Unsaved changes',
          message: 'Some changes could not be saved.',
          detail: (r.error ?? 'Unknown error') + '\n\nKeep the window open to copy your text, or close and lose these changes.',
          buttons: ['Keep window open', 'Close anyway'],
          defaultId: 0,
          cancelId: 0
        })
        if (choice === 0) {quitRequested=false;return}
      }
      flushed = true
      mainWindow.close()
    }
    flushDone = done
    console.log('[close] flushing renderer state')
    if(mainWindow.webContents.isCrashed())return done()
    mainWindow.webContents.send('app:flush')
    timer = setTimeout(() => done(), 4000) // a hung renderer must not block closing forever
  })
  mainWindow.on('closed', () => {
    mainWindow = null
    shutdown()
  })
}

function leaveProject():void {
  project=null
  setFlowProject(null)
  revokeDesktop()
  closeWeb()
  stopAllRooms()
  void sessions.cancelAll()
  ptyKillAll()
  watchProjectTree(null)
  stopVault()
}

function openProject(root: string): { project: ProjectState; sessions: ReturnType<typeof sessions.list> } {
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error('Folder not found: ' + root)
  const next = loadProject(root)
  if(project && project.id!==next.id) leaveProject()
  project = next
  const s = getSettings()
  updateSettings({ lastProjectRoot: root, recentProjects: [root, ...s.recentProjects.filter((r) => r.toLowerCase() !== root.toLowerCase())].slice(0, 10) })
  watchProjectTree(root)
  setVaults({ id: project.id, name: project.name }, project.vaults)
  setFlowProject(project)
  startChecks(()=>project)
  const list = sessions.loadProject({ id: project.id, name: project.name, root:project.root })
  return { project, sessions: list }
}

type Handler = (...args: any[]) => unknown
const handlers: Record<string, Handler> = {
  // app / settings
  'updates:check': checkUpdate,
  'updates:install': installUpdate,
  'app:info': () => ({ version: app.getVersion(), packaged: app.isPackaged, platform: process.platform, pty: ptyStatus(), dataDir: dataDir() }),
  'settings:get': () => getSettings(),
  'settings:set': (patch: Partial<AppSettings>) => updateSettings(patch),
  'check:add': addCheck,
  'check:remove': (id:string, job:string) => sessions.update(id,{checks:sessions.get(id)?.checks?.filter(j=>j.id!==job)}),
  'code:save': saveCode,
  'clipboard:write': (t: string) => clipboard.writeText(t),
  'clipboard:read': () => clipboard.readText(),
  'shell:open-path': (p: string) => shell.openPath(p),
  'shell:show-item': (p: string) => shell.showItemInFolder(p),
  'shell:open-external': (u: string) => (/^https?:/i.test(u) ? shell.openExternal(u) : undefined),
  'dialog:pick-folder': async (title?: string) => {
    const r = await dialog.showOpenDialog(mainWindow!, { title: title ?? 'Open Project Folder', properties: ['openDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  },
  'dialog:pick-file': async () => {
    const r = await dialog.showOpenDialog(mainWindow!, { properties: ['openFile'] })
    return r.canceled ? null : r.filePaths[0]
  },
  'window:close': () => mainWindow?.close(),
  'window:focus-main': () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  },

  // project
  'project:close': () => {
    updateSettings({lastProjectRoot:undefined})
    leaveProject()
  },
  'project:create': (parent:string,name:string) => {
    const folder=name.trim()
    if(!isAbsolute(parent) || !statSync(parent).isDirectory() || !folder || folder.length>120 ||
        /[<>:"/\\|?*\x00-\x1f]|\.$/.test(folder) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(folder))
      throw Error('Choose a valid Windows folder name and location.')
    const root=join(parent,folder)
    if(existsSync(root)) throw Error('This folder already exists. Use Open project or choose a new name.')
    mkdirSync(root)
    return openProject(root)
  },
  'project:open': (root: string) => openProject(root),
  'project:restore': () => {
    const root = getSettings().lastProjectRoot
    if (root && existsSync(root)) return openProject(root)
    return null
  },
  'project:save': (p: ProjectState) => {
    // Saves for a project that is no longer active (pending edits during a switch) are still written.
    if (!project || p.id !== project.id) return saveProject(p)
    const remaining=new Set(p.boards.flatMap(b=>b.cards.flatMap(c=>c.kind==='agent'?[c.sessionId]:[])))
    for(const b of project.boards) for(const card of b.cards) {
      if(card.kind==='agent' && !remaining.has(card.sessionId)) {
        revokeDesktop(card.sessionId)
        closeWeb(card.sessionId)
        sessions.remove(card.sessionId)
      }
    }
    project = p
    saveProject(p)
    setFlowProject(p)
  },
  'project:new-board': (name: string) => newBoard(name),
  'project:set-vaults': (vaults: string[]) => {
    if (!project) return
    project.vaults = vaults
    saveProject(project)
    setVaults({ id: project.id, name: project.name }, vaults)
  },
  'voice:states': () => voiceStates(),
  'voice:download': (id: VoiceModelId) => void downloadVoiceModel(id),
  'voice:pause': (id: VoiceModelId) => pauseVoiceModel(id),
  'voice:remove': (id: VoiceModelId) => removeVoiceModel(id),
  'attach:save': (name: string, mime: string, bytes: Uint8Array) => saveImage(name, mime, bytes),
  'note:load': (noteId: string) => (project ? loadNote(project.id, noteId) : null),
  'note:save': (projectId: string, note: Note) => saveNote(projectId, note),
  'app:flushed': (r?: { ok: boolean; error?: string }) => {
    console.log('[close] renderer flushed', r?.ok === false ? 'with errors: ' + r.error : '')
    if(!flushDone && r?.ok===false && mainWindow){
      handlers['window:focus-main']()
      void dialog.showMessageBox(mainWindow,{type:'warning',message:'Could not save your changes.',detail:r.error})
    }
    flushDone?.(r)
  },

  // files
  'fs:list': (dir: string) => listDir(dir),
  'fs:read': async (p: string) => {
    const preview=await mediaPreview(project?.root,p).catch(()=>undefined)
    return preview?{...await readFileContent(p),...preview}:readFileContent(p)
  },
  'media:release': releaseMedia,
  'fs:watch': (p: string) => watchFile(p),
  'fs:unwatch': (p: string) => unwatchFile(p),
  'fs:is-dir': (p: string) => existsSync(p) && statSync(p).isDirectory(),

  // terminal
  'pty:start': (id: string, cwd: string, cols: number, rows: number, command?: string) => ptyStart(id, cwd, cols, rows, command),
  'pty:write': (id: string, data: string) => ptyWrite(id, data),
  'pty:resize': (id: string, cols: number, rows: number) => ptyResize(id, cols, rows),
  'pty:kill': (id: string) => ptyKill(id),

  // providers + sessions
  'providers:detect': async () => {
    const res = await Promise.all([cliAdapters.claude.detect(), cliAdapters.codex.detect(), cliAdapters.antigravity.detect(), cliAdapters.gemini.detect(), cliAdapters.grok.detect(), detectOllama()])
    return res
  },
  'grok:key':configureGrok,
  'providers:detect-one': async (id: ProviderId) => (id === 'ollama' ? detectOllama() : cliAdapters[id].detect()),
  'ollama:test': () => probeOllama(),
  'session:create': async (p: { computerAccess?: boolean; provider: ProviderId; name: string; cwd: string; model: string }) => {
    if (!project) throw new Error('Open a project first')
    if(!isAbsolute(p.cwd) || !existsSync(p.cwd) || !statSync(p.cwd).isDirectory()) throw Error('Choose an existing working folder.')
    if(p.computerAccess===true) {
      const current=project.id
      const {response}=await dialog.showMessageBox(mainWindow!,{
        type:'warning',message:'Enable experimental computer access for '+p.name+'?',
        detail:'This session can request files and run PowerShell outside its working folder using your Windows account. Results may be shared with '+p.provider+'. Project approval settings apply to Canvas tool requests. This choice persists until revoked.',
        buttons:['Cancel','Enable access'],defaultId:0,cancelId:0
      })
      if(response!==1 || project?.id!==current) throw Error('Computer access cancelled.')
    }
    return sessions.create({ ...p, projectId: project.id, mcpServers: [...(project.assignedMcp ?? [])] })
  },
  'access:answer':answerAccess,
  'desktop:sources': () => desktopSources(),
  'desktop:status': (id:string) => desktopStatus(id),
  'desktop:share': (id:string,source:string) => shareDesktop(id,source,()=>!!project && sessions.get(id)?.projectId===project.id),
  'desktop:revoke': (id:string) => { revokeDesktop(id); return sessions.cancel(id) },
  'session:revoke-computer': (id:string)=>sessions.revokeComputer(id),
  'session:get': (id: string) => sessions.get(id) ?? null,
  'session:list': () => (project ? sessions.list(project.id) : []),
  'session:update': (id: string, patch: object) => sessions.update(id, patch),
  'session:send': (id: string, opts: SendOptions) => sessions.send(id, opts),
  'room:list': (projectId: string) => listRooms(projectId),
  'room:create': (projectId: string, init: Parameters<typeof createRoom>[1]) => createRoom(projectId, init),
  'room:add-chats': (id:string, add:Parameters<typeof addRoomChats>[2])=>addRoomChats(project,id,add),
  'room:update': (id: string, patch: Parameters<typeof updateRoom>[1]) => updateRoom(id, patch),
  'room:delete': (id: string) => deleteRoom(id),
  'room:post': (id: string, text: string, context?:Parameters<typeof postToRoom>[2]) => postToRoom(id, text,context),
  'room:pause': (id: string) => pauseRoom(id),
  'room:resume': (id: string) => resumeRoom(id),
  'room:stop': (id: string) => stopRoom(id),
  'room:memory:get': (projectId: string) => getMemory(projectId),
  'room:memory:set': (projectId: string, text: string) => setMemory(projectId, text),
  'session:cancel': (id: string) => sessions.cancel(id),
  'context:compose': (provider: ProviderId, model: string, opts: SendOptions) => composeTurn({ provider, model, mcpServers: [] }, opts),
  'session:delete': (id:string) => {
    const s=sessions.get(id)
    if(!project || !s || s.projectId!==project.id)throw Error('Session no longer available.')
    const detach=prepareRoomRemoval(project.id,id)
    const grants=connections(project.id).filter(c=>c.sessions.includes(id))
    const boards=project.boards.map(b=>{
      const removed=new Set(b.cards.flatMap(c=>c.kind==='agent'&&c.sessionId===id?[c.id]:[]))
      return {...b,cards:b.cards.filter(c=>!removed.has(c.id)),
        connections:b.connections.filter(edge=>!removed.has(edge.from)&&!removed.has(edge.to))}
    })
    sessions.deletePermanently(id,project.id)
    revokeDesktop(id)
    closeWeb(id)
    project={...project,boards}
    saveProject(project)
    setFlowProject(project)
    detach()
    for(const grant of grants)assign(grant.id,s,false)
    return project
  },
  'session:close': (id: string) => { revokeDesktop(id); closeWeb(id); sessions.remove(id) },
  'handoff:compose': (fromSession: string | null, text: string, instruction: string, includeGitDiff: boolean) =>
    fromSession ? handoffText({ instruction, includeGitDiff }, fromSession, text) : `${instruction.trim()}\n\n${text}`.trim(),

  // vault
  'vault:graph': () => getGraph(),
  'vault:refresh': () => {
    if(project) setVaults(project,project.vaults)
  },
  'vault:note': (p: string) => noteDetail(p),
  'vault:chunk': (p: string, heading?: string) => getChunk(p, heading),

  // browser
  'browser:preview':(href:string)=>previewLink(project,href),
  'browser:create': (id: string, url: string) => browserCreate(id, url),
  'browser:navigate': (id: string, url: string) => browserNavigate(id, url),
  'browser:command': (id: string, cmd: Parameters<typeof browserCommand>[1]) => browserCommand(id, cmd),
  'browser:layout': (id: string, b: Parameters<typeof browserLayout>[1], zoom: number) => browserLayout(id, b, zoom),
  'browser:snapshot': (id: string) => browserSnapshot(id),
  'browser:selection': (id: string) => browserSelection(id),
  'browser:destroy': (id: string) => browserDestroy(id),
  'browser:hide-all': () => browserHideAll(),
  'browser:probe': (url: string) => probeUrl(url),

  'github:configured':()=>!!(process.env.KITQUEN_GITHUB_CLIENT_ID||getSettings().githubClientId||canvasGitHubClientId),
  'github:mcp-login':async (id:string,client:string,privateRepos:boolean)=>{
    const current=()=>listMcp().find(c=>c.id===id)??mcpCatalog().find(c=>c.id===id)
    const cfg=current()
    if(!cfg||!githubMcp(cfg))throw Error('Use the official GitHub MCP endpoint.')
    await githubLogin(code=>mainWindow?.webContents.send('github:code',code),client.trim()||getSettings().githubClientId||'',(token,clientId)=>{
      const latest=current()
      if(!latest||!githubMcp(latest)||latest.url!==cfg.url)throw Error('GitHub endpoint changed. Try again.')
      if(!process.env.KITQUEN_GITHUB_CLIENT_ID)updateSettings({githubClientId:clientId})
      setSecret('github-oauth:'+id+':token',token)
      saveMcp({...latest,githubOAuth:true,browserAuth:false},{})
    },privateRepos===true)
    return testMcp(id)
  },
  'github:login':(client:string)=>githubLogin(code=>mainWindow?.webContents.send('github:code',code),client||getSettings().githubClientId||''),
  'github:cancel':cancelLogin,
  'native:list': () => connections(project?.id),
  'native:connect': connect,
  'native:disconnect': disconnect,
  'native:assign': (id:string,sid:string,on:boolean) => {
    const s = sessions.get(sid)
    if (!s || s.projectId!==project?.id) throw new Error('Session unavailable')
    assign(id,s,on)
  },
  // marketplace
  'skills:list': () => listSkills(),
  'skills:install': (id: string) => installCatalogSkill(id),
  'skills:import': async () => {
    const r = await dialog.showOpenDialog(mainWindow!, { title: 'Import skill folder (with SKILL.md)', properties: ['openDirectory'] })
    if (r.canceled) return null
    return installSkill(r.filePaths[0], r.filePaths[0])
  },
  'skills:enable': (id: string, on: boolean) => setSkillEnabled(id, on),
  'skills:remove': (id: string) => removeSkill(id),
  'mcp:catalog': () => mcpCatalog(),
  'mcp:list': () => listMcp(),
  'mcp:status': () => mcpStatuses(),
  'mcp:save': (cfg: McpServerConfig, secrets: Record<string, string>) => saveMcp(cfg, secrets),
  'mcp:remove': (id: string) => removeMcp(id),
  'mcp:test': (id: string) => testMcp(id),
  'mcp:disconnect': (id: string) => disconnectMcp(id),

  // island
  'island:size': sizeIsland,
  'island:events': () => activity.list(),
  'island:pin': (on: boolean) => { setIslandPinned(on, preloadPath, mainWindow); broadcast('island:pinned',on) },
  'island:move': (dx: number, dy: number) => moveIsland(dx, dy),
  'island:drag-end': () => endIslandDrag(),
  'island:activate': (target: { sessionId?: string; action?: string }) => {
    handlers['window:focus-main']()
    mainWindow?.webContents.send('island:navigate', target)
  }
}

ipcMain.handle('kq', async (_e, channel: string, ...args: unknown[]) => {
  if (_e.senderFrame !== _e.sender.mainFrame || typeof channel !== 'string' || !Object.hasOwn(handlers,channel))
    throw new Error('Invalid request')
  if (_e.sender !== mainWindow?.webContents) {
    const overlayAction = channel.startsWith('island:') || channel === 'session:cancel'
    if (_e.sender !== islandWindow()?.webContents || !overlayAction) throw new Error('Main window required')
  }
  const h = handlers[channel]
  if (!h) throw new Error('Unknown channel ' + channel)
  return h(...args)
})

const single = app.requestSingleInstanceLock()
if (!single) app.quit()
else {
  app.on('second-instance', () => handlers['window:focus-main']())
  app.whenReady().then(() => {
    installMedia(()=>project?.root)
    handleImageScheme()
    handleModelScheme()
    // Main window: microphone for voice input, clipboard and fullscreen. Everything else is denied.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) => {
      if (permission === 'media') {
        const types = (details as { mediaTypes?: string[] }).mediaTypes ?? []
        return cb(types.length > 0 && types.every((t) => t === 'audio'))
      }
      cb(['clipboard-sanitized-write', 'fullscreen'].includes(permission))
    })
    createWindow()
    initIslandDisplayHandling()
    if (getSettings().islandPinned) setIslandPinned(true, preloadPath, mainWindow)
  })
}

// Only begin teardown after the save handshake and the user's decision on errors.
let closing=false
function shutdown():void {
  if(closing || mainWindow)return
  closing=true
  tray?.destroy()
  tray=null
  project=null
  const cleanup=[
    cancelLogin, revokeDesktop, closeWeb, stopAllRooms, pauseAllVoiceDownloads,
    ()=>sessions.cancelAll(), shutdownTerminals, stopVault, ()=>watchProjectTree(null),
    closeBrowserCards, closeAllMcp, ()=>islandWindow()?.destroy()
  ]
  // A stalled external tool must not keep a windowless Canvas alive.
  const deadline=setTimeout(()=>app.exit(0),4500)
  deadline.unref()
  void Promise.allSettled(cleanup.map(fn=>Promise.resolve().then(()=>fn()))).then(results=>{
    for(const result of results) if(result.status==='rejected')console.warn('[shutdown]',result.reason)
    app.quit()
  })
}
app.on('window-all-closed',shutdown)
app.on('before-quit',event=>{
  if(!mainWindow || closing)return
  event.preventDefault()
  quitRequested=true
  mainWindow.close()
})
