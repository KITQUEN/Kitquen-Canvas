// Vault indexer running in a worker thread so parsing never blocks the UI or the main process.
import { parentPort } from 'node:worker_threads'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { parseMarkdown, resolveLink, type ParsedDoc, type ResolveIndex } from '../../shared/mdlinks'
import { chunkMarkdown, retrieve, type Chunk } from '../../shared/retrieval'
import type { NoteDetail, UnresolvedLink, VaultEdge, VaultGraph, VaultNode } from '../../shared/types'

interface Doc {
  path: string
  vault: string
  rel: string
  parsed: ParsedDoc
  mtime: number
}

const docs = new Map<string, Doc>() // key: lowercased absolute path
let vaults: string[] = []
let graph: VaultGraph = { nodes: [], edges: [], unresolved: [], version: 0 }
let chunks: Chunk[] = []
const resolvedLinks = new Map<string, { raw: string; target: string | null; ambiguous?: string[] }[]>()

const post = (m: unknown): void => parentPort!.postMessage(m)
const toRel = (vault: string, p: string): string => relative(vault, p).split(sep).join('/')

async function walk(dir: string, out: string[]): Promise<void> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue
    const p = join(dir, e.name)
    if (e.isDirectory()) await walk(p, out)
    else if (e.isFile() && /\.md$/i.test(e.name)) out.push(p)
  }
}

async function loadDoc(vault: string, path: string): Promise<Doc | null> {
  try {
    const [src, st] = await Promise.all([readFile(path, 'utf8'), stat(path)])
    const rel = toRel(vault, path)
    const name = rel.slice(rel.lastIndexOf('/') + 1)
    return { path, vault, rel, parsed: parseMarkdown(src, name), mtime: st.mtimeMs }
  } catch {
    return null
  }
}

function rebuild(): void {
  const nodes: VaultNode[] = []
  const edges: VaultEdge[] = []
  const unresolved: UnresolvedLink[] = []
  const degree = new Map<string, number>()
  resolvedLinks.clear()
  const byVault = new Map<string, Doc[]>()
  for (const d of docs.values()) {
    if (!byVault.has(d.vault)) byVault.set(d.vault, [])
    byVault.get(d.vault)!.push(d)
  }
  const edgeKeys = new Set<string>()
  const linkTargets = new Map<string, string[]>()
  for (const [vault, list] of byVault) {
    const index: ResolveIndex = { files: list.map((d) => d.rel), aliases: new Map() }
    for (const d of list)
      for (const a of d.parsed.aliases) {
        const k = a.toLowerCase()
        index.aliases.set(k, [...(index.aliases.get(k) ?? []), d.rel])
      }
    const relToPath = new Map(list.map((d) => [d.rel, d.path]))
    for (const d of list) {
      const resolved: { raw: string; target: string | null; ambiguous?: string[] }[] = []
      const targets: string[] = []
      for (const l of d.parsed.links) {
        if (!l.target) continue // same-note heading link
        const r = resolveLink(l, d.rel, index)
        if (r.kind === 'ok') {
          const target = relToPath.get(r.rel)!
          resolved.push({ raw: l.raw, target })
          if (target !== d.path) {
            targets.push(target)
            const key = d.path + '→' + target
            if (!edgeKeys.has(key)) {
              edgeKeys.add(key)
              edges.push({ source: d.path, target, kind: l.kind })
              degree.set(d.path, (degree.get(d.path) ?? 0) + 1)
              degree.set(target, (degree.get(target) ?? 0) + 1)
            }
          }
        } else {
          const candidates = r.kind === 'ambiguous' ? r.candidates.map((c) => relToPath.get(c)!) : []
          resolved.push({ raw: l.raw, target: null, ambiguous: candidates.length ? candidates : undefined })
          unresolved.push({ from: d.path, raw: l.raw, candidates })
        }
      }
      resolvedLinks.set(d.path.toLowerCase(), resolved)
      linkTargets.set(d.path, [...new Set(targets)])
    }
    void vault
  }
  for (const d of docs.values()) {
    const deg = degree.get(d.path) ?? 0
    nodes.push({
      id: d.path,
      vault: d.vault,
      rel: d.rel,
      title: d.parsed.title,
      aliases: d.parsed.aliases,
      headings: d.parsed.headings.map((h) => h.text),
      degree: deg,
      orphan: deg === 0
    })
  }
  chunks = [...docs.values()].flatMap((d) => chunkMarkdown(d.path, d.rel, d.parsed.title, d.parsed.aliases, d.parsed.body, linkTargets.get(d.path) ?? []))
  graph = { nodes, edges, unresolved, version: graph.version + 1 }
  post({ type: 'graph', graph })
}

async function indexAll(list: string[]): Promise<void> {
  vaults = list.slice().sort((a,b)=>a.length-b.length)
  docs.clear()
  for (const vault of vaults) {
    post({ type: 'progress', progress: { vault, done: 0, total: 0, phase: 'scanning' } })
    const files: string[] = []
    await walk(vault, files)
    let done = 0
    const BATCH = 16
    for (let i = 0; i < files.length; i += BATCH) {
      const batch = await Promise.all(files.slice(i, i + BATCH).map((f) => loadDoc(vault, f)))
      for (const d of batch) if (d) docs.set(d.path.toLowerCase(), d)
      done += batch.length
      post({ type: 'progress', progress: { vault, done, total: files.length, phase: 'indexing' } })
    }
    post({ type: 'progress', progress: { vault, done: files.length, total: files.length, phase: 'ready' } })
  }
  rebuild()
}

async function onFsEvent(event: string, path: string): Promise<void> {
  if (!/\.md$/i.test(path)) {
    if (event === 'unlinkDir') {
      for (const k of [...docs.keys()]) if (k.startsWith(path.toLowerCase() + sep)) docs.delete(k)
      rebuild()
    }
    return
  }
  const vault = [...vaults].reverse().find((v) => path.toLowerCase().startsWith(v.toLowerCase() + sep))
  if (!vault) return
  if (event === 'unlink') docs.delete(path.toLowerCase())
  else {
    const d = await loadDoc(vault, path)
    if (d) docs.set(path.toLowerCase(), d)
  }
  rebuild()
}

async function noteDetail(path: string): Promise<NoteDetail | null> {
  const d = docs.get(path.toLowerCase())
  if (!d) return null
  const markdown = await readFile(d.path, 'utf8').catch(() => '')
  const links = resolvedLinks.get(d.path.toLowerCase()) ?? []
  const backlinks = graph.edges.filter((e) => e.target === d.path).map((e) => e.source)
  return { path: d.path, rel: d.rel, title: d.parsed.title, markdown, links, backlinks: [...new Set(backlinks)] }
}

// Messages are handled strictly one after another: a retrieval or graph request sent after "index"
// always sees the finished index of the new vaults, never a mix with the previous project.
let queue: Promise<void> = Promise.resolve()
parentPort!.on('message', (m: { type: string; id?: number; [k: string]: unknown }) => {
  queue = queue.then(() => handle(m))
})

async function handle(m: { type: string; id?: number; [k: string]: unknown }): Promise<void> {
  try {
    if (m.type === 'index') await indexAll(m.vaults as string[])
    else if (m.type === 'fs') await onFsEvent(m.event as string, m.path as string)
    else if (m.type === 'retrieve') {
      const items = retrieve(m.question as string, chunks, { maxChars: m.maxChars as number })
      post({ type: 'reply', id: m.id, result: items })
    } else if (m.type === 'detail') post({ type: 'reply', id: m.id, result: await noteDetail(m.path as string) })
    else if (m.type === 'graph') post({ type: 'reply', id: m.id, result: graph })
    else if (m.type === 'chunk') {
      const path = (m.path as string).toLowerCase()
      const heading = m.heading as string | undefined
      const c = chunks.find((x) => x.path.toLowerCase() === path && (heading ? x.heading === heading : true))
      post({ type: 'reply', id: m.id, result: c ?? null })
    }
  } catch (e) {
    if (m.id !== undefined) post({ type: 'reply', id: m.id, error: String(e) })
    else post({ type: 'error', error: String(e) })
  }
}
