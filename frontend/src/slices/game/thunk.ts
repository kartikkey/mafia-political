import { createAsyncThunk } from '@reduxjs/toolkit'
import type { Direction, SabotageType, Vec2 } from '@netagiri/shared'
import { emitWithAck, gameSocket } from 'api/gameSocket'
import { playSound } from 'helpers/sound'
import { setClockOffset } from 'helpers/clock'
import { estimateClockOffset, type ClockSample } from '@netagiri/shared'

/** Fire-and-forget position sync (throttled by the caller). */
export const sendMove = createAsyncThunk('game/sendMove', async (p: { position: Vec2; facing: Direction }) => {
  gameSocket.emit('PLAYER_MOVED', p)
})

const withReason = <A, R>(type: string, fn: (arg: A) => Promise<R>) =>
  createAsyncThunk(type, async (arg: A, { rejectWithValue }) => {
    try {
      return await fn(arg)
    } catch (e: any) {
      playSound('error')
      return rejectWithValue(e.message ?? 'Action rejected')
    }
  })

// Prompt 3/4 — tasks
export const openTask = withReason('game/openTask', (taskId: string) => emitWithAck('TASK_OPENED', { taskId }))
export const completeTask = withReason('game/completeTask', async (p: { taskId: string; token: string; payload: unknown }) => {
  const res = await emitWithAck('TASK_COMPLETED', p)
  playSound('success')
  return res
})

/** Player dismissed the mini-game (Esc / ✕): tell the server so others stop seeing the interact animation. */
export const dismissTask = createAsyncThunk('game/dismissTask', async (_: void, { dispatch }) => {
  gameSocket.emit('TASK_CLOSED')
  dispatch({ type: 'game/closeTask' }) // plain type avoids a reducer↔thunk import cycle
})

// Prompt 5 — Deep State
export const eliminatePlayer = withReason('game/eliminate', (targetId: string) => emitWithAck('PLAYER_ELIMINATE_REQUEST', { targetId }))
export const sabotage = withReason('game/sabotage', (p: { type: SabotageType; targetTaskId?: string }) => emitWithAck('SABOTAGE_REQUEST', p))

// Prompt 6 — meetings
export const reportBody = withReason('game/reportBody', (bodyId: string) => emitWithAck('BODY_REPORTED', { bodyId }))
export const callEmergencyMeeting = withReason('game/emergency', (_: void) => emitWithAck('EMERGENCY_MEETING'))

/** Estimate the server clock from a few TIME_SYNC round trips (lowest latency wins). */
export const syncClock = createAsyncThunk('game/syncClock', async () => {
  const samples: ClockSample[] = []
  for (let i = 0; i < 4; i++) {
    const sentAt = Date.now()
    const { serverNow } = await emitWithAck('TIME_SYNC')
    samples.push({ sentAt, serverNow, receivedAt: Date.now() })
  }
  const offset = estimateClockOffset(samples)
  setClockOffset(offset)
  return offset
})
