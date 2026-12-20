import { watch, type FSWatcher } from 'chokidar'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { NoteDetail, VaultGraph } from '@shared/types'
import type { Chunk, RetrievedChunk } from '@shared/retrieval'
import { activity, broadcast } from '../bus'

let worker: Worker | null = null
let watcher: FSWatcher | null = null
let nextId = 1
let graphVersion=0
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
let currentGraph: VaultGraph = { nodes: [], edges: [], unresolved: [], version: 0 }
let currentProject: { id: string; name: string } | null = null
let ready = Promise.resolve()

function ensureWorker(): Worker {
  if (worker) return worker
  worker = new Worker(join(__dirname, 'indexer.js'))
  const source=worker
  worker.on('message', (m: any) => {
    if(worker!==source) return
    if(m.type==='error') broadcast('vault:error',m.error)
    if (m.type === 'reply') {
      const p = pending.get(m.id)
      pending.delete(m.id)
      if (m.error) p?.reject(new Error(m.error))
      else p?.resolve(m.result)
    } else if (m.type === 'graph') {
      currentGraph = {...m.graph,version:++graphVersion}
      broadcast('vault:graph', currentGraph)
    } else if (m.type === 'progress') {
      broadcast('vault:progress', m.progress)
      const id = 'index:' + m.progress.vault
      if (m.progress.phase === 'ready') activity.remove(id)
      else
        activity.upsert({
          id,
          kind: 'index',
          priority: 1,
          label: m.progress.total ? `Indexing notes · ${m.progress.done}/${m.progress.total}` : 'Scanning notes…',
          detail: m.progress.vault,
          projectId: currentProject?.id,
          projectName: currentProject?.name,
          progress: m.progress.total ? { done: m.progress.done, total: m.progress.total } : undefined,
          action: 'graph'
        })
    }
  })
  worker.on('error', (e) => {
    if(worker!==source) return
    stopVault()
    broadcast('vault:error', String(e))
  })
  return worker
}

function request<T>(msg: Record<string, unknown>): Promise<T> {
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
    ensureWorker().postMessage({ ...msg, id })
  })
}

export function setVaults(project: { id: string; name: string }, vaults: string[]): void {
  if(worker) stopVault()
  currentProject = project
  const w = ensureWorker()
  void watcher?.close()
  watcher = null
  w.postMessage({ type: 'index', vaults })
  // a graph reply after the index message means indexing finished (worker processes messages in order)
  ready = request<VaultGraph>({ type: 'graph' }).then(() => undefined)
  void ready.catch(()=>{})
  if (!vaults.length) return
  watcher = watch(vaults, {
    ignoreInitial: true, followSymlinks:false,
    ignored: (p: string) => /[\\/](\.obsidian|\.git|node_modules|\.trash)([\\/]|$)/.test(p),
    awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 }
  })
  watcher.on('error', (err) => console.warn('[vault-watch]', String(err)))
  watcher.on('all', (event, path) => {
    if (worker===w && ['add', 'change', 'unlink', 'unlinkDir'].includes(event)) w.postMessage({ type: 'fs', event, path })
  })
}

export function getGraph(): VaultGraph {
  return currentGraph
}

export async function retrieveContext(question: string, maxChars: number): Promise<RetrievedChunk[]> {
  const index=ready
  await index
  if(index!==ready || !currentProject) return []
  return request<RetrievedChunk[]>({ type: 'retrieve', question, maxChars })
}

export function noteDetail(path: string): Promise<NoteDetail | null> {
  return request<NoteDetail | null>({ type: 'detail', path })
}

export function getChunk(path: string, heading?: string): Promise<Chunk | null> {
  return request<Chunk | null>({ type: 'chunk', path, heading })
}

export function stopVault(): void {
  void watcher?.close()
  watcher=null
  for(const item of activity.list()) {
    if(item.kind==='index' && item.projectId===currentProject?.id) activity.remove(item.id)
  }
  void worker?.terminate()
  worker = null
  for(const p of pending.values()) p.reject(new Error('Markdown index changed.'))
  pending.clear()
  ready=Promise.resolve()
  currentProject=null
  currentGraph={nodes:[],edges:[],unresolved:[],version:0}
}
