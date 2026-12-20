import { memo, useEffect, useRef, useState } from 'react'
import type { NodeProps } from '@xyflow/react'
import { StickyNote, Eye, Pencil, Send } from 'lucide-react'
import type { Note, NoteCard as NoteCardT } from '@shared/types'
import { kq, registerFlusher, useStore } from '../../store'
import { CardFrame, useCard } from './CardFrame'
import { Markdown } from '../Markdown'

export const NoteCard = memo(function NoteCard({ id, selected }: NodeProps) {
  const card = useCard<NoteCardT>(id)
  const [text, setText] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(true)
  const timer = useRef<number | undefined>(undefined)
  const latest = useRef('')
  const loaded = useRef(false)
  const dirty = useRef(false)
  const projectId = useStore((s) => s.project?.id)

  useEffect(() => {
    if (!card) return
    void kq.invoke<Note | null>('note:load', card.noteId).then((n) => {
      if (dirty.current) return // user already typed; keep their text
      setText(n?.markdown ?? '')
      latest.current = n?.markdown ?? ''
      loaded.current = true
      if (!n?.markdown) setEditing(true)
    })
  }, [card?.noteId])

  useEffect(()=>kq.on('tool:append',(target:string,suffix:string)=>{
    if(target!==id || !loaded.current) return
    latest.current+=suffix
    setText(latest.current)
  }),[id])
  // Save only real edits, always into the project the note belongs to.
  const flushRef = useRef<() => Promise<unknown>>(async () => undefined)
  flushRef.current = async () => {
    window.clearTimeout(timer.current)
    if (!card || !dirty.current || !projectId) return
    dirty.current = false
    try {
      await kq.invoke('note:save', projectId, { id: card.noteId, markdown: latest.current, updatedAt: Date.now() } satisfies Note)
      setSaved(true)
    } catch (e) {
      dirty.current = true // keep it pending so the next flush retries
      throw new Error(`Note “${card.title}”: ${String((e as Error).message ?? e)}`)
    }
  }
  const flush = (): void => void flushRef.current().catch((e) => useStore.getState().toast(String((e as Error).message ?? e), 'error'))
  useEffect(() => {
    const off = registerFlusher(() => flushRef.current())
    return () => {
      off()
      void flushRef.current().catch((e) => useStore.getState().toast(String((e as Error).message ?? e), 'error')) // save on unmount
    }
  }, [])

  const change = (v: string): void => {
    setText(v)
    latest.current = v
    dirty.current = true
    loaded.current = true
    setSaved(false)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 500) // autosave
    const h = /^#\s+(.+)$/m.exec(v)?.[1]?.trim()
    if (card && h && h !== card.title) useStore.getState().updateBoard((b) => void b.cards.forEach((c) => c.id === id && (c.title = h.slice(0, 60))))
  }

  if (!card) return null
  return (
    <CardFrame
      card={card}
      selected={selected}
      icon={<StickyNote size={14} />}
      titleSuffix={<span className="hint" style={{ fontSize: 11 }}>{saved ? 'Saved' : 'Saving…'}</span>}
      actions={
        <>
          <button
            className="icon-btn"
            aria-label="Send to…"
            data-tip="Send to…"
            onClick={() => useStore.getState().set({ sendDraft: { title: 'Send note', text: latest.current, sourceLabel: `Note “${card.title}”` } })}
          >
            <Send size={13} />
          </button>
          <button className="icon-btn" aria-label={editing ? 'Preview' : 'Edit'} data-tip={editing ? 'Preview' : 'Edit'} onClick={() => setEditing(!editing)}>
            {editing ? <Eye size={14} /> : <Pencil size={13} />}
          </button>
        </>
      }
    >
      {text === null ? null : editing ? (
        <textarea
          className="note-editor"
          value={text}
          autoFocus
          spellCheck={false}
          placeholder={'# Title\n\nWrite Markdown…'}
          aria-label="Note text (Markdown)"
          onChange={(e) => change(e.target.value)}
          onBlur={flush}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEditing(false)
          }}
        />
      ) : (
        <div className="note-view" onDoubleClick={() => setEditing(true)}>
          {text ? <Markdown text={text} /> : <span className="hint">Empty note — double-click to write.</span>}
        </div>
      )}
    </CardFrame>
  )
})
