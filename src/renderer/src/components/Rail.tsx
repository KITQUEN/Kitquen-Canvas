import { FolderTree, LayoutDashboard, Network, Bot, Store, Settings, Search } from 'lucide-react'
import { useStore, type View } from '../store'

export function Rail() {
  const view = useStore((s) => s.view)
  const explorerOpen = useStore((s) => s.explorerOpen)
  const hasProject = useStore((s) => !!s.project)
  const needs = useStore((s) => s.island.filter((e) => e.priority >= 3).length)
  const set = useStore((s) => s.set)
  const go = (v: View): void => set({ view: v })
  return (
    <nav className="rail" aria-label="Main navigation">
      <button className="rail-btn" aria-pressed={explorerOpen} aria-label="Explorer" data-tip="Explorer" data-tip-side="right" onClick={() => set({ explorerOpen: !explorerOpen })}>
        <FolderTree size={19} />
      </button>
      <button className="rail-btn" aria-pressed={view === 'canvas'} aria-label="Canvas" data-tip="Canvas" data-tip-side="right" onClick={() => go('canvas')}>
        <LayoutDashboard size={19} />
        {needs > 0 && <span className="badge" aria-label={`${needs} requests need input`}>{needs}</span>}
      </button>
      {hasProject && (
        <button className="rail-btn" aria-pressed={view === 'graph'} aria-label="Graf" data-tip="Graf" data-tip-side="right" onClick={() => go('graph')}>
          <Network size={19} />
        </button>
      )}
      <button className="rail-btn" aria-label="Search cards and commands" data-tip="Search" data-kbd="Ctrl K" data-tip-side="right" disabled={!hasProject} onClick={() => set({ paletteOpen: true })}>
        <Search size={19} />
      </button>
      <div className="spacer" />
      <button className="rail-btn" aria-pressed={view === 'providers'} aria-label="Providers" data-tip="Providers" data-tip-side="right" onClick={() => go('providers')}>
        <Bot size={19} />
      </button>
      <button className="rail-btn" aria-pressed={view === 'marketplace'} aria-label="Marketplace" data-tip="Marketplace" data-tip-side="right" onClick={() => go('marketplace')}>
        <Store size={19} />
      </button>
      <button className="rail-btn" aria-pressed={view === 'settings'} aria-label="Settings" data-tip="Settings" data-tip-side="right" onClick={() => go('settings')}>
        <Settings size={19} />
      </button>
    </nav>
  )
}
