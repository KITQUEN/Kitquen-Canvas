import { homedir } from 'node:os'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { copyFileSync, mkdirSync, rmdirSync, rmSync } from 'node:fs'
import type { ChildProcess } from 'node:child_process'
import type { AgentSession, ModelOption, ProviderId, ProviderStatus } from '@shared/types'
import { getSettings } from '../store'
import { killTree, onJsonLines, runCapture, spawnCli, which } from './proc'

export interface TurnHandlers {
  onText(delta: string): void
  onTool(name: string, detail: string): void
  onSessionId(id: string): void
  onNeedsInput(detail: string): void
  onWarning(text: string): void
  onDone(r: { ok: boolean; error?: string }): void
}

function mcpAuthEnv(o:TurnOptions){
  return Object.fromEntries(o.mcp.flatMap(m=>m.auth ? [[m.auth.variable,m.auth.token]] : []))
}

export interface McpLaunch {
  auth?:{variable:string;token:string}
  id: string
  transport: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  url?: string
  env?: Record<string, string>
}

export interface TurnOptions {
  scheduled?: boolean
  mcp: McpLaunch[]
  mcpConfigFile?: string // written by the session manager for providers that read a JSON file
  permissionMode?: string
  images?: { path: string; mime: string; base64: () => string | null }[]
}

export interface RunningTurn {
  cancel(): Promise<void>
}

export interface CliAdapter {
  id: ProviderId
  name: string
  binary: string
  detect(): Promise<ProviderStatus>
  runTurn(s: AgentSession, prompt: string, h: TurnHandlers, o: TurnOptions): RunningTurn
}

async function resolveExe(id: ProviderId, binary: string): Promise<string | null> {
  const custom = getSettings().providerPaths[id]
  if (custom) return custom
  return which(binary)
}

const exeCache = new Map<ProviderId, string>()

function emptyStatus(id: ProviderId, name: string): ProviderStatus {
  return {
    id,
    name,
    available: false,
    models: [],
    capabilities: { structuredEvents: true, resume: true, nativeMcp: true, nativeSkills: false, mcpTransports: [], mcpNeedsRestart: false }
  }
}

function drive(
  child: ChildProcess,
  prompt: string,
  h: TurnHandlers,
  onObj: (o: Record<string, unknown>) => void,
  getFailure: () => string | undefined
): RunningTurn {
  let stderr = ''
  let finished = false
  let cancelled = false
  const finish = (r: { ok: boolean; error?: string }): void => {
    if (finished) return
    finished = true
    h.onDone(r)
  }
  onJsonLines(child.stdout!, (o) => {
    try {
      onObj(o)
    } catch (e) {
      h.onWarning('Could not read an event: ' + String(e))
    }
  })
  child.stderr!.setEncoding('utf8').on('data', (d: string) => {
    stderr = (stderr + d).slice(-8000)
  })
  child.on('error', (e) => finish({ ok: false, error: String(e) }))
  child.on('close', (code) => {
    if (cancelled) return finish({ ok: false, error: 'cancelled' })
    const failure = getFailure()
    if (failure) finish({ ok: false, error: failure })
    else if (code === 0) finish({ ok: true })
    else finish({ ok: false, error: (stderr.trim().split(/\r?\n/).slice(-6).join('\n') || `Process exited with code ${code}`) })
  })
  child.stdin!.on('error', () => {})
  child.stdin!.end(prompt, 'utf8')
  return {
    cancel: async () => {
      cancelled = true
      await killTree(child)
    }
  }
}

// ---------------- Claude Code ----------------

const CLAUDE_MODELS: ModelOption[] = [
  { id: 'default', label: 'Default (account setting)' },
  { id: 'opus', label: 'Opus (latest)' },
  { id: 'sonnet', label: 'Sonnet (latest)' },
  { id: 'haiku', label: 'Haiku (latest)' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
  { id: 'claude-fable-5-2', label: 'Claude Fable 5.2' }
]

export const claudeAdapter: CliAdapter = {
  id: 'claude',
  name: 'Claude Code',
  binary: 'claude',
  async detect() {
    const st = emptyStatus('claude', 'Claude Code')
    st.capabilities.mcpTransports = ['stdio', 'http', 'sse']
    st.capabilities.mcpNeedsRestart = false
    st.models = CLAUDE_MODELS
    const exe = await resolveExe('claude', 'claude')
    if (!exe) return { ...st, error: 'claude was not found on PATH' }
    exeCache.set('claude', exe)
    const v = await runCapture(exe, ['--version'])
    if (v.code !== 0) return { ...st, path: exe, error: v.stderr || 'Could not run claude --version' }
    const a = await runCapture(exe, ['auth', 'status'])
    let auth: ProviderStatus['auth'] = 'unknown'
    let authDetail: string | undefined
    try {
      const j = JSON.parse(a.stdout)
      auth = j.loggedIn ? 'ok' : 'required'
      authDetail = j.loggedIn ? `Signed in (${j.authMethod ?? 'account'})` : 'Run “claude auth login” in a terminal'
    } catch {
      authDetail = a.stdout.trim() || a.stderr.trim()
    }
    return { ...st, available: true, path: exe, version: v.stdout.trim().split(/\s/)[0], auth, authDetail }
  },
  runTurn(s, prompt, h, o) {
    const exe = exeCache.get('claude') ?? 'claude'
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages']
    if (o.scheduled) args.push('--tools', '', '--strict-mcp-config')
    if (s.model && s.model !== 'default') args.push('--model', s.model)
    if (s.nativeSessionId) args.push('--resume', s.nativeSessionId)
    if (o.permissionMode && o.permissionMode !== 'default') args.push('--permission-mode', o.permissionMode)
    if (o.mcpConfigFile) args.push('--mcp-config', o.mcpConfigFile)
    let input = prompt
    if (o.images?.length) {
      // Images go in as real image content blocks, so Claude sees them without a file-read tool call.
      args.push('--input-format', 'stream-json')
      const content: unknown[] = [{ type: 'text', text: prompt }]
      for (const im of o.images) {
        const data = im.base64()
        if (data) content.push({ type: 'image', source: { type: 'base64', media_type: im.mime, data } })
      }
      input = JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n'
    }
    const child = spawnCli({ exe, args, cwd: s.cwd, env:mcpAuthEnv(o) })
    let wroteText = false
    let lastResultError: string | undefined
    const turn = drive(child, input, h, (ev) => {
      const type = ev.type as string
      if (type === 'system' && ev.subtype === 'init' && typeof ev.session_id === 'string') h.onSessionId(ev.session_id)
      else if (type === 'stream_event') {
        const e = ev.event as Record<string, any>
        if (e?.type === 'message_start' && wroteText) h.onText('\n\n')
        if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta') {
          h.onText(e.delta.text)
          wroteText = true
        }
      } else if (type === 'assistant') {
        const content = ((ev.message as any)?.content ?? []) as any[]
        for (const b of content) if (b.type === 'tool_use') h.onTool(b.name, summarizeInput(b.input))
      } else if (type === 'result') {
        const denials = (ev.permission_denials as any[]) ?? []
        if (denials.length) h.onNeedsInput(`Permission needed for: ${[...new Set(denials.map((d) => d.tool_name))].join(', ')}`)
        if (ev.is_error) lastResultError = String(ev.result ?? ev.subtype ?? 'error')
      }
    }, () => lastResultError)
    return turn
  }
}

function summarizeInput(input: unknown): string {
  if (!input || typeof input !== 'object') return ''
  const i = input as Record<string, unknown>
  const v = i.command ?? i.file_path ?? i.path ?? i.pattern ?? i.url ?? i.query ?? i.description
  return typeof v === 'string' ? v.slice(0, 160) : ''
}

// ---------------- OpenAI Codex CLI ----------------

export const codexAdapter: CliAdapter = {
  id: 'codex',
  name: 'OpenAI Codex',
  binary: 'codex',
  async detect() {
    const st = emptyStatus('codex', 'OpenAI Codex')
    st.capabilities.mcpTransports = ['stdio', 'http']
    const exe = await resolveExe('codex', 'codex')
    if (!exe) return { ...st, error: 'codex was not found on PATH' }
    exeCache.set('codex', exe)
    const v = await runCapture(exe, ['--version'])
    if (v.code !== 0) return { ...st, path: exe, error: v.stderr || 'Could not run codex --version' }
    const a = await runCapture(exe, ['login', 'status'])
    const loginText = (a.stdout + a.stderr).trim()
    const auth: ProviderStatus['auth'] = /logged in/i.test(loginText) && !/not logged in/i.test(loginText) ? 'ok' : 'required'
    const models: ModelOption[] = [{ id: 'default', label: 'Default (config.toml)' }]
    const cache = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'models_cache.json')
    const cached = await readFile(cache,'utf8').catch(()=> '')
    const catalog = cached || (await runCapture(exe, ['debug', 'models'], 20000)).stdout
    try {
      const j = JSON.parse(catalog) as { models: { slug: string; display_name?: string; visibility?: string }[] }
      for (const x of j.models) if (x.visibility !== 'hide') models.push({ id: x.slug, label: x.display_name ?? x.slug })
    } catch {
      // A model can still be selected when the CLI has no cached catalog.
    }
    const astra = 'gpt-6.3-astra'
    if (!models.some(m=>m.id===astra)) models.splice(1,0,{id:astra,label:'GPT-6.3-Astra'})
    return {
      ...st,
      available: true,
      path: exe,
      version: v.stdout.trim().replace(/^codex-cli\s*/, ''),
      auth,
      authDetail: auth === 'ok' ? loginText.split(/\r?\n/)[0] : 'Run “codex login” in a terminal',
      models
    }
  },
  runTurn(s, prompt, h, o) {
    const exe = exeCache.get('codex') ?? 'codex'
    const common = ['--json', '--skip-git-repo-check', '-c', o.scheduled ? 'sandbox_mode="read-only"' : 'sandbox_mode="workspace-write"']
    if (o.scheduled) common.push('--ephemeral','-c','features.shell_tool=false','-c','mcp_servers={}')
    if (s.model && s.model !== 'default') common.push('-m', s.model)
    for (const m of o.mcp) {
      const key = `mcp_servers.${m.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`
      if (m.transport === 'stdio') {
        common.push('-c', `${key}.command=${JSON.stringify(m.command)}`, '-c', `${key}.args=${JSON.stringify(m.args ?? [])}`)
        if (m.env && Object.keys(m.env).length)
          common.push('-c', `${key}.env={${Object.entries(m.env).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(',')}}`)
      } else if (m.url) {
        common.push('-c', `${key}.url=${JSON.stringify(m.url)}`)
        if(m.auth)common.push('-c',key+'.bearer_token_env_var='+JSON.stringify(m.auth.variable))
      }
    }
    for (const im of o.images ?? []) common.push(`--image=${im.path}`)
    const args = s.nativeSessionId ? ['exec', 'resume', s.nativeSessionId, ...common, '-'] : ['exec', ...common, '-']
    const child = spawnCli({ exe, args, cwd: s.cwd, env:mcpAuthEnv(o) })
    let wrote = false
    let failure: string | undefined
    const turn = drive(child, prompt, h, (ev) => {
      const type = ev.type as string
      if (type === 'thread.started' && typeof ev.thread_id === 'string') h.onSessionId(ev.thread_id)
      else if (type === 'item.started' || type === 'item.completed') {
        const it = ev.item as Record<string, any>
        if (it?.type === 'agent_message' && type === 'item.completed') {
          h.onText((wrote ? '\n\n' : '') + String(it.text ?? ''))
          wrote = true
        } else if (it?.type === 'command_execution' && type === 'item.started') h.onTool('shell', String(it.command ?? ''))
        else if (it?.type === 'file_change' && type === 'item.completed')
          h.onTool('edit', ((it.changes as any[]) ?? []).map((c) => c.path).join(', '))
        else if (it?.type === 'mcp_tool_call' && type === 'item.started') h.onTool(`${it.server}.${it.tool}`, '')
        else if (it?.type === 'error') h.onWarning(String(it.message ?? ''))
      } else if (type === 'turn.failed') failure = String((ev.error as any)?.message ?? 'Turn failed')
      else if (type === 'error') failure = String(ev.message ?? 'Error')
    }, () => failure)
    return turn
  }
}

export const antigravityAdapter: CliAdapter = {
  id: 'antigravity',
  name: 'Antigravity CLI',
  binary: 'agy',
  async detect() {
    const status = emptyStatus('antigravity', this.name)
    status.capabilities.nativeMcp = false
    status.models = [{id:'default',label:'Default (Antigravity)'}]
    const path = await resolveExe(this.id, this.binary)
    if (!path) return {...status,error:'Install Antigravity CLI or choose agy.exe.'}
    const version = await runCapture(path,['--version'])
    if (version.code !== 0) return {...status,path,error:version.stderr || 'Could not start agy'}
    exeCache.set(this.id,path)
    const list = await runCapture(path,['models'],7000)
    if (list.code===0) {
      for (const line of list.stdout.split(/\r?\n/)) {
        const match = /^\s*([\w.-]+-[\w.-]+)\s+(.+)$/.exec(line)
        if (match) status.models.push({id:match[1],label:match[2].trim()})
      }
    }
    return {...status,path,available:true,version:version.stdout.trim(),authDetail:'Sign in once with agy in a terminal.'}
  },
  runTurn(s,prompt,h,o) {
    if (o.images?.length) throw Error('Antigravity CLI accepts text only in streaming mode.')
    const args = ['--input-format','stream-json','--output-format','stream-json','--mode','default']
    if (s.nativeSessionId) args.push('--conversation',s.nativeSessionId)
    if (s.model && s.model!=='default') args.push('--model',s.model)
    const child = spawnCli({exe:exeCache.get(this.id) ?? this.binary,args,cwd:s.cwd})
    const input = JSON.stringify({event:'user',message:{content:prompt}})+'\n'
    let failure:string|undefined
    let received = false
    return drive(child,input,h,event=>{
      if (event.event==='step_update') {
        const step = event.step_update as {step_type:string;state:string;tool_name?:string}
        if (step.step_type==='tool' && step.state==='DONE') h.onTool(step.tool_name || 'Antigravity','')
      }
      if (event.event!=='result') return
      const result = event.result as {conversation_id?:string;status:string;response?:string;error?:string}
      if (result.conversation_id && /^[\w-]+$/.test(result.conversation_id)) h.onSessionId(result.conversation_id)
      if (result.status!=='SUCCESS') failure = result.error || result.status
      if (result.response) h.onText(result.response)
      received = true
    },()=>failure || (received ? undefined : 'No Antigravity result. Check agy version and sign-in.'))
  }
}

// ---------------- Google Gemini CLI ----------------

export const geminiAdapter: CliAdapter = {
  id: 'gemini',
  name: 'Gemini CLI (legacy)',
  binary: 'gemini',
  async detect() {
    const st = emptyStatus('gemini', 'Gemini CLI (legacy)')
    st.capabilities.mcpTransports = ['stdio', 'http', 'sse']
    st.capabilities.nativeMcp = false // Gemini reads MCP from settings.json; per-session MCP is not offered here
    st.models = [
      { id: 'default', label: 'Default' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' }
    ]
    const exe = await resolveExe('gemini', 'gemini')
    if (!exe) return { ...st, error: 'gemini was not found on PATH (npm i -g @google/gemini-cli)' }
    exeCache.set('gemini', exe)
    const v = await runCapture(exe, ['--version'])
    if (v.code !== 0) return { ...st, path: exe, error: v.stderr || 'Could not run gemini --version' }
    const hasKey = !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)
    return {
      ...st,
      available: true,
      path: exe,
      version: v.stdout.trim(),
      auth: hasKey ? 'ok' : 'unknown',
      authDetail: hasKey ? 'API key found in environment' : 'Sign in by running “gemini” once in a terminal, or set GEMINI_API_KEY'
    }
  },
  runTurn(s, prompt, h, o) {
    const exe = exeCache.get('gemini') ?? 'gemini'
    // Gemini reads images referenced with @path, only inside its workspace, and a bare @path ends at the first
    // space. So images are copied into <project>/.kitquen-attachments and referenced by a short relative path,
    // then removed when the turn ends.
    const copies: string[] = []
    if (o.images?.length) {
      const dir = join(s.cwd, '.kitquen-attachments')
      mkdirSync(dir, { recursive: true })
      const refs = o.images.map((im) => {
        const name = basename(im.path)
        copyFileSync(im.path, join(dir, name))
        copies.push(join(dir, name))
        return '@.kitquen-attachments/' + name
      })
      prompt = prompt + '\n\nAttached images: ' + refs.join(' ')
      const done = h.onDone
      h = {
        ...h,
        onDone: (r) => {
          for (const c of copies) rmSync(c, { force: true })
          try {
            rmdirSync(dir) // only if empty
          } catch {
            /* other files there */
          }
          done(r)
        }
      }
    }
    const args = ['--output-format', 'stream-json']
    if (o.scheduled) args.push('--approval-mode','plan')
    if (s.model && s.model !== 'default') args.push('-m', s.model)
    if (s.nativeSessionId) args.push('--resume', s.nativeSessionId)
    args.push('-p', ' ') // prompt body arrives on stdin and is appended to -p
    const child = spawnCli({ exe, args, cwd: s.cwd })
    let failure: string | undefined
    const turn = drive(child, prompt, h, (ev) => {
      const type = ev.type as string
      if (type === 'init' && typeof ev.session_id === 'string') h.onSessionId(ev.session_id)
      else if (type === 'message' && ev.role === 'assistant') h.onText(String(ev.content ?? ''))
      else if (type === 'tool_use') h.onTool(String(ev.tool_name ?? 'tool'), summarizeInput(ev.parameters))
      else if (type === 'error') failure = String(ev.message ?? 'Error')
      else if (type === 'result' && ev.status === 'error') failure = String((ev.error as any)?.message ?? 'Error')
    }, () => failure)
    return turn
  }
}

import { grokAdapter } from './grok'
export const cliAdapters: Record<'claude' | 'codex' | 'antigravity' | 'gemini' | 'grok', CliAdapter> = {
  grok:grokAdapter,
  claude: claudeAdapter,
  codex: codexAdapter,
  antigravity: antigravityAdapter,
  gemini: geminiAdapter
}

export function cliExe(id: ProviderId): string | undefined {
  return exeCache.get(id)
}
