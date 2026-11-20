import { useEffect, type CSSProperties, type MouseEvent } from 'react'
import type { LucideIcon } from 'lucide-react'
import { MATCH_SETTINGS, type Faction } from '@netagiri/shared'
import { useAppDispatch } from 'common/hooks/redux'
import { setFeedback } from 'slices/game/reducer'
import { ACTION_CLUSTER } from './actionCluster.config'

interface Action {
  key: string
  label: string
  /** Display hint, e.g. "E" or "SPACE". */
  hotkey?: string
  /** Normalised key names that trigger the action. */
  keys?: string[]
  icon: LucideIcon
  variant: 'primary' | 'green' | 'danger' | 'ghost'
  disabledReason: string | null
  onClick: () => void
}

const cooldownOf = (reason: string | null) => Number(/^Cooldown: (\d+)s/.exec(reason ?? '')?.[1] ?? 0)

/** One round button. Disabled ones stay visible (dimmed) with the reason in the tooltip. */
function ClusterButton({ a, primary, style }: { a: Action; primary?: boolean; style?: CSSProperties }) {
  const Icon = a.icon
  const cd = cooldownOf(a.disabledReason)
  const total = ACTION_CLUSTER.cooldownMs[a.key]
  const sweep = cd && total ? Math.min(1, (cd * 1000) / total) : 0
  const full = a.disabledReason ? `${a.label} — ${a.disabledReason}` : a.label
  const press = (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur()
    a.onClick()
  }
  return (
    <div className={`action-cluster__slot ${primary ? 'is-primary' : ''}`} style={style}>
      <button
        type="button"
        className={`cluster-btn cluster-btn--${a.variant} ${cd ? 'is-cooling' : ''}`}
        disabled={!!a.disabledReason}
        onMouseDown={(e) => e.preventDefault()}
        onClick={press}
        title={full}
        aria-label={full}
        data-testid={`action-${a.key}`}
      >
        {cd > 0 && <span className="cluster-btn__sweep" style={{ '--sweep': sweep } as CSSProperties} aria-hidden />}
        {cd > 0
          ? <span className="cluster-btn__cooldown" data-testid={`action-${a.key}-cooldown`}>{cd}s</span>
          : <Icon className="cluster-btn__icon" strokeWidth={2.5} aria-hidden />}
        <span className="cluster-btn__label">{ACTION_CLUSTER.shortLabels[a.key] ?? a.label}</span>
        {a.hotkey && (a.keys?.length ?? 0) > 0 && <span className="cluster-btn__key" aria-hidden>{a.hotkey === 'SPACE' ? 'SPC' : a.hotkey}</span>}
      </button>
    </div>
  )
}

/**
 * Radial action cluster, bottom-right (Board 1 & 2 HUD): primary button in the corner,
 * secondaries fanned on a quarter arc. Layout comes from actionCluster.config + CSS variables.
 */
export default function ActionBar({ actions, feedback, feedbackAt, faction }: { actions: Action[]; feedback: string | null; feedbackAt: number; faction: Faction | null }) {
  const dispatch = useAppDispatch()
  useEffect(() => {
    if (!feedback) return
    const id = setTimeout(() => dispatch(setFeedback(null)), MATCH_SETTINGS.feedbackMs)
    return () => clearTimeout(id)
  }, [feedback, feedbackAt])

  const layout = ACTION_CLUSTER.roles[faction ?? 'GOVERNMENT']
  const byKey = new Map(actions.map((a) => [a.key, a]))
  const primary = byKey.get(layout.primary) ?? actions[0]
  const ordered = [...layout.secondary, ...actions.map((a) => a.key).filter((k) => !layout.secondary.includes(k))]
  const secondary = ordered.map((k) => byKey.get(k)).filter((a): a is Action => !!a && a !== primary)
  const { startAngle, endAngle } = ACTION_CLUSTER
  const step = secondary.length > 1 ? (endAngle - startAngle) / (secondary.length - 1) : endAngle - startAngle
  const angleOf = (i: number) => (secondary.length > 1 ? startAngle + i * step : (startAngle + endAngle) / 2)

  return (
    <div className="action-cluster" style={{ '--action-step': `${step}deg` } as CSSProperties} data-testid="action-cluster">
      {feedback && <p className="action-cluster__toast" role="status" data-testid="action-feedback">{feedback}</p>}
      {secondary.map((a, i) => (
        <ClusterButton key={a.key} a={a} style={{ '--angle': `${angleOf(i)}deg` } as CSSProperties} />
      ))}
      {primary && <ClusterButton a={primary} primary />}
    </div>
  )
}

export type { Action }
