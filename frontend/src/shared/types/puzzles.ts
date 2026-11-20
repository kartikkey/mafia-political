/** Mini-game prompts (server → client) and answers (client → server). Spec §6. */

export type FolderId = 'BUDGET' | 'DEFENCE' | 'WELFARE'

export interface HoldPuzzle {
  type: 'HOLD'
  ms: number
}

export interface FileSortPuzzle {
  type: 'FILE_SORT'
  docs: { id: string; title: string }[]
  folders: { id: FolderId; label: string }[]
}

export interface Terminal {
  id: string
  color: string
  label: string
}

export interface RestorePowerPuzzle {
  type: 'RESTORE_POWER'
  sources: Terminal[]
  targets: Terminal[]
}

export interface JumlaCatcherPuzzle {
  type: 'JUMLA_CATCHER'
  seed: number
  durationMs: number
  targetCatches: number
}

export interface MicSambhaloPuzzle {
  type: 'MIC_SAMBHALO'
  seed: number
  durationMs: number
  requiredMics: number
}

export type PartySymbol = 'STAR' | 'SUN' | 'LEAF'
/** [row, col] on the 5x5 grid. */
export type Cell = [number, number]

export interface AllianceJodoPuzzle {
  type: 'ALLIANCE_JODO'
  size: number
  symbols: { id: PartySymbol; cell: Cell }[]
  obstacles: Cell[]
}

export interface ManifestoStampPuzzle {
  type: 'MANIFESTO_STAMP'
  boxes: { id: string; hint: string }[]
  stamps: { id: string; label: string }[]
}

export type TaskPuzzle = (HoldPuzzle | FileSortPuzzle | RestorePowerPuzzle | JumlaCatcherPuzzle | MicSambhaloPuzzle | AllianceJodoPuzzle | ManifestoStampPuzzle) & { durationMs: number }

/** Ack for TASK_OPENED: fresh puzzle + one-use attempt token. */
export interface TaskOpened {
  puzzle: TaskPuzzle
  token: string
  /** Government label, or the agent's own Deep State label. */
  title: string
  durationMs: number
}

/** docId → folderId */
export type FileSortAnswer = Record<string, FolderId>
/** sourceId → targetId */
export type RestorePowerAnswer = Record<string, string>
