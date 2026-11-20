import { useEffect, useRef, useState } from 'react'
import { Leaf, Star, Sun, Undo2, X, type LucideIcon } from 'lucide-react'
import type { AllianceJodoPuzzle, Cell, ManifestoStampPuzzle, PartySymbol } from '@netagiri/shared'
import { playSound } from 'helpers/sound'

interface Props<P> {
  puzzle: P
  error: string | null
  busy: boolean
  onSubmit: (payload: unknown) => void
}

const SYMBOLS: Record<PartySymbol, { icon: LucideIcon; label: string }> = {
  STAR: { icon: Star, label: 'Star Party' },
  SUN: { icon: Sun, label: 'Sun Party' },
  LEAF: { icon: Leaf, label: 'Leaf Party' },
}
const same = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1]

/** Spec: draw one unbroken path linking all three party symbols, around the blocked cells. */
export function AllianceJodo({ puzzle, error, busy, onSubmit }: Props<AllianceJodoPuzzle>) {
  const [path, setPath] = useState<Cell[]>([])
  const drawing = useRef(false)
  const sent = useRef(false)
  const blocked = (c: Cell) => puzzle.obstacles.some((o) => same(o, c))
  const symbolAt = (c: Cell) => puzzle.symbols.find((s) => same(s.cell, c))

  useEffect(() => {
    if (error) {
      setPath([])
      sent.current = false
    }
  }, [error])

  const extend = (c: Cell) => {
    if (blocked(c) || sent.current) return
    setPath((p) => {
      if (!p.length) return [c]
      const last = p[p.length - 1]
      if (p.length > 1 && same(p[p.length - 2], c)) return p.slice(0, -1) // step back = undo
      if (p.some((x) => same(x, c)) || Math.abs(last[0] - c[0]) + Math.abs(last[1] - c[1]) !== 1) return p
      const next = [...p, c]
      playSound('vote')
      if (puzzle.symbols.every((s) => next.some((x) => same(x, s.cell)))) {
        sent.current = true
        onSubmit({ path: next })
      }
      return next
    })
  }

  return (
    <div className="alliance" onPointerUp={() => (drawing.current = false)} onPointerLeave={() => (drawing.current = false)} data-testid="alliance-game">
      <div className="alliance__grid" style={{ gridTemplateColumns: `repeat(${puzzle.size}, 1fr)` }}>
        {Array.from({ length: puzzle.size * puzzle.size }, (_, i) => {
          const c: Cell = [Math.floor(i / puzzle.size), i % puzzle.size]
          const sym = symbolAt(c)
          const idx = path.findIndex((x) => same(x, c))
          const Icon = sym ? SYMBOLS[sym.id].icon : null
          return (
            <button key={i} type="button" disabled={blocked(c) || busy}
              className={`alliance__cell ${blocked(c) ? 'is-blocked' : ''} ${idx >= 0 ? 'is-path' : ''} ${sym ? 'is-symbol' : ''}`}
              onPointerDown={(e) => { e.preventDefault(); drawing.current = true; extend(c) }}
              onPointerEnter={() => drawing.current && extend(c)}
              aria-label={sym ? SYMBOLS[sym.id].label : blocked(c) ? 'Blocked' : `Cell ${c[0] + 1},${c[1] + 1}`}
              data-testid={`alliance-cell-${c[0]}-${c[1]}`}>
              {Icon && <Icon size={18} aria-hidden />}
              {sym && <small>{sym.id}</small>}
              {blocked(c) && <X size={16} aria-hidden />}
            </button>
          )
        })}
      </div>
      <div className="alliance__tools">
        <button type="button" className="px-btn px-btn--ghost px-btn--sm" onClick={() => setPath((p) => p.slice(0, -1))} data-testid="alliance-undo"><Undo2 size={14} /> Undo</button>
        <button type="button" className="px-btn px-btn--ghost px-btn--sm" onClick={() => setPath([])} data-testid="alliance-clear">Clear</button>
      </div>
    </div>
  )
}

/** Spec: stamp each promise into the matching manifesto box (drag, or click stamp then box). */
export function ManifestoStamp({ puzzle, error, busy, onSubmit }: Props<ManifestoStampPuzzle>) {
  const [placed, setPlaced] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState<string | null>(null)
  useEffect(() => {
    if (error) setPlaced({})
  }, [error])

  const drop = (boxId: string, stampId: string) => {
    const next = Object.fromEntries(Object.entries(placed).filter(([, s]) => s !== stampId))
    next[boxId] = stampId
    setPlaced(next)
    setSelected(null)
    playSound('vote')
    if (Object.keys(next).length === puzzle.boxes.length) onSubmit(next)
  }
  const used = new Set(Object.values(placed))
  const label = (id: string) => puzzle.stamps.find((s) => s.id === id)?.label

  return (
    <div className="manifesto" data-testid="manifesto-game">
      <div className="manifesto__sheet">
        {puzzle.boxes.map((b) => (
          <button key={b.id} type="button" className={`manifesto__box ${placed[b.id] ? 'is-filled' : ''}`} disabled={busy}
            onClick={() => selected && drop(b.id, selected)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => drop(b.id, e.dataTransfer.getData('text/plain'))}
            data-testid={`manifesto-box-${b.id}`}>
            <span className="manifesto__hint">{b.hint}</span>
            <strong>{placed[b.id] ? label(placed[b.id]) : '[ empty ]'}</strong>
          </button>
        ))}
      </div>
      <div className="manifesto__stamps">
        {puzzle.stamps.filter((s) => !used.has(s.id)).map((s) => (
          <button key={s.id} type="button" draggable className={`manifesto__stamp ${selected === s.id ? 'is-selected' : ''}`}
            onDragStart={(e) => e.dataTransfer.setData('text/plain', s.id)} onClick={() => setSelected(s.id)}
            data-testid={`manifesto-stamp-${s.id}`}>
            {s.label}
          </button>
        ))}
      </div>
    </div>
  )
}
