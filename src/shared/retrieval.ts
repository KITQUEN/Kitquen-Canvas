// Lexical retrieval over vault chunks for @Graf. Pure and deterministic so it can be tested.

export interface Chunk {
  path: string
  rel: string
  title: string
  aliases: string[]
  heading?: string // undefined = preamble before the first heading
  text: string
  links: string[] // resolved absolute paths of notes this doc links to
}

export interface RetrievedChunk {
  chunk: Chunk
  score: number
  reason: string
}

const STOP = new Set(
  [
    // en
    'the', 'and', 'for', 'with', 'how', 'what', 'why', 'are', 'does', 'this', 'that', 'into', 'from', 'about', 'which', 'when', 'where', 'there', 'their',
    // pl
    'jak', 'jaki', 'jakie', 'jest', 'sie', 'się', 'oraz', 'czy', 'dla', 'nie', 'tak', 'ten', 'tym', 'tego', 'przez', 'albo', 'jako', 'gdzie', 'kiedy', 'które', 'ktore', 'który', 'ktory', 'mnie', 'sprawdz', 'sprawdź', 'łączą', 'laczy', 'łączy', 'lacza'
  ].map((w) => fold(w))
)

export function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}

export function stem(token: string): string {
  return token.length > 5 ? token.slice(0, 5) : token
}

export function terms(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 3 && !STOP.has(t))
    .map(stem)
}

export function chunkMarkdown(path: string, rel: string, title: string, aliases: string[], body: string, links: string[]): Chunk[] {
  const lines = body.split(/\r?\n/)
  const out: Chunk[] = []
  let heading: string | undefined
  let buf: string[] = []
  const flush = () => {
    const text = buf.join('\n').trim()
    if (text || heading) out.push({ path, rel, title, aliases, heading, text, links })
    buf = []
  }
  let inFence = false
  for (const line of lines) {
    if (/^(```|~~~)/.test(line)) inFence = !inFence
    const h = !inFence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (h) {
      flush()
      heading = h[2].trim()
      continue
    }
    buf.push(line)
  }
  flush()
  return out
}

export function scoreChunk(q: string[], c: Chunk): number {
  if (!q.length) return 0
  const titleT = new Set(terms(c.title))
  const aliasT = new Set(c.aliases.flatMap(terms))
  const headT = new Set(terms(c.heading ?? ''))
  const bodyT = terms(c.text)
  const tf = new Map<string, number>()
  for (const t of bodyT) tf.set(t, (tf.get(t) ?? 0) + 1)
  let score = 0
  let matched = 0
  for (const t of new Set(q)) {
    let s = 0
    if (titleT.has(t)) s += 5
    if (aliasT.has(t)) s += 4
    if (headT.has(t)) s += 3
    const f = tf.get(t) ?? 0
    if (f) s += 1 + Math.log(f)
    if (s > 0) matched++
    score += s
  }
  // reward covering several distinct query terms
  return score * (1 + matched / q.length)
}

export interface RetrieveOptions {
  maxChars: number
  maxChunks?: number
  neighborWeight?: number
}

export function retrieve(question: string, chunks: Chunk[], opts: RetrieveOptions): RetrievedChunk[] {
  const q = terms(question)
  const scored = chunks
    .map((chunk) => ({ chunk, score: scoreChunk(q, chunk) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.chunk.rel.localeCompare(b.chunk.rel))
  if (!scored.length) return []

  const docScore = new Map<string, number>()
  for (const r of scored) docScore.set(r.chunk.path, Math.max(docScore.get(r.chunk.path) ?? 0, r.score))
  const topDocs = [...docScore.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p]) => p)

  const picked: RetrievedChunk[] = []
  const seen = new Set<Chunk>()
  let used = 0
  const maxChunks = opts.maxChunks ?? 8
  const take = (chunk: Chunk, score: number, reason: string): boolean => {
    if (seen.has(chunk) || picked.length >= maxChunks) return false
    const overhead = (chunk.heading?.length ?? 0) + chunk.title.length + chunk.rel.length + 16
    let cost = chunk.text.length + overhead
    if (used + cost > opts.maxChars) {
      // allow one trimmed chunk if nothing has been picked yet; never exceed the budget
      if (picked.length) return false
      const room = opts.maxChars - overhead - 2
      if (room < 40) return false
      seen.add(chunk)
      chunk = { ...chunk, text: chunk.text.slice(0, room) + ' …' }
      cost = chunk.text.length + overhead
    }
    seen.add(chunk)
    picked.push({ chunk, score, reason })
    used += cost
    return true
  }

  const top = scored[0].score
  for (const r of scored) {
    if (r.score < top * 0.2) break
    take(r.chunk, r.score, 'matches question terms')
  }

  // Neighbor expansion: linked notes of the best documents that also relate to the question
  const w = opts.neighborWeight ?? 0.5
  const neighborPaths = new Set<string>()
  for (const p of topDocs) {
    const c = chunks.find((x) => x.path === p)
    for (const l of c?.links ?? []) if (!topDocs.includes(l)) neighborPaths.add(l)
    for (const other of chunks) if (other.links.includes(p) && !topDocs.includes(other.path)) neighborPaths.add(other.path)
  }
  for (const np of neighborPaths) {
    const best = scored.find((r) => r.chunk.path === np)
    const fallback = chunks.find((c) => c.path === np)
    const chunk = best?.chunk ?? fallback
    if (!chunk) continue
    const via = topDocs.find((t) => chunks.some((c) => c.path === t && c.links.includes(np)) || chunk.links.includes(t))
    const viaTitle = chunks.find((c) => c.path === via)?.title ?? 'a matching note'
    take(chunk, (best?.score ?? 0) * w + 0.1, `linked with “${viaTitle}”`)
  }
  return picked
}

export function formatContext(items: RetrievedChunk[]): string {
  return items
    .map(
      (r, i) =>
        `[${i + 1}] ${r.chunk.title}${r.chunk.heading ? ' › ' + r.chunk.heading : ''} (${r.chunk.rel})\n${r.chunk.text.trim()}`
    )
    .join('\n\n')
}
