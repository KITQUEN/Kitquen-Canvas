import { BrowserWindow, session } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { website } from '@shared/checks'
import type { AgentSession } from '@shared/types'

type Control = {id:string; label:string; href?:string}
type Page = {window:BrowserWindow; controls:Control[]; version:number}
const pages = new Map<string,Page>()

export function closeWeb(id?:string) {
  for(const [key,p] of pages) if(!id || key===id) p.window.destroy()
}

function newPage(s:AgentSession):Page {
  const partition = session.fromPartition('web-'+crypto.randomUUID())
  partition.setPermissionRequestHandler((_w,_p,cb)=>cb(false))
  partition.setPermissionCheckHandler(()=>false)
  partition.on('will-download',e=>e.preventDefault())
  partition.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!/^https?:/i.test(d.url) && d.resourceType==='mainFrame'}))
  const win = new BrowserWindow({width:1100,height:800,autoHideMenuBar:true,show:false,
    title:'Canvas Web · '+s.name, webPreferences:{session:partition,sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false,disableDialogs:true}})
  win.setMenu(null)
  const wc = win.webContents
  const p:Page = {window:win, controls:[], version:0}
  pages.set(s.id,p)
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',(e,url)=>{if(!/^https?:/i.test(url)) e.preventDefault()})
  wc.on('will-redirect',(e,url)=>{if(!/^https?:/i.test(url)) e.preventDefault()})
  wc.on('page-title-updated',e=>e.preventDefault())
  wc.on('did-start-navigation',(_e,_url,_inPlace,main)=>{
    if(main) { p.controls=[]; p.version++ }
  })
  wc.on('did-navigate',(_e,url)=>win.setTitle('Canvas Web · '+s.name+'  —  '+new URL(url).origin))
  wc.on('will-prevent-unload',e=>e.preventDefault())
  win.once('closed',()=>{
    if(pages.get(s.id)===p) pages.delete(s.id)
    void partition.clearStorageData().catch(()=>{})
  })
  win.showInactive()
  return p
}

// Keep element references in an isolated JS world. Only an opaque id and a string
// value cross the boundary. Never evaluate code provided by a model or website.
const definitions = `
  const visible = el => el.isConnected && el.getClientRects().length && getComputedStyle(el).visibility==='visible' && !el.disabled
  const describe = el => {
    const tag=el.tagName.toLowerCase(), type=el.type || ''
    const label=(el.innerText || el.getAttribute('aria-label') || el.placeholder || el.title || el.name || el.querySelector('img')?.alt || '').trim().slice(0,120)
    const href=tag==='a' && /^https?:/i.test(el.href) ? el.href : undefined
    return {label:tag+' '+type+' '+label, href}
  }
`
const snapshot = `(()=>{
  ${definitions}
  const items = new Map()
  globalThis.canvasItems=items
  const controls=[]
  const elements=Array.from(document.querySelectorAll('a[href],button,input,textarea,select,[role=button]')).filter(visible)
  const onscreen=el=>{const r=el.getBoundingClientRect();return r.top<innerHeight && r.bottom>0}
  for(const el of elements.filter(onscreen).concat(elements.filter(el=>!onscreen(el))).slice(0,75)){
    if(el.type==='password' || el.type==='file') continue
    const id=String(items.size+1), data=describe(el)
    items.set(id,{el,signature:JSON.stringify(data)})
    controls.push({id,...data})
  }
  const search=location.hostname==='html.duckduckgo.com'
  const results=search ? Array.from(document.querySelectorAll('.result')).slice(0,12).map(el=>{
    const a=el.querySelector('.result__a')
    if(!a) return ''
    const dest=new URL(a.href)
    const href=dest.searchParams.get('uddg') || dest.href
    const id=Array.from(items).find(([,v])=>v.el===a)?.[0]
    return (id?'['+id+'] ':'')+a.innerText+'\\n'+href.slice(0,600)+'\\n'+(el.querySelector('.result__snippet')?.innerText || '').slice(0,440)
  }).filter(Boolean).join('\\n\\n') : ''
  const lines=results || (document.body?.innerText || '').slice(0,15000)
  const near=scrollY>0 ? Array.from(document.querySelectorAll('p,li,h1,h2,h3,tr,article')).filter(onscreen).map(el=>el.innerText).join('\\n').slice(0,5000) : ''
  return {title:document.title.slice(0,250),controls,search:!!results,text:near ? near+'\\n---\\n'+lines.slice(0,9000) : lines}
})()`

function interaction(a:Record<string,string>) {
  return `(()=>{
    ${definitions}
    const {action,id,text}=${JSON.stringify({action:a.action,id:a.id,text:a.text})}
    if(action==='web_scroll'){scrollBy(0,innerHeight*(${a.direction==='up'?-0.8:0.8}));return}
    const entry=globalThis.canvasItems?.get(id), el=entry?.el
    if(!el || !visible(el) || entry.signature!==JSON.stringify(describe(el))) throw Error('Element changed. Read the page again.')
    el.scrollIntoView({block:'center'})
    if(action==='web_click') {
      if(el.tagName==='A' && el.target && entry.el.href && /^https?:/i.test(el.href)) location.assign(el.href)
      else el.click()
      return
    }
    if(!el.matches('textarea,input') || !['textarea','text','search','url','email','tel'].includes(el.type) ||
       el.readOnly || /password|cc-|one-time-code/i.test(el.autocomplete)) throw Error('Choose a non-sensitive text field.')
    const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto,'value').set.call(el,text)
    el.dispatchEvent(new Event('input',{bubbles:true}))
    el.dispatchEvent(new Event('change',{bubbles:true}))
  })()`
}

export function prepareWeb(s:AgentSession,a:Record<string,string>) {
  if(a.card || !['search','browse','web_read','web_scroll','web_click','web_fill','web_back'].includes(a.action)) return
  const old=pages.get(s.id), version=old?.version
  const query=a.query?.trim()
  if(a.action==='search' && (!query || query.length>500)) throw Error('Enter a search query of up to 500 characters.')
  const url=a.action==='search'?'https://html.duckduckgo.com/html/?q='+encodeURIComponent(query!):a.action==='browse'?website(a.url):undefined
  if(!old && !url) throw Error('No open page. Use search or browse first.')
  const control=old?.controls.find(c=>c.id===a.id)
  if(['web_click','web_fill'].includes(a.action) && !control) throw Error('Unknown control. Read the page again.')
  if(a.action==='web_fill' && (typeof a.text!=='string' || a.text.length>2000)) throw Error('Use up to 2000 characters.')
  if(a.action==='web_scroll' && !['up','down'].includes(a.direction)) throw Error('Choose up or down.')
  if(s.permissionMode==='plan' && ['web_click','web_fill'].includes(a.action)) throw Error('Plan mode is read-only.')
  const current=old?.window.webContents.getURL()
  return {
    detail:['Canvas Web',url || current,control?.label,control?.href].filter(Boolean).join('\n'),
    async run(signal:AbortSignal) {
      signal.throwIfAborted()
      if(pages.get(s.id)!==old || old?.version!==version || old?.window.webContents.getURL()!==current) throw Error('Page changed. Try again.')
      if(s.permissionMode==='plan' && ['web_click','web_fill'].includes(a.action)) throw Error('Plan mode is read-only.')
      const p=old ?? newPage(s)
      const wc=p.window.webContents
      const stop=()=>{if(!p.window.isDestroyed())p.window.destroy()}
      signal.addEventListener('abort',stop,{once:true})
      const timer=setTimeout(stop,30000)
      try {
        if(url) await wc.loadURL(url)
        else if(a.action==='web_back') {
          if(!wc.navigationHistory.canGoBack()) throw Error('No earlier page.')
          wc.navigationHistory.goBack()
        } else if(a.action!=='web_read') {
          await wc.executeJavaScriptInIsolatedWorld(101,[{code:interaction(a)}])
        }
        await delay(a.action==='web_read'?50:850,undefined,{signal})
        while(wc.isLoadingMainFrame()) await delay(100,undefined,{signal})
        const at=wc.getURL(), generation=p.version
        if(!/^https?:/i.test(at)) throw Error('Only HTTP(S) pages are supported.')
        const result=await wc.executeJavaScriptInIsolatedWorld(101,[{code:snapshot}]) as {title:string;controls:Control[];text:string;search:boolean}
        signal.throwIfAborted()
        if(generation!==p.version || wc.getURL()!==at) throw Error('Page changed. Read it again.')
        p.controls=result.controls
        if(result.search) return result.title+'\n'+at+'\n'+result.text
        const rows=p.controls.map(c=>{
          let href=c.href
          if(href && /(^|\.)duckduckgo\.com$/.test(new URL(href).hostname)) href=new URL(href).searchParams.get('uddg') || href
          return '['+c.id+'] '+c.label+' '+(href?.slice(0,400) ?? '')
        })
        return result.title+'\n'+at+'\n'+result.text+'\nControls (id, label, link):\n'+rows.join('\n').slice(0,11000)
      } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort',stop)
      }
    }
  }
}
