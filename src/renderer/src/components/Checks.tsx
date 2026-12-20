import { useState } from 'react'
import { Trash2, X } from 'lucide-react'
import type { AgentSession, DailyCheck } from '@shared/types'
import { kq, useStore } from '../store'

const time = (m:number)=>[Math.floor(m/60),m%60].map(n=>String(n).padStart(2,'0')).join(':')
const minutes = (s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3))
export function Checks({session,close,initial}:{session:AgentSession;close:()=>void;initial?:Omit<DailyCheck,'id'>}) {
  const [form,set] = useState(initial ?? {start:720,end:840,interval:15,task:'',url:''})
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const save = async ()=>{
    setBusy(true)
    try {
      if(await kq.invoke('check:add',session.id,form)) {
        useStore.getState().toast('Daily check scheduled')
        close()
      }
    } catch(e) {setError(String(e))}
    finally {setBusy(false)}
  }
  return <section className="checks" aria-label="Daily checks" onKeyDown={e=>{if(e.key==='Escape')close()}}>
    <div className="row"><strong>Daily browser checks</strong><button className="icon-btn" style={{marginLeft:'auto'}} aria-label="Close checks" onClick={close}><X size={15}/></button></div>
    {(session.checks ?? []).map(j=><div key={j.id} className="row">
      <div style={{flex:1,overflowWrap:'anywhere'}}>{j.task}<div className="hint">{j.url} · {time(j.start)}–{time(j.end)} · {j.interval} min<br/>{j.status}</div></div>
      <button className="icon-btn danger" aria-label="Remove daily check" onClick={()=>void kq.invoke('check:remove',session.id,j.id)}><Trash2 size={15}/></button>
    </div>)}
    <label className="field">What to check<input className="input" value={form.task} onChange={e=>set({...form,task:e.target.value})}/></label>
    <label className="field">Public results URL<input className="input" placeholder="https://…" value={form.url} onChange={e=>set({...form,url:e.target.value})}/></label>
    <div className="row" style={{gap:8,flexWrap:'wrap'}}>
      {(['start','end'] as const).map(key=><label key={key} className="field">{key==='start'?'From':'Until'}<input type="time" className="input" value={time(form[key])} onChange={e=>set({...form,[key]:minutes(e.target.value)})}/></label>)}
      <label className="field">Every (min)<input type="number" className="input" style={{width:85}} min={1} max={1440} value={form.interval} onChange={e=>set({...form,interval:Number(e.target.value)})}/></label>
    </div>
    <span className="hint">Runs while this project is open. Use a public link with dates and location. A fresh browser reads visible text without signing in.</span>
    {error && <span role="alert">{error}</span>}
    <button className="btn primary" disabled={busy} onClick={()=>void save()}>Review schedule</button>
  </section>
}
