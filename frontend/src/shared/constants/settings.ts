/**
 * Match defaults — Gameplay Spec §2.4, §7, §8.3.
 * All durations are milliseconds. The server owns these values; the client
 * only uses them to render local countdowns from server timestamps.
 */
/** Walking speed in world units per second (keys and joystick). Must equal MOVE_SPEED in backend/game/shared.py. */
export const PLAYER_SPEED = 180

/** Most players one room can hold, including the host. Must equal MAX_PLAYERS_PER_ROOM in backend/game/shared.py. */
export const MAX_PLAYERS_PER_ROOM = 6

export const MATCH_SETTINGS = {
  minPlayers: 6,
  /** Room cap incl. host. Server enforces MAX_PLAYERS_PER_ROOM in backend/game/shared.py. */
  maxPlayers: MAX_PLAYERS_PER_ROOM,

  /** World units per second. Same for every player (Spec §1.2). */
  moveSpeed: PLAYER_SPEED,

  eliminationCooldownMs: 35_000,
  /** Grace period after the match starts before any elimination (players leave spawn). */
  initialEliminationCooldownMs: 18_000,
  /** Elimination radius in world pixels (~1 tile). */
  eliminationRange: 40,
  /** Shared interaction radius for tasks, bodies, sabotage objects. */
  interactionRange: 48,
  reportRange: 56,

  roleRevealMs: 6_000,
  meetingTransitionMs: 3_000,
  discussionMs: 30_000,
  votingMs: 10_000,
  voteResultsMs: 6_000,
  resumeMs: 2_000,

  /** Global emergency-button cooldown (Spec §8.2: global is simplest). */
  emergencyMeetingCooldownMs: 75_000,

  powerCutDurationMs: 18_000,
  sabotageCooldownMs: 45_000,
  /** Document Leak: one task station offline for this long. */
  documentLeakDurationMs: 25_000,

  /** Fallback hold-to-complete task duration (Spec §6.4). */
  holdTaskMs: 4_000,
  /** Time limit for every task mini-game; server: TASK_TIME_LIMIT_MS. */
  taskTimeLimitMs: 15_000,
  /** Network jitter allowance when checking a hold duration. */
  holdToleranceMs: 300,

  /** Approve the Bill: sequence length and how long it is shown (Spec §6.3). */
  billSequenceLength: 3,
  billShowMs: 2_500,

  /** Per-socket minimum gap between consequential action requests (Spec §12.1). */
  actionRateLimitMs: 200,

  chatMaxLength: 140,
  chatMinIntervalMs: 750,

  newsTickerMs: 5_000,

  /** Server tick for computer players + replay recording. */
  botTickMs: 200,
  /** Body-report replay: how far back, sample rate, radius around the body (world px). */
  replayWindowMs: 10_000,
  replayFrameMs: 200,
  replayRadius: 224,

  /** Client feedback line lifetime ("Too far away", "Cooldown: 8s"). */
  feedbackMs: 2_000,
} as const

/** Per-type switch: false falls back to HOLD-to-complete (Spec §6.4). */
export const MINIGAME_ENABLED = {
  FILE_SORT: true,
  RESTORE_POWER: true,
  APPROVE_BILL: true,
  HOLD: true,
} as const

export const TILE_SIZE = 32
export const ROOM_CODE_LENGTH = 5
