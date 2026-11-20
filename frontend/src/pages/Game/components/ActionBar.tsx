import { useEffect } from 'react'
import type { LucideIcon } from 'lucide-react'
import { MATCH_SETTINGS } from '@netagiri/shared'
import { useAppDispatch } from 'common/hooks/redux'
import { setFeedback } from 'slices/game/reducer'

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

/**
 * Round contextual action buttons, bottom-right (Board 1 & 2 HUD). Each shows
 * *why* it's disabled ("Too far away", "Cooldown: 8s") rather than just greying out.
 */
const cooldownOf = (reason: string | null) => Number(/^Cooldown: (\d+)s/.exec(reason ?? '')?.[1] ?? 0)

/** compact (phone): only actions possible right now, plus ones waiting on a cooldown (countdown on the button). */
export default function ActionBar({ actions, feedback, feedbackAt, compact = false }: { actions: Action[]; feedback: string | null; feedbackAt: number; compact?: boolean }) {
  const dispatch = useAppDispatch()
  useEffect(() => {
    if (!feedback) return
    const id = setTimeout(() => dispatch(setFeedback(null)), MATCH_SETTINGS.feedbackMs)
    return () => clearTimeout(id)
  }, [feedback, feedbackAt])

  return (
    <div className={`action-bar ${compact ? 'action-bar--compact' : ''}`}>
      {feedback && <p className="action-bar__feedback" role="status" data-testid="action-feedback">{feedback}</p>}
      <div className="action-bar__buttons">
        {actions.filter((a) => !compact || !a.disabledReason || cooldownOf(a.disabledReason) > 0).map((a) => {
          const Icon = a.icon
          const cd = cooldownOf(a.disabledReason)
          return (
            <div key={a.key} className="action-bar__slot">
              <button
                className={`round-btn round-btn--${a.variant}`}
                disabled={!!a.disabledReason}
                onClick={a.onClick}
                title={a.disabledReason ?? a.label}
                data-testid={`action-${a.key}`}
              >
                {compact && cd > 0
                  ? <span className="round-btn__cooldown" data-testid={`action-${a.key}-cooldown`}>{cd}</span>
                  : <Icon size={26} strokeWidth={2.5} aria-hidden />}
                <span className="round-btn__label">{a.label}</span>
                {a.hotkey && !compact && <span className="round-btn__key">{a.hotkey}</span>}
              </button>
              {!compact && <span className="action-bar__reason" data-testid={`action-${a.key}-reason`}>{a.disabledReason ?? '\u00a0'}</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export type { Action }
