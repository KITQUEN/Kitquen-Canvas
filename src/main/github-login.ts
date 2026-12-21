import { shell } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { connect } from './apps'

export const canvasGitHubClientId='Ov23liEg5v2R5aysnXqJ'
let pending:AbortController|undefined
export function cancelLogin(){pending?.abort();pending=undefined}

async function post(path:string,fields:Record<string,string>,signal:AbortSignal){
  const res=await fetch('https://github.com/login/'+path,{
    method:'POST',redirect:'error',headers:{Accept:'application/json'},body:new URLSearchParams(fields),signal
  })
  if(!res.ok)throw Error('GitHub sign-in failed (HTTP '+res.status+')')
  return await res.json() as {user_code?:string;device_code?:string;interval?:number;expires_in?:number;error?:string;access_token?:string}
}

export async function githubLogin(notify:(code:string)=>void,clientId:string,save?:(token:string,clientId:string)=>void,privateRepos=false){
  const client_id=process.env.KITQUEN_GITHUB_CLIENT_ID||clientId.trim()||canvasGitHubClientId
  if(/^(?:gh[a-z]_|github_pat_|[a-f0-9]{40}$)/i.test(client_id)||!/^[a-zA-Z0-9._-]{8,100}$/.test(client_id))throw Error('Configure the public client ID of a GitHub OAuth app with Device Flow enabled.')
  cancelLogin()
  const controller=pending=new AbortController()
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(900000)])
  try{
    const code=await post('device/code',{client_id,...(save?{scope:privateRepos?'repo':'public_repo'}:{})},signal)
    if(!code.user_code||!code.device_code)throw Error('Check the client ID and enable Device Flow in GitHub.')
    signal.throwIfAborted()
    notify(code.user_code)
    await shell.openExternal('https://github.com/login/device')
    let interval=Math.max(code.interval??5,5)
    const end=Date.now()+(code.expires_in??900)*1000
    while(Date.now()<end){
      await delay(interval*1000,undefined,{signal})
      const result=await post('oauth/access_token',{client_id,device_code:code.device_code,grant_type:'urn:ietf:params:oauth:grant-type:device_code'},signal)
      if(result.error==='authorization_pending')continue
      if(result.error==='slow_down'){interval+=5;continue}
      if(!result.access_token)throw Error('GitHub sign-in denied or expired.')
      signal.throwIfAborted()
      if(save)save(result.access_token,client_id)
      else connect('github',result.access_token)
      return
    }
    throw Error('GitHub sign-in expired.')
  }finally{if(pending===controller)pending=undefined}
}
