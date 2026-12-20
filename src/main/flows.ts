import { execFile } from 'node:child_process'
import type { Connection, ProjectState } from '@shared/types'
import { setToolProject } from './tools'
import { broadcast } from './bus'
import { sessions, type TurnComplete } from './agents/sessions'

let project: ProjectState | null = null
const fired = new Set<string>() // `${connectionId}:${messageId}` – each reply triggers a connection at most once

export function setFlowProject(p: ProjectState|null): void {
  project = p
  setToolProject(p)
}

export function gitDiff(cwd: string): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', ['diff', 'HEAD', '--stat', '--patch', '--no-color'], { cwd, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return resolve(`(git diff unavailable: ${(stderr || err.message).trim().split('\n')[0]})`)
      const out = stdout.trim()
      resolve(out ? (out.length > 30000 ? out.slice(0, 30000) + '\n… (diff truncated)' : out) : '(no uncommitted changes)')
    })
  })
}

export async function handoffText(conn: Pick<Connection, 'instruction' | 'includeGitDiff'>, fromSessionId: string, text: string): Promise<string> {
  const from = sessions.get(fromSessionId)
  // Give the receiving agent the question the result answers, not just the answer.
  const msgs = from?.messages ?? []
  const lastReply = msgs.map((m) => m.role).lastIndexOf('assistant')
  const asked = msgs.slice(0, lastReply < 0 ? msgs.length : lastReply).reverse().find((m) => m.role === 'user')?.text
  const parts = [conn.instruction.trim() || 'Continue from the result below.', '']
  if (asked) parts.push(`--- Request to ${from?.name ?? 'previous agent'} ---`, asked.trim().slice(0, 4000), '')
  parts.push(`--- Result from ${from?.name ?? 'previous agent'} ---`, text.trim())
  if (conn.includeGitDiff && from) parts.push('', '--- Current git diff ---', '```diff', await gitDiff(from.cwd), '```')
  return parts.join('\n')
}

function cardSession(cardId: string): string | undefined {
  for (const b of project?.boards ?? []) {
    const c = b.cards.find((x) => x.id === cardId)
    if (c?.kind === 'agent') return c.sessionId
  }
  return undefined
}

sessions.on('turn-complete', async (ev: TurnComplete) => {
  if (!project) return
  if (ev.chain[0]==='team' || ev.chain[0]==='room' || ev.chain[0]==='scheduled') return // Agent Room turns are routed by the room, not by canvas arrows
  // Errors and cancellations stop the flow.
  if (ev.status !== 'ok') {
    broadcast('flow:event', { kind: 'stopped', sessionId: ev.sessionId, reason: ev.status })
    return
  }
  for (const b of project.boards) {
    for (const conn of b.connections) {
      const dialog = ev.chain[0] === 'dialog'
      if (conn.mode === 'dialog' && (dialog ? ev.chain[1] === conn.id : ev.chain.length === 1)) {
        const a = cardSession(conn.from), bId = cardSession(conn.to)
        const target = a === ev.sessionId ? bId : bId === ev.sessionId ? a : undefined
        const n = dialog ? Number(ev.chain[2]) : 0
        if (!target || target === ev.sessionId || n >= Math.min(12, conn.replies ?? 4) || !ev.text.trim() || /\[DONE\]\s*$/i.test(ev.text)) continue
        const key = conn.id + ':' + ev.messageId
        if (fired.has(key)) continue
        fired.add(key)
        const source = sessions.get(ev.sessionId)
        const topic = dialog ? ev.chain[3] : source?.messages.filter(m=>m.role==='user').at(-1)?.text.slice(0,4000) ?? ''
        const text = [conn.instruction, 'Reply directly to '+source?.name+'. End with [DONE] if resolved.', 'Topic: '+topic, ev.text.slice(-24000),
          conn.includeGitDiff && source ? await gitDiff(source.cwd) : ''].join('\n')
        if (!project.boards.some(board=>board.connections.some(x=>x.id===conn.id && x.mode==='dialog'))) continue
        try {
          await sessions.send(target, {text}, ['dialog',conn.id,String(n+1),topic,ev.sessionId])
        } catch(e) { broadcast('flow:event',{kind:'error',reason:String(e)}) }
        continue
      }
      if (dialog || conn.mode !== 'auto') continue
      const fromCard = b.cards.find((c) => c.id === conn.from)
      if (fromCard?.kind !== 'agent' || fromCard.sessionId !== ev.sessionId) continue
      const key = `${conn.id}:${ev.messageId}`
      if (fired.has(key)) continue
      fired.add(key)
      const target = cardSession(conn.to)
      if (!target) continue
      if (ev.chain.includes(target)) {
        broadcast('flow:event', { kind: 'skipped', connectionId: conn.id, reason: 'loop' })
        continue
      }
      try {
        const text = await handoffText(conn, ev.sessionId, ev.text)
        broadcast('flow:event', { kind: 'fired', connectionId: conn.id, to: target })
        await sessions.send(target, { text }, ev.chain)
      } catch (e) {
        broadcast('flow:event', { kind: 'error', connectionId: conn.id, reason: String((e as Error).message ?? e) })
      }
    }
  }
})
