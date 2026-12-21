import { previewFile, type PreviewProject } from './preview'
import { net, BrowserWindow, WebContentsView, session, shell } from 'electron'
import { broadcast } from './bus'

// Browser cards: each card gets an isolated WebContentsView layered over the canvas.
// Pages run sandboxed, without Node.js, without a preload and without access to app IPC.

interface View {
  view: WebContentsView
  attached: boolean
  lastUrl: string
}

const views = new Map<string, View>()
let win: BrowserWindow | null = null

let currentProject:()=>PreviewProject|null=()=>null
const previews=new Set<string>()
function previewPartition(url:string){
  const project=currentProject()
  if(!project||!url.startsWith('kqpreview://'+project.id+'/'))return 'persist:kitquen-browser'
  const {root,id}=project
  const name='preview-'+id
  if(previews.has(name))return name
  const isolated=session.fromPartition(name)
  isolated.setPermissionCheckHandler(()=>false)
  isolated.setPermissionRequestHandler((_wc,permission,cb)=>cb(permission==='fullscreen'))
  isolated.on('will-download',e=>e.preventDefault())
  isolated.webRequest.onBeforeRequest((details,cb)=>cb({cancel:!details.url.startsWith('kqpreview://'+id+'/')&&!/^(data:|blob:|about:blank)/.test(details.url)}))
  isolated.protocol.handle('kqpreview',async req=>{
    try{
      const url=new URL(req.url)
      if(!['GET','HEAD'].includes(req.method)||url.host!==id||currentProject()?.id!==id)
        return new Response(null,{status:403})
      const file=await previewFile(root,decodeURIComponent(url.pathname.slice(1)))
      if(currentProject()?.id!==id)return new Response(null,{status:403})
      const range=req.headers.get('range')
      return await net.fetch(file.url,{method:req.method,headers:range?{Range:range}:{}})
    }catch{return new Response(null,{status:404})}
  })
  previews.add(name)
  return name
}

export function initBrowser(w: BrowserWindow, getProject:()=>PreviewProject|null): void {
  currentProject=getProject
  win = w
  const ses = session.fromPartition('persist:kitquen-browser')
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(['clipboard-sanitized-write', 'fullscreen'].includes(permission)))
}

function normalizeUrl(input: string): string {
  const t = input.trim()
  if (!t) return 'about:blank'
  if(t.startsWith('kqpreview://'))return t
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return t
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(t)) return 'http://' + t
  if (/^[^\s]+\.[^\s]{2,}(\/|$)/.test(t)) return 'https://' + t
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(t)
}

function state(id: string): void {
  const v = views.get(id)
  if (!v) return
  const wc = v.view.webContents
  broadcast('browser:state', {
    id,
    url: wc.getURL(),
    title: wc.getTitle(),
    loading: wc.isLoading(),
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward()
  })
}

export function browserCreate(id: string, url: string): void {
  if (views.has(id) || !win) return
  const view = new WebContentsView({
    webPreferences: {
      partition: previewPartition(url),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false
    }
  })
  view.setBackgroundColor('#ffffff')
  const v: View = { view, attached: false, lastUrl: url }
  views.set(id, v)
  const wc = view.webContents
  wc.setWindowOpenHandler(({ url: u }) => {
    if(/^https?:/i.test(u) || (wc.getURL().startsWith('kqpreview://')&&u.startsWith('kqpreview://')))broadcast('browser:open-request', { from: id, url: u })
    return { action: 'deny' }
  })
  wc.on('will-attach-webview', (e) => e.preventDefault())
  for (const ev of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page', 'page-title-updated'] as const)
    wc.on(ev as 'did-stop-loading', () => state(id))
  wc.on('page-favicon-updated', (_e, favicons) => broadcast('browser:favicon', { id, favicon: favicons[0] }))
  wc.on('did-fail-load', (_e, code, desc, failedUrl, isMain) => {
    if (isMain && code !== -3) broadcast('browser:error', { id, code, description: desc, url: failedUrl })
  })
  wc.on('did-finish-load', () => broadcast('browser:error', { id, code: 0 }))
  void wc.loadURL(normalizeUrl(url)).catch(() => {})
}

export function browserNavigate(id: string, url: string): void {
  void views.get(id)?.view.webContents.loadURL(normalizeUrl(url)).catch(() => {})
}

export function browserCommand(id: string, cmd: 'back' | 'forward' | 'reload' | 'stop' | 'external' | 'devtools'): void {
  const v = views.get(id)
  if (!v) return
  const wc = v.view.webContents
  if (cmd === 'back') wc.navigationHistory.goBack()
  else if (cmd === 'forward') wc.navigationHistory.goForward()
  else if (cmd === 'reload') wc.reload()
  else if (cmd === 'stop') wc.stop()
  else if (cmd === 'devtools') wc.openDevTools({ mode: 'detach' })
  else if (cmd === 'external') {
    const u = wc.getURL()
    if (/^https?:/i.test(u)) void shell.openExternal(u)
  }
}

// bounds are window-content-relative DIPs measured by the renderer; null hides the view
export function browserLayout(id: string, bounds: { x: number; y: number; width: number; height: number } | null, zoom: number): void {
  const v = views.get(id)
  if (!v || !win) return
  if (!bounds || bounds.width < 20 || bounds.height < 20) {
    if (v.attached) {
      win.contentView.removeChildView(v.view)
      v.attached = false
    }
    return
  }
  if (!v.attached) {
    win.contentView.addChildView(v.view)
    v.attached = true
  }
  v.view.setBounds({ x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.round(bounds.width), height: Math.round(bounds.height) })
  const z = Math.max(0.25, Math.min(3, zoom))
  if (Math.abs(v.view.webContents.getZoomFactor() - z) > 0.01) v.view.webContents.setZoomFactor(z)
}

export async function browserSnapshot(id: string): Promise<string | null> {
  const v = views.get(id)
  if (!v || !v.attached) return null
  try {
    const img = await v.view.webContents.capturePage()
    return img.resize({ width: Math.min(800, img.getSize().width) }).toDataURL()
  } catch {
    return null
  }
}

export async function browserSelection(id: string): Promise<{ text: string; url: string; title: string }> {
  const v = views.get(id)
  if (!v) throw new Error('Browser card not found')
  const wc = v.view.webContents
  const text = (await wc.executeJavaScript('String(window.getSelection ? window.getSelection() : "")', true).catch(() => '')) as string
  return { text, url: wc.getURL(), title: wc.getTitle() }
}

export function browserDestroy(id: string): void {
  const v = views.get(id)
  if (!v) return
  if (v.attached && win && !win.isDestroyed()) win.contentView.removeChildView(v.view)
  if (!v.view.webContents.isDestroyed()) v.view.webContents.close()
  views.delete(id)
}

export function closeBrowserCards(): void {
  for (const id of views.keys()) browserDestroy(id)
  win=null
}

export function browserHideAll(): void {
  for (const id of views.keys()) browserLayout(id, null, 1)
}

export async function probeUrl(url: string): Promise<{ ok: boolean; status?: number; error?: string }> {
  try {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 3000)
    const r = await fetch(normalizeUrl(url), { signal: ctl.signal, redirect: 'manual' })
    clearTimeout(t)
    return { ok: true, status: r.status }
  } catch (e) {
    return { ok: false, error: String((e as Error).cause ?? e) }
  }
}

// Read-only, temporary browser for a standalone visit or a daily check.
export async function visit(url: string): Promise<string> {
  const isolated = session.fromPartition('visit-'+crypto.randomUUID())
  isolated.setPermissionRequestHandler((_w,_p,cb)=>cb(false))
  isolated.setPermissionCheckHandler(()=>false)
  isolated.on('will-download',e=>e.preventDefault())
  const view = new WebContentsView({webPreferences:{session:isolated,sandbox:true,contextIsolation:true,nodeIntegration:false}})
  view.setBounds({x:0,y:0,width:1280,height:900})
  const wc = view.webContents
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  const timeout = setTimeout(()=>{if(!wc.isDestroyed()) wc.close()},30000)
  try {
    await wc.loadURL(url)
    await new Promise(resolve=>setTimeout(resolve,1500))
    return await pageText(wc)
  } finally {
    clearTimeout(timeout)
    if (!wc.isDestroyed()) wc.close()
    await isolated.clearStorageData().catch(()=>{})
  }
}

async function pageText(wc: Electron.WebContents): Promise<string> {
  const body = await wc.executeJavaScriptInIsolatedWorld(101,[{code:"document.body?.innerText.slice(0,16000)"}])
  if (!body?.trim()) throw new Error('No readable page content')
  return wc.getURL()+'\n'+body
}

export function currentPage(id:string): string | undefined {
  return views.get(id)?.view.webContents.getURL()
}

export async function useBrowser(id:string, url?:string, label?:string, color='#f2a93b'):Promise<string> {
  const wc = views.get(id)?.view.webContents
  if (!wc) throw new Error('Open this browser card first')
  if (url) await wc.loadURL(url)
  if (label) {
    const clicked = await wc.executeJavaScriptInIsolatedWorld(101,[{code:`(async()=>{
      const targets = [...document.querySelectorAll('a,button,[role="button"]')].filter(el=>el.innerText?.trim()===${JSON.stringify(label)} && el.getClientRects().length)
      if(targets.length!==1) return false
      targets[0].scrollIntoView({block:'center'})
      const rect = targets[0].getBoundingClientRect()
      const pointer = document.createElement('div')
      Object.assign(pointer.style,{position:'fixed',pointerEvents:'none',zIndex:'2147483647',width:'19px',height:'24px',
        left:(rect.x+rect.width/2)+'px',top:(rect.y+rect.height/2)+'px',
        background:${JSON.stringify(/^#[a-f0-9]{6}$/i.test(color)?color:'#f2a93b')},
        clipPath:'polygon(0 0,100% 57%,60% 61%,85% 94%,65% 100%,40% 67%,12% 93%)'})
      document.documentElement.append(pointer)
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
        await pointer.animate([{transform:'translate(-65px,-45px)'},{transform:'translate(0,0)'}],{duration:280,easing:'ease-out'}).finished
      pointer.remove()
      if(!targets[0].isConnected || targets[0].innerText.trim()!==${JSON.stringify(label)}) return false
      targets[0].click()
      return true
    })()`}])
    if (!clicked) throw new Error('Expected exactly one visible link or button matching the label')
  }
  if(url || label) await new Promise(resolve=>setTimeout(resolve,1200))
  return pageText(wc)
}
