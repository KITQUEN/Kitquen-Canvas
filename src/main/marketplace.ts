import { githubMcp, launchConfig } from '@shared/mcp-auth'
import { app, safeStorage } from 'electron'
import { cp, mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import type { McpServerConfig, McpStatus, SkillInfo } from '@shared/types'
import { splitFrontmatter } from '@shared/mdlinks'
import { dataDir, readJson, writeJson } from './store'
import { activity, broadcast } from './bus'
import { which } from './agents/proc'

// ---------------- Secrets (Windows DPAPI via Electron safeStorage) ----------------

const secretsFile = (): string => dataDir('secrets.json')

export function setSecret(key: string, value: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('System credential encryption is not available')
  const all = readJson<Record<string, string>>(secretsFile(), {})
  all[key] = safeStorage.encryptString(value).toString('base64')
  writeJson(secretsFile(), all)
}

export function getSecret(key: string): string | undefined {
  const v = readJson<Record<string, string>>(secretsFile(), {})[key]
  if (!v) return undefined
  try {
    return safeStorage.decryptString(Buffer.from(v, 'base64'))
  } catch {
    return undefined
  }
}

export function deleteSecretsWithPrefix(prefix: string): void {
  const all = readJson<Record<string, string>>(secretsFile(), {})
  for (const k of Object.keys(all)) if (k.startsWith(prefix)) delete all[k]
  writeJson(secretsFile(), all)
}

// ---------------- Skills ----------------

function catalogDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'catalog') : join(app.getAppPath(), 'resources', 'catalog')
}

interface SkillState {
  enabled: Record<string, boolean>
  sources: Record<string, string>
}
const skillStateFile = (): string => dataDir('skills.json')

async function readSkillDir(dir: string, installed: boolean, state: SkillState): Promise<SkillInfo | null> {
  const file = join(dir, 'SKILL.md')
  if (!existsSync(file)) return null
  const src = await readFile(file, 'utf8')
  const { fm, body } = splitFrontmatter(src)
  const id = String(fm.name ?? basename(dir))
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
  const example = /##\s*Example\s*\n([\s\S]*?)(\n##\s|$)/i.exec(body)?.[1]?.trim()
  const requires = Array.isArray(fm.requires) ? fm.requires.map(String) : typeof fm.requires === 'string' ? [fm.requires] : []
  return {
    id,
    name: String(fm.title ?? fm.name ?? id),
    description: String(fm.description ?? ''),
    author: String(fm.author ?? 'Unknown'),
    icon: String(fm.icon ?? 'sparkles'),
    source: installed ? (state.sources[id] ?? dir) : 'Kitquen catalog',
    version: String(fm.version ?? '1.0.0'),
    enabled: installed ? state.enabled[id] !== false : false,
    installed,
    path: dir,
    instructions: body.trim(),
    example,
    requires
  }
}

export async function listSkills(): Promise<SkillInfo[]> {
  const state = readJson<SkillState>(skillStateFile(), { enabled: {}, sources: {} })
  const out = new Map<string, SkillInfo>()
  const instDir = dataDir('skills')
  await mkdir(instDir, { recursive: true })
  for (const e of await readdir(instDir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    const s = await readSkillDir(join(instDir, e.name), true, state)
    if (s) out.set(s.id, s)
  }
  const cat = join(catalogDir(), 'skills')
  if (existsSync(cat))
    for (const e of await readdir(cat, { withFileTypes: true })) {
      if (!e.isDirectory()) continue
      const s = await readSkillDir(join(cat, e.name), false, state)
      if (!s) continue
      const inst = out.get(s.id)
      if (inst) {
        if (inst.version !== s.version) (inst as SkillInfo & { update?: string }).update = s.version
      } else out.set(s.id, s)
    }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export async function installSkill(fromDir: string, sourceLabel: string): Promise<SkillInfo> {
  const state = readJson<SkillState>(skillStateFile(), { enabled: {}, sources: {} })
  const probe = await readSkillDir(fromDir, false, state)
  if (!probe) throw new Error('The folder does not contain a SKILL.md file')
  const dest = join(dataDir('skills'), probe.id)
  await rm(dest, { recursive: true, force: true })
  await cp(fromDir, dest, { recursive: true })
  state.enabled[probe.id] = true
  state.sources[probe.id] = sourceLabel
  writeJson(skillStateFile(), state)
  return (await readSkillDir(dest, true, state))!
}

export async function installCatalogSkill(id: string): Promise<SkillInfo> {
  const all = await listSkills()
  const s = all.find((x) => x.id === id)
  if (!s?.path) throw new Error('Unknown skill ' + id)
  const catPath = join(catalogDir(), 'skills', basename(s.path))
  return installSkill(existsSync(catPath) ? catPath : s.path, 'Kitquen catalog')
}

export function setSkillEnabled(id: string, enabled: boolean): void {
  const state = readJson<SkillState>(skillStateFile(), { enabled: {}, sources: {} })
  state.enabled[id] = enabled
  writeJson(skillStateFile(), state)
}

export async function removeSkill(id: string): Promise<void> {
  await rm(join(dataDir('skills'), id), { recursive: true, force: true })
  const state = readJson<SkillState>(skillStateFile(), { enabled: {}, sources: {} })
  delete state.enabled[id]
  delete state.sources[id]
  writeJson(skillStateFile(), state)
}

// ---------------- MCP ----------------

const mcpFile = (): string => dataDir('mcp.json')

export function mcpCatalog(): McpServerConfig[] {
  return readJson<McpServerConfig[]>(join(catalogDir(), 'mcp.json'), [])
}

export function listMcp(): McpServerConfig[] {
  return readJson<McpServerConfig[]>(mcpFile(), [])
}

const statuses = new Map<string, McpStatus>()
export function mcpStatuses(): McpStatus[] {
  return listMcp().map((c) => statuses.get(c.id) ?? { id: c.id, state: 'configured', tools: [] })
}

export function saveMcp(cfg: McpServerConfig, secrets: Record<string, string>): McpServerConfig {
  const list = listMcp()
  const c = { ...cfg, id: cfg.id || randomUUID() }
  const old=list.find(entry=>entry.id===c.id)
  if(old && (old.url!==c.url || old.transport!==c.transport)){
    c.secretKeys=[]
    c.githubOAuth=false
  }
  if(c.browserAuth)launchConfig(c)
  if(!githubMcp(c) || secrets.GITHUB_TOKEN || secrets.AUTHORIZATION)c.githubOAuth=false
  if(!c.githubOAuth)deleteSecretsWithPrefix('github-oauth:'+c.id+':')
  for (const [k, v] of Object.entries(secrets)) if (v) setSecret(`mcp:${c.id}:${k}`, v)
  c.secretKeys = [...new Set([...(c.secretKeys ?? []), ...Object.keys(secrets).filter((k) => secrets[k])])]
  const i = list.findIndex((x) => x.id === c.id)
  if (i >= 0) list[i] = c
  else list.push(c)
  writeJson(mcpFile(), list)
  statuses.set(c.id, { id: c.id, state: 'configured', tools: [] })
  void closeClient(c.id)
  broadcast('mcp:status', mcpStatuses())
  return c
}

export async function disconnectMcp(id: string): Promise<void> {
  await closeClient(id)
  statuses.set(id, { id, state: 'configured', tools: [] })
  broadcast('mcp:status', mcpStatuses())
}

export async function removeMcp(id: string): Promise<void> {
  await closeClient(id)
  writeJson(mcpFile(), listMcp().filter((x) => x.id !== id))
  deleteSecretsWithPrefix('github-oauth:'+id+':')
  deleteSecretsWithPrefix(`mcp:${id}:`)
  statuses.delete(id)
  broadcast('mcp:status', mcpStatuses())
}

export function githubBearer(cfg:McpServerConfig){
  if(!githubMcp(cfg)||!cfg.githubOAuth)return
  const token=getSecret('github-oauth:'+cfg.id+':token')
  if(!token)throw Error('Sign in with GitHub again in Marketplace → MCP.')
  return token
}

export function mcpEnv(cfg: McpServerConfig): Record<string, string> {
  const env: Record<string, string> = {}
  for (const k of cfg.secretKeys ?? []) {
    const v = getSecret(`mcp:${cfg.id}:${k}`)
    if (v !== undefined) env[k] = v
  }
  return env
}

export async function resolveCommand(cmd: string): Promise<string> {
  if (/[\\/]/.test(cmd)) return cmd
  return (await which(cmd)) ?? cmd
}

// Use npm's JS entry point directly. Windows .cmd shims require a shell and
// cannot be launched by all agent runtimes.
export async function resolveMcpProcess(cfg:McpServerConfig){
  const command=cfg.command ? await resolveCommand(cfg.command) : undefined
  const args=cfg.args??[]
  if(process.platform==='win32' && cfg.command==='npx' && command && /\\npx\.cmd$/i.test(command)){
    const cli=join(dirname(command),'node_modules','npm','bin','npx-cli.js')
    const node=await which('node.exe')
    if(node && existsSync(cli))return {command:node,args:[cli,...args]}
  }
  return {command,args}
}

const clients = new Map<string, Client>()

async function closeClient(id: string): Promise<void> {
  const c = clients.get(id)
  clients.delete(id)
  await c?.close().catch(() => {})
}

async function connect(cfg: McpServerConfig): Promise<Client> {
  const existing = clients.get(cfg.id)
  if (existing) return existing
  const client = new Client({ name: 'kitquen-canvas', version: app.getVersion() })
  cfg=launchConfig(cfg)
  const env = mcpEnv(cfg)
  const github=githubBearer(cfg)
  if(github)env.AUTHORIZATION='Bearer '+github
  if(githubMcp(cfg)&&!env.AUTHORIZATION&&!env.GITHUB_TOKEN)throw Error('Choose Sign in with GitHub to authorize this MCP server.')
  if (cfg.transport === 'stdio') {
    if (!cfg.command) throw new Error('No command configured')
    const launch=await resolveMcpProcess(cfg)
    const transport = new StdioClientTransport({
      ...launch, command:launch.command!,
      env: cfg.category || cfg.browserAuth ? env : { ...(process.env as Record<string, string>), ...env },
      stderr: 'pipe'
    })
    let diagnostic=''
    transport.stderr?.on('data',chunk=>{diagnostic=(diagnostic+String(chunk)).slice(-8192)})
    try { await client.connect(transport) }
    catch(error){
      await transport.close().catch(()=>{})
      if(!/Connection closed|-32000/i.test(String(error)))throw error
      // Only show known categories. OAuth redirects and tokens can appear on stderr.
      const message=[
        [/EADDRINUSE|port.*in use/i,'OAuth callback port is busy. Close duplicate connections and retry.'],
        [/ENOTFOUND|ECONNRESET|ETIMEDOUT|fetch failed|ECONNREFUSED/i,'Network connection failed. Check the server address and network.'],
        [/CERT_|certificate/i,'The server certificate could not be verified.'],
        [/registration|invalid_client|client_id/i,'OAuth registration failed. Check the provider’s public Client ID under Registered OAuth client.'],
        [/401|403|unauthorized|access_denied/i,'Authorization failed. Sign in again or check the provider permissions.'],
        [/404|405/i,'The endpoint or package was not found. Check the MCP URL and package.'],
        [/timed out|timeout expired/i,'Sign-in timed out. Retry and complete sign-in in your browser.'],
        [/EBADENGINE|File is not defined|undici|SyntaxError/i,'Check your Node.js version. Use a current Node.js LTS release.'],
        [/npm error|ENOENT|EPERM/i,'npm could not start the server. Check Node.js, npm and folder permissions.']
      ] as const
      throw Error(cfg.name+': '+(message.find(([pattern])=>pattern.test(diagnostic))?.[1]??'MCP process closed before initialization. Check server credentials and runtime. (-32000)'))
    }
  } else {
    if (!cfg.url) throw new Error('No URL configured')
    const headers: Record<string, string> = {}
    if (env.AUTHORIZATION) headers.Authorization = env.AUTHORIZATION
    else {
      // A single *_TOKEN / *_API_KEY secret is sent as a bearer token.
      const tokenKey = Object.keys(env).find((k) => /(TOKEN|API_KEY)$/i.test(k))
      if (tokenKey) headers.Authorization = `Bearer ${env[tokenKey]}`
    }
    const url = new URL(cfg.url)
    const requestInit:RequestInit={headers,redirect:github?'error':'follow'}
    const transport =
      cfg.transport === 'sse'
        ? new SSEClientTransport(url, { requestInit })
        : new StreamableHTTPClientTransport(url, { requestInit })
    await client.connect(transport)
  }
  clients.set(cfg.id, client)
  return client
}

export async function testMcp(id: string): Promise<McpStatus> {
  const cfg = listMcp().find((c) => c.id === id)
  if (!cfg) throw new Error('Unknown MCP server')
  activity.upsert({ id: 'mcp:' + id, kind: 'mcp', priority: 1, label: `Connecting ${cfg.name}…` })
  await closeClient(id)
  let st: McpStatus
  try {
    const client = await withTimeout(connect(cfg), cfg.browserAuth || cfg.args?.[1]?.startsWith('mcp-remote@') ? 180000 : 45000, 'Connection timed out')
    const { tools } = await withTimeout(client.listTools(), 20000, 'Listing tools timed out')
    st = { id, state: 'connected', tools: tools.map((t) => ({ name: t.name, description: t.description })), testedAt: Date.now() }
    activity.remove('mcp:' + id)
  } catch (e) {
    await closeClient(id)
    st = { id, state: 'error', tools: [], error: String((e as Error).message ?? e), testedAt: Date.now() }
    activity.upsert({ id: 'mcp:' + id, kind: 'mcp', priority: 2, label: `${cfg.name}: connection failed`, detail: st.error })
    setTimeout(() => activity.remove('mcp:' + id), 15000)
  }
  statuses.set(id, st)
  broadcast('mcp:status', mcpStatuses())
  return st
}

export async function mcpTools(ids: string[]): Promise<{ server: McpServerConfig; tools: { name: string; description?: string; inputSchema: Record<string, unknown> }[] }[]> {
  const out = []
  for (const id of ids) {
    const cfg = listMcp().find((c) => c.id === id)
    if (!cfg) continue
    try {
      const client = await connect(cfg)
      const { tools } = await client.listTools()
      out.push({ server: cfg, tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema as Record<string, unknown> })) })
    } catch (e) {
      statuses.set(id, { id, state: 'error', tools: [], error: String(e) })
    }
  }
  return out
}

export async function callMcpTool(id: string, name: string, args: Record<string, unknown>): Promise<string> {
  const cfg = listMcp().find((c) => c.id === id)
  if (!cfg) throw new Error('Unknown MCP server')
  const client = await connect(cfg)
  const r = (await client.callTool({ name, arguments: args })) as { content?: { type: string; text?: string }[]; isError?: boolean }
  const text = (r.content ?? []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')
  return r.isError ? 'Tool error: ' + text : text
}

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(msg)), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      }
    )
  })
}

export async function closeAllMcp(): Promise<void> {
  await Promise.all([...clients.keys()].map(closeClient))
}
