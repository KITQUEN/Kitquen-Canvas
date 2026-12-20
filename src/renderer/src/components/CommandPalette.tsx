import { useEffect, useMemo, useRef, useState } from 'react'
import { StickyNote, FileText, Bot, SquareTerminal, Globe, Users, Network, FolderOpen, Store, Settings, LayoutDashboard, BookMarked, Plus } from 'lucide-react'
import type { Card } from '@shared/types'
import { useStore } from '../store'
import { navigateTo, openProjectFolder } from '../App'
import { importVault } from '../vault'

const ICON = { note: StickyNote, file: FileText, agent: Bot, terminal: SquareTerminal, browser: Globe, room: Users }

interface Item {
  key: string
  group: string
  label: string
  sub?: string
  icon: React.ReactNode
  run: () => void
}

export function CommandPalette() {
  const open = useStore((s) => s.paletteOpen)
  const project = useStore((s) => s.project)
  const sessions = useStore((s) => s.sessions)
  const graph = useStore((s) => s.graph)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const close = (): void => useStore.setState({ paletteOpen: false })

  useEffect(() => {
    if (open) {
      setQ('')
      setActive(0)
      requestAnimationFrame(() => input.current?.focus())
    }
  }, [open])

  const items = useMemo(() => {
    const out: Item[] = []
    for (const b of project?.boards ?? [])
      for (const c of b.cards) {
        const I = ICON[c.kind]
        const extra = c.kind === 'agent' ? sessions[c.sessionId]?.name : c.kind === 'file' ? c.path : c.kind === 'browser' ? c.url : ''
        out.push({
          key: c.id,
          group: 'Cards',
          label: c.title,
          sub: `${b.name}${extra ? ' · ' + extra : ''}`,
          icon: <I size={15} />,
          run: () => navigateTo({ cardId: c.id })
        })
      }
    const add = (k: Card['kind'], label: string): Item => {
      return { key: 'add-' + k, group: 'Create', label, icon: <Plus size={15} />, sub: '', run: () => void window.dispatchEvent(new CustomEvent('kq:add-card', { detail: k })) }
    }
    if (project) out.push(add('note', 'New note'), add('agent', 'New agent session'), add('terminal', 'New PowerShell terminal'), add('browser', 'New browser'))
    out.push(
      { key: 'open', group: 'Commands', label: 'Open Project Folder…', icon: <FolderOpen size={15} />, run: () => void openProjectFolder() },
      { key: 'vault', group: 'Commands', label: 'Import Markdown Folder…', icon: <BookMarked size={15} />, run: () => void importVault() },
      { key: 'canvas', group: 'Commands', label: 'Go to Canvas', icon: <LayoutDashboard size={15} />, run: () => useStore.setState({ view: 'canvas' }) },
      { key: 'graf', group: 'Commands', label: 'Go to Graf', icon: <Network size={15} />, run: () => useStore.setState({ view: 'graph' }) },
      { key: 'providers', group: 'Commands', label: 'Providers', icon: <Bot size={15} />, run: () => useStore.setState({ view: 'providers' }) },
      { key: 'market', group: 'Commands', label: 'Marketplace', icon: <Store size={15} />, run: () => useStore.setState({ view: 'marketplace' }) },
      { key: 'settings', group: 'Commands', label: 'Settings', icon: <Settings size={15} />, run: () => useStore.setState({ view: 'settings' }) }
    )
    for (const n of graph.nodes.slice(0, 2000))
      out.push({ key: 'n' + n.id, group: 'Vault notes', label: n.title, sub: n.rel, icon: <FileText size={15} />, run: () => useStore.setState({ view: 'graph', graphFocus: { path: n.id } }) })
    const t = q.trim().toLowerCase()
    if (!t) return out.filter((i) => i.group !== 'Vault notes').slice(0, 60)
    return out
      .map((i) => {
        const hay = (i.label + ' ' + (i.sub ?? '')).toLowerCase()
        const idx = hay.indexOf(t)
        return { i, s: idx < 0 ? (t.split(/\s+/).every((w) => hay.includes(w)) ? 50 : -1) : idx }
      })
      .filter((x) => x.s >= 0)
      .sort((a, b) => a.s - b.s)
      .map((x) => x.i)
      .slice(0, 60)
  }, [q, project, sessions, graph.nodes])

  useEffect(() => setActive(0), [q])
  if (!open) return null
  let lastGroup = ''
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog palette" role="dialog" aria-label="Command palette">
        <input
          ref={input}
          className="input"
          placeholder="Search cards, notes and commands…"
          value={q}
          aria-label="Search"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') close()
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => Math.min(items.length - 1, a + 1))
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(0, a - 1))
            }
            if (e.key === 'Enter' && items[active]) {
              close()
              items[active].run()
            }
          }}
        />
        <div className="palette-list" id="palette-list" role="listbox">
          {items.length === 0 && <div className="mention-empty">Nothing matches “{q}”.</div>}
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? <div className="palette-group">{(lastGroup = it.group)}</div> : null
            return (
              <div key={it.key}>
                {header}
                <button
                  className="palette-item"
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setActive(i)}
                  ref={(el) => void (i === active && el?.scrollIntoView({ block: 'nearest' }))}
                  onClick={() => {
                    close()
                    it.run()
                  }}
                >
                  {it.icon}
                  <span>{it.label}</span>
                  {it.sub && <span className="sub">{it.sub}</span>}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
