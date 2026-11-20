import { useRef, type ReactNode, type PointerEvent } from 'react'
import { X } from 'lucide-react'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  testid: string
}

/** Phone bottom sheet over the map. Tap the backdrop, the ✕, or swipe the handle down to close. */
export default function Sheet({ title, onClose, children, testid }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const start = useRef<number | null>(null)

  const down = (e: PointerEvent) => {
    start.current = e.clientY
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    if (start.current === null) return
    const dy = Math.max(0, e.clientY - start.current)
    panel.current!.style.transform = `translateY(${dy}px)`
  }
  const up = (e: PointerEvent) => {
    if (start.current === null) return
    const dy = e.clientY - start.current
    start.current = null
    if (dy > 60) onClose()
    else panel.current!.style.transform = ''
  }

  return (
    <div className="sheet" role="dialog" aria-label={title} data-testid={testid} onClick={onClose}>
      <div ref={panel} className="sheet__panel" onClick={(e) => e.stopPropagation()}>
        <div className="sheet__handle" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-testid={`${testid}-handle`}>
          <span />
        </div>
        <header className="sheet__head">
          <h2>{title}</h2>
          <button type="button" className="sheet__close" onClick={onClose} aria-label="Close" data-testid={`${testid}-close`}><X size={18} /></button>
        </header>
        <div className="sheet__body">{children}</div>
      </div>
    </div>
  )
}
