// Shared types between main, preload and renderer.

export type CardKind = 'note' | 'file' | 'agent' | 'terminal' | 'browser' | 'room'

export interface Viewport {
  x: number
  y: number
  zoom: number
}

export interface CardBase {
  id: string
  kind: CardKind
  x: number
  y: number
  w: number
  h: number
  title: string
}

export interface NoteCard extends CardBase {
  kind: 'note'
  noteId: string
}

export interface FileCard extends CardBase {
  kind: 'file'
  path: string
}

export interface AgentCard extends CardBase {
  kind: 'agent'
  sessionId: string
}

export interface TerminalCard extends CardBase {
  kind: 'terminal'
  cwd: string
  shell: 'powershell'
  command?: string // optional PowerShell command to run (e.g. an interactive agent CLI)
}

export interface BrowserCard extends CardBase {
  kind: 'browser'
  url: string
}

// A shared chat where agents talk to each other (Agent Room). The room itself lives in the app data folder.
export interface RoomCard extends CardBase {
  kind: 'room'
  roomId: string
}

export type Card = NoteCard | FileCard | AgentCard | TerminalCard | BrowserCard | RoomCard

export interface Connection {
  id: string
  sourcePort?: string
  targetPort?: string
  from: string // card id
  to: string // card id
  instruction: string
  mode: 'manual' | 'auto' | 'dialog' | 'tool' | 'team'
  replies?: number
  includeGitDiff: boolean
}

export interface Board {
  id: string
  name: string
  cards: Card[]
  connections: Connection[]
  viewport: Viewport
}

export interface ProjectState {
  id: string
  root: string
  name: string
  boards: Board[]
  activeBoardId: string
  vaults: string[]
  markdownInitialized?: boolean
  assignedSkills: string[]
  assignedMcp: string[]
}

export interface Note {
  id: string
  markdown: string
  updatedAt: number
}

// ---------------- Providers / agents ----------------

export type ProviderId = 'claude' | 'codex' | 'antigravity' | 'gemini' | 'grok' | 'ollama'

export interface ProviderStatus {
  id: ProviderId
  name: string
  available: boolean
  path?: string
  version?: string
  error?: string
  auth?: 'ok' | 'unknown' | 'required'
  authDetail?: string
  models: ModelOption[]
  capabilities: {
    structuredEvents: boolean
    resume: boolean
    nativeMcp: boolean
    nativeSkills: boolean
    mcpTransports: string[]
    mcpNeedsRestart: boolean
  }
  // ollama
  baseUrl?: string
}

export interface ModelOption {
  id: string
  label: string
  contextTokens?: number
}

export type SessionState = 'idle' | 'running' | 'needs-input' | 'error' | 'cancelled'

export interface ContextSource {
  kind: 'vault' | 'attachment' | 'skill' | 'handoff' | 'browser'
  title: string
  path?: string
  heading?: string
  excerpt: string
  score?: number
  reason?: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system' | 'tool'
  text: string
  createdAt: number
  state?: 'streaming' | 'done' | 'error' | 'cancelled'
  context?: ContextSource[]
  images?: ImageAttachment[]
  skills?: { id: string; name: string; mode: 'native' | 'inline'; missing?: string[] }[]
  graf?: { query: string; empty: boolean; chars: number; limit: number }
  model?: string
  toolName?: string
  error?: string
  sentToCloud?: boolean
  prompt?: string // exact text the provider received for this user turn
  canvasResult?: string
  handoffFrom?: string // session name that produced a handed-off message
}

export interface DailyCheck {
  id: string
  task: string
  url: string
  start: number
  end: number
  interval: number
  lastSlot?: string
  status?: string
}

export interface AgentSession {
  color?: string
  checks?: DailyCheck[]
  id: string
  projectId: string
  provider: ProviderId
  name: string
  cwd: string
  model: string
  nativeSessionId?: string
  state: SessionState
  messages: ChatMessage[]
  resumable: 'yes' | 'no' | 'unknown'
  resumeNote?: string
  mcpServers: string[]
  createdAt: number
  lastTurnId?: string
  computerAccess?: boolean
  permissionMode?: 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions'
  pendingInput?: string
  local?: boolean
}

// An image the user attached to a message. Stored in the app data folder (attachments/).
export interface ImageAttachment {
  id: string
  name: string
  mime: string
  size: number
  file: string // basename inside attachments/, served to the UI as kqimg://a/<file>
}

export interface AccessRequest {
  id:string
  kind:'web'|'screen'
  agent:string
  provider:string
  model:string
  reason:string
  destination?:string
  room:boolean
}

export interface SendOptions {
  useWeb?: boolean
  useScreen?: boolean
  text: string
  images?: ImageAttachment[]
  attachments?: ContextSource[]
  skills?: string[]
  useGraf?: boolean
  allowCloud?: boolean
}

// ---------------- Vault / graph ----------------

export interface VaultNode {
  id: string // absolute path
  vault: string
  rel: string
  title: string
  aliases: string[]
  headings: string[]
  degree: number
  orphan: boolean
}

export interface VaultEdge {
  source: string
  target: string
  kind: 'wikilink' | 'markdown'
}

export interface UnresolvedLink {
  from: string
  raw: string
  candidates: string[] // empty => missing, >1 => ambiguous
}

export interface VaultGraph {
  nodes: VaultNode[]
  edges: VaultEdge[]
  unresolved: UnresolvedLink[]
  version: number
}

export interface IndexProgress {
  vault: string
  done: number
  total: number
  phase: 'scanning' | 'indexing' | 'ready'
}

export interface NoteDetail {
  path: string
  rel: string
  title: string
  markdown: string
  links: { target: string | null; raw: string; ambiguous?: string[] }[]
  backlinks: string[]
}

// ---------------- Marketplace ----------------

export interface McpServerConfig {
  browserAuth?:boolean
  oauthClientId?:string
  githubOAuth?:boolean
  id: string
  name: string
  author: string
  description: string
  icon: string
  logo?: string
  reference?: string
  category?: string
  logoSource?: string
  logoBg?: string // tile colour the logo is designed for
  source: 'catalog' | 'custom'
  transport: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  url?: string
  envKeys?: string[] // names; values live in credential store
  secretKeys?: string[]
}

export type McpState = 'configured' | 'connected' | 'error'

export interface McpStatus {
  id: string
  state: McpState
  tools: { name: string; description?: string }[]
  error?: string
  testedAt?: number
}

export interface SkillInfo {
  id: string
  name: string
  description: string
  author: string
  icon: string
  source: string
  version: string
  enabled: boolean
  installed: boolean
  path?: string
  instructions?: string
  example?: string
  requires?: string[]
}

// ---------------- Island ----------------

export interface IslandEvent {
  id: string
  kind: 'agent' | 'index' | 'mcp' | 'ollama'
  priority: number // 3 = needs input, 2 = error, 1 = working, 0 = info
  label: string
  detail?: string
  projectId?: string
  projectName?: string
  sessionId?: string
  cardId?: string
  boardId?: string
  progress?: { done: number; total: number }
  action?: 'review' | 'open' | 'stop' | 'graph'
  updatedAt: number
}

export type ReviewScope = 'web'|'files'|'team'|'commands'|'desktop'|'apps'|'outside'
export interface ApprovalPolicy {
  askOnWebDecline?:boolean
  enabled:boolean
  provider:'ollama'|'codex'|'claude'
  model:string
  scopes:ReviewScope[]
}

export interface AppSettings {
  approvals?: Record<string,ApprovalPolicy>
  cursor: 'kitquen' | 'windows'
  ollamaUrl: string
  updateRepo?: string
  providerPaths: Partial<Record<ProviderId, string>>
  lastProjectRoot?: string
  recentProjects: string[]
  githubClientId?:string
  quitOnClose?: boolean
  islandPinned: boolean
  islandBounds?: { x: number; y: number; displayId?: number }
  graphContextLimit: number
  voice?: { model: VoiceModelId; language: string } // language: 'auto' or an ISO code like 'pl'
}

// ---------------- Voice input ----------------

export type VoiceModelId = 'tiny' | 'base' | 'small'

export interface VoiceModelState {
  id: VoiceModelId
  status: 'none' | 'downloading' | 'paused' | 'ready' | 'error'
  received: number
  total: number
  bytesPerSec?: number
  error?: string
}

export interface DirEntry {
  name: string
  path: string
  dir: boolean
}

export interface FileContent {
  path: string
  kind: 'text' | 'markdown' | 'code' | 'image' | 'audio' | 'video' | 'binary' | 'missing' | 'too-large'
  text?: string
  dataUrl?: string
  language?: string
  size: number
  mtime: number
}

// ---- Agent collaboration (Agent Room)

export type RoomMode = 'independent' | 'collaboration' | 'leader' | 'review' | 'debate'

export interface RoomMember {
  sessionId: string
  role: string
}

export interface RoomMessage {
  id: string
  from: string // 'user' | 'system' | session id
  fromName: string
  to: string[] // session ids the message was delivered to
  text: string
  round: number
  kind: 'user' | 'agent' | 'system' | 'error'
  createdAt: number
}

export interface RoomTask {
  id: string
  text: string
  done: boolean
  by: string // display name
}

export interface Room {
  id: string
  projectId: string
  name: string
  mode: RoomMode
  members: RoomMember[]
  leader?: string // session id (leader mode)
  maxRounds: number
  maxTokens: number // estimated tokens (characters / 4) per conversation
  status: 'idle' | 'running' | 'paused' | 'stopped'
  round: number
  tokensUsed: number // in the current conversation
  tokensTotal: number
  messages: RoomMessage[]
  tasks: RoomTask[]
  fileClaims: Record<string, string> // path -> session id
  live: { from: string; to: string }[] // messages being worked on right now (for the canvas animation)
  queued: number
  createdAt: number
}
