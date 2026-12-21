import { create } from 'zustand'
import type {
  AgentSession, AppSettings, Board, Card, ContextSource, IndexProgress, IslandEvent, McpServerConfig, McpStatus, ProjectState, ProviderStatus, Room, SkillInfo, VaultGraph, Viewport
} from '@shared/types'

export const kq = window.kq

export type View = 'canvas' | 'graph' | 'providers' | 'marketplace' | 'settings'

export interface SendDraft {
  title: string
  text: string
  sourceSessionId?: string
  sourceLabel: string
  sourceIsLocal?: boolean
  url?: string
  targetSessionId?: string
}

export interface Toast {
  id: number
  text: string
  kind?: 'error' | 'info'
}

interface State {
  project: ProjectState | null
  sessions: Record<string, AgentSession>
  marketSearch?:{tab:'apps'|'mcp';name:string}
  view: View
  explorerOpen: boolean
  providers: ProviderStatus[]
  providersLoading: boolean
  graph: VaultGraph
  indexProgress: Record<string, IndexProgress>
  skills: SkillInfo[]
  mcp: McpServerConfig[]
  mcpStatus: McpStatus[]
  settings: AppSettings | null
  island: IslandEvent[]
  roomPicker: string|null
  projectMenuOpen: boolean
  paletteOpen: boolean
  newSession: { x: number; y: number; provider?: string } | null
  sendDraft: SendDraft | null
  editingConnection: string | null
  focus: { cardId: string; prev: Viewport } | null
  graphFocus: { path: string; heading?: string } | null
  toasts: Toast[]
  pendingAttach: Record<string, ContextSource[]> // sessionId -> attachments waiting in the composer
  flyTo: { cardId: string; n: number } | null
  rooms: Record<string, Room>

  set: (p: Partial<State>) => void
  setProject: (p: ProjectState | null) => void
  updateBoard: (fn: (b: Board) => void, boardId?: string) => void
  activeBoard: () => Board | null
  upsertSession: (s: AgentSession) => void
  toast: (text: string, kind?: Toast['kind']) => void
  addCard: (card: Card, boardId?: string) => void
  removeCard: (id: string) => void
}

let saveTimer: number | undefined
// The timer always saves the state current at fire time, so an older snapshot can never overwrite a newer one.
function scheduleSave(_p: ProjectState): void {
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    saveTimer = undefined
    const cur = useStore.getState().project
    if (cur) void kq.invoke('project:save', cur)
  }, 300)
}

// Everything with unsaved state (notes, layout) registers a flusher; it runs before quit and project switches.
const flushers = new Set<() => Promise<unknown>>()
export function registerFlusher(fn: () => Promise<unknown>): () => void {
  flushers.add(fn)
  return () => void flushers.delete(fn)
}
export async function flushAll(): Promise<void> {
  const p = useStore.getState().project
  window.clearTimeout(saveTimer)
  saveTimer = undefined
  const results = await Promise.allSettled([...[...flushers].map((f) => f()), p ? kq.invoke('project:save', p) : Promise.resolve()])
  const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
  if (failed.length) throw new Error(failed.map((f) => String((f.reason as Error)?.message ?? f.reason)).join('\n'))
}
kq.on('app:flush', () =>
  void flushAll().then(
    () => kq.invoke('app:flushed', { ok: true }),
    (e) => kq.invoke('app:flushed', { ok: false, error: String((e as Error).message ?? e) })
  )
)

let toastId = 0

export const useStore = create<State>((set, get) => ({
  project: null,
  sessions: {},
  view: 'canvas',
  explorerOpen: true,
  providers: [],
  providersLoading: false,
  graph: { nodes: [], edges: [], unresolved: [], version: 0 },
  indexProgress: {},
  skills: [],
  mcp: [],
  mcpStatus: [],
  settings: null,
  island: [],
  roomPicker:null,
  projectMenuOpen:false,
  paletteOpen: false,
  newSession: null,
  sendDraft: null,
  editingConnection: null,
  focus: null,
  graphFocus: null,
  toasts: [],
  pendingAttach: {},
  flyTo: null,
  rooms: {},

  set: (p) => set(p),
  setProject: (p) => set({ project: p }),
  activeBoard: () => {
    const p = get().project
    return p?.boards.find((b) => b.id === p.activeBoardId) ?? p?.boards[0] ?? null
  },
  updateBoard: (fn, boardId) => {
    const p = get().project
    if (!p) return
    const id = boardId ?? p.activeBoardId
    const boards = p.boards.map((b) => {
      if (b.id !== id) return b
      const copy: Board = { ...b, cards: b.cards.map((c) => ({ ...c })), connections: b.connections.map((c) => ({ ...c })) }
      fn(copy)
      return copy
    })
    const next = { ...p, boards }
    set({ project: next })
    scheduleSave(next)
  },
  upsertSession: (s) => set({ sessions: { ...get().sessions, [s.id]: s } }),
  toast: (text, kind = 'info') => {
    const id = ++toastId
    set({ toasts: [...get().toasts, { id, text, kind }] })
    window.setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), kind === 'error' ? 7000 : 3500)
  },
  addCard: (card, boardId) => get().updateBoard((b) => void b.cards.push(card), boardId),
  removeCard: (id) => {
    const card=get().activeBoard()?.cards.find(c=>c.id===id)
    if(!card) return
    if(get().focus?.cardId===id) set({focus:null})
    if(card.kind==='agent') {
      get().toast('Session saved. Reopen it from Sessions or the + menu.')
    }
    get().updateBoard((b) => {
      b.cards = b.cards.filter((c) => c.id !== id)
      b.connections = b.connections.filter((c) => c.from !== id && c.to !== id)
    })
  }
}))

export function uid(): string {
  return crypto.randomUUID()
}

export function saveProjectNow(): void {
  const p = useStore.getState().project
  if (p) {
    window.clearTimeout(saveTimer)
    void kq.invoke('project:save', p)
  }
}

export const PROVIDER_LABEL: Record<string, string> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', gemini: 'Gemini', ollama: 'Ollama' }
