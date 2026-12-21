import { memo, useEffect, useMemo, useState } from 'react'
import type { NodeProps } from '@xyflow/react'
import { FileText, ExternalLink, FolderOpen, Send, RefreshCw } from 'lucide-react'
import hljs from 'highlight.js/lib/common'
import type { FileCard as FileCardT, FileContent } from '@shared/types'
import { kq, useStore } from '../../store'
import { CardFrame, useCard } from './CardFrame'
import { Markdown, openPreview } from '../Markdown'

function fmtSize(n: number): string {
  return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`
}

export const FileCard = memo(function FileCard({ id, selected }: NodeProps) {
  const card = useCard<FileCardT>(id)
  const [content, setContent] = useState<FileContent | null>(null)
  const [flash, setFlash] = useState(false)
  const path = card?.path

  useEffect(() => {
    if (!path) return
    let alive = true
    const load = (): void => void kq.invoke<FileContent>('fs:read', path).then((c) => alive ? setContent(c) : c.dataUrl?.startsWith('kqmedia:') && void kq.invoke('media:release',c.dataUrl))
    load()
    void kq.invoke('fs:watch', path)
    const off = kq.on('file:changed', (e: { path: string }) => {
      if (e.path.toLowerCase() !== path.toLowerCase()) return
      load()
      setFlash(true)
      window.setTimeout(() => setFlash(false), 700)
    })
    return () => {
      alive = false
      off()
      void kq.invoke('fs:unwatch', path)
    }
  }, [path])

  const highlighted = useMemo(() => {
    if (content?.kind !== 'code' || !content.text) return null
    try {
      const lang = content.language && hljs.getLanguage(content.language) ? content.language : undefined
      return lang ? hljs.highlight(content.text, { language: lang }).value : hljs.highlightAuto(content.text).value
    } catch {
      return null
    }
  }, [content])

  const [failed,setFailed]=useState('')
  useEffect(()=>{
    const url=content?.dataUrl
    if(url?.startsWith('kqmedia:')) return ()=>{void kq.invoke('media:release',url)}
  },[content?.dataUrl])
  if (!card) return null
  const lines = content?.text ? content.text.split('\n').length : 0
  return (
    <CardFrame
      card={card}
      selected={selected}
      icon={<FileText size={14} />}
      titleSuffix={content && <span className={'hint file-meta' + (flash ? ' flash' : '')}>{content.kind === 'missing' ? 'missing' : fmtSize(content.size)}</span>}
      actions={
        <>
          {/\.html?$/i.test(card.path)&&<button className="btn sm" onClick={()=>void openPreview(encodeURIComponent(card.path))}>Run HTML</button>}
          {content?.text !== undefined && (
            <button
              className="icon-btn"
              aria-label="Send to…"
              data-tip="Send to…"
              onClick={() => useStore.getState().set({ sendDraft: { title: 'Send file', text: `File: ${card.path}\n\n\`\`\`\n${content.text}\n\`\`\``, sourceLabel: card.title } })}
            >
              <Send size={13} />
            </button>
          )}
          <button className="icon-btn" aria-label="Show in Explorer" data-tip="Show in folder" onClick={() => void kq.invoke('shell:show-item', card.path)}>
            <FolderOpen size={14} />
          </button>
          <button className="icon-btn" aria-label="Open with default app" data-tip="Open with default app" onClick={() => void kq.invoke('shell:open-path', card.path)}>
            <ExternalLink size={13} />
          </button>
        </>
      }
    >
      <div className="file-body">
        {!content ? null : content.kind === 'missing' ? (
          <div className="file-msg">
            <p>This file is no longer on disk.</p>
            <code>{card.path}</code>
          </div>
        ) : (content.kind==='audio'||content.kind==='video') ? (
          <div className="media-player nodrag nopan nowheel">
            {failed===content.dataUrl ? <button className="btn" onClick={()=>void kq.invoke('shell:open-path',card.path)}>Playback unavailable · Open externally</button>
              : content.kind==='audio' ? <><b>{card.title}</b><audio controls preload="metadata" src={content.dataUrl} onError={()=>setFailed(content.dataUrl!)}/></>
              : <video controls playsInline preload="metadata" src={content.dataUrl} onError={()=>setFailed(content.dataUrl!)}/>}
          </div>
        ) : content.kind === 'image' ? (
          <div className="file-image">
            <img src={content.dataUrl} alt={card.title} draggable={false} />
          </div>
        ) : content.kind === 'markdown' ? (
          <div className="note-view">
            <Markdown text={content.text ?? ''} />
          </div>
        ) : content.kind === 'code' || content.kind === 'text' ? (
          <div className="code-view selectable-text">
            <div className="gutter" aria-hidden="true">
              {Array.from({ length: Math.min(lines, 20000) }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            {highlighted ? <pre className="hljs" dangerouslySetInnerHTML={{ __html: highlighted }} /> : <pre>{content.text}</pre>}
          </div>
        ) : (
          <div className="file-msg">
            <p>{content.kind === 'too-large' ? 'This file is too large to preview.' : 'This file type cannot be previewed here.'}</p>
            <button className="btn" onClick={() => void kq.invoke('shell:open-path', card.path)}>
              <ExternalLink size={14} /> Open with default app
            </button>
          </div>
        )}
        {content && content.kind !== 'missing' && (
          <button className="icon-btn reload" aria-label="Reload from disk" data-tip="Reload" onClick={() => void kq.invoke<FileContent>('fs:read', card.path).then(setContent)}>
            <RefreshCw size={12} />
          </button>
        )}
      </div>
    </CardFrame>
  )
})
