import type { ProviderId } from '@shared/types'

// KITQUEN mark: a "K" built from two canvas cards joined by a connection node.
export function KitquenMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="kq-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffc266" />
          <stop offset="1" stopColor="#e8902a" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="8" fill="#1c1d22" stroke="#3a3d46" />
      <rect x="7" y="7" width="5" height="18" rx="2" fill="#ecebe7" />
      <path d="M13.5 16 L21.5 8.5" stroke="url(#kq-g)" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M13.5 16 L21.5 23.5" stroke="#ecebe7" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="22.5" cy="8" r="3" fill="url(#kq-g)" />
    </svg>
  )
}

export function ProviderIcon({ id, size = 16 }: { id: ProviderId | string; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true as const }
  switch (id) {
    case 'claude':
      return (
        <svg {...common}>
          <g stroke="#e0835f" strokeWidth="2.4" strokeLinecap="round">
            {[0, 30, 60, 90, 120, 150].map((a) => (
              <line key={a} x1="12" y1="3.5" x2="12" y2="20.5" transform={`rotate(${a} 12 12)`} />
            ))}
          </g>
        </svg>
      )
    case 'codex':
      return (
        <svg {...common}>
          <rect x="2.5" y="3.5" width="19" height="17" rx="4.5" fill="none" stroke="#d8dde6" strokeWidth="1.8" />
          <path d="M7 9.5l3 2.5-3 2.5" fill="none" stroke="#d8dde6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M12.5 15h4.5" stroke="#d8dde6" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      )
    case 'grok':
      return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" strokeDasharray="48 9" transform="rotate(-25 12 12)"/><path d="M3 21 21 3M12 12h9"/></svg>
    case 'antigravity':
      return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M3 19C8 18 7 5 12 5S16 18 21 19" stroke="#719dff" strokeWidth="4" strokeLinecap="round"/>
        <path d="M12 5c5 0 4 13 9 14" stroke="#ef8585" strokeWidth="4" strokeLinecap="round"/>
      </svg>
    case 'gemini':
      return (
        <svg {...common}>
          <defs>
            <linearGradient id="gm-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#6aa8ff" />
              <stop offset="1" stopColor="#b28cff" />
            </linearGradient>
          </defs>
          <path d="M12 2.5c.7 5.2 4.3 8.8 9.5 9.5-5.2.7-8.8 4.3-9.5 9.5-.7-5.2-4.3-8.8-9.5-9.5 5.2-.7 8.8-4.3 9.5-9.5z" fill="url(#gm-g)" />
        </svg>
      )
    case 'ollama':
      return (
        <svg {...common}>
          <g fill="none" stroke="#ecebe7" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 9V4.5c0-1 1.6-1 1.6 0V8.6M16 9V4.5c0-1-1.6-1-1.6 0V8.6" />
            <path d="M6 14.5c0-3.6 2.7-6 6-6s6 2.4 6 6v3.2c0 1.6-1.2 2.8-2.8 2.8H8.8C7.2 20.5 6 19.3 6 17.7z" />
            <circle cx="9.6" cy="13.6" r=".6" fill="#ecebe7" />
            <circle cx="14.4" cy="13.6" r=".6" fill="#ecebe7" />
            <path d="M11 16.4h2" />
          </g>
        </svg>
      )
    default:
      return <svg {...common} />
  }
}
