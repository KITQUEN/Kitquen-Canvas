import { app } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, basename } from 'node:path'
import type { AgentSession, AppSettings, Board, Note, ProjectState } from '@shared/types'

// All app metadata lives under %APPDATA%/Kitquen Canvas, never inside the user's repository.
export function dataDir(...parts: string[]): string {
  const dir = join(app.getPath('userData'), 'data', ...parts)
  return dir
}

function ensureDir(dir: string): string {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

export function writeJson(file: string, value: unknown): void {
  ensureDir(join(file, '..'))
  const tmp = file + '.' + process.pid + '.tmp'
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
  // Windows can briefly lock a newly written session while it is being indexed.
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(tmp, file)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (process.platform !== 'win32' || attempt >= 4 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5 * 2 ** attempt)
    }
  }
}

export function projectIdFor(root: string): string {
  return createHash('sha1').update(root.toLowerCase().replace(/[\\/]+$/, '')).digest('hex').slice(0, 16)
}

function projectDir(id: string): string {
  return ensureDir(dataDir('projects', id))
}

export function newBoard(name: string): Board {
  return { id: randomUUID(), name, cards: [], connections: [], viewport: { x: 0, y: 0, zoom: 1 } }
}

export function loadProject(root: string): ProjectState {
  const id = projectIdFor(root)
  const file = join(projectDir(id), 'project.json')
  const existing = readJson<ProjectState | null>(file, null)
  if (existing) {
    existing.root = root
    existing.vaults ??= []
    if(!existing.markdownInitialized) {
      if(!existing.vaults.some(v=>v.toLowerCase()===root.toLowerCase())) existing.vaults.unshift(root)
      existing.markdownInitialized=true
    }
    existing.assignedSkills ??= []
    existing.assignedMcp ??= []
    for (const b of existing.boards) b.connections ??= []
    return existing
  }
  const board = newBoard('Main')
  const p: ProjectState = {
    id,
    root,
    name: basename(root) || root,
    boards: [board],
    activeBoardId: board.id,
    vaults: [root],
    markdownInitialized:true,
    assignedSkills: [],
    assignedMcp: []
  }
  writeJson(file, p)
  return p
}

export function saveProject(p: ProjectState): void {
  writeJson(join(projectDir(p.id), 'project.json'), p)
}

export function loadNote(projectId: string, noteId: string): Note {
  return readJson<Note>(join(projectDir(projectId), 'notes', noteId + '.json'), { id: noteId, markdown: '', updatedAt: 0 })
}

export function saveNote(projectId: string, note: Note): void {
  writeJson(join(projectDir(projectId), 'notes', note.id + '.json'), note)
}

export function listSessions(projectId: string): AgentSession[] {
  const index = readJson<string[]>(join(projectDir(projectId), 'sessions', 'index.json'), [])
  return index
    .map((sid) => readJson<AgentSession | null>(join(projectDir(projectId), 'sessions', sid + '.json'), null))
    .filter((s): s is AgentSession => !!s)
}

export function deleteSessionData(projectId:string,id:string):void {
  if(!/^[a-f0-9]{16}$/i.test(projectId) || !/^[a-f0-9-]{36}$/i.test(id)) throw Error('Invalid session.')
  const dir=join(projectDir(projectId),'sessions')
  const indexFile=join(dir,'index.json')
  const ids=JSON.parse(readFileSync(indexFile,'utf8')) as string[]
  writeJson(indexFile,ids.filter(sid=>sid!==id))
  try {rmSync(join(dir,id+'.json'),{force:true})}
  catch(e){writeJson(indexFile,ids);throw e}
}

export function saveSession(s: AgentSession): void {
  const dir = join(projectDir(s.projectId), 'sessions')
  writeJson(join(dir, s.id + '.json'), s)
  const indexFile = join(dir, 'index.json')
  const index = readJson<string[]>(indexFile, [])
  if (!index.includes(s.id)) writeJson(indexFile, [...index, s.id])
}

const DEFAULT_SETTINGS: AppSettings = {
  cursor: 'kitquen',
  ollamaUrl: 'http://localhost:11434',
  providerPaths: {},
  recentProjects: [],
  quitOnClose:false,
  islandPinned: false,
  graphContextLimit: 6000
}

let settingsCache: AppSettings | null = null
export function getSettings(): AppSettings {
  if (!settingsCache) settingsCache = { ...DEFAULT_SETTINGS, ...readJson<Partial<AppSettings>>(dataDir('settings.json'), {}) }
  return settingsCache
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  settingsCache = { ...getSettings(), ...patch }
  writeJson(dataDir('settings.json'), settingsCache)
  return settingsCache
}
