import { useEffect, useState } from 'react'

// One global tooltip for every element with data-tip. Shows after a short delay, never blocks the pointer.
export function Tooltips() {
  const [tip, setTip] = useState<{ text: string; kbd?: string; x: number; y: number; below: boolean } | null>(null)
  useEffect(() => {
    let timer: number | undefined
    let current: Element | null = null
    const show = (el: Element): void => {
      const r = el.getBoundingClientRect()
      const side = el.getAttribute('data-tip-side')
      const text = el.getAttribute('data-tip') ?? ''
      if (!text) return
      if (side === 'right') setTip({ text, kbd: el.getAttribute('data-kbd') ?? undefined, x: r.right + 8, y: r.top + r.height / 2 - 13, below: false })
      else setTip({ text, kbd: el.getAttribute('data-kbd') ?? undefined, x: Math.max(8, r.left + r.width / 2 - 40), y: r.bottom + 6, below: true })
    }
    const over = (e: MouseEvent): void => {
      const el = (e.target as Element).closest?.('[data-tip]')
      if (el === current) return
      current = el
      window.clearTimeout(timer)
      if (!el) return setTip(null)
      timer = window.setTimeout(() => show(el), tip ? 60 : 450)
    }
    const hide = (): void => {
      window.clearTimeout(timer)
      current = null
      setTip(null)
    }
    document.addEventListener('mouseover', over)
    document.addEventListener('mousedown', hide, true)
    document.addEventListener('wheel', hide, true)
    return () => {
      document.removeEventListener('mouseover', over)
      document.removeEventListener('mousedown', hide, true)
      document.removeEventListener('wheel', hide, true)
    }
  }, [tip])
  if (!tip) return null
  return (
    <div className="tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
      {tip.text}
      {tip.kbd && <kbd>{tip.kbd}</kbd>}
    </div>
  )
}
