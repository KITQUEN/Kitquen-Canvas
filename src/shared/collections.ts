import type { McpServerConfig } from './types'

// Editorial selections can overlap with the subject categories below.
export const selections: Record<string, string[]> = {
  'Featured': ['higgsfield','meshy','telegram','discord','github','figma','slack','canva','notion','playwright','vercel','supabase'],
  'New & noteworthy': ['elevenlabs','canva','firecrawl','chrome-devtools','linear','openai','cloudflare','context7','mobbin','opusclip'],
  'Small business': ['stripe','slack','notion','resend','monday','todoist','intercom','pandadoc','box','wix','webflow','apollo-io']
}

const first: Record<string,string[]> = {
  'Design & 3D':['meshy','figma','canva','mobbin','miro','draw-io'],
  'Video, images & audio':['higgsfield','elevenlabs','opusclip','magic-hour','glif','loudly'],
  Communication:['telegram','discord','slack','resend','intercom','justcall'],
  Productivity:['linear','notion','atlassian-rovo','todoist','monday','box'],
  'Developer tools':['github','playwright','chrome-devtools','context7','sentry','postman'],
  'Cloud & infrastructure':['vercel','supabase','neon','digitalocean','hostinger','signoz'],
  'Web research & AI':['firecrawl','apify','fetch','memory','needle','parallel-search-mcp'],
  'Data & analytics':[], 'Automation & operations':[], 'Sales & CRM':[],
  'Marketing & social media':[], 'Finance & payments':[], 'Commerce & logistics':[],
  'Travel & maps':[], 'Jobs & education':[], 'Science & health':[], 'Legal & security':[]
}

export function collections(servers:McpServerConfig[]) {
  const byId = new Map(servers.map(s=>[s.id,s]))
  const result = new Map<string,McpServerConfig[]>()
  const resolve = (ids:string[])=>ids.flatMap(id=>byId.get(id) ?? [])
  for(const [name,ids] of Object.entries(selections)) result.set(name,resolve(ids))
  for(const name of Object.keys(first)) result.set(name,[])
  for(const server of servers) {
    const name=server.category || 'Custom servers'
    if(!result.has(name)) result.set(name,[])
    result.get(name)!.push(server)
  }
  for(const [name,ids] of Object.entries(first)) {
    const members=result.get(name)!
    result.set(name,[...resolve(ids).filter(s=>s.category===name),...members.filter(s=>!ids.includes(s.id))])
  }
  return result
}
