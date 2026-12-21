import type { CliAdapter } from './cli-adapters'
import { getSecret, setSecret, deleteSecretsWithPrefix } from '../marketplace'

const keyName='provider:xai:api'
const key=()=>getSecret(keyName) || process.env.XAI_API_KEY
const model='grok-4.3'
export function configureGrok(value:string){
  if(value==='')return deleteSecretsWithPrefix(keyName)
  if(!/^[!-~]{12,512}$/.test(value))throw Error('Invalid xAI API key format')
  setSecret(keyName,value)
}

export const grokAdapter:CliAdapter={
  id:'grok',name:'Grok',binary:'',
  async detect(){
    const available=!!key()
    return {id:'grok',name:'Grok',available,auth:available?'ok':'required',
      models:[{id:'default',label:'Grok 4.3'},{id:'grok-4.6',label:'Grok 4.6'}],
      capabilities:{structuredEvents:false,resume:false,nativeMcp:false,nativeSkills:false,mcpTransports:[],mcpNeedsRestart:false}}
  },
  runTurn(s,prompt,h,opts){
    const controller=new AbortController()
    async function run(){
      const token=key()
      if(!token)throw Error('Add your xAI API key in Providers → Grok.')
      const history=opts.scheduled?[]:s.messages.slice(0,-2).filter(m=>['assistant','user'].includes(m.role)&&m.text&&m.state!=='error').slice(-16).map(m=>({role:m.role,content:m.text.slice(-12000)}))
      const content:Record<string,string>[]=[{type:'input_text',text:prompt}]
      for(const img of opts.images??[]){
        const data=img.base64()
        if(data)content.push({type:'input_image',image_url:'data:'+img.mime+';base64,'+data})
      }
      const res=await fetch('https://api.x.ai/v1/responses',{method:'POST',redirect:'error',
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(180000)]),
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({model:s.model && s.model!=='default'?s.model:model,store:false,input:[...history,{role:'user',content}]})})
      if(!res.ok)throw Error('Grok HTTP '+res.status+' · Check your API key, model access and credits.')
      const data=await res.json() as {output?:{type:string;content?:{type:string;text:string}[]}[]}
      const text=data.output?.filter(o=>o.type==='message').flatMap(o=>o.content??[]).filter(c=>c.type==='output_text').map(c=>c.text).join('\n')
      if(!text)throw Error('Grok returned no text')
      controller.signal.throwIfAborted()
      h.onText(text)
    }
    void run().then(()=>h.onDone({ok:true}),e=>h.onDone({ok:false,error:controller.signal.aborted?'cancelled':String(e)}))
    return {async cancel(){controller.abort()}}
  }
}
