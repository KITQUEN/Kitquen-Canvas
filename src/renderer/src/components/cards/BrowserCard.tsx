import { memo, useEffect, useRef, useState } from 'react'
import type { NodeProps } from '@xyflow/react'
import { ArrowLeft, ArrowRight, RotateCw, X as Stop, ExternalLink, Globe, MonitorPlay, TextSelect, RefreshCcw } from 'lucide-react'
import type { BrowserCard as BrowserCardT } from '@shared/types'
import { kq, useStore } from '../../store'
import { CardFrame, useCard } from './CardFrame'

interface BState {
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
}

const DEV_PORTS = [5173, 3000, 5174, 8080, 4321, 8000, 4200, 5000, 3001]

// Global visibility gates shared by all browser cards
let canvasMoving = false
let overlayOpen = false
const listeners = new Set<() => void>()
window.addEventListener('kq:canvas-motion', (e) => {
  canvasMoving = (e as CustomEvent<boolean>).detail
  listeners.forEach((l) => l())
})
window.addEventListener('kq:overlay', (e) => {
  overlayOpen = (e as CustomEvent<boolean>).detail
  listeners.forEach((l) => l())
})
window.addEventListener('kq:card-removed', (e) => void kq.invoke('browser:destroy', (e as CustomEvent<string>).detail))

export const BrowserCardView = memo(function BrowserCardView({ id, selected }: NodeProps) {
  const card = useCard<BrowserCardT>(id)
  const updateBoard = useStore((s) => s.updateBoard)
  const slot = useRef<HTMLDivElement>(null)
  const [st, setSt] = useState<BState>({ url: card?.url ?? '', title: '', loading: false, canGoBack: false, canGoForward: false })
  const [address, setAddress] = useState(card?.url === 'about:blank' ? '' : (card?.url ?? ''))
  const [favicon, setFavicon] = useState<string | null>(null)
  const [error, setError] = useState<{ description: string; url: string } | null>(null)
  const [snapshot, setSnapshot] = useState<string | null>(null)
  const [shown, setShown] = useState(false)
  const editing = useRef(false)

  useEffect(() => {
    if (!card) return
    void kq.invoke('browser:create', id, card.url)
    const offs = [
      kq.on('browser:state', (s: BState & { id: string }) => {
        if (s.id !== id) return
        setSt(s)
        if (!editing.current) setAddress(s.url === 'about:blank' ? '' : s.url)
        if (s.url && s.url !== 'about:blank')
          updateBoard((b) => void b.cards.forEach((c) => c.id === id && c.kind === 'browser' && ((c.url = s.url), (c.title = s.title || s.url))))
      }),
      kq.on('browser:favicon', (f: { id: string; favicon?: string }) => f.id === id && setFavicon(f.favicon ?? null)),
      kq.on('browser:error', (e: { id: string; code: number; description?: string; url?: string }) => {
        if (e.id !== id) return
        setError(e.code ? { description: e.description ?? 'Failed to load', url: e.url ?? '' } : null)
      })
    ]
    return () => {
      offs.forEach((o) => o())
      void kq.invoke('browser:layout', id, null, 1) // unmount (board switch) hides but keeps the page
    }
  }, [id])

  // Keep the native view glued to the card slot; hide it while the canvas moves or overlays are open.
  useEffect(() => {
    let raf = 0
    let last = ''
    let hiddenForMotion = false
    const tick = (): void => {
      raf = requestAnimationFrame(tick)
      const el = slot.current
      if (!el) return
      const main = document.querySelector('.main')?.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      const zoom = r.width / el.offsetWidth || 1
      const inside = !!main && r.left >= main.left - 1 && r.top >= main.top - 1 && r.right <= main.right + 1 && r.bottom <= main.bottom + 1
      const visible = inside && !canvasMoving && !overlayOpen && !error && document.visibilityState === 'visible'
      const key = visible ? `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)},${zoom.toFixed(3)}` : 'hidden'
      if (key === last) return
      if (!visible && last !== 'hidden' && last !== '' && !hiddenForMotion) {
        // capture a still so the card does not go blank while hidden
        hiddenForMotion = true
        void kq.invoke<string | null>('browser:snapshot', id).then((s) => s && setSnapshot(s))
      }
      if (visible) hiddenForMotion = false
      last = key
      setShown(visible)
      void kq.invoke('browser:layout', id, visible ? { x: r.left, y: r.top, width: r.width, height: r.height } : null, zoom)
    }
    raf = requestAnimationFrame(tick)
    const l = (): void => {}
    listeners.add(l)
    return () => {
      cancelAnimationFrame(raf)
      listeners.delete(l)
    }
  }, [id, error])

  const go = (u: string): void => {
    editing.current = false
    setError(null)
    if(card?.url.startsWith('kqpreview:') && !u.startsWith('kqpreview:')){
      setAddress(card.url)
      window.dispatchEvent(new CustomEvent('kq:open-browser',{detail:{url:u}}))
      return
    }
    void kq.invoke('browser:navigate', id, u)
  }

  const previewLocalhost = async (): Promise<void> => {
    for (const port of DEV_PORTS) {
      const r = await kq.invoke<{ ok: boolean }>('browser:probe', `http://localhost:${port}`)
      if (r.ok) return go(`http://localhost:${port}`)
    }
    setError({ description: `No dev server answered on localhost ports ${DEV_PORTS.join(', ')}`, url: 'http://localhost:5173' })
  }

  const sendSelection = async (): Promise<void> => {
    const sel = await kq.invoke<{ text: string; url: string; title: string }>('browser:selection', id)
    if (!sel.text.trim()) return useStore.getState().toast('Select some text on the page first')
    useStore.getState().set({ sendDraft: { title: 'Send selection to agent', text: sel.text, sourceLabel: sel.title || sel.url, url: sel.url } })
  }

  if (!card) return null
  return (
    <CardFrame
      card={card}
      selected={selected}
      minW={360}
      minH={240}
      icon={favicon ? <img src={favicon} width={14} height={14} alt="" style={{ borderRadius: 3 }} /> : <Globe size={14} />}
      actions={
        <>
          <button className="icon-btn" aria-label="Send selection to agent" data-tip="Send selection to agent" onClick={() => void sendSelection()}>
            <TextSelect size={14} />
          </button>
          {!card.url.startsWith('kqpreview:')&&<button className="icon-btn" aria-label="Open in default browser" data-tip="Open in default browser" onClick={() => void kq.invoke('browser:command', id, 'external')}>
            <ExternalLink size={13} />
          </button>}
        </>
      }
    >
      <div className="browser">
        <div className="browser-bar">
          <button className="icon-btn" aria-label="Back" disabled={!st.canGoBack} onClick={() => void kq.invoke('browser:command', id, 'back')}>
            <ArrowLeft size={14} />
          </button>
          <button className="icon-btn" aria-label="Forward" disabled={!st.canGoForward} onClick={() => void kq.invoke('browser:command', id, 'forward')}>
            <ArrowRight size={14} />
          </button>
          <button className="icon-btn" aria-label={st.loading ? 'Stop' : 'Reload'} onClick={() => void kq.invoke('browser:command', id, st.loading ? 'stop' : 'reload')}>
            {st.loading ? <Stop size={14} /> : <RotateCw size={13} />}
          </button>
          <form
            style={{ flex: 1 }}
            onSubmit={(e) => {
              e.preventDefault()
              go(address)
            }}
          >
            <input
              className="address"
              value={address}
              placeholder="Search or enter address"
              aria-label="Address"
              spellCheck={false}
              onFocus={(e) => {
                editing.current = true
                e.currentTarget.select()
              }}
              onBlur={() => (editing.current = false)}
              onChange={(e) => setAddress(e.target.value)}
            />
          </form>
          <button className="btn sm ghost" onClick={() => void previewLocalhost()} data-tip="Find a running dev server on localhost">
            <MonitorPlay size={13} /> Preview localhost
          </button>
        </div>
        <div className="browser-slot" ref={slot}>
          {!shown && snapshot && !error && <img className="browser-snap" src={snapshot} alt="" />}
          {!shown && !error && <div className="browser-paused">{overlayOpen ? '' : 'Page paused while the canvas moves or the card is partly off-screen'}</div>}
          {error && (
            <div className="file-msg browser-error">
              <p>
                <b>Can’t reach this page</b>
              </p>
              <code>{error.url}</code>
              <span className="hint">{error.description}</span>
              <button className="btn" onClick={() => go(error.url || address)}>
                <RefreshCcw size={13} /> Retry
              </button>
            </div>
          )}
        </div>
      </div>
    </CardFrame>
  )
})
