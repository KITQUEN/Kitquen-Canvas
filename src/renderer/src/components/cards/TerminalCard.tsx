import { memo, useEffect, useRef, useState } from 'react'
import type { NodeProps } from '@xyflow/react'
import { SquareTerminal, RotateCcw } from 'lucide-react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import type { TerminalCard as TerminalCardT } from '@shared/types'
import { kq } from '../../store'
import { CardFrame, useCard } from './CardFrame'
import { Composer } from '../Composer'

const THEME = {
  background: '#131417',
  foreground: '#e6e3dc',
  cursor: '#f2a93b',
  cursorAccent: '#131417',
  selectionBackground: 'rgba(242,169,59,0.32)',
  black: '#1c1d22', red: '#ef6b62', green: '#5ccf8f', yellow: '#f2c15e', blue: '#6aa8ff', magenta: '#c49bff', cyan: '#5fd0d6', white: '#d8d5ce',
  brightBlack: '#5b5e66', brightRed: '#ff8a80', brightGreen: '#7ee0a8', brightYellow: '#ffd27a', brightBlue: '#8cbcff', brightMagenta: '#d6b6ff', brightCyan: '#86e3e8', brightWhite: '#ffffff'
}

// Terminals that have been closed (card removed) so the PTY is killed; switching boards only unmounts.
window.addEventListener('kq:card-removed', (e) => void kq.invoke('pty:kill', (e as CustomEvent<string>).detail))

export const TerminalCardView = memo(function TerminalCardView({ id, selected }: NodeProps) {
  const card = useCard<TerminalCardT>(id)
  const host = useRef<HTMLDivElement>(null)
  const [exited, setExited] = useState<number | null>(null)
  const [gen, setGen] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!card || !host.current) return
    const term = new Terminal({
      fontFamily: "'JetBrains Mono Variable', 'Cascadia Mono', Consolas, monospace",
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      allowProposedApi: true,
      scrollback: 5000,
      theme: THEME
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon((_e, uri) => void kq.invoke('shell:open-external', uri)))
    term.open(host.current)
    try {
      fit.fit()
    } catch {
      /* not laid out yet */
    }

    // Clipboard: Ctrl+C copies when there is a selection, otherwise it is sent to the shell as SIGINT.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') return false // command palette
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'c' && term.hasSelection()) {
        void kq.invoke('clipboard:write', term.getSelection())
        term.clearSelection()
        return false
      }
      if (e.ctrlKey && (e.key.toLowerCase() === 'v' || (e.shiftKey && e.key.toLowerCase() === 'v'))) {
        void kq.invoke<string>('clipboard:read').then((t) => t && kq.invoke('pty:write', id, t))
        e.preventDefault()
        return false
      }
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'c') {
        if (term.hasSelection()) void kq.invoke('clipboard:write', term.getSelection())
        return false
      }
      return true
    })
    host.current.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      if (term.hasSelection()) {
        void kq.invoke('clipboard:write', term.getSelection())
        term.clearSelection()
      } else void kq.invoke<string>('clipboard:read').then((t) => t && kq.invoke('pty:write', id, t))
    })

    const offData = kq.on('pty:data', (tid: string, d: string) => tid === id && term.write(d))
    const offExit = kq.on('pty:exit', (tid: string, code: number) => tid === id && setExited(code))
    term.onData((d) => void kq.invoke('pty:write', id, d))
    kq.invoke<{ replay: string; exited?: number }>('pty:start', id, card.cwd, term.cols, term.rows, card.command)
      .then((r) => {
        if (r.replay) term.write(r.replay)
        if (r.exited !== undefined) setExited(r.exited)
        setError(null)
      })
      .catch((e) => setError(String((e as Error).message ?? e)))

    let raf = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        try {
          fit.fit()
          void kq.invoke('pty:resize', id, term.cols, term.rows)
        } catch {
          /* hidden */
        }
      })
    })
    ro.observe(host.current)
    return () => {
      ro.disconnect()
      offData()
      offExit()
      term.dispose()
    }
  }, [card?.id, gen])

  if (!card) return null
  return (
    <CardFrame
      card={card}
      selected={selected}
      icon={<SquareTerminal size={14} />}
      minW={320}
      titleSuffix={<span className="hint" style={{ fontSize: 11, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{card.cwd}</span>}
      actions={
        exited !== null ? (
          <button
            className="icon-btn"
            aria-label="Restart shell"
            data-tip="Restart"
            onClick={async () => {
              await kq.invoke('pty:kill', id)
              setExited(null)
              setGen((g) => g + 1)
            }}
          >
            <RotateCcw size={13} />
          </button>
        ) : null
      }
    >
      <div className="term-host" ref={host} style={card.command ? { bottom: 118 } : undefined} />
      {card.command && (
        <div className="ask-bar">
          <Composer
            placeholder="Ask with context…  @Graf and $skills are expanded, then pasted into the CLI"
            onSubmit={async (p) => {
              const provider = /codex/i.test(card.command!) ? 'codex' : /agy\.exe|antigravity/i.test(card.command!) ? 'antigravity' : /gemini/i.test(card.command!) ? 'gemini' : 'claude'
              const r = await kq.invoke<{ prompt: string }>('context:compose', provider, 'default', { text: p.text, skills: p.skills, attachments: p.attachments })
              // bracketed paste keeps multi-line context as one input in the CLI
              await kq.invoke('pty:write', id, '\x1b[200~' + r.prompt + '\x1b[201~')
              window.setTimeout(() => void kq.invoke('pty:write', id, '\r'), 120)
            }}
          />
        </div>
      )}
      {exited !== null && <div className="term-exit">Process exited with code {exited}</div>}
      {error && (
        <div className="file-msg" style={{ position: 'absolute', inset: 0, background: 'var(--surface)' }}>
          <p>{error}</p>
        </div>
      )}
    </CardFrame>
  )
})
