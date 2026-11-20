import type { Faction, VictoryResult } from '../types/game'

export interface VictoryInput {
  players: { faction: Faction; alive: boolean; connected: boolean }[]
  completedUnits: number
  totalUnits: number
}

/**
 * Gameplay Spec §9.2. Disconnected or dead players don't count as living.
 * A totalUnits of 0 never awards a task victory (Spec §12 edge case).
 */
export function checkVictory({ players, completedUnits, totalUnits }: VictoryInput): VictoryResult {
  const living = players.filter((p) => p.alive && p.connected)
  const livingGovernment = living.filter((p) => p.faction === 'GOVERNMENT').length
  const livingDeepState = living.filter((p) => p.faction === 'DEEP_STATE').length

  if (totalUnits > 0 && completedUnits >= totalUnits) return 'GOVERNMENT_WINS'
  if (livingDeepState === 0) return 'GOVERNMENT_WINS'
  if (livingDeepState >= livingGovernment) return 'DEEP_STATE_WINS'
  return 'NO_WINNER'
}
