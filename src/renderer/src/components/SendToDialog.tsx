import { useEffect, useState } from 'react'
import { Send, CloudUpload } from 'lucide-react'
import { kq, useStore } from '../store'
import { ProviderIcon } from './icons'

export function SendToDialog() {
  const draft = useStore((s) => s.sendDraft)
  const sessions = useStore((s) => s.sessions)
  const project = useStore((s) => s.project)
  const [target, setTarget] = useState('')
  const [instruction, setInstruction] = useState('')
  const [text, setText] = useState('')
  const [cloudOk, setCloudOk] = useState(false)

  const list = Object.values(sessions).filter((s) => s.projectId === project?.id && s.id !== draft?.sourceSessionId)
  useEffect(() => {
    if (!draft) return
    setText(draft.text)
    setInstruction('')
    setCloudOk(false)
    setTarget(draft.targetSessionId ?? list.find((s) => s.state !== 'running')?.id ?? list[0]?.id ?? '')
  }, [draft])

  if (!draft) return null
  const close = (): void => useStore.setState({ sendDraft: null })
  const t = sessions[target]
  const toCloud = !!draft.sourceIsLocal && !!t && t.provider !== 'ollama'
  const final = [instruction.trim(), draft.url ? `Source: ${draft.url}` : '', text].filter(Boolean).join('\n\n')
  const send = async (): Promise<void> => {
    try {
      await kq.invoke('session:send', target, { text: final })
      useStore.getState().toast(`Sent to ${t.name}`)
      close()
    } catch (e) {
      useStore.getState().toast(String((e as Error).message ?? e).replace(/^Error invoking remote method 'kq': Error: /, ''), 'error')
    }
  }
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog" style={{ width: 'min(680px, 94vw)' }} role="dialog" aria-label={draft.title} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div className="dialog-head">
          <Send size={15} /> {draft.title}
          <span className="hint" style={{ fontWeight: 400 }}>
            from {draft.sourceLabel}
          </span>
        </div>
        <div className="dialog-body">
          <div className="field">
            Recipient
            {list.length === 0 && <div className="hint">No other agent sessions in this project. Create one first.</div>}
            <div className="recipients" role="radiogroup" aria-label="Recipient session">
              {list.map((s) => (
                <button key={s.id} role="radio" aria-checked={target === s.id} className="provider-opt" onClick={() => setTarget(s.id)}>
                  <ProviderIcon id={s.provider} size={16} />
                  <span>{s.name}</span>
                  <span className={'status-dot ' + s.state} />
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            Instruction
            <input className="input" value={instruction} placeholder="e.g. Review this diff for bugs" onChange={(e) => setInstruction(e.target.value)} autoFocus />
          </label>
          <label className="field">
            Content preview <span className="hint">(editable, sent exactly as shown below the instruction)</span>
            <textarea className="textarea" rows={10} value={text} onChange={(e) => setText(e.target.value)} style={{ fontFamily: 'var(--mono)', fontSize: 12 }} />
          </label>
          {draft.url && <div className="hint">Source address: {draft.url}</div>}
          {toCloud && (
            <label className="banner" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={cloudOk} onChange={(e) => setCloudOk(e.target.checked)} />
              <CloudUpload size={14} />
              This content comes from a local Ollama session. Send it to {t.name} ({t.provider}), a cloud provider?
            </label>
          )}
          {t?.state === 'running' && <div className="banner">{t.name} is still working. Wait for it to finish or stop it first.</div>}
        </div>
        <div className="dialog-foot">
          <button className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={!t || t.state === 'running' || !final.trim() || (toCloud && !cloudOk)} onClick={() => void send()}>
            Send to {t?.name ?? '…'}
          </button>
        </div>
      </div>
    </div>
  )
}
