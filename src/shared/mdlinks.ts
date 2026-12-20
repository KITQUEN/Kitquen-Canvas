// Markdown parsing helpers shared by the vault indexer and tests.
// Pure functions, no Node or DOM dependencies.

export interface RawLink {
  kind: 'wikilink' | 'markdown'
  raw: string
  target: string // path or note name, without heading; '' for same-note heading links
  heading?: string
  alias?: string
  embed?: boolean
}

export interface ParsedDoc {
  title: string
  aliases: string[]
  headings: { level: number; text: string; line: number }[]
  links: RawLink[]
  body: string
}

const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/

export function splitFrontmatter(src: string): { fm: Record<string, unknown>; body: string } {
  const m = FM_RE.exec(src)
  if (!m) return { fm: {}, body: src }
  return { fm: parseSimpleYaml(m[1]), body: src.slice(m[0].length) }
}

// Minimal YAML subset: `key: value`, `key: [a, b]`, and `key:` followed by `- item` lines.
export function parseSimpleYaml(text: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  let listKey: string | null = null
  for (const line of text.split(/\r?\n/)) {
    const item = /^\s*-\s+(.*)$/.exec(line)
    if (item && listKey) {
      ;(out[listKey] as string[]).push(unquote(item[1].trim()))
      continue
    }
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line)
    if (!kv) continue
    const [, key, value] = kv
    if (value === '') {
      out[key] = []
      listKey = key
    } else if (value.startsWith('[') && value.endsWith(']')) {
      out[key] = value
        .slice(1, -1)
        .split(',')
        .map((s) => unquote(s.trim()))
        .filter(Boolean)
      listKey = null
    } else {
      out[key] = unquote(value.trim())
      listKey = null
    }
  }
  return out
}

function unquote(s: string): string {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1)
  return s
}

// Replace fenced code blocks and inline code with spaces so links inside code are ignored
// while keeping string offsets and line numbers stable.
export function maskCode(src: string): string {
  let out = src.replace(/(^|\n)(```|~~~)[^\n]*\n[\s\S]*?(\n\2[^\n]*(?=\n|$)|$)/g, (m) => m.replace(/[^\n]/g, ' '))
  out = out.replace(/`[^`\n]+`/g, (m) => ' '.repeat(m.length))
  return out
}

export function parseMarkdown(src: string, fileName: string): ParsedDoc {
  const { fm, body } = splitFrontmatter(src)
  const masked = maskCode(body)
  const headings: ParsedDoc['headings'] = []
  const lines = masked.split('\n')
  lines.forEach((line, i) => {
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (h) headings.push({ level: h[1].length, text: h[2].trim(), line: i })
  })

  const links: RawLink[] = []
  const wiki = /(!?)\[\[([^\[\]\n]+?)\]\]/g
  let m: RegExpExecArray | null
  while ((m = wiki.exec(masked))) {
    const inner = m[2]
    const pipe = inner.indexOf('|')
    const left = pipe >= 0 ? inner.slice(0, pipe) : inner
    const alias = pipe >= 0 ? inner.slice(pipe + 1).trim() : undefined
    const hash = left.indexOf('#')
    const target = (hash >= 0 ? left.slice(0, hash) : left).trim()
    const heading = hash >= 0 ? left.slice(hash + 1).replace(/^\^/, '').trim() : undefined
    links.push({ kind: 'wikilink', raw: m[0], target, heading: heading || undefined, alias, embed: m[1] === '!' })
  }

  const md = /(!?)\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g
  while ((m = md.exec(masked))) {
    let href = m[3]
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) continue // http:, mailto:, file:, etc.
    if (href.startsWith('#')) {
      links.push({ kind: 'markdown', raw: m[0], target: '', heading: decodeSafe(href.slice(1)), alias: m[2] })
      continue
    }
    const hash = href.indexOf('#')
    const heading = hash >= 0 ? decodeSafe(href.slice(hash + 1)) : undefined
    href = decodeSafe(hash >= 0 ? href.slice(0, hash) : href)
    if (!/\.md$/i.test(href) && /\.[a-z0-9]+$/i.test(href)) continue // images, pdfs etc.
    links.push({ kind: 'markdown', raw: m[0], target: href, heading, alias: m[2], embed: m[1] === '!' })
  }

  const aliasesRaw = fm.aliases ?? fm.alias
  const aliases = Array.isArray(aliasesRaw)
    ? aliasesRaw.map(String)
    : typeof aliasesRaw === 'string'
      ? aliasesRaw.split(',').map((s) => s.trim()).filter(Boolean)
      : []
  const baseName = fileName.replace(/\.md$/i, '')
  const title = typeof fm.title === 'string' && fm.title ? fm.title : baseName
  return { title, aliases, headings, links, body }
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

export function slugHeading(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
}

// ---------------- Resolution ----------------

export interface ResolveIndex {
  // rel paths using forward slashes, e.g. "lore/Wands.md"
  files: string[]
  aliases: Map<string, string[]> // lowercased alias -> rel paths
}

export type Resolution = { kind: 'ok'; rel: string } | { kind: 'missing' } | { kind: 'ambiguous'; candidates: string[] }

function dirOf(rel: string): string {
  const i = rel.lastIndexOf('/')
  return i >= 0 ? rel.slice(0, i) : ''
}

function normalizePath(p: string): string {
  const parts: string[] = []
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  return parts.join('/')
}

export function resolveLink(link: RawLink, fromRel: string, index: ResolveIndex): Resolution {
  if (!link.target) return { kind: 'ok', rel: fromRel }
  const lowerFiles = new Map<string, string>()
  for (const f of index.files) lowerFiles.set(f.toLowerCase(), f)

  if (link.kind === 'markdown') {
    const base = link.target.startsWith('/') ? '' : dirOf(fromRel)
    let p = normalizePath((base ? base + '/' : '') + link.target.replace(/\\/g, '/'))
    if (!/\.md$/i.test(p)) p += '.md'
    const hit = lowerFiles.get(p.toLowerCase())
    return hit ? { kind: 'ok', rel: hit } : { kind: 'missing' }
  }

  // wikilink
  let t = link.target.replace(/\\/g, '/')
  if (/\.md$/i.test(t)) t = t.slice(0, -3)
  const tl = t.toLowerCase()
  if (t.includes('/')) {
    // path-qualified: exact from vault root, else unique suffix match
    const exact = lowerFiles.get(normalizePath(t).toLowerCase() + '.md')
    if (exact) return { kind: 'ok', rel: exact }
    const rel = normalizePath(dirOf(fromRel) + '/' + t).toLowerCase() + '.md'
    const relHit = lowerFiles.get(rel)
    if (relHit) return { kind: 'ok', rel: relHit }
    const suffix = index.files.filter((f) => f.toLowerCase().endsWith('/' + tl + '.md'))
    if (suffix.length === 1) return { kind: 'ok', rel: suffix[0] }
    if (suffix.length > 1) return { kind: 'ambiguous', candidates: suffix }
    return { kind: 'missing' }
  }
  const byName = index.files.filter((f) => {
    const name = f.slice(f.lastIndexOf('/') + 1).replace(/\.md$/i, '')
    return name.toLowerCase() === tl
  })
  if (byName.length === 1) return { kind: 'ok', rel: byName[0] }
  if (byName.length > 1) {
    const same = byName.filter((f) => dirOf(f) === dirOf(fromRel))
    if (same.length === 1) return { kind: 'ok', rel: same[0] }
    return { kind: 'ambiguous', candidates: byName.sort() }
  }
  const byAlias = index.aliases.get(tl) ?? []
  if (byAlias.length === 1) return { kind: 'ok', rel: byAlias[0] }
  if (byAlias.length > 1) return { kind: 'ambiguous', candidates: [...byAlias].sort() }
  return { kind: 'missing' }
}

// ---------------- Chat token helpers ($skills / @Graf) ----------------

// A `$` starts a skill token only at a word boundary and when followed by a letter.
// "$20" and "a$b" therefore stay text.
export function findSkillTokens(text: string): { id: string; start: number; end: number }[] {
  const out: { id: string; start: number; end: number }[] = []
  const re = /(^|[\s(])\$([a-zA-Z][a-zA-Z0-9_-]*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const start = m.index + m[1].length
    out.push({ id: m[2], start, end: start + 1 + m[2].length })
  }
  return out
}

export function hasGrafToken(text: string): boolean {
  return /(^|\s)@graf\b/i.test(text)
}

export function stripTokens(text: string, skillIds: string[]): string {
  let t = text.replace(/(^|\s)@graf\b/gi, '$1')
  for (const id of skillIds) t = t.replace(new RegExp(`(^|[\\s(])\\$${id.replace(/[-]/g, '\\-')}\\b`, 'g'), '$1')
  return t.replace(/[ \t]{2,}/g, ' ').trim()
}
