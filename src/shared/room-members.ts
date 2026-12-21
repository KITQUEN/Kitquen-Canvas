import type { AgentSession, ProviderId, RoomMember } from './types'

export const roomProviders:Record<ProviderId,string> = {
  codex:'Codex', claude:'Claude', antigravity:'Antigravity', gemini:'Gemini', grok:'Grok', ollama:'Ollama'
}
export type NewChat={provider:ProviderId;model:string}
export type RoomAdditions={create:NewChat[];existing:string[]}
type Chat=Pick<AgentSession,'id'|'name'|'provider'>

export function planChats(sessions:Chat[],create:NewChat[]) {
  const names=new Set(sessions.map(s=>s.name.replace(/\s+/g,'').toLowerCase()))
  const counts=new Map<ProviderId,number>()
  for(const s of sessions) {
    const compact=s.name.replace(/\s+/g,'').toLowerCase()
    const base=roomProviders[s.provider]?.toLowerCase()
    if(!base || !compact.startsWith(base))continue
    const suffix=compact.slice(base.length)
    if(/^[1-9][0-9]{0,8}$/.test(suffix))counts.set(s.provider,Math.max(counts.get(s.provider)??1,Number(suffix)+1))
  }
  const colors=['#f2a93b','#68c7ff','#67d8a6','#ea89bd','#b69bff','#ff816e']
  return create.map(({provider,model},i)=>{
    if(!Object.hasOwn(roomProviders,provider) || typeof model!=='string' || !model.trim() || model.length>200 || /[\r\n\0]/.test(model))
      throw Error('Choose a provider and model for each chat.')
    const label=roomProviders[provider]
    let n=counts.get(provider)??1
    while(names.has(label.toLowerCase()+n)) n++
    counts.set(provider,n+1)
    names.add(label.toLowerCase()+n)
    return {provider,model:model.trim(),name:label+' '+n,color:colors[(sessions.length+i)%colors.length]}
  })
}

// Numbered sessions keep their own handle when another participant leaves.
export function roomHandles(members:RoomMember[],lookup:(id:string)=>Chat|undefined) {
  const used=new Set<string>()
  const assigned=new Map<string,string>()
  const roster=members.map(({sessionId})=>{
    const chat=lookup(sessionId)
    const base=chat ? roomProviders[chat.provider] : 'Agent'
    const name=chat?.name.replace(/\s+/g,'')??''
    if(new RegExp('^'+base+'[1-9][0-9]*$','i').test(name)) {
      const handle=base+name.slice(base.length)
      if(!used.has(handle)) {used.add(handle);assigned.set(sessionId,handle)}
    }
    return {sessionId,base}
  })
  const result=new Map<string,string>()
  for(const {sessionId,base} of roster) {
    let value=assigned.get(sessionId)??base
    if(!assigned.has(sessionId)) {
      let i=2
      while(used.has(value)) value=base+i++
      used.add(value)
    }
    result.set(sessionId,value)
  }
  return result
}
