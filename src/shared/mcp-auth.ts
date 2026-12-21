import type {McpServerConfig} from './types'

export const githubEndpoint='https://api.githubcopilot.com/mcp/'
export function githubMcp(c:McpServerConfig){
  return c.transport==='http' && (c.url===githubEndpoint || c.url===githubEndpoint.slice(0,-1))
}
export function remoteEndpoint(c:McpServerConfig){
  if(githubMcp(c))return
  const raw=c.transport==='stdio'
    ? c.command==='npx' && /^mcp-remote@\d+\.\d+\.\d+$/.test(c.args?.[1]??'') ? c.args?.[2]:undefined
    : c.url
  if(!raw)return
  try{
    const url=new URL(raw)
    if(url.protocol==='https:' && !url.username&&!url.password&&!url.hash&&['','?login','?src=registry','?ref=mcp-registry','?profile=catalog','?src=mcp-registry','?ref=registry'].includes(url.search))return raw
  }catch{return}
}
export function launchConfig(c:McpServerConfig):McpServerConfig {
  if(!c.browserAuth)return c
  const url=remoteEndpoint(c)
  if(!url)throw Error('Browser OAuth requires a remote HTTPS endpoint without embedded credentials.')
  const args=['-y','mcp-remote@0.18.3',url,'--auth-timeout','150']
  if(c.transport==='sse')args.push('--transport','sse-only')
  if(c.oauthClientId){
    if(!/^[\w.:-]{1,200}$/.test(c.oauthClientId))throw Error('Invalid public OAuth client ID.')
    args.push('--static-oauth-client-info',JSON.stringify({client_id:c.oauthClientId}))
  }
  return {...c,transport:'stdio',command:'npx',args,url:undefined,envKeys:[],secretKeys:[]}
}
