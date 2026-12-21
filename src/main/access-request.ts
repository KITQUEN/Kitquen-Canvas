import {randomUUID} from 'node:crypto'
import type {BrowserWindow} from 'electron'
import type {AccessRequest} from '@shared/types'

const waiting=new Map<string,(choice?:string)=>void>()

export function answerAccess(id:string,choice?:string){
  waiting.get(id)?.(choice)
}

export function askAccess(win:BrowserWindow|undefined,request:Omit<AccessRequest,'id'>,signal:AbortSignal){
  signal.throwIfAborted()
  if(!win||win.isDestroyed())throw Error('Canvas window unavailable.')
  return new Promise<string>((resolve,reject)=>{
    const id=randomUUID()
    const stop=()=>finish()
    const timeout=setTimeout(stop,180000)
    function finish(choice?:string){
      if(!waiting.delete(id))return
      clearTimeout(timeout)
      signal.removeEventListener('abort',stop)
      win?.removeListener('closed',stop)
      if(win&&!win.isDestroyed())win.webContents.send('access:done',id)
      if(choice && typeof choice==='string')resolve(choice)
      else reject(Error('Access denied or request expired.'))
    }
    waiting.set(id,finish)
    win.once('closed',stop)
    signal.addEventListener('abort',stop,{once:true})
    if(!win.isVisible())win.showInactive()
    if(win.isMinimized())win.restore()
    win.webContents.send('access:request',{...request,id})
    if(!win.isFocused())win.flashFrame(true)
  })
}
