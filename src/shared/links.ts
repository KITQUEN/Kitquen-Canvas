import type {Connection} from './types'

export function promote(edges:Connection[],old:string,next:string) {
  if(old===next) return edges
  if(!edges.some(e=>e.from===old && e.to===next && e.mode==='team')) throw Error('Choose a linked developer.')
  const changed=edges.map(e=>{
    if(e.mode!=='team'||e.from!==old) return e
    return e.to===next
      ? {...e,from:next,to:old,instruction:'',sourcePort:undefined,targetPort:undefined}
      : {...e,from:next,sourcePort:undefined}
  })
  const reachable=new Set(changed.filter(e=>e.from===next).map(e=>e.to))
  if(reachable.size!==changed.filter(e=>e.from===next).length) throw Error('Remove the duplicate connection first.')
  for(const node of reachable) for(const edge of changed) if(edge.from===node) reachable.add(edge.to)
  if(reachable.has(next)) throw Error('This change creates a loop. Remove the conflicting link first.')
  return changed
}

// Port 0 stays at the center. Add pairs above and below as the board grows.
export function portCount(count:number) { return Math.max(5,2*Math.ceil(count/2)+1) }
export function ports(edges:Connection[],side:'source'|'target') {
  const used=new Map<string,Set<number>>()
  const result=new Map<string,string>()
  const key=side==='source'?'sourcePort':'targetPort'
  for(const edge of [...edges].sort((a,b)=>Number(b[key]!=null)-Number(a[key]!=null))) {
    const id=side==='source'?edge.from:edge.to
    const taken=used.get(id) ?? new Set<number>()
    used.set(id,taken)
    let n=Number(edge[key]?.split('-')[1] ?? 0)
    if(!Number.isInteger(n)||n<0||n>=portCount(edges.filter(e=>(side==='source'?e.from:e.to)===id).length)) n=0
    if(taken.has(n)) n=0
    while(taken.has(n)) n++
    taken.add(n)
    result.set(edge.id,side+'-'+n)
  }
  return result
}
