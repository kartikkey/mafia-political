import { MATCH_SETTINGS, type Faction } from '@netagiri/shared'

/**
 * Radial action cluster layout — the one place to change button order and arc.
 * Sizes / offsets / radius / opacity are CSS variables on `.action-cluster` (Game.scss).
 * Angles are degrees: 90 = straight up from the primary button, 180 = straight left.
 */
export const ACTION_CLUSTER = {
  startAngle: 90,
  endAngle: 180,
  roles: {
    GOVERNMENT: { primary: 'use', secondary: ['report', 'emergency'] },
    DEEP_STATE: { primary: 'eliminate', secondary: ['sabotage', 'leak', 'use', 'report', 'emergency'] },
  } as Record<Faction, { primary: string; secondary: string[] }>,
  /** Tiny on-button labels (≤ 8 chars); the full name stays in the tooltip / aria-label. */
  shortLabels: { use: 'Use', report: 'Report', emergency: 'Meeting', eliminate: 'Elim', sabotage: 'Sabotage', leak: 'Leak' } as Record<string, string>,
  /** Full cooldown per action, for the sweep fill. */
  cooldownMs: {
    eliminate: MATCH_SETTINGS.eliminationCooldownMs,
    sabotage: MATCH_SETTINGS.sabotageCooldownMs,
    leak: MATCH_SETTINGS.sabotageCooldownMs,
    emergency: MATCH_SETTINGS.emergencyMeetingCooldownMs,
  } as Record<string, number>,
}
