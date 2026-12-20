import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { ProviderId, Room } from '@shared/types'
import { planChats, roomProviders, type NewChat } from '@shared/room-members'
import { kq, uid, useStore } from '../store'
import { ProviderIcon } from './icons'

export function RoomPicker() {
  const room=useStore(s=>s.roomPicker?s.rooms[s.roomPicker]:undefined)
  return room?<Picker key={room.id} room={room}/>:null
}

function Picker({room}:{room:Room}) {
  const providers=useStore(s=>s.providers)
  const sessions=useStore(s=>s.sessions)
  const [drafts,setDrafts]=useState<(NewChat & {key:string})[]>([])
  const [existing,setExisting]=useState<string[]>([])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const chats=Object.values(sessions).filter(s=>s.projectId===room.projectId)
  const choices=chats.filter(s=>!room.members.some(m=>m.sessionId===s.id))
  const plans=planChats(chats,drafts)
  const count=existing.length+drafts.length
  const close=()=>useStore.setState({roomPicker:null})
  const add=(provider:ProviderId)=>{
    const models=providers.find(p=>p.id===provider)?.models??[]
    const model=provider==='ollama'?models[0]?.id:'default'
    if(model)setDrafts(old=>[...old,{key:uid(),provider,model}])
  }
  async function submit(){
    if(!count || busy)return
    setBusy(true)
    try{
      await kq.invoke('room:add-chats',room.id,{existing,create:drafts.map(({provider,model})=>({provider,model}))})
      close()
    } catch(e) {setError(String(e).replace(/^.*Error: /,''));setBusy(false)}
  }
  return <div className="scrim room-picker" onMouseDown={e=>{if(!busy && e.target===e.currentTarget)close()}}>
    <div role="dialog" aria-modal="true" aria-label="Add chats to room" className="dialog"
      onKeyDown={e=>{if(e.key==='Escape' && !busy)close()}}>
      <div className="dialog-head">Add chats <span className="hint">{room.name}</span>
        <button className="icon-btn" disabled={busy} onClick={close} aria-label="Close picker"><X size={15}/></button>
      </div>
      <div className="dialog-body">
        <p className="hint">Click a provider once per chat. New chats use the project folder and stay in this room without opening cards.</p>
        <div className="room-providers">
          {(Object.keys(roomProviders) as ProviderId[]).map(id=>{
            const p=providers.find(v=>v.id===id)
            const unavailable=id==='ollama' && !p?.models.length
            return <button key={id} type="button" className="btn" aria-label={'Add '+roomProviders[id]} autoFocus={id==='codex'}
              disabled={busy || unavailable} title={unavailable?'Start Ollama and install a model first':roomProviders[id]} onClick={()=>add(id)}>
              <ProviderIcon id={id} size={16}/>{roomProviders[id]}<Plus size={14}/>
            </button>
          })}
        </div>
        {!!plans.length && <div className="room-drafts">
          {plans.map((plan,i)=>{
            const p=providers.find(v=>v.id===plan.provider)
            const models=p?.models??[]
            return <div className="room-draft" key={drafts[i].key}>
              <ProviderIcon id={plan.provider} size={16}/>
              <span style={{color:plan.color}}>{plan.name}</span>
              <select aria-label={'Model for '+plan.name} value={plan.model} disabled={busy}
                onChange={e=>setDrafts(drafts.map((d,j)=>j===i?{...d,model:e.target.value}:d))}>
                {!models.some(m=>m.id===plan.model) && <option value={plan.model}>Default</option>}
                {models.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
              <button className="icon-btn" disabled={busy} aria-label={'Remove '+plan.name} onClick={()=>setDrafts(drafts.filter((_,j)=>i!==j))}><X size={14}/></button>
            </div>
          })}
        </div>}
        {plans.some(plan=>!providers.find(p=>p.id===plan.provider)?.available) &&
          <div className="hint">Some providers are not detected. You can add their chats now and set them up in Providers before sending.</div>}
        {!!choices.length && <section className="room-existing">
          <div className="palette-group">Existing project chats</div>
          {choices.map(s=><label key={s.id}>
            <input type="checkbox" disabled={busy} checked={existing.includes(s.id)}
              onChange={e=>setExisting(e.target.checked?[...existing,s.id]:existing.filter(id=>id!==s.id))}/>
            <ProviderIcon id={s.provider} size={15}/>{s.name}<span className="hint">{s.model}</span>
          </label>)}
        </section>}
        {error && <div role="alert" className="banner red">{error}</div>}
      </div>
      <div className="dialog-foot">
        <button className="btn ghost" onClick={close} disabled={busy}>Cancel</button>
        <button className="btn primary" disabled={!count || busy} onClick={submit}>
          {count?'Add '+count+(count===1?' chat':' chats'):'Add chats'}
        </button>
      </div>
    </div>
  </div>
}
