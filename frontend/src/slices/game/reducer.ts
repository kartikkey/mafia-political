import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { Body, ChatMessage, ClientMatchView, DeepStateTask, Direction, NewsKey, RoleAssignment, TaskProgress, TaskPuzzle, Vec2 } from '@netagiri/shared'
import { leaveRoom } from 'slices/join/thunk'
import { connectionLost } from 'slices/join/reducer'
import { callEmergencyMeeting, completeTask, eliminatePlayer, openTask, reportBody, sabotage } from './thunk'

interface NewsItem {
  key: NewsKey
  at: number
}

interface GameState {
  match: ClientMatchView | null
  role: RoleAssignment | null
  eliminationReadyAt: number
  sabotageReadyAt: number
  activeTaskId: string | null
  activePuzzle: TaskPuzzle | null
  /** One-use attempt token + title for the open mini-game. */
  activeToken: string | null
  activeTitle: string | null
  /** Deep State only: this agent's private sabotage tasks (never sent to Government). */
  deepStateTasks: DeepStateTask[]
  /** Short room-wide notice, e.g. "Asha left the game". */
  notice: { text: string; at: number } | null
  taskError: string | null
  taskBusy: boolean
  news: NewsItem[]
  /** playerId → taskId for everyone currently working a station (real or fake). */
  interacting: Record<string, string>
  /** Ghost whispers (eliminated players only), kept for the whole match. */
  ghostChat: ChatMessage[]
  /** Latest short feedback line ("Too far away", "Cooldown: 8s"). */
  feedback: string | null
  feedbackAt: number
}

const initialState: GameState = {
  match: null,
  role: null,
  eliminationReadyAt: 0,
  sabotageReadyAt: 0,
  activeTaskId: null,
  activePuzzle: null,
  activeToken: null,
  activeTitle: null,
  deepStateTasks: [],
  notice: null,
  taskError: null,
  taskBusy: false,
  news: [],
  interacting: {},
  ghostChat: [],
  feedback: null,
  feedbackAt: 0,
}

/** Rejections that keep the mini-game open so the player can retry. */
const RETRYABLE = ['Incorrect — try again', 'Keep holding', 'Slow down', 'Too fast — try again']

const clearTask = (state: GameState) => {
  state.activeTaskId = null
  state.activePuzzle = null
  state.activeToken = null
  state.activeTitle = null
  state.taskError = null
  state.taskBusy = false
}

const gameSlice = createSlice({
  name: 'game',
  initialState,
  reducers: {
    resetGame: () => initialState,
    matchUpdated: (state, action: PayloadAction<ClientMatchView>) => {
      state.match = action.payload
      if (action.payload.state !== 'PLAYING') {
        clearTask(state) // Spec §5.3
        state.interacting = {}
      }
      if (state.activeTaskId && action.payload.sabotage.disabledTaskIds.includes(state.activeTaskId)) {
        clearTask(state)
        state.feedback = 'Documents leaked — station offline'
        state.feedbackAt = Date.now()
      }
      if (action.payload.state === 'WAITING' || action.payload.state === 'ROLE_ASSIGNMENT') state.ghostChat = []
      if (action.payload.state === 'WAITING' || action.payload.state === 'GAME_OVER') state.deepStateTasks = []
      if (action.payload.state === 'WAITING') {
        state.role = null
        state.news = []
        state.eliminationReadyAt = 0
        state.sabotageReadyAt = 0
      }
    },
    roleAssigned: (state, action: PayloadAction<RoleAssignment>) => {
      state.role = action.payload
    },
    playerMoved: (state, action: PayloadAction<{ playerId: string; position: Vec2; facing: Direction }>) => {
      const p = state.match?.players.find((x) => x.id === action.payload.playerId)
      if (p) {
        p.position = action.payload.position
        p.facing = action.payload.facing
      }
    },
    taskProgress: (state, action: PayloadAction<TaskProgress>) => {
      if (!state.match) return
      const { taskId, completedCount, frequency, completedUnits, totalUnits } = action.payload
      state.match.completedUnits = completedUnits
      state.match.totalUnits = totalUnits
      const t = state.match.tasks.find((x) => x.taskId === taskId)
      if (t) {
        t.completedCount = completedCount
        t.frequency = frequency
        if (completedCount >= frequency) t.status = 'COMPLETE'
      }
      // Someone else filled the last circle while this player was mid-game (Government only).
      if (state.activeTaskId === taskId && completedCount >= frequency && state.role?.faction === 'GOVERNMENT') clearTask(state)
    },
    showNotice: (state, action: PayloadAction<string | null>) => {
      state.notice = action.payload ? { text: action.payload, at: Date.now() } : null
    },
    deepStateTasksReceived: (state, action: PayloadAction<DeepStateTask[]>) => {
      state.deepStateTasks = action.payload
    },
    playerEliminated: (state, action: PayloadAction<{ body: Body; meId: string | null }>) => {
      if (!state.match) return
      if (!state.match.bodies.some((b) => b.bodyId === action.payload.body.bodyId)) state.match.bodies.push(action.payload.body)
      const p = state.match.players.find((x) => x.id === action.payload.body.playerId)
      if (p) p.alive = false
      if (action.payload.body.playerId === action.payload.meId) clearTask(state) // Spec §6.5
    },
    cooldownUpdated: (state, action: PayloadAction<{ eliminationReadyAt: number; sabotageReadyAt: number }>) => {
      state.eliminationReadyAt = action.payload.eliminationReadyAt
      state.sabotageReadyAt = action.payload.sabotageReadyAt
    },
    newsReceived: (state, action: PayloadAction<NewsItem>) => {
      state.news = [...state.news.slice(-9), action.payload]
    },
    closeTask: clearTask,
    ghostChatReceived: (state, action: PayloadAction<ChatMessage>) => {
      state.ghostChat = [...state.ghostChat.slice(-49), action.payload]
    },
    playerInteracting: (state, action: PayloadAction<{ playerId: string; taskId: string | null }>) => {
      if (action.payload.taskId) state.interacting[action.payload.playerId] = action.payload.taskId
      else delete state.interacting[action.payload.playerId]
    },
    setFeedback: (state, action: PayloadAction<string | null>) => {
      state.feedback = action.payload
      state.feedbackAt = Date.now()
    },
  },
  extraReducers: (builder) => {
    builder.addCase(openTask.fulfilled, (state, action) => {
      state.activeTaskId = action.meta.arg
      state.activePuzzle = action.payload.puzzle
      state.activeToken = action.payload.token
      state.activeTitle = action.payload.title
      state.taskError = null
    })
    builder.addCase(completeTask.pending, (state) => {
      state.taskBusy = true
      state.taskError = null
    })
    builder.addCase(completeTask.fulfilled, (state, action) => {
      clearTask(state)
      const r = action.payload
      state.feedback = r?.completedCount !== undefined ? `Done ${r.completedCount}/${r.frequency}` : 'Task complete'
      state.feedbackAt = Date.now()
    })
    builder.addCase(completeTask.rejected, (state, action) => {
      const reason = (action.payload as string) ?? 'Action rejected'
      state.taskBusy = false
      if (RETRYABLE.includes(reason)) {
        state.taskError = reason
      } else {
        clearTask(state)
        state.feedback = reason
        state.feedbackAt = Date.now()
      }
    })
    for (const t of [openTask, eliminatePlayer, sabotage, reportBody, callEmergencyMeeting]) {
      builder.addCase(t.rejected, (state, action) => {
        state.feedback = (action.payload as string) ?? 'Action rejected'
        state.feedbackAt = Date.now()
      })
    }
    builder.addCase(leaveRoom.fulfilled, () => initialState)
    builder.addCase(connectionLost, () => initialState)
  },
})

export const {
  resetGame,
  matchUpdated,
  roleAssigned,
  playerMoved,
  taskProgress,
  deepStateTasksReceived,
  showNotice,
  playerEliminated,
  cooldownUpdated,
  newsReceived,
  closeTask,
  playerInteracting,
  ghostChatReceived,
  setFeedback,
} = gameSlice.actions
export default gameSlice.reducer
