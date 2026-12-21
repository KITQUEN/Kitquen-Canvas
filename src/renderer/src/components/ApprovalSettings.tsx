import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import type { AppSettings, ApprovalPolicy, ReviewScope } from '@shared/types'
import { useStore, PROVIDER_LABEL } from '../store'

const scopes: [ReviewScope,string][]=[
  ['web','Search and browse websites'],['files','Read and edit project files and notes'],
  ['team','Delegate work to other agents'],['commands','Run commands and control terminals'],
  ['desktop','Read and control a shared window or read a selected monitor'],
  ['apps','Call connected apps'],['outside','Access paths outside the project when already permitted']
]
const defaults:ApprovalPolicy={enabled:false,provider:'ollama',model:'',scopes:['web','files','team']}

export function ApprovalSettings({settings,patch}:{settings:AppSettings;patch:(p:Partial<AppSettings>)=>Promise<void>}) {
  const project=useStore(s=>s.project)
  const providers=useStore(s=>s.providers)
  const current=(project && settings.approvals?.[project.id]) || defaults
  const [draft,setDraft]=useState(current)
  const [busy,setBusy]=useState(false)
  const provider=providers.find(p=>p.id===draft.provider)
  const changed=JSON.stringify(current)!==JSON.stringify(draft)
  const save=async(policy:ApprovalPolicy)=>{
    if(!project || busy) return
    setBusy(true)
    try {
      await patch({approvals:{...settings.approvals,[project.id]:policy}})
      setDraft(policy)
      useStore.getState().toast(policy.enabled?'AI review enabled for '+project.name:'Manual approval enabled')
    } catch(e){useStore.getState().toast(String(e),'error')}
    finally{setBusy(false)}
  }
  return <section className="settings-section">
    <h2>Approvals</h2>
    {!project ? <div className="panel">Open a project to configure AI review.</div> :
      <div className="panel approval-settings">
        <h3><ShieldCheck size={15}/> {project.name}
          {current.enabled && <span className="pill green">AI review · {current.model}</span>}
        </h3>
        <label className="row"><input type="checkbox" checked={draft.enabled} disabled={busy}
          onChange={e=>{
            const next={...draft,enabled:e.target.checked}
            setDraft(next)
            if(!next.enabled && current.enabled)void save(next)
          }}/>Skip prompts · let AI review actions</label>
        {draft.enabled && <>
          <div className="review-model">
            <label className="field">Reviewer
              <select value={draft.provider} onChange={e=>{
                const id=e.target.value as ApprovalPolicy['provider']
                setDraft({...draft,provider:id,model:id==='ollama'?'':'default'})
              }}>
                {(['ollama','codex','claude'] as const).map(id=><option key={id} value={id}>{PROVIDER_LABEL[id]}</option>)}
              </select>
            </label>
            <label className="field">Model ID
              <input list="review-models" value={draft.model} placeholder="Choose or enter a model ID"
                maxLength={150} onChange={e=>setDraft({...draft,model:e.target.value})}/>
              <datalist id="review-models">{provider?.models.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</datalist>
            </label>
          </div>
          {!provider?.available && <span className="hint">Reviewer not detected. Check Providers before enabling.</span>}
          <p className="muted small">The reviewer receives your task, proposed action (including code) and target. Provider charges may apply. AI can approve mistakes. Only enable access you trust.</p>
          <div className="review-options">
            {scopes.map(([id,title])=><label key={id} className="row"><input type="checkbox" checked={draft.scopes.includes(id)}
              onChange={e=>setDraft({...draft,scopes:e.target.checked?[...draft.scopes,id]:draft.scopes.filter(v=>v!==id)})}/>{title}</label>)}
          </div>
          <label className="row"><input type="checkbox" checked={!!draft.askOnWebDecline} onChange={e=>setDraft({...draft,askOnWebDecline:e.target.checked})}/>Ask me when AI declines a web action</label>
          <p className="muted small">Other refusals, unchecked actions and unavailable reviewers stop the step without a popup. Windows, provider and access setup prompts still apply. The selected reviewer checks Canvas tool requests and team handoffs.</p>
          <div><button className="btn primary" disabled={busy || !changed || !draft.model.trim() || !draft.scopes.length} onClick={()=>void save({...draft,model:draft.model.trim()})}>
            {current.enabled?'Save changes':'Enable AI review'}
          </button></div>
        </>}
      </div>}
  </section>
}
