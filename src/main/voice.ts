// Local speech-to-text models (Whisper, ONNX, run in the renderer with transformers.js).
// Downloads are resumable: each file is written to <name>.part and continued with an HTTP Range request,
// so Pause / Resume works within a session and after a restart.
import { protocol, net } from 'electron'
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { VoiceModelId, VoiceModelState } from '@shared/types'
import { broadcast } from './bus'
import { dataDir, readJson, writeJson } from './store'

export const VOICE_MODELS: Record<VoiceModelId, { repo: string; label: string; approxMB: number }> = {
  tiny: { repo: 'onnx-community/whisper-tiny', label: 'Whisper Tiny', approxMB: 43 },
  base: { repo: 'onnx-community/whisper-base', label: 'Whisper Base', approxMB: 79 },
  small: { repo: 'onnx-community/whisper-small', label: 'Whisper Small', approxMB: 252 }
}

// Everything transformers.js reads for a q8 (quantized) Whisper pipeline.
const FILES = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx'
]

interface Manifest {
  repo: string
  files: { path: string; size: number }[]
}

const modelDir = (id: VoiceModelId): string => dataDir('models', 'whisper-' + id)
const states = new Map<VoiceModelId, VoiceModelState>()
const running = new Map<VoiceModelId, AbortController>()

function publish(st: VoiceModelState): void {
  states.set(st.id, st)
  broadcast('voice:state', st)
}

function onDisk(id: VoiceModelId): { received: number; total: number; complete: boolean; partial: boolean } {
  const dir = modelDir(id)
  const man = readJson<Manifest | null>(join(dir, 'manifest.json'), null)
  if (!man) return { received: 0, total: VOICE_MODELS[id].approxMB * 1048576, complete: false, partial: false }
  let received = 0
  let complete = true
  let partial = false
  for (const f of man.files) {
    const full = join(dir, f.path)
    if (existsSync(full) && statSync(full).size === f.size) received += f.size
    else {
      complete = false
      if (existsSync(full + '.part')) {
        received += statSync(full + '.part').size
        partial = true
      }
    }
  }
  return { received, total: man.files.reduce((a, f) => a + f.size, 0), complete, partial: partial || (!complete && received > 0) }
}

export function voiceState(id: VoiceModelId): VoiceModelState {
  const live = states.get(id)
  if (live && (live.status === 'downloading' || live.status === 'error')) return live
  const d = onDisk(id)
  return { id, status: d.complete ? 'ready' : d.partial ? 'paused' : 'none', received: d.received, total: d.total }
}

export function voiceStates(): VoiceModelState[] {
  return (Object.keys(VOICE_MODELS) as VoiceModelId[]).map(voiceState)
}

async function manifest(id: VoiceModelId, signal: AbortSignal): Promise<Manifest> {
  const file = join(modelDir(id), 'manifest.json')
  const have = readJson<Manifest | null>(file, null)
  if (have) return have
  const repo = VOICE_MODELS[id].repo
  const sizes = new Map<string, number>()
  for (const sub of ['', 'onnx']) {
    const r = await fetch(`https://huggingface.co/api/models/${repo}/tree/main${sub ? '/' + sub : ''}`, { signal })
    if (!r.ok) throw new Error(`Hugging Face returned ${r.status} while listing ${repo}`)
    for (const f of (await r.json()) as { path: string; size?: number; type: string }[]) if (f.type === 'file' && f.size) sizes.set(f.path, f.size)
  }
  const files = FILES.map((path) => {
    const size = sizes.get(path)
    if (!size) throw new Error(`${repo} has no ${path}`)
    return { path, size }
  })
  const man: Manifest = { repo, files }
  mkdirSync(modelDir(id), { recursive: true })
  writeJson(file, man)
  return man
}

// Resumes from <dest>.part. The ETag of the first response is kept next to it, and resuming sends
// If-Range: if the file changed upstream, the server answers 200 with the whole new file and we start over,
// so bytes from two revisions are never mixed.
async function fetchFile(url: string, dest: string, size: number, signal: AbortSignal, onBytes: (n: number) => void): Promise<void> {
  if (existsSync(dest) && statSync(dest).size === size) return
  mkdirSync(dirname(dest), { recursive: true })
  const part = dest + '.part'
  const tagFile = part + '.etag'
  let start = existsSync(part) ? statSync(part).size : 0
  const etag = start && existsSync(tagFile) ? readFileSync(tagFile, 'utf8').trim() : ''
  if (start > size || (start && !etag)) {
    rmSync(part, { force: true })
    start = 0
  }
  if (start < size) {
    const headers: Record<string, string> = start ? { Range: `bytes=${start}-`, 'If-Range': etag } : {}
    const r = await fetch(url, { signal, headers })
    if (!r.ok || !r.body) throw new Error(`Download failed (${r.status}) for ${url.split('/').pop()}`)
    if (start) {
      const cr = /bytes (\d+)-/.exec(r.headers.get('content-range') ?? '')
      if (r.status !== 206 || Number(cr?.[1]) !== start) start = 0 // changed upstream or range ignored: start over
    }
    const tag = r.headers.get('etag') ?? r.headers.get('x-linked-etag') ?? ''
    if (!start) writeFileSync(tagFile, tag)
    const count = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        onBytes(chunk.byteLength)
        cb(null, chunk)
      }
    })
    // pipeline() rejects on network, disk (e.g. disk full) and abort errors alike, and closes the file.
    await pipeline(Readable.fromWeb(r.body as never), count, createWriteStream(part, { flags: start ? 'a' : 'w' }), { signal })
  }
  const got = statSync(part).size
  if (got !== size) throw new Error(`${dest.split(/[\\/]/).pop()} is incomplete (${got} of ${size} bytes). Resume to continue.`)
  renameSync(part, dest)
  rmSync(tagFile, { force: true })
}

const tasks = new Map<VoiceModelId, Promise<void>>()

export function downloadVoiceModel(id: VoiceModelId): Promise<void> {
  if (!VOICE_MODELS[id]) throw new Error('Unknown voice model: ' + id)
  if (running.has(id)) return tasks.get(id) ?? Promise.resolve()
  const t = runDownload(id).finally(() => {
    if (tasks.get(id) === t) tasks.delete(id)
  })
  tasks.set(id, t)
  return t
}

async function runDownload(id: VoiceModelId): Promise<void> {
  const ac = new AbortController()
  running.set(id, ac)
  const base = onDisk(id)
  const st: VoiceModelState = { id, status: 'downloading', received: base.received, total: base.total, bytesPerSec: 0 }
  publish(st)
  // Speed is an average since (re)start, shown only after a second of data, so the ETA doesn't jump around.
  const t0 = Date.now()
  let last = t0
  let sinceStart = 0
  const tick = (n: number): void => {
    st.received += n
    sinceStart += n
    const now = Date.now()
    if (now - last >= 250) {
      last = now
      st.bytesPerSec = now - t0 >= 1000 ? Math.round((sinceStart * 1000) / (now - t0)) : undefined
      publish({ ...st })
    }
  }
  try {
    const man = await manifest(id, ac.signal)
    st.total = man.files.reduce((a, f) => a + f.size, 0)
    st.received = onDisk(id).received
    publish({ ...st })
    for (const f of man.files)
      await fetchFile(`https://huggingface.co/${man.repo}/resolve/main/${f.path}`, join(modelDir(id), f.path), f.size, ac.signal, tick)
    if (running.get(id) === ac) running.delete(id)
    states.delete(id)
    publish(voiceState(id))
  } catch (e) {
    if (running.get(id) === ac) running.delete(id)
    if (ac.signal.aborted) {
      states.delete(id)
      publish(voiceState(id)) // paused (or removed by cancel)
    } else publish({ ...voiceState(id), status: 'error', error: String((e as Error).message ?? e) })
  }
}

export function pauseVoiceModel(id: VoiceModelId): void {
  running.get(id)?.abort()
}

// Cancel (while downloading) or delete. Waits for an aborted download to close its files first.
export async function removeVoiceModel(id: VoiceModelId): Promise<void> {
  running.get(id)?.abort()
  await tasks.get(id)?.catch(() => undefined)
  states.delete(id)
  rmSync(modelDir(id), { recursive: true, force: true })
  publish(voiceState(id))
}

export function pauseAllVoiceDownloads(): void {
  for (const ac of running.values()) ac.abort()
}

// kqmodel://m/whisper-base/onnx/encoder_model_quantized.onnx → only finished model files, read-only.
export function modelScheme(): Electron.CustomScheme {
  return { scheme: 'kqmodel', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
}

export function handleModelScheme(): void {
  protocol.handle('kqmodel', async (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '')
    const m = /^whisper-(tiny|base|small)\/([\w./-]+)$/.exec(rel)
    const cors = { 'Access-Control-Allow-Origin': '*' }
    if (!m || m[2].includes('..') || !FILES.includes(m[2])) return new Response('Not found', { status: 404, headers: cors })
    const file = join(modelDir(m[1] as VoiceModelId), m[2])
    if (!existsSync(file)) return new Response('Not found', { status: 404, headers: cors })
    const r = await net.fetch(pathToFileURL(file).toString())
    return new Response(r.body, { status: 200, headers: { ...cors, 'Content-Type': file.endsWith('.json') ? 'application/json' : 'application/octet-stream', 'Content-Length': String(statSync(file).size) } })
  })
}
