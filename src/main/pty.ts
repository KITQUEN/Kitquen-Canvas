import type { IPty } from 'node-pty'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { broadcast } from './bus'

// node-pty is loaded lazily so the app still starts if the native module failed to load.
let ptyModule: typeof import('node-pty') | null = null
let loadError: string | null = null
function pty(): typeof import('node-pty') {
  if (ptyModule) return ptyModule
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ptyModule = require('node-pty') as typeof import('node-pty')
    return ptyModule
  } catch (e) {
    loadError = String(e)
    throw new Error('Terminal support could not be loaded: ' + loadError)
  }
}

interface Term {
  p: IPty
  buffer: string // scrollback kept in main so a re-mounted card can replay it
  exited?: number
}

const terms = new Map<string, Term>()
const MAX_BUFFER = 200_000

function shellPath(): string {
  const sysRoot = process.env.SystemRoot ?? 'C:\\Windows'
  const ps5 = join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const pwsh = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe')
  return existsSync(pwsh) ? pwsh : ps5
}

export function ptyStatus(): { ok: boolean; error?: string; shell: string } {
  try {
    pty()
    return { ok: true, shell: shellPath() }
  } catch (e) {
    return { ok: false, error: String(e), shell: shellPath() }
  }
}

export function ptyStart(id: string, cwd: string, cols: number, rows: number, command?: string): { replay: string; exited?: number } {
  const existing = terms.get(id)
  if (existing) return { replay: existing.buffer, exited: existing.exited }
  const args = command ? ['-NoLogo', '-NoExit', '-Command', command] : ['-NoLogo']
  const p = pty().spawn(shellPath(), args, {
    name: 'xterm-256color',
    cols: Math.max(2, cols),
    rows: Math.max(2, rows),
    cwd: existsSync(cwd) ? cwd : process.env.USERPROFILE,
    env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' } as Record<string, string>,
    useConpty: true,
    // Use the packaged x64 ConPTY so shutdown closes the input pipe directly.
    useConptyDll: process.platform==='win32' && process.arch==='x64'
  })
  const t: Term = { p, buffer: '' }
  terms.set(id, t)
  p.onData((d) => {
    t.buffer = (t.buffer + d).slice(-MAX_BUFFER)
    broadcast('pty:data', id, d)
  })
  p.onExit(({ exitCode }) => {
    t.exited = exitCode
    broadcast('pty:exit', id, exitCode)
  })
  return { replay: '' }
}

export function ptyWrite(id: string, data: string): void {
  terms.get(id)?.p.write(data)
}

export function ptyResize(id: string, cols: number, rows: number): void {
  const t = terms.get(id)
  if (t && t.exited === undefined) {
    try {
      t.p.resize(Math.max(2, cols), Math.max(2, rows))
    } catch {
      /* resizing an exiting pty throws on Windows */
    }
  }
}

export function ptyKill(id: string): void {
  const t = terms.get(id)
  if (!t) return
  terms.delete(id)
  if(t.exited!==undefined)return
  try {
    t.p.kill()
  } catch {
    /* already gone */
  }
}

export async function shutdownTerminals(): Promise<void> {
  const exits=[...terms.values()].filter(t=>t.exited===undefined).map(t=>new Promise<void>(resolve=>{
    const observer=t.p.onExit(()=>{observer.dispose();resolve()})
  }))
  ptyKillAll()
  await Promise.all(exits)
}

export function ptyKillAll(): void {
  for (const id of [...terms.keys()]) ptyKill(id)
}

export function terminalText(id: string): string {
  return terms.get(id)?.buffer.slice(-10000) ?? ''
}

// Only send to an existing PowerShell card. Wait for a unique output line, not a prompt timeout.
export async function terminalRun(id: string, command: string, signal: AbortSignal): Promise<string> {
  const t = terms.get(id)
  if (!t || t.exited !== undefined) throw new Error('Open the PowerShell card first.')
  if (/[\x00-\x1f\x7f]/.test(command)) throw new Error('Use one printable command line.')
  const marker = crypto.randomUUID()
  return new Promise((resolve,reject)=>{
    let output = ''
    const finish = (error?:string) => {
      clearTimeout(timer)
      data.dispose()
      exit.dispose()
      signal.removeEventListener('abort',cancel)
      if (error) reject(new Error(error))
      else resolve(output.split(marker).slice(0,-1).join(marker).slice(-10000))
    }
    const cancel = () => { t.p.write('\x03'); finish('Cancelled') }
    const timer = setTimeout(()=>finish('Timed out. Check the terminal, the command may still be running.'),120000)
    const exit = t.p.onExit(()=>finish('Terminal exited'))
    const data = t.p.onData(d=>{
      output = (output+d).slice(-50000).replace(/\x1b\[[0-9;?]*[a-zA-Z]/g,'')
      if (output.includes(marker)) finish()
    })
    signal.addEventListener('abort',cancel,{once:true})
    t.p.write(command+"; Write-Output ('"+marker.slice(0,16)+"'+'"+marker.slice(16)+"')\r")
  })
}
