import { useEffect, useRef, useState } from 'react'
import { JUMLA_CONFIG, MIC_CONFIG, spawnSchedule, type JumlaCatcherPuzzle, type MicSambhaloPuzzle, type SpawnItem } from '@netagiri/shared'
import { Mic } from 'lucide-react'
import { playSound } from 'helpers/sound'

interface Props<P> {
  puzzle: P
  error: string | null
  busy: boolean
  onSubmit: (payload: unknown) => void
}

/** Frame clock from mount; the seeded schedule is identical to the server's. */
function useElapsed() {
  const [now, setNow] = useState(0)
  const start = useRef(performance.now())
  useEffect(() => {
    let raf = 0
    const tick = () => {
      setNow(performance.now() - start.current)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return now
}

const yOf = (it: SpawnItem, t: number, fallMs: number) => ((t - it.tMs) / fallMs) * 100

/** Net score in order: good +1, bad −1 (min 0). Mirrors the server check. */
const scoreOf = (ids: string[], items: Map<string, SpawnItem>) => ids.reduce((s, id) => (items.get(id)?.good ? s + 1 : Math.max(0, s - 1)), 0)

/** Spec: catch the real promises in the basket, dodge the jumlas. Mouse X or ←/→ / A/D. */
export function JumlaCatcher({ puzzle, error, busy, onSubmit }: Props<JumlaCatcherPuzzle>) {
  const items = useRef(spawnSchedule(puzzle.seed, JUMLA_CONFIG)).current
  const byId = useRef(new Map(items.map((i) => [i.id, i]))).current
  const t = useElapsed()
  const [basket, setBasket] = useState(50)
  const [caught, setCaught] = useState<string[]>([])
  const [flash, setFlash] = useState(0)
  const keys = useRef(new Set<string>())
  const sent = useRef(false)
  // A rejected submission (e.g. 'Slow down') lets the player submit again.
  useEffect(() => {
    if (error) sent.current = false
  }, [error])

  useEffect(() => {
    const down = (e: KeyboardEvent) => ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(e.code) && (keys.current.add(e.code), e.preventDefault())
    const up = (e: KeyboardEvent) => keys.current.delete(e.code)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  useEffect(() => {
    const k = keys.current
    const dir = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0)
    if (dir) setBasket((b) => Math.min(94, Math.max(6, b + dir * 1.6)))
    const hits = items.filter((it) => !caught.includes(it.id) && Math.abs(yOf(it, t, JUMLA_CONFIG.fallMs) - 86) < 5 && Math.abs(it.x - basket) < 11)
    if (!hits.length) return
    const next = [...caught, ...hits.map((h) => h.id)]
    setCaught(next)
    if (hits.some((h) => !h.good)) {
      setFlash(Date.now())
      playSound('error')
    } else playSound('vote')
    if (!sent.current && scoreOf(next, byId) >= puzzle.targetCatches) {
      sent.current = true
      onSubmit({ caughtSpawnIds: next })
    }
  }, [t])

  const score = scoreOf(caught, byId)
  return (
    <div className="fall-game" onPointerMove={(e) => {
      const r = e.currentTarget.getBoundingClientRect()
      setBasket(Math.min(94, Math.max(6, ((e.clientX - r.left) / r.width) * 100)))
    }} data-testid="jumla-game">
      <p className="fall-game__score" data-testid="jumla-score">Caught {score}/{puzzle.targetCatches}</p>
      <div className={`fall-game__field ${Date.now() - flash < 300 ? 'is-flash' : ''}`}>
        {items.map((it) => {
          const y = yOf(it, t, JUMLA_CONFIG.fallMs)
          if (y < -5 || y > 100 || caught.includes(it.id)) return null
          return <span key={it.id} className={`fall-item ${it.good ? 'is-good' : 'is-bad'}`} style={{ left: `${it.x}%`, top: `${y}%` }} data-testid={`jumla-item-${it.id}`}>{it.label}</span>
        })}
        <span className="fall-game__basket" style={{ left: `${basket}%` }} aria-label="Basket" data-testid="jumla-basket">BASKET</span>
      </div>
      {busy && <p className="muted">Checking…</p>}
    </div>
  )
}

/** Spec: tap the falling mics, not the chappals or tomatoes. Gentle fall speed. */
export function MicSambhalo({ puzzle, error, busy, onSubmit }: Props<MicSambhaloPuzzle>) {
  const items = useRef(spawnSchedule(puzzle.seed, MIC_CONFIG)).current
  const byId = useRef(new Map(items.map((i) => [i.id, i]))).current
  const t = useElapsed()
  const [tapped, setTapped] = useState<string[]>([])
  const sent = useRef(false)
  // A rejected submission (e.g. 'Slow down') lets the player submit again.
  useEffect(() => {
    if (error) sent.current = false
  }, [error])

  const tap = (it: SpawnItem) => {
    if (tapped.includes(it.id) || sent.current) return
    const next = [...tapped, it.id]
    setTapped(next)
    playSound(it.good ? 'vote' : 'error')
    if (scoreOf(next, byId) >= puzzle.requiredMics) {
      sent.current = true
      onSubmit({ tappedSpawnIds: next })
    }
  }

  return (
    <div className="fall-game" data-testid="mic-game">
      <p className="fall-game__score" data-testid="mic-score">Mics {scoreOf(tapped, byId)}/{puzzle.requiredMics}</p>
      <div className="fall-game__field">
        {items.map((it) => {
          const y = yOf(it, t, MIC_CONFIG.fallMs)
          if (y < -5 || y > 100 || tapped.includes(it.id)) return null
          return (
            <button key={it.id} type="button" className={`fall-item fall-item--tap ${it.good ? 'is-good' : 'is-bad'}`} style={{ left: `${it.x}%`, top: `${y}%` }}
              onPointerDown={(e) => { e.preventDefault(); tap(it) }} data-testid={`mic-item-${it.id}`}>
              {it.good ? <><Mic size={14} aria-hidden /> MIC</> : it.label}
            </button>
          )
        })}
      </div>
      {busy && <p className="muted">Checking…</p>}
    </div>
  )
}
