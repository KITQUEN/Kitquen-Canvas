import {useEffect,useState} from 'react'
import {Globe2,Monitor} from 'lucide-react'
import type {AccessRequest} from '@shared/types'
import {kq} from '../store'

export function AccessDialog({request:r}:{request:AccessRequest}){
  const [targets,setTargets]=useState<{id:string;name:string;screen:boolean}[]>([])
  const [choice,choose]=useState('')
  const [error,setError]=useState('')
  const screen=r.kind==='screen'
  useEffect(()=>{
    if(screen)void kq.invoke<typeof targets>('desktop:sources').then(setTargets).catch(e=>setError(String(e)))
  },[screen])
  const answer=(value?:string)=>void kq.invoke('access:answer',r.id,value).catch(e=>setError(String(e)))
  return <div className="scrim" style={{zIndex:5000}} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();answer()}}}>
    <section className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="accessTitle">
      <div className="dialog-head" id="accessTitle">{screen?<Monitor size={18}/>:<Globe2 size={18}/>}
        {r.agent} requests {screen?'a screen observation':'internet access'}
      </div>
      <div className="dialog-body" style={{overflowWrap:'anywhere'}}>
        <strong>{r.reason}</strong>
        {screen?<label>Choose a window or monitor
          <select className="input" style={{width:'100%'}} value={choice} onChange={e=>choose(e.target.value)}>
            <option value="">Nothing shared</option>
            {targets.map(t=><option key={t.id} value={t.id}>{t.screen?'Entire display':'Window'} · {t.name}</option>)}
          </select>
        </label>:<div className="mono selectable-text" style={{whiteSpace:'pre-wrap'}}>{r.destination}</div>}
        <p className="hint">{screen?'One read only. A screenshot or window labels will be saved in chat. Hide private content first. No remote control.':'Only this search or page request.'} Results go to {r.provider} / {r.model}.{r.room?' The answer is shared in Agent Room.':''}</p>
        {error&&<p role="alert">{error}</p>}
      </div>
      <div className="dialog-foot">
        <button className="btn" autoFocus onClick={()=>answer()}>Deny</button>
        <button className="btn primary" disabled={screen&&!choice} onClick={()=>answer(screen?choice:'allow')}>{screen?'Share once':'Allow once'}</button>
      </div>
    </section>
  </div>
}
