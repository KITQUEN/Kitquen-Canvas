import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { extname } from 'node:path'

// Resolve a command on PATH to an absolute path. Prefers .exe over .cmd shims.
export async function which(cmd: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('where.exe', [cmd], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      if (err) return resolve(null)
      const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      const exe = lines.find((l) => /\.exe$/i.test(l))
      resolve(exe ?? lines.find((l) => /\.(cmd|bat)$/i.test(l)) ?? lines[0] ?? null)
    })
  })
}

// Quote one argument for cmd.exe /s /c (only used for .cmd shims, e.g. npm-installed gemini).
function cmdQuote(a: string): string {
  if (/[\r\n]/.test(a)) throw new Error('Arguments with line breaks cannot be passed through a .cmd shim')
  return '"' + a.replace(/(["^&|<>%!])/g, '^$1') + '"'
}

export interface SpawnSpec {
  exe: string
  args: string[]
  cwd: string
  env?: NodeJS.ProcessEnv
}

// Spawn without a shell. Prompts go through stdin, never through the command line.
export function spawnCli(spec: SpawnSpec): ChildProcess {
  if (!existsSync(spec.cwd)) throw new Error(`Working folder does not exist: ${spec.cwd}`)
  const env = { ...process.env, ...spec.env, NO_COLOR: '1', FORCE_COLOR: '0' }
  const ext = extname(spec.exe).toLowerCase()
  if (ext === '.cmd' || ext === '.bat') {
    const line = [spec.exe, ...spec.args].map(cmdQuote).join(' ')
    return spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', '"' + line + '"'], {
      cwd: spec.cwd,
      env,
      windowsHide: true,
      windowsVerbatimArguments: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
  }
  return spawn(spec.exe, spec.args, { cwd: spec.cwd, env, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] })
}

// Kill the whole process tree (the CLI may have spawned tools, shells, MCP servers).
export function killTree(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (!child.pid || child.exitCode !== null) return resolve()
    execFile('taskkill.exe', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => resolve())
  })
}

export function runCapture(exe: string, args: string[], timeoutMs = 15000, cwd?: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let child: ChildProcess
    try {
      child = spawnCli({ exe, args, cwd: cwd ?? process.env.USERPROFILE ?? 'C:\\' })
    } catch (e) {
      return resolve({ code: -1, stdout: '', stderr: String(e) })
    }
    let stdout = ''
    let stderr = ''
    child.stdout?.setEncoding('utf8').on('data', (d) => (stdout += d))
    child.stderr?.setEncoding('utf8').on('data', (d) => (stderr += d))
    child.stdin?.end()
    const t = setTimeout(() => void killTree(child), timeoutMs)
    child.on('error', (e) => {
      clearTimeout(t)
      resolve({ code: -1, stdout, stderr: stderr + String(e) })
    })
    child.on('close', (code) => {
      clearTimeout(t)
      resolve({ code: code ?? -1, stdout, stderr })
    })
  })
}

// Incremental JSONL reader: handles chunks split mid-line and mid-UTF-8 sequence (setEncoding does the latter).
export function onJsonLines(stream: NodeJS.ReadableStream, cb: (obj: Record<string, unknown>) => void, onText?: (line: string) => void): void {
  let buf = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk: string) => {
    buf += chunk
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '')
      buf = buf.slice(i + 1)
      if (!line.trim()) continue
      try {
        cb(JSON.parse(line))
      } catch {
        onText?.(line)
      }
    }
  })
  stream.on('end', () => {
    if (buf.trim()) {
      try {
        cb(JSON.parse(buf))
      } catch {
        onText?.(buf)
      }
    }
  })
}
