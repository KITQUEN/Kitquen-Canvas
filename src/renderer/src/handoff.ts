import type { Connection } from '@shared/types'
import { kq, useStore } from './store'

function sessionOfCard(cardId: string): string | undefined {
  const b = useStore.getState().activeBoard()
  const c = b?.cards.find((x) => x.id === cardId)
  return c?.kind === 'agent' ? c.sessionId : undefined
}

// Manual handoff along a connection: open Send to… prefilled with the latest reply of the source session.
export async function runConnection(conn: Connection): Promise<void> {
  const st = useStore.getState()
  const from = sessionOfCard(conn.from)
  const to = sessionOfCard(conn.to)
  if (!from || !to) return st.toast('Both ends of a connection must be agent sessions', 'error')
  const s = st.sessions[from]
  const last = [...(s?.messages ?? [])].reverse().find((m) => m.role === 'assistant' && m.state === 'done' && m.text)
  if (!last) return st.toast('The source session has no finished reply yet')
  const text = await kq.invoke<string>('handoff:compose', from, last.text, conn.instruction, conn.includeGitDiff)
  st.set({
    sendDraft: { title: 'Hand off', text, sourceSessionId: from, sourceLabel: s.name, sourceIsLocal: s.provider === 'ollama', targetSessionId: to }
  })
}
