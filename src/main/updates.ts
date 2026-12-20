import { app, shell } from 'electron'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { mkdtemp, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { getSettings } from './store'

export function repository(input:string) {
  const name = input.trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/,'')
  if (!/^[\w-]+\/[\w-][\w.-]*$/.test(name)) throw Error('Enter a public GitHub repository as owner/repository.')
  return name
}

interface Asset { name:string; size:number; digest:string }
interface Release { tag_name:string; assets:Asset[]; draft:boolean; prerelease:boolean }

export function selectUpdate(release:Release,current:string) {
  const version = /^v?(\d+\.\d+\.\d+)$/.exec(release.tag_name)?.[1]
  if (!version || release.draft || release.prerelease) throw Error('Expected a stable release tagged vX.Y.Z.')
  const installed = current.split('.').map(Number)
  const difference = version.split('.').map((x,i)=>Number(x)-installed[i]).find(n=>n!==0)
  if (!difference || difference<0) return null
  const name = 'Kitquen-Canvas-Setup-'+version+'-x64.exe'
  const asset = release.assets.find(a=>a.name===name)
  if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest) || !(asset.size>0 && asset.size<=512*1024*1024))
    throw Error('Missing Windows installer or GitHub SHA-256 digest for '+version)
  return {version,tag:release.tag_name,name,digest:asset.digest,size:asset.size}
}

export async function checkUpdate(input:string) {
  const repo = repository(input)
  const response = await fetch('https://api.github.com/repos/'+repo+'/releases/latest',{
    headers:{Accept:'application/vnd.github+json','User-Agent':'Kitquen-Canvas'},signal:AbortSignal.timeout(15000),redirect:'error'
  })
  if (!response.ok) throw Error(response.status===404?'No public stable release found.':'GitHub returned HTTP '+response.status)
  return selectUpdate(await response.json() as Release,app.getVersion())
}

let busy=false
export async function installUpdate(input:string,digest:string) {
  if (busy) throw Error('A download is already running.')
  busy=true
  try {
    const repo=repository(input)
    const update=await checkUpdate(repo)
    const changed=()=>repository(getSettings().updateRepo || '')!==repo
    if (!update || update.digest!==digest || changed()) throw Error('Release changed. Check again.')
    const url='https://github.com/'+repo+'/releases/download/'+update.tag+'/'+update.name
    const response=await fetch(url,{signal:AbortSignal.timeout(300000)})
    if (!response.ok || !response.body) throw Error('Download failed.')
    const path=join(await mkdtemp(join(app.getPath('temp'),'kitquen-update-')),update.name)
    let size=0
    const hash=createHash('sha256')
    try {
      await pipeline(response.body,async function* (stream) {
        for await (const chunk of stream) {
          size+=chunk.length
          if (size>update.size) throw Error('Unexpected installer size.')
          hash.update(chunk)
          yield chunk
        }
      },createWriteStream(path,{flags:'wx'}))
      if (size!==update.size || 'sha256:'+hash.digest('hex')!==digest) throw Error('Installer verification failed.')
    } catch (error) {
      await unlink(path).catch(()=>{})
      throw error
    }
    if (changed()) throw Error('Update source changed.')
    const error=await shell.openPath(path)
    if (error) throw Error(error)
  } finally { busy=false }
}
