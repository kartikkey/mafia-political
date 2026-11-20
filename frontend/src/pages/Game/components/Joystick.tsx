import { useRef, type MutableRefObject, type PointerEvent } from 'react'
import type { Vec2 } from '@netagiri/shared'

const RADIUS = 48

/** Bottom-left thumb-stick. Writes a -1..1 vector into `stick`; the movement loop reads it every frame. */
export default function Joystick({ stick }: { stick: MutableRefObject<Vec2> }) {
  const base = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const active = useRef<number | null>(null)

  const update = (e: PointerEvent) => {
    const r = base.current!.getBoundingClientRect()
    let dx = e.clientX - (r.left + r.width / 2)
    let dy = e.clientY - (r.top + r.height / 2)
    const len = Math.hypot(dx, dy)
    if (len > RADIUS) {
      dx = (dx / len) * RADIUS
      dy = (dy / len) * RADIUS
    }
    stick.current = { x: dx / RADIUS, y: dy / RADIUS }
    knob.current!.style.transform = `translate(${dx}px, ${dy}px)`
  }
  const release = () => {
    active.current = null
    stick.current = { x: 0, y: 0 }
    knob.current!.style.transform = 'translate(0, 0)'
    base.current!.classList.remove('is-active')
  }

  return (
    <div
      ref={base}
      className="joystick"
      data-testid="joystick"
      aria-label="Movement joystick"
      onPointerDown={(e) => {
        e.preventDefault()
        active.current = e.pointerId
        base.current!.setPointerCapture(e.pointerId)
        base.current!.classList.add('is-active')
        update(e)
      }}
      onPointerMove={(e) => active.current === e.pointerId && update(e)}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div ref={knob} className="joystick__knob" />
    </div>
  )
}
