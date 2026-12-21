import { protocol } from 'electron'
import { realpath, open } from 'node:fs/promises'
import { relative, isAbsolute, extname } from 'node:path'
import { Readable } from 'node:stream'
import { randomUUID } from 'node:crypto'

const formats:Record<string,string>={'.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg','.m4a':'audio/mp4','.flac':'audio/flac','.mp4':'video/mp4','.webm':'video/webm','.mov':'video/quicktime'}
const files=new Map<string,{path:string;root:string;mime:string}>()
async function inside(root:string,path:string){
  const canonical=await realpath(path)
  const rel=relative(await realpath(root),canonical)
  if(!rel || isAbsolute(rel) || /^\.\.(?:[\\/]|$)/.test(rel)) throw Error('Open the media folder as a project to play this file.')
  return canonical
}
export async function mediaPreview(root:string|undefined,path:string){
  const mime=formats[extname(path).toLowerCase()]
  if(!mime || !root)return
  const file=await inside(root,path)
  if(formats[extname(file).toLowerCase()]!==mime)return
  const key=randomUUID()
  files.set(key,{path:file,root,mime})
  return {kind:mime.startsWith('audio')?'audio' as const:'video' as const,dataUrl:'kqmedia://local/'+key}
}
export function releaseMedia(url:string){files.delete(url.slice('kqmedia://local/'.length))}
export function installMedia(current:()=>string|undefined){
  protocol.handle('kqmedia',async req=>{
    const f=files.get(new URL(req.url).pathname.slice(1))
    if(!f || f.root!==current() || !['HEAD','GET'].includes(req.method))return new Response(null,{status:404})
    try{
      const handle=await open(await inside(f.root,f.path),'r')
      let streaming=false
      try{
        const {size}=await handle.stat()
        const range=req.headers.get('range')
        const match=range?.match(/^bytes=(\d*)-(\d*)$/)
        const start=!match?0:match[1]?Number(match[1]):Math.max(0,size-Number(match[2]))
        const end=match?.[1] && match[2]?Math.min(size-1,Number(match[2])):size-1
        if(start>end || (range && !match))return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}})
        const headers=new Headers({'Content-Type':f.mime,'Accept-Ranges':'bytes','Content-Length':String(end-start+1),'Cache-Control':'no-store'})
        if(range)headers.set('Content-Range','bytes '+start+'-'+end+'/'+size)
        const init={headers,status:range?206:200}
        if(req.method==='HEAD')return new Response(null,init)
        const stream=handle.createReadStream({start,end})
        streaming=true
        return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>,init)
      }finally{if(!streaming)await handle.close()}
    }catch{return new Response(null,{status:404})}
  })
}
