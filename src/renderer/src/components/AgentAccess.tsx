import { useEffect, useState } from 'react'
import { AppWindow, Check, Globe2, Monitor, RefreshCw, Scan, X } from 'lucide-react'
import { kq, useStore } from '../store'

type Target={id:string;name:string;screen:boolean}
export type Observation='web'|'screen'|null

export function AgentAccess({id,mode,change,running}:{id:string;mode:Observation;change:(v:Observation)=>void;running:boolean}) {
  const policy=useStore(s=>s.project && s.settings?.approvals?.[s.project.id])
  const [target,setTarget]=useState<Target|null>(null)
  const [open,setOpen]=useState(false)
  const [list,setList]=useState<Target[]>([])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    void kq.invoke<Target|null>('desktop:status',id).then(t=>{if(active)setTarget(t)})
    return ()=>{active=false}
  },[id])

  const refresh=async()=>{
    setBusy(true);setError('');setOpen(true)
    try {setList(await kq.invoke<Target[]>('desktop:sources'))}
    catch(e){setError(String(e))}
    finally{setBusy(false)}
  }
  const share=async(item:Target)=>{
    setBusy(true);setError('')
    try {
      setTarget(await kq.invoke<Target>('desktop:share',id,item.id))
      change('screen');setOpen(false)
    } catch(e){setError(String(e))}
    finally{setBusy(false)}
  }
  const revoke=async()=>{
    try {
      await kq.invoke('desktop:revoke',id)
      setTarget(null)
      if(mode==='screen') change(null)
    } catch(e){useStore.getState().toast(String(e),'error')}
  }

  return <>
    <div className="agent-access nodrag nopan">
      <button disabled={running} aria-pressed={mode==='web'} data-tip="Search the web for your next message" onClick={()=>change(mode==='web'?null:'web')}>
        <Globe2 size={14}/>Web
      </button>
      <button disabled={running} onClick={refresh} className={target?'shared':''} title={target?.name ?? 'Choose a window or monitor'}>
        <Monitor size={14}/><span>{target?.name ?? 'Screen'}</span>
      </button>
      {target && <>
        <button disabled={running} aria-label="Read screen with next message" aria-pressed={mode==='screen'} data-tip="Read before answering" onClick={()=>change(mode==='screen'?null:'screen')}><Scan size={15}/></button>
        <button className="revoke" title="Revoke screen access and stop this session" onClick={revoke}>Revoke</button>
      </>}
      {policy?.enabled && !target && mode!=='web' && <button title={'AI review by '+policy.model+' - open Settings'} className="shared" onClick={()=>useStore.setState({view:'settings'})}><Check size={13}/>AI review</button>}
      {!target && mode==='web' && <span className="hint">Next message</span>}
    </div>
    {open && <div role="dialog" aria-label="Share with agent" className="checks access-picker nodrag nopan nowheel" onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
      <div className="access-title"><Monitor size={17}/><b>Share with this agent</b>
        <button className="btn sm ghost" aria-label="Refresh windows" disabled={busy} onClick={refresh}><RefreshCw size={15}/></button>
        <button className="btn sm ghost" aria-label="Close picker" onClick={()=>setOpen(false)}><X size={16}/></button>
      </div>
      <div className="hint">Choose a window to allow clicks, scrolling and text replacement. Actions follow your project approval settings. Screenshots or labels go to the model and stay in chat.</div>
      {error && <div role="alert">{error}</div>}
      {busy && <div role="status">Loading…</div>}
      {[false,true].map(screen=><section key={String(screen)}>
        <h4>{screen?'Monitors · view only':'Windows · view and control'}</h4>
        {list.filter(t=>t.screen===screen).map(t=>
          <button key={t.id} title={t.name} disabled={busy} onClick={()=>share(t)}>
            {screen?<Monitor size={16}/>:<AppWindow size={16}/>} <span>{t.name}</span>
            {t.id===target?.id && <Check size={16}/>}
          </button>)}
      </section>)}
    </div>}
  </>
}
