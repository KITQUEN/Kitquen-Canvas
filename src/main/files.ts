import { watch, type FSWatcher } from 'chokidar'
import { readdir, readFile, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { DirEntry, FileContent } from '@shared/types'
import { broadcast } from './bus'

const IGNORED_DIRS = new Set(['node_modules', '.git', 'out', 'dist', '.next', '.vite', '__pycache__', '.venv'])

export async function listDir(dir: string): Promise<DirEntry[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  return entries
    .filter((e) => !(e.isDirectory() && IGNORED_DIRS.has(e.name)))
    .map((e) => ({ name: e.name, path: join(dir, e.name), dir: e.isDirectory() }))
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true }))
}

const CODE: Record<string, string> = {
  '.ts': 'typescript', '.tsx': 'typescript', '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.json': 'json', '.css': 'css', '.scss': 'scss', '.html': 'xml', '.xml': 'xml', '.py': 'python', '.rs': 'rust', '.go': 'go',
  '.cs': 'csharp', '.java': 'java', '.kt': 'kotlin', '.c': 'c', '.h': 'c', '.cpp': 'cpp', '.hpp': 'cpp', '.lua': 'lua', '.luau': 'lua',
  '.ps1': 'powershell', '.sh': 'bash', '.yml': 'yaml', '.yaml': 'yaml', '.toml': 'ini', '.ini': 'ini', '.sql': 'sql', '.rb': 'ruby',
  '.php': 'php', '.swift': 'swift', '.gd': 'gdscript', '.shader': 'glsl', '.glsl': 'glsl', '.vue': 'xml', '.svelte': 'xml'
}
const TEXT = new Set(['.txt', '.log', '.csv', '.env', '.gitignore', '.editorconfig', ''])
const IMAGE: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.avif': 'image/avif'
}
const MAX_TEXT = 2 * 1024 * 1024
const MAX_IMAGE = 15 * 1024 * 1024

export async function readFileContent(path: string): Promise<FileContent> {
  let st
  try {
    st = await stat(path)
  } catch {
    return { path, kind: 'missing', size: 0, mtime: 0 }
  }
  const ext = extname(path).toLowerCase()
  const base = { path, size: st.size, mtime: st.mtimeMs }
  if (/^\.(mp3|wav|ogg|m4a|flac|mp4|webm|mov)$/.test(ext)) return {...base,kind:'binary'}
  if (IMAGE[ext]) {
    if (st.size > MAX_IMAGE) return { ...base, kind: 'too-large' }
    const buf = await readFile(path)
    return { ...base, kind: 'image', dataUrl: `data:${IMAGE[ext]};base64,${buf.toString('base64')}` }
  }
  const isMd = ext === '.md' || ext === '.markdown'
  if (isMd || CODE[ext] || TEXT.has(ext)) {
    if (st.size > MAX_TEXT) return { ...base, kind: 'too-large' }
    const text = await readFile(path, 'utf8')
    return { ...base, kind: isMd ? 'markdown' : CODE[ext] ? 'code' : 'text', text, language: CODE[ext] }
  }
  // Unknown extension: sniff for binary content
  if (st.size <= MAX_TEXT) {
    const buf = await readFile(path)
    if (!buf.subarray(0, 8000).includes(0)) return { ...base, kind: 'text', text: buf.toString('utf8') }
  }
  return { ...base, kind: 'binary' }
}

// Ref-counted watchers so several cards showing the same file share one watcher.
const watchers = new Map<string, { w: FSWatcher; refs: number }>()

export function watchFile(path: string): void {
  const key = path.toLowerCase()
  const existing = watchers.get(key)
  if (existing) {
    existing.refs++
    return
  }
  const w = watch(path, { ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 50 } })
  w.on('all', (event) => broadcast('file:changed', { path, event }))
  w.on('error', (err) => console.warn('[watch]', path, String(err)))
  watchers.set(key, { w, refs: 1 })
}

export function unwatchFile(path: string): void {
  const key = path.toLowerCase()
  const existing = watchers.get(key)
  if (!existing) return
  if (--existing.refs <= 0) {
    void existing.w.close()
    watchers.delete(key)
  }
}

// Project tree watcher: tells the explorer to refresh a directory listing.
let treeWatcher: FSWatcher | null = null
export function watchProjectTree(root: string|null): void {
  void treeWatcher?.close()
  if(!root) return
  treeWatcher = watch(root, {
    ignoreInitial: true,
    depth: 6,
    ignored: (p: string) => /[\\/](node_modules|\.git|out|dist|\.vite)([\\/]|$)/.test(p)
  })
  treeWatcher.on('error', (err) => console.warn('[tree-watch]', String(err)))
  let pending = new Set<string>()
  let timer: NodeJS.Timeout | null = null
  treeWatcher.on('all', (event, p) => {
    if (event === 'change') return
    pending.add(p.replace(/[\\/][^\\/]+$/, ''))
    if (!timer)
      timer = setTimeout(() => {
        broadcast('tree:changed', [...pending])
        pending = new Set()
        timer = null
      }, 200)
  })
}
