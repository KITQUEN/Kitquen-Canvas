import { apps, type Connection } from '@shared/apps'
import type { AgentSession } from '@shared/types'
import { getSecret, setSecret, deleteSecretsWithPrefix } from './marketplace'

type Grant = { token:string; sessions:string[] }
type Session = Pick<AgentSession,'projectId'|'id'>
function key(id:string) {
  if (!apps.some(app=>app.id===id)) throw new Error('Unknown app')
  return 'native:'+id+':'
}
function grant(id:string): Grant | undefined {
  const value = getSecret(key(id))
  return value ? JSON.parse(value) : undefined
}
export function connections(project?:string):Connection[] {
  return apps.flatMap(({id})=>{
    const g = grant(id)
    const prefix = project+'/'
    return g ? [{ id, sessions:g.sessions.filter(s=>s.startsWith(prefix)).map(s=>s.slice(prefix.length)) }] : []
  })
}
export function connect(id:string, token:string) {
  if (typeof token !== 'string' || !/^[!-~]{8,4096}$/.test(token) ||
      (id==='telegram' && !/^\d+:[\w-]+$/.test(token))) throw new Error('Invalid credential format')
  setSecret(key(id), JSON.stringify({ token, sessions:[] }))
}
export function disconnect(id:string) { deleteSecretsWithPrefix(key(id)) }
export function assign(id:string, session:Session, enabled:boolean) {
  const g = grant(id)
  if (!g || typeof enabled!=='boolean') throw new Error('App unavailable')
  const sid = session.projectId+'/'+session.id
  g.sessions = g.sessions.filter(s=>s!==sid)
  if (enabled) g.sessions.push(sid)
  setSecret(key(id),JSON.stringify(g))
}
export function appInstructions(s:Session) {
  return apps.flatMap(app=>{
    if (!grant(app.id)?.sessions.includes(s.projectId+'/'+s.id)) return []
    const action = {action:'app',app:app.id}
    const examples = [JSON.stringify({...action,...app.example})]
    if (app.example.operation==='generate') examples.push(JSON.stringify({...action,operation:'status',target:'task ID'}))
    return app.name+' native API: '+examples.join(' or ')
  }).join('\n')
}

export function prepareApp(s:Session, a:Record<string,string>) {
  const {app:id,operation:op,target='',text=''} = a
  const allowed = () => {
    const g = grant(id)
    if (!g?.sessions.includes(s.projectId+'/'+s.id)) throw new Error('Assign this app to the session in Marketplace first.')
    return g.token
  }
  const token = allowed()
  const headers:Record<string,string> = {'Content-Type':'application/json'}
  let url:string
  let body:unknown
  const task = /^[a-zA-Z0-9_-]{1,128}$/.test(target)
  const prompt = !!text.trim() && !text.includes('\0')
  if (a.card) throw new Error('Apps do not use cards')
  if (id==='telegram' && op==='send' && /^(-?\d{1,20}|@\w{5,32})$/.test(target) && prompt && text.length<=4096) {
    url = 'https://api.telegram.org/bot'+token+'/sendMessage'
    body = {chat_id:target,text}
  } else if (id==='discord' && op==='send' && /^\d{1,20}$/.test(target) && prompt && text.length<=2000) {
    headers.Authorization = 'Bot '+token
    url = 'https://discord.com/api/v10/channels/'+target+'/messages'
    body = {content:text,allowed_mentions:{parse:[]}}
  } else if (id==='github' && op==='issues' && /^[\w-]+\/[\w-][\w.-]*$/.test(target)) {
    headers.Authorization = 'Bearer '+token
    headers['User-Agent'] = 'Kitquen-Canvas'
    url = 'https://api.github.com/repos/'+target+'/issues?state=open&per_page=20'
  } else if (id==='meshy' && ((op==='generate' && prompt && text.length<=800) || (op==='status' && task))) {
    headers.Authorization = 'Bearer '+token
    url = 'https://api.meshy.ai/openapi/v2/'+(op==='generate'?'text-to-3d':'tasks/'+target)
    if (op==='generate') body = {prompt:text,should_texture:false}
  } else if (id==='higgsfield' && ((op==='generate' && prompt && text.length<=4000) || (op==='status' && task))) {
    headers.Authorization = 'Key '+token
    url = 'https://api.higgsfield.ai/'+(op==='generate'?'bytedance/seedance-2.0/text-to-video':'requests/'+target+'/status')
    if (op==='generate') body = {prompt:text,resolution:'720p',generate_audio:true,duration:5,aspect_ratio:'16:9'}
  } else throw new Error('Invalid app operation, target or text')
  return {
    detail: id+' · '+op+(op==='generate'?' — This generation can spend credits on your external account.':''),
    async run(signal:AbortSignal) {
      if (allowed()!==token) throw new Error('App connection changed')
      signal.throwIfAborted()
      const response = await fetch(url,{headers,method:body?'POST':'GET',body:JSON.stringify(body),
        redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])})
        .catch(()=>{throw new Error('API connection failed. Check the service before retrying.')})
      if (!response.ok) throw new Error(id+' returned HTTP '+response.status)
      const result = await response.json().catch(()=>{throw new Error('Invalid API response')}) as any
      if (id==='telegram' || id==='discord') return 'Message sent. ID '+(result.result?.message_id ?? result.id)
      const output = id==='github' ? result.map((r:any)=>({title:r.title,url:r.html_url})) : result
      return JSON.stringify(output).replaceAll(token,'[hidden]').slice(0,12000)
    }
  }
}
