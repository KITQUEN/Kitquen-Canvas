import { FolderOpen, FolderPlus, Clock } from 'lucide-react'
import { useStore } from '../store'
import { KitquenMark } from './icons'
import { openProjectFolder } from '../App'

export function EmptyState() {
  const recent = useStore((s) => s.settings?.recentProjects ?? [])
  return (
    <div className="empty">
      <div>
        <KitquenMark size={56} />
        <h1>Your projects, agents and notes on one canvas</h1>
        <p>Open a folder to start. Kitquen Canvas keeps its own data outside your repository.</p>
        <button className="btn ghost" style={{height:38,marginRight:8}} onClick={()=>window.dispatchEvent(new Event('kq:new-project'))}>
          <FolderPlus size={16}/> New project
        </button>
        <button className="btn primary"  style={{ height: 38, padding: '0 18px' }} onClick={() => void openProjectFolder()}>
          <FolderOpen size={16} /> Open Project Folder
        </button>
        {recent.length > 0 && (
          <div className="recent">
            <div className="palette-group">Recent</div>
            {recent.map((r) => (
              <button key={r} onClick={() => void openProjectFolder(r)}>
                <Clock size={14} />
                <span>{r}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
