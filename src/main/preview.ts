import {realpath,stat} from 'node:fs/promises'
import {extname,isAbsolute,relative,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

export type PreviewProject={id:string;root:string}
const allowed=new Set('.html .htm .css .js .mjs .json .wasm .png .jpg .jpeg .gif .svg .webp .avif .ico .wav .ogg .mp3 .mp4 .webm .woff .woff2 .ttf .otf .glb .gltf .bin .obj .mtl .frag .vert .webmanifest'.split(' '))

function validate(root:string,path:string){
  const rel=relative(root,path)
  if(!rel || isAbsolute(rel) || rel.split(/[\\/]/).some(s=>s.startsWith('.') || /[:\0]/.test(s)) || !allowed.has(extname(rel).toLowerCase()))
    throw Error('Preview only supports web files inside the open project.')
  return rel
}

export async function previewFile(root:string,input:string){
  if(/^[\\/]{2}/.test(input))throw Error('Network paths are not supported.')
  const path=resolve(root,input)
  validate(root,path)
  const canonical=await realpath(path)
  const rel=validate(await realpath(root),canonical)
  if(!(await stat(canonical)).isFile())throw Error('Select a file to preview.')
  return {rel,url:pathToFileURL(canonical).href}
}

export async function previewLink(project:PreviewProject|null,href:string){
  if(!project)throw Error('Open the project folder first.')
  const [base]=href.split(/[?#]/)
  const suffix=href.slice(base.length)
  let input:string
  if(/^file:/i.test(base)){
    const u=new URL(base)
    if(u.hostname)throw Error('Network paths are not supported.')
    input=fileURLToPath(u)
  }else{
    input=decodeURIComponent(base).replace(/^\/(?=[a-z]:[\\/])/i,'')
    if(/^\/(?!\/)/.test(input) && process.platform==='win32')input=input.slice(1)
  }
  if(!/\.html?$/i.test(input))throw Error('Choose an HTML page.')
  const {rel}=await previewFile(project.root,input)
  return 'kqpreview://'+project.id+'/'+rel.split(/[\\/]/).map(encodeURIComponent).join('/')+suffix
}
