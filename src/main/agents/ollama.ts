import { which } from './proc'
import type { ModelOption, ProviderStatus } from '@shared/types'
import { getSettings } from '../store'

export interface OllamaModelInfo {
  contextTokens?: number
  tools: boolean
  vision?: boolean
}

export type OllamaProbe =
  | { kind: 'unreachable'; error: string }
  | { kind: 'empty'; version?: string }
  | { kind: 'ok'; version?: string; models: ModelOption[] }

function base(): string {
  return getSettings().ollamaUrl.replace(/\/+$/, '')
}

async function getJson<T>(path: string, init?: RequestInit, timeoutMs = 4000): Promise<T> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const r = await fetch(base() + path, { ...init, signal: ctl.signal })
    if (!r.ok) throw new Error(`HTTP ${r.status} ${await r.text().catch(() => '')}`.trim())
    return (await r.json()) as T
  } finally {
    clearTimeout(t)
  }
}

export async function probeOllama(): Promise<OllamaProbe> {
  let version: string | undefined
  try {
    version = (await getJson<{ version: string }>('/api/version')).version
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; errors?: { code?: string }[] } }
    const code = err.cause?.code ?? err.cause?.errors?.[0]?.code
    const msg = err.name === 'AbortError' || err.name === 'TimeoutError' ? 'timed out' : code === 'ECONNREFUSED' ? 'connection refused' : (code ?? err.message)
    return { kind: 'unreachable', error: msg }
  }
  try {
    const tags = await getJson<{ models: { name: string; details?: { parameter_size?: string } }[] }>('/api/tags')
    if (!tags.models?.length) return { kind: 'empty', version }
    return {
      kind: 'ok',
      version,
      models: tags.models.map((m) => ({ id: m.name, label: m.details?.parameter_size ? `${m.name} · ${m.details.parameter_size}` : m.name }))
    }
  } catch (e) {
    return { kind: 'unreachable', error: String(e) }
  }
}

const infoCache = new Map<string, OllamaModelInfo>()
export async function modelInfo(model: string): Promise<OllamaModelInfo> {
  const hit = infoCache.get(model)
  if (hit) return hit
  try {
    const j = await getJson<{ model_info?: Record<string, unknown>; capabilities?: string[]; parameters?: string }>(
      '/api/show',
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model }) },
      8000
    )
    let ctx: number | undefined
    for (const [k, v] of Object.entries(j.model_info ?? {})) if (k.endsWith('.context_length') && typeof v === 'number') ctx = v
    const numCtx = /num_ctx\s+(\d+)/.exec(j.parameters ?? '')
    if (numCtx) ctx = Number(numCtx[1])
    const info = { contextTokens: ctx, tools: (j.capabilities ?? []).includes('tools'), vision: (j.capabilities ?? []).includes('vision') }
    infoCache.set(model, info)
    return info
  } catch {
    return { tools: false }
  }
}

export async function detectOllama(): Promise<ProviderStatus> {
  const p = await probeOllama()
  const st: ProviderStatus = {
    id: 'ollama',
    name: 'Ollama',
    available: p.kind !== 'unreachable',
    baseUrl: base(),
    models: p.kind === 'ok' ? p.models : [],
    capabilities: { structuredEvents: true, resume: true, nativeMcp: false, nativeSkills: false, mcpTransports: ['stdio', 'http'], mcpNeedsRestart: false },
    auth: 'ok',
    authDetail: 'Local server, no account needed'
  }
  if (p.kind === 'unreachable') {
    const exe = await which('ollama').catch(() => null)
    st.error = exe
      ? `Ollama is installed but its server isn't running at ${base()} (${p.error}). Start the Ollama app or run “ollama serve”.`
      : `Ollama server is not reachable at ${base()} (${p.error}). Install Ollama from ollama.com or change the address.`
    if (exe) st.path = exe
  }
  if (p.kind === 'empty') st.error = 'Ollama is running, but no models are installed. Run “ollama pull <model>”.'
  if (p.kind !== 'unreachable') st.version = p.version
  return st
}

export interface OllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  images?: string[] // base64, for vision models
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[]
  tool_name?: string
}

export interface OllamaTool {
  type: 'function'
  function: { name: string; description?: string; parameters: Record<string, unknown> }
}

// Streams one /api/chat call. Resolves with the assistant message (including any tool calls).
export async function ollamaChat(
  model: string,
  messages: OllamaMessage[],
  opts: { signal: AbortSignal; tools?: OllamaTool[]; numCtx?: number; onDelta: (t: string) => void }
): Promise<OllamaMessage> {
  let r: Response
  try {
    r = await fetch(base() + '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true, tools: opts.tools?.length ? opts.tools : undefined, options: opts.numCtx ? { num_ctx: opts.numCtx } : undefined }),
      signal: opts.signal
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new Error(`Lost connection to Ollama at ${base()}: ${String((e as Error).cause ?? e)}`)
  }
  if (!r.ok || !r.body) throw new Error(`Ollama returned HTTP ${r.status}: ${await r.text().catch(() => '')}`)
  const reader = r.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  const out: OllamaMessage = { role: 'assistant', content: '' }
  try {
    for (;;) {
      const { value, done } = await reader.read()
      buf += done ? dec.decode()+'\n' : dec.decode(value, { stream: true })
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        const j = JSON.parse(line) as { message?: OllamaMessage; error?: string; done?: boolean }
        if (j.error) throw new Error(j.error)
        if (j.message?.content) {
          out.content += j.message.content
          opts.onDelta(j.message.content)
        }
        if (j.message?.tool_calls?.length) out.tool_calls = [...(out.tool_calls ?? []), ...j.message.tool_calls]
      }
      if(done) break
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    if (e instanceof Error && /terminated|ECONNRESET|socket/i.test(e.message + String(e.cause ?? '')))
      throw new Error(`Lost connection to Ollama during generation (${base()})`)
    throw e
  }
  return out
}
